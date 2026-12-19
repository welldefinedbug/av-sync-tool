import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash, webcrypto } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { setImmediate } from 'node:timers/promises';

const scripts = ['session.js', 'sync.js'].map(name => readFileSync(new URL('../' + name, import.meta.url), 'utf8'));
const config = { speed: 1.2, shape: 'orb', color: '#22c55e', soundMode: 'sweep',
  hz: 528, pitch: 'mid', autoStopPasses: 0 };
const hash = data => createHash('sha256').update(data).digest();

// Each endpoint has its own document, monotonic clock and retirement set.
// Queue deliveries so tests can delay, alter or drop a particular message.
function pair() {
  let now = 0;
  const timers = new Set();
  const channels = new Set();
  const messages = [];
  const wire = {
    filter: () => true,
    digest: hash,
    advance: ms => { now += ms; },
    async drain() {
      for (let i = 0; i < 12; i++) {
        await setImmediate();
        const ready = [...timers].filter(t => t.at <= now);
        if (!ready.length) return;
        for (const t of ready) {
          if (!timers.delete(t)) continue;
          if (t.repeat) schedule(t.fn, t.repeat, t.repeat, t);
          t.fn();
        }
      }
      assert.fail('timer loop');
    },
    last: type => messages.findLast(m => m.type === type),
    count: type => messages.filter(m => m.type === type).length,
    timers
  };
  function schedule(fn, delay, repeat, t = {}) {
    timers.add(Object.assign(t, {fn, at: now + delay, repeat}));
    return t;
  }
  class Channel {
    constructor(name) { this.name = name; channels.add(this); }
    postMessage(message) {
      const data = structuredClone(message);
      messages.push(structuredClone(data));
      if (!wire.filter(data)) return;
      for (const target of channels) {
        if (target !== this && target.name === this.name) schedule(() => target.onmessage({data}), 0);
      }
    }
    close() { channels.delete(this); }
  }
  function endpoint(host, sessionId) {
    const events = { addEventListener() {}, removeEventListener() {} };
    const env = {
      ...events, document: events, TextEncoder, BroadcastChannel: Channel,
      performance: {now: () => now}, crypto: {
        getRandomValues: bytes => webcrypto.getRandomValues(bytes),
        subtle: {digest: (_, bytes) => host ? hash(bytes) : wire.digest(bytes)}
      },
      setInterval: (fn, delay) => schedule(fn, delay, delay),
      setTimeout: (fn, delay) => schedule(fn, delay),
      clearInterval: t => timers.delete(t), clearTimeout: t => timers.delete(t)
    };
    env.window = env;
    for (const script of scripts) runInNewContext(script, env);
    const ui = { starts: 0, running: false };
    const manager = new (host ? env.AVSync.HostSyncManager : env.AVSync.ClientSyncManager)({
      sessionId,
      onStart() { ui.starts++; ui.running = true; },
      onStop() { ui.running = false; },
      onSessionEnded() { ui.ended = true; },
      onLocked() { ui.locked = true; },
      onPatientStatusChange() {}, onNetworkStatusChange() {}, onConnectionStatus() {},
      onVerification(status, detail) { ui.status = status; ui.detail = detail; },
      getTheta: () => 0.5,
      getLocalProgress: () => ({theta: 2, status: ui.running ? 'running' : 'idle'}),
      getAppliedSettings() { return structuredClone(ui.config); },
      applySettings(c) {
        if (ui.fail) {
          const error = Error('application failed');
          error.previousSettingsRestored = true;
          throw error;
        }
        ui.config = structuredClone(c);
        return ui.config;
      }
    });
    manager.ui = ui;
    if (host) manager.startNewSession(config);
    else manager.connect();
    return manager;
  }
  wire.host = endpoint(true);
  wire.join = () => endpoint(false, wire.host.session.id);
  wire.client = wire.join();
  wire.start = async () => {
    await wire.drain();
    wire.host.start(config);
    await wire.drain();
    assert.ok(wire.host.ui.running && wire.client.ui.running);
  };
  return wire;
}

