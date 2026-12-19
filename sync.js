(function (global) {
  'use strict';

  const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
  const PEER_PREFIX = 'avsync-';
  // STUN + TURN (TURN, farklı ağlardaki/NAT arkasındaki cihazların bağlanması için şarttır)
  const ICE_CONFIG = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      {
        urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
        username: 'peerjs',
        credential: 'peerjsp'
      }
    ],
    sdpSemantics: 'unified-plan'
  };

  function generateSessionId(length = 16) {
    const bytes = new Uint8Array(length);
    if (!global.crypto || typeof global.crypto.getRandomValues !== 'function') {
      throw new Error('Kriptografik rastgele sayı üretimi desteklenmiyor.');
    }
    global.crypto.getRandomValues(bytes);
    let out = '';
    for (let i = 0; i < length; i++) {
      out += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
    }
    return out;
  }

  const { Session, timing, validSettings, sameSettings, settingsOf, hashSettings } = global.AVSession;
  const positive = n => Number.isSafeInteger(n) && n > 0;
  const version = n => n === 0 || positive(n);
  const token = s => typeof s === 'string' && /^[a-z0-9]{32}$/.test(s);
  const record = p => p && typeof p === 'object' && !Array.isArray(p);
  const empty = p => Object.keys(p).length === 0;
  const progress = p => Number.isFinite(p.theta) && p.theta >= 0;
  const presence = p => typeof p.audioReady === 'boolean' && ['visible', 'hidden'].includes(p.visibility);
  const rejectionReasons = ['INVALID_CONFIG', 'STALE_VERSION', 'VERSION_CONFLICT', 'APPLY_FAILED'];
  const applied = p => positive(p.replyTo) && positive(p.appliedVersion) && validSettings(p.appliedConfig);
  const common = { STOP: p => empty(p) || typeof p.center === 'boolean', SESSION_ENDED: empty };
  const fromClient = {
    ...common,
    CONNECTION_ACK: presence,
    CONFIG_ACK: applied,
    CONFIG_NACK: p => positive(p.replyTo) && positive(p.rejectedVersion) &&
      version(p.appliedVersion) && rejectionReasons.includes(p.reason),
    CONFIG_REPORT: applied,
    CLIENT_PONG: p => positive(p.pingId) && version(p.appliedVersion) && presence(p) && progress(p) &&
      ['running', 'idle', 'stopping'].includes(p.status) &&
      (p.appliedVersion === 0 ? p.configHash === null :
        typeof p.configHash === 'string' && /^[a-f0-9]{64}$/.test(p.configHash))
  };
  const fromHost = {
    ...common,
    CONFIG_UPDATE: p => positive(p.configVersion), // invalid settings receive a NACK
    CONFIG_REPORT_REQUEST: empty,
    START: p => positive(p.configVersion) && progress(p),
    HOST_PING: p => positive(p.pingId) && typeof p.permitted === 'boolean' &&
      Number.isFinite(p.rtt) && p.rtt >= 0 && p.rtt < timing.loss
  };

  function close(path) {
    try { path?.close(); } catch {}
  }

  // A path is the actual DataConnection or the local BroadcastChannel.
  // Discovery may use both. Only the selected path can carry an epoch.
  class Endpoint {
    constructor(options, inbound) {
      this.options = options;
      this.inbound = inbound;
      this.check = () => this.checkHealth();
    }

    listen() {
      if (global.BroadcastChannel) {
        const channel = new global.BroadcastChannel('avsync_' + this.session.id);
        this.bc = channel;
        channel.onmessage = e => {
          if (channel === this.bc) this.receive(e.data, channel);
        };
      }
      global.addEventListener('pageshow', this.check);
      document.addEventListener('visibilitychange', this.check);
    }

    watch(conn) {
      const peer = this.peer;
      conn.on('data', data => {
        if (peer === this.peer && conn.open) this.receive(data, conn);
      });
      const lost = () => {
        if (conn === this.path) this.suspend();
        if (conn === this.candidate) this.candidate = null;
      };
      conn.on('error', lost);
      conn.on('close', lost);
    }

    write(path, message) {
      try {
        if (path && path === this.bc) path.postMessage(message);
        else if (path?.open) path.send(message);
        else return false;
        return true;
      } catch {
        return false;
      }
    }

    bootstrap(path, type, clientId, attempt, connectionNonce) {
      this.write(path, { protocolVersion: 1, sessionId: this.session.id, type,
        clientId, attempt, connectionNonce });
    }

    bind(path, nonce) {
      this.path = path;
      this.nonce = nonce;
      this.outgoing = this.incoming = 0;
    }

    send(type, payload = {}) {
      if (!this.session.connected) return;
      const seq = ++this.outgoing;
      if (this.write(this.path, { protocolVersion: 1, sessionId: this.session.id,
        clientId: this.clientId, connectionNonce: this.nonce, seq, type, payload })) return seq;
      this.suspend();
    }

    receive(msg, path) {
      if (!this.session.open || !record(msg) || msg.protocolVersion !== 1 ||
          msg.sessionId !== this.session.id || !token(msg.clientId)) return;
      if (!this.checkHealth()) return;
      if (token(msg.attempt)) {
        this.handshake(msg, path);
        return;
      }
      if (!this.path || path !== this.path || msg.clientId !== this.clientId ||
          msg.connectionNonce !== this.nonce || !positive(msg.seq) || msg.seq <= this.incoming ||
          typeof msg.type !== 'string' || !Object.hasOwn(this.inbound, msg.type) ||
          !record(msg.payload) || !this.inbound[msg.type](msg.payload)) return;
      if (this.session.connected ? msg.type === 'CONNECTION_ACK' : msg.type !== 'CONNECTION_ACK') return;
      this.incoming = msg.seq;
      if (msg.type === 'SESSION_ENDED') this.destroy({ notifyEnd: false });
      else if (msg.type === 'STOP') this.stop(false, this.inbound !== fromHost || !msg.payload.center);
      else this.handle(msg.type, msg.payload, msg.seq);
    }

    checkHealth() {
      const now = performance.now();
      if (!this.session?.open) return false;
      if (now >= this.session.reconnectDeadline) {
        this.destroy();
        return false;
      }
      if (now >= this.session.healthDeadline) {
        this.suspend();
        return false;
      }
      this.checkConfirmation?.(now);
      return this.session.open;
    }

    armDeadline() {
      clearTimeout(this.deadlineTimer);
      const deadline = Math.min(this.session.healthDeadline, this.session.reconnectDeadline);
      if (Number.isFinite(deadline)) {
        this.deadlineTimer = setTimeout(() => {
          if (this.checkHealth()) this.armDeadline();
        }, Math.ceil(deadline - performance.now()));
      }
    }

    stop(notify = true, immediate = true) {
      this.session.stop();
      this.startPending = false;
      this.options.onStop(immediate);
      if (notify && this.session.connected) this.send('STOP', immediate ? {} : { center: true });
    }

    detach() {
      const path = this.path;
      this.path = this.nonce = null;
      if (path !== this.bc) close(path);
      close(this.candidate);
      this.candidate = null;
      this.stop(false);
      this.resetConnection();
    }

    suspend() {
      if (!this.session.open || this.session.connection === 'DISCONNECTED') return;
      this.session.suspend();
      this.detach();
      if (performance.now() >= this.session.reconnectDeadline) return this.destroy();
      this.armDeadline();
      this.disconnected();
    }

    destroy({ notifyEnd = true } = {}) {
      if (!this.session?.open) return;
      if (notifyEnd && this.session.connected) this.send('SESSION_ENDED');
      if (!this.session.terminate()) return;
      clearTimeout(this.deadlineTimer);
      clearTimeout(this.peerTimer);
      clearInterval(this.interval);
      global.removeEventListener('pageshow', this.check);
      document.removeEventListener('visibilitychange', this.check);
      this.detach();
      close(this.bc);
      this.bc = null;
      const peer = this.peer;
      this.peer = null;
      peer?.destroy();
      this.ended();
    }
  }

  class HostSyncManager extends Endpoint {
    constructor(options) {
      super(options, fromClient);
    }

    startNewSession(configuration) {
      if (!validSettings(configuration)) throw new Error('Geçersiz ayarlar');
      this.destroy();
      this.session = new Session(generateSessionId());
      this.clientId = null;
      this.resetConnection();
      this.update(configuration);
      this.emitStatus();
      this.listen();
      this.initPeer();
      return this.session.id;
    }

    getInviteUrl() {
      return this.session?.open ? global.location.href.split('#')[0] + '#oturum=' + this.session.id : '';
    }

    retryNetwork() {
      if (!this.session?.open) return;
      if (this.path && this.path !== this.bc) this.suspend();
      clearTimeout(this.peerTimer);
      const peer = this.peer;
      this.peer = null;
      peer?.destroy();
      this.initPeer();
    }

    initPeer() {
      const network = this.options.onNetworkStatusChange;
      if (!global.Peer) return network('local-only');
      network('connecting');
      try {
        this.peer = new global.Peer(PEER_PREFIX + this.session.id, { debug: 0, config: ICE_CONFIG });
      } catch {
        return network('local-only');
      }
      const peer = this.peer;
      this.peerTimer = setTimeout(() => {
        if (peer === this.peer && !peer.open) network('timeout');
      }, timing.signaling);
      peer.on('open', () => {
        if (peer !== this.peer) return;
        clearTimeout(this.peerTimer);
        network('ready');
      });
      peer.on('connection', conn => {
        if (peer !== this.peer) return close(conn);
        this.watch(conn);
      });
      peer.on('disconnected', () => {
        if (peer !== this.peer || peer.destroyed) return;
        network('disconnected');
        try { peer.reconnect(); } catch {}
      });
      peer.on('error', err => {
        if (peer === this.peer) network('error', err.type);
      });
    }

    handshake(msg, path) {
      if (msg.type !== 'CLIENT_HELLO') return;
      if (this.clientId && this.clientId !== msg.clientId) {
        this.bootstrap(path, 'SESSION_LOCKED', msg.clientId, msg.attempt);
        return;
      }
      if (this.session.connected) return;
      if (!this.path) {
        this.clientId = msg.clientId;
        this.attempt = msg.attempt;
        this.session.connecting();
        this.bind(path, generateSessionId(32));
        this.armDeadline();
      }
      if (path === this.path && msg.attempt === this.attempt) {
        this.bootstrap(path, 'HOST_WELCOME', this.clientId, this.attempt, this.nonce);
      }
    }

    handle(type, payload) {
      switch (type) {
        case 'CONNECTION_ACK':
          if (!this.session.connectedAt(performance.now())) return;
          this.audioReady = payload.audioReady;
          this.interval = setInterval(() => this.ping(), timing.heartbeat);
          this.flush();
          this.emitStatus();
          break;
        case 'CONFIG_ACK':
        case 'CONFIG_NACK':
        case 'CONFIG_REPORT':
          this.verifyReply(type, payload);
          break;
        case 'CLIENT_PONG':
          this.pong(payload);
          break;
      }
    }

    emitStatus() {
      this.options.onPatientStatusChange({
        connected: this.session.connected,
        sameBrowser: !!this.path && this.path === this.bc,
        audioReady: this.audioReady,
        rttMs: this.rttMs === null ? null : Math.round(this.rttMs)
      });
    }

    resetConnection() {
      clearInterval(this.interval);
      clearTimeout(this.flushTimer);
      clearTimeout(this.confirmTimer);
      this.patientReport = this.rttMs = null;
      this.audioReady = false;
      this.pings = new Map();
      this.rejected = this.sent = this.confirmed = this.pending = null;
      this.reportRequest = null;
      this.confirmBy = Infinity;
      this.lastSentAt = -Infinity;
    }

    disconnected() {
      this.emitStatus();
    }

    ended() {
      this.desired = null;
      this.emitStatus();
      this.options.onSessionEnded();
    }

    update(config) {
      if (!this.session?.open || !validSettings(config)) return false;
      if (!this.desired || !sameSettings(this.desired.config, config)) {
        this.desired = { version: (this.desired?.version || 0) + 1, config: settingsOf(config) };
        this.options.onDesired?.(this.session.id, this.desired);
      }
      this.flush();
      return true;
    }

    flush() {
      if (!this.session.connected || this.confirmBy !== Infinity || this.pending || this.reportRequest ||
          this.sent?.version === this.desired.version) return;
      const delay = this.lastSentAt + timing.transmission - performance.now();
      clearTimeout(this.flushTimer);
      this.options.onVerification('pending');
      if (delay > 0) {
        this.flushTimer = setTimeout(() => this.flush(), Math.ceil(delay));
        return;
      }
      this.lastSentAt = performance.now();
      const { version, config } = this.desired;
      const seq = this.send('CONFIG_UPDATE', { configVersion: version, configuration: config });
      if (!seq) return;
      const snapshot = { version, config, seq };
      this.sent = this.pending = snapshot;
      // A digest belongs to this immutable snapshot, never to a mutable version counter.
      hashSettings(config).then(hash => { snapshot.hash = hash; }).catch(() => {});
      this.awaitVerification();
    }

    awaitVerification() {
      if (this.confirmBy !== Infinity) return;
      this.confirmBy = performance.now() + timing.confirmation;
      const expire = () => {
        if (!Number.isFinite(this.confirmBy)) return;
        const now = performance.now();
        if (now < this.confirmBy) {
          this.confirmTimer = setTimeout(expire, Math.ceil(this.confirmBy - now));
        } else this.checkConfirmation(now);
      };
      this.confirmTimer = setTimeout(expire, timing.confirmation);
    }

    checkConfirmation(now) {
      if (!Number.isFinite(this.confirmBy) || now < this.confirmBy) return;
      this.confirmBy = -Infinity;
      this.stop();
      this.options.onVerification('timeout');
      this.askForReport();
    }

    askForReport() {
      if (this.reportRequest || !this.session.connected) return;
      this.reportRequest = this.send('CONFIG_REPORT_REQUEST');
      if (!this.reportRequest) return;
      this.awaitVerification();
      if (this.confirmBy !== -Infinity) this.options.onVerification('pending');
    }

    verifyReply(type, p) {
      const report = type === 'CONFIG_REPORT';
      if (p.replyTo !== (report ? this.reportRequest : this.pending?.seq)) return;
      if (type === 'CONFIG_NACK') {
        if (p.rejectedVersion !== this.pending.version) return;
        this.startPending = false;
        this.rejected = this.pending;
        const retained = Boolean(this.confirmed && this.confirmed.version === p.appliedVersion);
        this.options.onVerification('rejected', p.reason, retained);
        if (retained) {
          this.resolve(this.confirmed, true);
        } else if (!this.confirmed && !p.appliedVersion) {
          this.resolve(null, true);
        } else {
          this.askForReport();
        }
        return;
      }
      const expected = this.pending || this.confirmed;
      if (report) this.reportRequest = null;
      if (expected && p.appliedVersion === expected.version && sameSettings(p.appliedConfig, expected.config)) {
        this.resolve(expected);
      } else if (!report) {
        this.askForReport();
      }
    }

    resolve(snapshot, rejected = false) {
      clearTimeout(this.confirmTimer);
      this.confirmBy = Infinity;
      this.pending = this.reportRequest = null;
      this.confirmed = snapshot;
      if (!rejected) this.options.onVerification('confirmed', snapshot.config);
      this.flush();
      if (this.startPending) this.tryStart();
    }

    ping() {
      if (!this.checkHealth() || !this.session.connected) return;
      const pingId = this.outgoing + 1;
      const now = performance.now();
      this.pings.set(pingId, now);
      for (const [id, at] of this.pings) if (now - at >= timing.loss) this.pings.delete(id);
      this.send('HOST_PING', { pingId, permitted: this.session.permitted, rtt: this.rttMs || 0 });
    }

    pong(p) {
      const now = performance.now();
      const sample = now - this.pings.get(p.pingId);
      if (!this.pings.delete(p.pingId) || sample >= timing.loss) return;
      this.session.heartbeat(now);
      this.rttMs = this.rttMs === null ? sample : this.rttMs * 0.7 + sample * 0.3;
      if (this.session.permitted && p.pingId > this.startSeq) {
        this.patientReport = { theta: p.theta, status: p.status, at: now };
        if (p.status !== 'running') this.stop(false);
      }
      this.audioReady = p.audioReady;
      this.emitStatus();

      const expected = this.pending || this.confirmed;
      if (!expected || p.pingId < expected.seq) return;
      if (p.appliedVersion !== expected.version || !expected.hash || p.configHash !== expected.hash) {
        this.askForReport();
      } else if (this.confirmBy !== Infinity) {
        this.resolve(expected);
      }
    }

    start(config) {
      if (!this.checkHealth() || !this.session.connected || this.session.permitted ||
          this.confirmBy === -Infinity || !this.update(config)) return;
      if (!this.pending && this.sent === this.rejected && this.sent?.version === this.desired.version) {
        // A fresh therapist action may retry the same values after an explicit NACK.
        this.desired = { ...this.desired, version: this.desired.version + 1 };
        this.options.onDesired?.(this.session.id, this.desired);
        this.flush();
      }
      this.startPending = true;
      this.tryStart();
    }

    tryStart() {
      if (this.confirmBy !== Infinity || this.pending || this.reportRequest || this.confirmed?.version !== this.desired.version) return;
      this.startPending = false;
      if (!this.session.start()) return;
      this.patientReport = null;
      const theta = this.options.getTheta();
      this.startSeq = this.send('START', { configVersion: this.confirmed.version, theta });
      if (this.startSeq) this.options.onStart();
    }
  }

  class ClientSyncManager extends Endpoint {
    constructor(options) {
      super(options, fromHost);
      this.session = new Session(options.sessionId);
      this.clientId = generateSessionId(32);
      this.audioReady = false;
      this.applied = null;
      this.applicationUncertain = false;
      this.oneWayMs = 0;
    }

    connect() {
      if (!this.session.open) return this.ended();
      if (this.session.connection !== 'WAITING') return;
      this.listen();
      this.connectStarted = performance.now();
      this.disconnected();
    }

    disconnected() {
      this.options.onConnectionStatus('connecting');
      this.attempt = generateSessionId(32);
      this.session.connecting(timing.signaling);
      this.armDeadline();
      this.discover();
      this.interval = setInterval(() => {
        if (!this.checkHealth() || this.session.connected) return;
        if (performance.now() - this.connectStarted >= timing.connectionNotice) {
          this.options.onConnectionStatus('timeout', this.lastError);
        }
        this.discover();
      }, timing.heartbeat);
    }

    discover() {
      if (this.bc) this.hello(this.bc);
      if (this.candidate?.open) this.hello(this.candidate);
      else if (!this.candidate && !this.peerTimer && global.Peer) {
        // Give a same-browser session first opportunity to claim the handshake.
        this.peerTimer = setTimeout(() => {
          this.peerTimer = null;
          if (!this.session.open || this.session.connected) return;
          this.openPeer();
        }, this.bc ? timing.retry : 0);
      }
    }

    openPeer() {
      if (this.peer?.open) return this.dial();
      if (this.peer && !this.peer.destroyed) {
        if (this.peer.disconnected) {
          try { this.peer.reconnect(); } catch {}
        }
        return;
      }
      try {
        this.peer = new global.Peer({ debug: 0, config: ICE_CONFIG });
      } catch {
        return;
      }
      const peer = this.peer;
      peer.on('open', () => {
        if (peer === this.peer && !this.session.connected) this.dial();
      });
      peer.on('error', err => {
        if (peer !== this.peer) return;
        this.lastError = err.type;
        if (!this.session.connected) {
          close(this.candidate);
          this.candidate = null;
        }
      });
      peer.on('disconnected', () => {
        if (peer === this.peer && !peer.destroyed) {
          try { peer.reconnect(); } catch {}
        }
      });
    }

    dial() {
      if (this.candidate || !this.session.open) return;
      try {
        const conn = this.peer.connect(PEER_PREFIX + this.session.id, { reliable: true });
        this.candidate = conn;
        this.watch(conn);
        conn.on('open', () => {
          if (conn !== this.candidate || this.session.connected) return close(conn);
          this.hello(conn);
        });
      } catch {
        this.candidate = null;
      }
    }

    hello(path) {
      this.bootstrap(path, 'CLIENT_HELLO', this.clientId, this.attempt);
    }

    presence() {
      return { audioReady: this.audioReady, visibility: document.visibilityState || 'visible' };
    }

    handshake(msg, path) {
      if (this.session.connected || msg.clientId !== this.clientId || msg.attempt !== this.attempt ||
          (path !== this.bc && path !== this.candidate)) return;
      if (msg.type === 'SESSION_LOCKED') {
        this.locked = true;
        return this.destroy({ notifyEnd: false });
      }
      if (msg.type !== 'HOST_WELCOME' || !token(msg.connectionNonce) ||
          !this.session.connectedAt(performance.now())) return;
      clearInterval(this.interval);
      clearTimeout(this.peerTimer);
      this.peerTimer = null;
      if (this.candidate !== path) close(this.candidate);
      this.candidate = null;
      this.bind(path, msg.connectionNonce);
      this.epochApplied = false;
      if (this.send('CONNECTION_ACK', this.presence())) this.options.onConnectionStatus('connected');
    }

    resetConnection() {
      clearInterval(this.interval);
      clearTimeout(this.peerTimer);
      this.peerTimer = null;
      this.oneWayMs = 0;
      if (this.epochApplied) this.connectStarted = performance.now();
      this.epochApplied = false;
    }

    ended() {
      this.applied = null;
      this.options.onConnectionStatus(this.locked ? 'locked' : 'ended');
      if (this.locked) this.options.onLocked();
      else this.options.onSessionEnded();
    }

    handle(type, p, seq) {
      switch (type) {
        case 'CONFIG_UPDATE':
          this.apply(p, seq);
          break;
        case 'CONFIG_REPORT_REQUEST':
          if (this.applied) this.report('CONFIG_REPORT', seq);
          break;
        case 'START':
          if (!this.session.permitted && this.epochApplied && p.configVersion === this.applied.version &&
              this.retainsApplied() && this.session.start()) this.options.onStart(p.theta, this.oneWayMs);
          break;
        case 'HOST_PING':
          this.session.heartbeat(performance.now());
          this.oneWayMs = p.rtt / 2;
          if (!p.permitted && this.session.permitted) this.stop(false);
          this.replyToPing(p.pingId);
          break;
      }
    }

    readSettings() {
      try {
        const config = this.options.getAppliedSettings();
        return validSettings(config) ? settingsOf(config) : null;
      } catch {
        return null;
      }
    }

    retainsApplied() {
      const config = this.readSettings();
      return !this.applicationUncertain && !!this.applied && !!config &&
        sameSettings(config, this.applied.config);
    }

    // The version denotes the last successful application; the values are live
    // software readback. No verified version is reported for an unknown outcome.
    observation() {
      if (!this.epochApplied || this.applicationUncertain || !this.applied) return null;
      const config = this.readSettings();
      return config ? { version: this.applied.version, config } : null;
    }

    apply({ configVersion, configuration }, seq) {
      const previous = this.applied;
      const nack = reason => this.send('CONFIG_NACK', { replyTo: seq, rejectedVersion: configVersion,
        appliedVersion: this.epochApplied && this.retainsApplied() ? previous.version : 0, reason });
      if (!validSettings(configuration)) return nack('INVALID_CONFIG');
      if (previous && configVersion < previous.version) return nack('STALE_VERSION');
      if (previous && configVersion === previous.version &&
          !sameSettings(previous.config, configuration)) return nack('VERSION_CONFLICT');

      // Reapply even the same version if the prior outcome or readback changed.
      if (!previous || configVersion !== previous.version || !this.retainsApplied()) {
        let config;
        try {
          const result = this.options.applySettings(settingsOf(configuration));
          config = this.readSettings();
          if (!validSettings(result) || !sameSettings(result, configuration) ||
              !config || !sameSettings(config, configuration)) {
            this.applicationUncertain = true;
            return nack('APPLY_FAILED');
          }
        } catch (error) {
          // A normal rejection is safe to continue only when the application
          // explicitly reports a successful restoration and readback agrees.
          this.applicationUncertain = !(
            error?.previousSettingsRestored === true && this.retainsApplied());
          return nack('APPLY_FAILED');
        }
        this.applied = { version: configVersion, config };
        this.applicationUncertain = false;
      }
      this.epochApplied = true;
      this.report('CONFIG_ACK', seq);
    }

    // Digest completion must not publish old readback after any state change,
    // failure, or connection replacement. STOP itself remains synchronous.
    observationIsCurrent(snapshot, applied, nonce) {
      if (nonce !== this.nonce || applied !== this.applied || !this.checkHealth()) return false;
      const current = this.observation();
      return snapshot ? !!current && current.version === snapshot.version &&
        sameSettings(current.config, snapshot.config) : current === null;
    }

    async report(type, replyTo) {
      const snapshot = this.observation();
      if (!snapshot || (type === 'CONFIG_ACK' && !sameSettings(snapshot.config, this.applied.config))) return;
      const applied = this.applied;
      const nonce = this.nonce;
      try {
        await hashSettings(snapshot.config);
      } catch {
        if (nonce === this.nonce && applied === this.applied) this.suspend();
        return;
      }
      if (this.observationIsCurrent(snapshot, applied, nonce)) {
        this.send(type, { replyTo, appliedVersion: snapshot.version, appliedConfig: snapshot.config });
      }
    }

    async replyToPing(pingId) {
      const snapshot = this.observation();
      const applied = this.applied;
      const nonce = this.nonce;
      let configHash;
      try {
        configHash = snapshot ? await hashSettings(snapshot.config) : null;
      } catch {
        return;
      }
      if (!this.observationIsCurrent(snapshot, applied, nonce)) return;
      this.send('CLIENT_PONG', { pingId, appliedVersion: snapshot?.version || 0, configHash,
        ...this.presence(), ...this.options.getLocalProgress() });
    }
  }

  global.AVSync = { generateSessionId, HostSyncManager, ClientSyncManager };
})(window);
