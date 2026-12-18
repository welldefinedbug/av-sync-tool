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

  function generateClientInstanceId() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return global.crypto.randomUUID();
    }
    return 'client-' + generateSessionId(12) + '-' + Date.now().toString(36);
  }

  class HostSyncManager {
    constructor({ getStateSnapshot, onPatientStatusChange, onNetworkStatusChange }) {
      this.getStateSnapshot = getStateSnapshot;
      this.onPatientStatusChange = onPatientStatusChange;
      this.onNetworkStatusChange = onNetworkStatusChange;

      this.sessionId = null;
      this.peer = null;
      this.bc = null;
      this.activeConn = null;

      this.lockedClientId = null;
      this.sameBrowserClient = false;
      this.clientInfo = {
        connected: false,
        audioReady: false,
        visibility: 'visible',
        transport: null,
        sameBrowser: false
      };
      this.lastSeenAt = 0;
      this.stateSeq = 0;
      this.heartbeatTimer = null;
      this.peerOpenTimer = null;
      this.rttMs = null;
      this.patientReport = null;
      this.destroyed = false;
    }

    startNewSession() {
      this.destroy({ notifyEnd: true });
      this.destroyed = false;

      this.sessionId = generateSessionId(16);
      this.lockedClientId = null;
      this.sameBrowserClient = false;
      this.activeConn = null;
      this.stateSeq = 0;
      this.lastSeenAt = 0;
      this.rttMs = null;
      this.clientInfo = {
        connected: false,
        audioReady: false,
        visibility: 'visible',
        transport: null,
        sameBrowser: false
      };

      this._emitPatientStatus();
      this._initBroadcastChannel();
      this._initPeer();
      this._startHeartbeat();

      return this.sessionId;
    }

    getInviteUrl() {
      const base = global.location.href.split('#')[0];
      return `${base}#oturum=${this.sessionId}`;
    }

    _initBroadcastChannel() {
      if (typeof global.BroadcastChannel !== 'function') return;
      this.bc = new global.BroadcastChannel('avsync_' + this.sessionId);
      this.bc.onmessage = (event) => {
        if (this.destroyed || !event.data) return;
        this._handleIncomingMessage(event.data, 'broadcast', null);
      };
    }

    getPatientReport() {
      return this.patientReport;
    }

    _emitNetwork(status, detail) {
      if (this.onNetworkStatusChange) {
        this.onNetworkStatusChange(status, detail);
      }
    }

    // Sinyal sunucusuna bağlantıyı aynı oturum kimliğiyle yeniden dener.
    retryNetwork() {
      if (this.destroyed || !this.sessionId) return;
      if (this.peerOpenTimer) {
        clearTimeout(this.peerOpenTimer);
        this.peerOpenTimer = null;
      }
      if (this.peer) {
        try {
          this.peer.destroy();
        } catch (e) {}
        this.peer = null;
      }
      this._initPeer();
    }

    _initPeer() {
      if (typeof global.Peer !== 'function') {
        this._emitNetwork('local-only');
        return;
      }

      const peerId = PEER_PREFIX + this.sessionId;
      this._emitNetwork('connecting');
      try {
        this.peer = new global.Peer(peerId, {
          debug: 0,
          config: ICE_CONFIG
        });
      } catch (err) {
        this._emitNetwork('local-only');
        return;
      }

      this.peerOpenTimer = setTimeout(() => {
        this.peerOpenTimer = null;
        if (!this.destroyed && this.peer && !this.peer.open) {
          this._emitNetwork('timeout');
        }
      }, 12000);

      this.peer.on('open', () => {
        if (this.destroyed) return;
        if (this.peerOpenTimer) {
          clearTimeout(this.peerOpenTimer);
          this.peerOpenTimer = null;
        }
        this._emitNetwork('ready');
      });

      this.peer.on('connection', (conn) => {
        if (this.destroyed) {
          try {
            conn.close();
          } catch (e) {}
          return;
        }

        conn.on('data', (data) => {
          if (this.destroyed || !data) return;
          this._handleIncomingMessage(data, 'webrtc', conn);
        });

        conn.on('close', () => {
          if (this.activeConn === conn) {
            this.activeConn = null;
            // Allow brief grace if BroadcastChannel is also active on same PC
            setTimeout(() => {
              if (!this.destroyed && !this.activeConn && Date.now() - this.lastSeenAt > 3500) {
                this._releaseClientLock();
              }
            }, 3600);
          }
        });

        conn.on('error', () => {
          if (this.activeConn === conn) {
            this.activeConn = null;
          }
        });
      });

      this.peer.on('disconnected', () => {
        if (!this.destroyed && this.peer && !this.peer.destroyed) {
          this._emitNetwork('disconnected');
          try {
            this.peer.reconnect();
          } catch (e) {}
        }
      });

      this.peer.on('error', (err) => {
        if (this.destroyed) return;
        this._emitNetwork('error', err && err.type ? err.type : 'unknown');
      });
    }

    _handleIncomingMessage(msg, transport, conn) {
      if (!msg || typeof msg !== 'object') return;
      const clientId = msg.clientInstanceId;

      if (msg.type === 'CLIENT_HELLO') {
        if (!clientId) return;

        // Enforce 1-patient auto-lock
        if (this.lockedClientId !== null && this.lockedClientId !== clientId) {
          const lockedPayload = {
            type: 'SESSION_LOCKED',
            targetClientId: clientId
          };
          this._replyTo(lockedPayload, transport, conn);
          if (conn && conn !== this.activeConn) {
            setTimeout(() => {
              try {
                if (conn.open) conn.close();
              } catch (e) {}
            }, 180);
          }
          return;
        }

        // Accept & lock this client
        this.lockedClientId = clientId;
        this.lastSeenAt = Date.now();
        if (transport === 'broadcast') {
          this.sameBrowserClient = true;
        }
        if (conn) {
          this.activeConn = conn;
        }
        this.clientInfo = {
          connected: true,
          audioReady: Boolean(msg.audioReady),
          visibility: msg.visibility || 'visible',
          transport: this.activeConn ? 'webrtc' : transport,
          sameBrowser: this.sameBrowserClient
        };
        this._emitPatientStatus();

        this.stateSeq += 1;
        const welcomePayload = {
          type: 'HOST_WELCOME',
          targetClientId: clientId,
          seq: this.stateSeq,
          state: this.getStateSnapshot()
        };
        this._replyTo(welcomePayload, transport, conn);
        return;
      }

      // Ignore non-locked client messages
      if (!clientId || clientId !== this.lockedClientId) return;

      if (msg.type === 'CLIENT_STATUS' || msg.type === 'CLIENT_PONG') {
        this.lastSeenAt = Date.now();
        if (msg.type === 'CLIENT_PONG' && typeof msg.theta === 'number') {
          this.patientReport = { theta: msg.theta, status: msg.playStatus || 'idle', at: Date.now() };
        }
        if (msg.type === 'CLIENT_PONG' && typeof msg.hostSentAt === 'number') {
          const sample = Date.now() - msg.hostSentAt;
          if (sample >= 0 && sample < 10000) {
            this.rttMs = this.rttMs === null ? sample : this.rttMs * 0.7 + sample * 0.3;
          }
        }
        if (transport === 'broadcast') {
          this.sameBrowserClient = true;
        }
        if (conn) this.activeConn = conn;
        this.clientInfo = {
          connected: true,
          audioReady: Boolean(msg.audioReady),
          visibility: msg.visibility || 'visible',
          transport: this.activeConn ? 'webrtc' : transport,
          sameBrowser: this.sameBrowserClient
        };
        this._emitPatientStatus();
      } else if (msg.type === 'CLIENT_BYE') {
        this._releaseClientLock();
      }
    }

    _replyTo(payload, transport, conn) {
      if (transport === 'webrtc' && conn && conn.open) {
        try {
          conn.send(payload);
        } catch (e) {}
      } else if (this.bc) {
        try {
          this.bc.postMessage(payload);
        } catch (e) {}
      }
    }

    _sendToLockedClient(payload) {
      if (this.activeConn && this.activeConn.open) {
        try {
          this.activeConn.send(payload);
        } catch (e) {}
      }
      if (this.bc) {
        try {
          this.bc.postMessage(payload);
        } catch (e) {}
      }
    }

    broadcastState(stateSnapshot) {
      this.stateSeq += 1;
      if (!this.lockedClientId) return;
      this._sendToLockedClient({
        type: 'STATE_SYNC',
        targetClientId: this.lockedClientId,
        seq: this.stateSeq,
        state: stateSnapshot
      });
    }

    _startHeartbeat() {
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
      }
      this.heartbeatTimer = setInterval(() => {
        if (this.destroyed || !this.lockedClientId) return;

        if (Date.now() - this.lastSeenAt > 10500) {
          this._releaseClientLock();
          return;
        }

        this._sendToLockedClient({
          type: 'HOST_PING',
          targetClientId: this.lockedClientId,
          seq: this.stateSeq,
          hostSentAt: Date.now(),
          rtt: this.rttMs,
          state: this.getStateSnapshot()
        });
      }, 1200);
    }

    _releaseClientLock() {
      this.lockedClientId = null;
      this.patientReport = null;
      this.sameBrowserClient = false;
      if (this.activeConn) {
        try {
          this.activeConn.close();
        } catch (e) {}
        this.activeConn = null;
      }
      this.clientInfo = {
        connected: false,
        audioReady: false,
        visibility: 'visible',
        transport: null,
        sameBrowser: false
      };
      this._emitPatientStatus();
    }

    _emitPatientStatus() {
      if (this.onPatientStatusChange) {
        this.onPatientStatusChange({
          ...this.clientInfo,
          rttMs: this.rttMs === null ? null : Math.round(this.rttMs)
        });
      }
    }

    destroy({ notifyEnd = false } = {}) {
      this.destroyed = true;
      if (notifyEnd && this.sessionId) {
        this._sendToLockedClient({
          type: 'SESSION_ENDED',
          targetClientId: this.lockedClientId
        });
      }

      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
      if (this.peerOpenTimer) {
        clearTimeout(this.peerOpenTimer);
        this.peerOpenTimer = null;
      }

      if (this.activeConn) {
        try {
          this.activeConn.close();
        } catch (e) {}
        this.activeConn = null;
      }

      if (this.bc) {
        try {
          this.bc.close();
        } catch (e) {}
        this.bc = null;
      }

      if (this.peer) {
        try {
          this.peer.destroy();
        } catch (e) {}
        this.peer = null;
      }
    }
  }

  class ClientSyncManager {
    constructor({ sessionId, onStateUpdate, onConnectionStatus, onLocked, onSessionEnded, getLocalProgress }) {
      this.getLocalProgress = getLocalProgress;
      this.sessionId = sessionId;
      this.clientInstanceId = generateClientInstanceId();
      this.onStateUpdate = onStateUpdate;
      this.onConnectionStatus = onConnectionStatus;
      this.onLocked = onLocked;
      this.onSessionEnded = onSessionEnded;

      this.peer = null;
      this.conn = null;
      this.bc = null;
      this.audioReady = false;
      this.lastAppliedSeq = 0;
      this.isLockedOut = false;
      this.isConnected = false;
      this.helloTimer = null;
      this.peerRetryTimer = null;
      this.destroyed = false;
      this.oneWayMs = 0;
      this.lastHostMsgAt = 0;
      this.connectStartedAt = 0;
      this.timeoutReported = false;
      this.boundUnload = () => this._sendBye();
    }

    connect() {
      this.destroyed = false;
      this.connectStartedAt = Date.now();
      this.timeoutReported = false;
      this._emitConnectionStatus('connecting');

      this._initBroadcastChannel();
      this._initPeer();

      // Send immediate HELLO over BroadcastChannel and retry while connecting
      this._sendHello();
      this.helloTimer = setInterval(() => {
        if (this.destroyed || this.isLockedOut) return;
        if (!this.isConnected) {
          this._sendHello();
          if (!this.timeoutReported && Date.now() - this.connectStartedAt > 15000) {
            this.timeoutReported = true;
            this._emitConnectionStatus('timeout', this.lastError || null);
          }
        } else if (this.lastHostMsgAt && Date.now() - this.lastHostMsgAt > 8000) {
          // Yönetici sinyali kesildi: yeniden bağlanıyor durumuna geç
          this.isConnected = false;
          this.connectStartedAt = Date.now();
          this.timeoutReported = false;
          this._emitConnectionStatus('connecting');
          this._schedulePeerRetry();
        }
      }, 1100);

      global.addEventListener('beforeunload', this.boundUnload);
      global.addEventListener('pagehide', this.boundUnload);
    }

    _initBroadcastChannel() {
      if (typeof global.BroadcastChannel !== 'function') return;
      this.bc = new global.BroadcastChannel('avsync_' + this.sessionId);
      this.bc.onmessage = (event) => {
        if (this.destroyed || !event.data) return;
        this._handleHostMessage(event.data);
      };
    }

    _initPeer() {
      if (typeof global.Peer !== 'function') return;

      try {
        this.peer = new global.Peer({
          debug: 0,
          config: ICE_CONFIG
        });
      } catch (err) {
        return;
      }

      this.peer.on('open', () => {
        if (this.destroyed || this.isLockedOut) return;
        this._openPeerDataConnection();
      });

      this.peer.on('disconnected', () => {
        if (this.destroyed || !this.peer || this.peer.destroyed) return;
        try {
          this.peer.reconnect();
        } catch (e) {}
      });

      this.peer.on('error', (err) => {
        this.lastError = err && err.type ? err.type : 'unknown';
        if (this.destroyed || this.isLockedOut || this.isConnected) return;
        this._schedulePeerRetry();
      });
    }

    _openPeerDataConnection() {
      if (this.destroyed || this.isLockedOut || !this.peer || this.peer.destroyed) return;
      if (this.conn && this.conn.open) return;

      try {
        const conn = this.peer.connect(PEER_PREFIX + this.sessionId, {
          reliable: true
        });
        this.conn = conn;

        conn.on('open', () => {
          if (this.destroyed || this.isLockedOut) {
            try {
              conn.close();
            } catch (e) {}
            return;
          }
          this._sendHello(conn);
        });

        conn.on('data', (data) => {
          if (this.destroyed || !data) return;
          this._handleHostMessage(data);
        });

        conn.on('close', () => {
          if (this.conn === conn) {
            this.conn = null;
            if (!this.isLockedOut && !this.destroyed) {
              // Keep connected if BroadcastChannel is responding, otherwise mark reconnecting
              if (!this.bc) {
                this.isConnected = false;
                this._emitConnectionStatus('connecting');
              }
              this._schedulePeerRetry();
            }
          }
        });

        conn.on('error', () => {
          if (this.conn === conn) {
            this.conn = null;
          }
          this._schedulePeerRetry();
        });
      } catch (err) {
        this._schedulePeerRetry();
      }
    }

    _schedulePeerRetry() {
      if (this.destroyed || this.isLockedOut || this.peerRetryTimer) return;
      this.peerRetryTimer = setTimeout(() => {
        this.peerRetryTimer = null;
        if (this.destroyed || this.isLockedOut || (this.conn && this.conn.open)) return;
        if (!this.peer || this.peer.destroyed) {
          this.peer = null;
          this._initPeer();
        } else if (this.peer.disconnected) {
          try {
            this.peer.reconnect();
          } catch (e) {}
          this._schedulePeerRetry();
        } else if (this.peer.open) {
          this._openPeerDataConnection();
        }
      }, 2600);
    }

    _sendHello(specificConn = null) {
      if (this.destroyed || this.isLockedOut) return;
      const payload = {
        type: 'CLIENT_HELLO',
        clientInstanceId: this.clientInstanceId,
        audioReady: this.audioReady,
        visibility: document.visibilityState || 'visible'
      };
      if (specificConn && specificConn.open) {
        try {
          specificConn.send(payload);
        } catch (e) {}
      } else {
        this._sendToHost(payload);
      }
    }

    _sendToHost(payload) {
      if (this.conn && this.conn.open) {
        try {
          this.conn.send(payload);
        } catch (e) {}
      }
      if (this.bc) {
        try {
          this.bc.postMessage(payload);
        } catch (e) {}
      }
    }

    _handleHostMessage(msg) {
      if (!msg || typeof msg !== 'object') return;
      if (msg.targetClientId && msg.targetClientId !== this.clientInstanceId) {
        return;
      }

      if (msg.type === 'SESSION_LOCKED') {
        this.isLockedOut = true;
        this.isConnected = false;
        this._emitConnectionStatus('locked');
        if (this.onLocked) this.onLocked();
        return;
      }

      if (this.isLockedOut) return;
      this.lastHostMsgAt = Date.now();
      if (typeof msg.rtt === 'number' && msg.rtt >= 0 && msg.rtt < 10000) {
        this.oneWayMs = msg.rtt / 2;
      }

      if (msg.type === 'SESSION_ENDED') {
        this.isConnected = false;
        this._emitConnectionStatus('ended');
        if (this.onSessionEnded) this.onSessionEnded();
        return;
      }

      if (msg.type === 'HOST_WELCOME' || msg.type === 'STATE_SYNC') {
        if (!this.isConnected) {
          this.isConnected = true;
          this._emitConnectionStatus('connected');
        }
        if (typeof msg.seq === 'number' && msg.seq > this.lastAppliedSeq) {
          this.lastAppliedSeq = msg.seq;
          if (msg.state && this.onStateUpdate) {
            this.onStateUpdate(msg.state, { oneWayMs: this.oneWayMs });
          }
        }
        return;
      }

      if (msg.type === 'HOST_PING') {
        if (!this.isConnected) {
          this.isConnected = true;
          this._emitConnectionStatus('connected');
        }
        if (typeof msg.seq === 'number' && msg.seq > this.lastAppliedSeq) {
          this.lastAppliedSeq = msg.seq;
          if (msg.state && this.onStateUpdate) {
            this.onStateUpdate(msg.state, { oneWayMs: this.oneWayMs });
          }
        }
        this._sendToHost({
          type: 'CLIENT_PONG',
          hostSentAt: msg.hostSentAt,
          ...(this.getLocalProgress ? this._progressFields() : {}),
          clientInstanceId: this.clientInstanceId,
          audioReady: this.audioReady,
          visibility: document.visibilityState || 'visible'
        });
      }
    }

    _progressFields() {
      try {
        const p = this.getLocalProgress();
        return p ? { theta: p.theta, playStatus: p.status } : {};
      } catch (e) {
        return {};
      }
    }

    updateClientStatus({ audioReady }) {
      if (typeof audioReady === 'boolean') {
        this.audioReady = audioReady;
      }
      if (this.isLockedOut || this.destroyed) return;
      this._sendToHost({
        type: 'CLIENT_STATUS',
        clientInstanceId: this.clientInstanceId,
        audioReady: this.audioReady,
        visibility: document.visibilityState || 'visible'
      });
    }

    _sendBye() {
      if (this.isLockedOut || !this.isConnected) return;
      this._sendToHost({
        type: 'CLIENT_BYE',
        clientInstanceId: this.clientInstanceId
      });
    }

    _emitConnectionStatus(status, detail) {
      if (this.onConnectionStatus) {
        this.onConnectionStatus(status, detail);
      }
    }

    destroy() {
      this.destroyed = true;
      this._sendBye();

      global.removeEventListener('beforeunload', this.boundUnload);
      global.removeEventListener('pagehide', this.boundUnload);

      if (this.helloTimer) {
        clearInterval(this.helloTimer);
        this.helloTimer = null;
      }
      if (this.peerRetryTimer) {
        clearTimeout(this.peerRetryTimer);
        this.peerRetryTimer = null;
      }
      if (this.conn) {
        try {
          this.conn.close();
        } catch (e) {}
        this.conn = null;
      }
      if (this.bc) {
        try {
          this.bc.close();
        } catch (e) {}
        this.bc = null;
      }
      if (this.peer) {
        try {
          this.peer.destroy();
        } catch (e) {}
        this.peer = null;
      }
    }
  }

  global.AVSync = {
    generateSessionId,
    HostSyncManager,
    ClientSyncManager
  };
})(window);