test('AT-01/02/06 handshake locks one participant, replacement ends the old session', async () => {
  const w = pair();
  const {host, client} = w;
  await w.start();
  assert.equal(host.confirmed.version, 1);
  assert.equal(w.last('START').payload.configVersion, 1);
  const other = w.join();
  await w.drain();
  assert.ok(other.ui.locked && client.ui.running);
  const old = host.session;
  host.startNewSession(config);
  await w.drain();
  assert.ok(!old.open && !client.session.open && !client.ui.running);
  client.connect();
  assert.equal(client.session.open, false);
  host.destroy();
  host.destroy();
  assert.equal(w.timers.size, 0);
});

test('AT-03/04/05/07/08/17/25 connection loss, new epoch, old and duplicate traffic', async () => {
  const w = pair();
  const {host, client} = w;
  await w.start();
  const first = w.last('START');
  client.receive(first, client.path);
  const forged = {...first, seq: 999, type: 'STOP', payload: {}};
  client.receive(forged, {});
  client.receive({...forged, sessionId: 'other'}, client.path);
  client.receive({...forged, clientId: 'a'.repeat(32)}, client.path);
  client.receive({...forged, type: 'CLIENT_PONG'}, client.path);
  client.receive({...forged, type: 'HOST_PING', payload: {permitted: 'yes'}}, client.path);
  assert.ok(client.ui.running);
  w.advance(5001);
  client.checkHealth();
  host.checkHealth();
  assert.ok(!client.ui.running && !host.ui.running);
  assert.ok(!client.session.permitted && !host.session.permitted);
  await w.drain();
  assert.ok(host.session.connected && client.session.connected);
  assert.notEqual(first.connectionNonce, client.nonce);
  client.receive({...first, seq: 1000}, client.path);
  assert.equal(client.ui.starts, 1);
  await w.start();
  client.stop();
  client.receive(w.last('START'), client.path);
  await w.drain();
  assert.equal(client.ui.starts, 2);
  assert.ok(!client.ui.running && !host.ui.running);
});

test('AT-09/10/22 live application, contract and component rejection retain execution', async () => {
  const w = pair();
  const {host, client} = w;
  await w.start();
  assert.equal(host.update({...config, speed: 4}), false);
  w.advance(100);
  host.update({...config, hz: 432});
  await w.drain();
  assert.equal(client.ui.config.hz, 432);
  assert.equal(host.confirmed.config.hz, 432);
  assert.equal(client.ui.starts, 1);
  w.filter = m => {
    if (m.type === 'CONFIG_UPDATE') m.payload.configuration.hz = '440';
    return true;
  };
  w.advance(100);
  host.update({...config, hz: 440});
  await w.drain();
  assert.equal(host.ui.detail, 'INVALID_CONFIG');
  w.filter = () => true;
  client.ui.fail = true;
  w.advance(100);
  host.update(config);
  await w.drain();
  assert.equal(host.ui.detail, 'APPLY_FAILED');
  assert.equal(w.count('CONFIG_ACK'), 2);
  assert.equal(client.ui.config.hz, 432);
  w.advance(3100);
  await w.drain();
  assert.ok(client.ui.running && host.ui.running);
  assert.equal(host.confirmed.version, 2);
  for (const [configVersion, reason] of [[1, 'STALE_VERSION'], [2, 'VERSION_CONFLICT']]) {
    host.send('CONFIG_UPDATE', {configVersion, configuration: config});
    await w.drain();
    assert.equal(w.last('CONFIG_NACK').payload.reason, reason);
  }
});

test('AT-11/12 PONG recovers a lost ACK and a mismatch requests a full report', async () => {
  const w = pair();
  w.filter = m => m.type !== 'CONFIG_ACK';
  await w.drain();
  assert.equal(w.host.confirmed, null);
  w.host.start(config);
  assert.equal(w.count('START'), 0);
  w.advance(1200);
  await w.drain();
  assert.equal(w.host.confirmed.version, 1);
  assert.equal(w.count('START'), 1);
  w.filter = m => {
    if (m.type === 'CLIENT_PONG') m.payload.configHash = 'a'.repeat(64);
    return true;
  };
  w.advance(1200);
  await w.drain();
  assert.equal(w.count('CONFIG_REPORT_REQUEST'), 1);
  assert.equal(w.count('CONFIG_REPORT'), 1);
  assert.equal(w.host.ui.status, 'confirmed');
});

test('AT-13/14 continuous edits and mismatched echoes cannot defer verification', async () => {
  const w = pair();
  await w.start();
  w.filter = m => {
    if (m.type === 'CONFIG_ACK') m.payload.appliedConfig.speed = 2.8;
    if (m.type === 'CLIENT_PONG') m.payload.configHash = '0'.repeat(64);
    return m.type !== 'CONFIG_REPORT';
  };
  for (let i = 1; i <= 31; i++) {
    w.advance(100);
    w.host.update({...config, hz: 400 + i});
    await w.drain();
    if (i < 31) assert.ok(w.host.session.permitted);
  }
  assert.equal(w.count('CONFIG_UPDATE'), 2);
  assert.equal(w.host.ui.status, 'timeout');
  assert.ok(!w.client.ui.running && !w.host.ui.running);
  assert.equal(w.host.confirmed.version, 1);
});

test('AT-15/16 local STOP takes effect offline, permission requires a new START', async () => {
  const w = pair();
  await w.start();
  w.filter = m => m.type !== 'STOP';
  w.client.stop();
  assert.ok(!w.client.ui.running && !w.client.session.permitted);
  w.advance(1200);
  await w.drain();
  assert.ok(!w.client.ui.running);
  w.filter = () => true;
  w.host.stop();
  await w.drain();
  await w.start();
  assert.equal(w.client.ui.starts, 2);
});

test('AT-20 delayed timers cannot accept late traffic or extend suspended sessions', async () => {
  const w = pair();
  await w.start();
  w.advance(66000);
  w.client.receive(w.last('START'), w.client.path);
  w.host.checkHealth();
  assert.ok(!w.client.session.open && !w.host.session.open);
  assert.equal(w.timers.size, 0);
});

test('AT-23 completing an older digest last cannot publish a stale ACK or hash', async () => {
  const w = pair();
  let release;
  w.digest = bytes => new Promise(resolve => { release = () => resolve(hash(bytes)); });
  await w.drain();
  w.digest = hash;
  w.host.send('CONFIG_UPDATE', {configVersion: 2, configuration: {...config, pitch: 'high'}});
  await w.drain();
  release();
  await w.drain();
  assert.equal(w.count('CONFIG_ACK'), 1);
  assert.equal(w.last('CONFIG_ACK').payload.appliedVersion, 2);
  w.host.ping();
  await w.drain();
  const pong = w.last('CLIENT_PONG').payload;
  assert.equal(pong.appliedVersion, 2);
  assert.equal(pong.configHash, hash(JSON.stringify({...config, pitch: 'high'})).toString('hex'));
});

test('current configuration readback is hashed and reported, not the last accepted snapshot', async () => {
  const w = pair();
  await w.start();
  w.client.ui.config.hz = 440;
  w.advance(1200);
  await w.drain();
  assert.equal(w.last('CLIENT_PONG').payload.configHash,
    hash(JSON.stringify({...config, hz: 440})).toString('hex'));
  assert.equal(w.last('CONFIG_REPORT').payload.appliedConfig.hz, 440);
  assert.equal(w.host.confirmed.config.hz, 528);
  assert.ok(w.host.session.permitted && w.client.session.permitted);
  for (let i = 0; i < 3; i++) {
    w.advance(1200);
    await w.drain();
  }
  assert.equal(w.host.ui.status, 'timeout');
  assert.ok(!w.host.session.permitted && !w.client.session.permitted);
});

test('uncertain application outcome cannot confirm the cached version even if readback later matches', async () => {
  const w = pair();
  await w.start();
  w.client.options.applySettings = c => {
    // The component may have changed before throwing; retention is not established.
    w.client.ui.config = {...c};
    throw Error('application failed without established restoration');
  };
  w.advance(100);
  w.host.update({...config, hz: 440});
  await w.drain();
  assert.equal(w.last('CONFIG_NACK').payload.appliedVersion, 0);
  assert.ok(w.host.session.permitted && w.client.session.permitted);
  // Matching properties alone cannot clear an explicitly uncertain outcome.
  w.client.ui.config = {...config};
  w.advance(1200);
  await w.drain();
  assert.equal(w.last('CLIENT_PONG').payload.appliedVersion, 0);
  assert.equal(w.last('CLIENT_PONG').payload.configHash, null);
  assert.equal(w.count('CONFIG_REPORT'), 0);
  w.advance(1900);
  await w.drain();
  assert.equal(w.host.ui.status, 'timeout');
  assert.ok(!w.client.session.permitted && !w.host.session.permitted);
});

test('retention claim is checked against live settings before sending NACK', async () => {
  const w = pair();
  await w.start();
  w.client.options.applySettings = c => {
    w.client.ui.config = {...c};
    const error = Error('application failed');
    error.previousSettingsRestored = true;
    throw error;
  };
  w.advance(100);
  w.host.update({...config, hz: 440});
  await w.drain();
  assert.equal(w.last('CONFIG_NACK').payload.appliedVersion, 0);
  w.advance(1200);
  await w.drain();
  assert.equal(w.last('CLIENT_PONG').payload.appliedVersion, 0);
  assert.equal(w.count('CONFIG_REPORT'), 0);
});

test('readback changing while PONG digest is pending cannot publish an obsolete hash', async () => {
  const w = pair();
  await w.start();
  let release;
  w.digest = bytes => new Promise(resolve => { release = () => resolve(hash(bytes)); });
  w.host.ping();
  await w.drain();
  w.client.ui.config.hz = 440;
  release();
  await w.drain();
  assert.equal(w.count('CLIENT_PONG'), 0);
  w.digest = hash;
  w.host.ping();
  await w.drain();
  assert.equal(w.last('CLIENT_PONG').payload.configHash,
    hash(JSON.stringify({...config, hz: 440})).toString('hex'));
});

test('unreadable readback signals no verified version and blocks START', async () => {
  const w = pair();
  await w.drain();
  w.client.options.getAppliedSettings = () => { throw Error('readback unavailable'); };
  w.host.start(config);
  await w.drain();
  assert.equal(w.client.ui.starts, 0);
  w.advance(1200);
  await w.drain();
  assert.equal(w.last('CLIENT_PONG').payload.appliedVersion, 0);
  assert.equal(w.last('CLIENT_PONG').payload.configHash, null);
  assert.equal(w.count('CONFIG_REPORT'), 0);
});

test('identical version is reapplied after uncertain outcome and fresh epoch', async () => {
  const w = pair();
  await w.start();
  w.client.options.applySettings = () => { throw Error('uncertain application'); };
  w.client.ui.config.hz = 440;
  w.host.send('CONFIG_UPDATE', {configVersion: 1, configuration: config});
  await w.drain();
  assert.equal(w.last('CONFIG_NACK').payload.appliedVersion, 0);
  let applications = 0;
  w.client.options.applySettings = c => {
    applications++;
    return w.client.ui.config = {...c};
  };
  // Expire both endpoints and establish a new epoch with the desired config.
  w.advance(5001);
  w.client.checkHealth();
  w.host.checkHealth();
  await w.drain();
  assert.equal(applications, 1);
  assert.equal(w.host.confirmed.config.hz, 528);
  assert.ok(!w.client.session.permitted && !w.host.session.permitted);
});
