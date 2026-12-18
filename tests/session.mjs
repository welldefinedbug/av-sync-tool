import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

globalThis.window = globalThis;
await import('../session.js');
const { Session, timing, validSettings, hashSettings, settingsOf } = AVSession;

const settings = { speed: 1.2, shape: 'orb', color: '#22c55e', soundMode: 'sweep',
  hz: 528, pitch: 'mid', autoStopPasses: 0 };

test('STOP preserves the connection, suspension and termination revoke permission', () => {
  const session = new Session('lifecycle');
  assert.equal(session.start(), false);
  session.connecting();
  assert.equal(session.start(), false);
  session.connectedAt(performance.now());
  assert.ok(session.start());
  session.stop();
  assert.equal(session.permitted, false);
  assert.ok(session.start());
  session.suspend();
  assert.equal(session.permitted, false);
  const deadline = session.reconnectDeadline;
  session.connecting();
  session.suspend();
  assert.equal(session.reconnectDeadline, deadline);
  session.connecting();
  session.connectedAt(performance.now());
  assert.equal(session.permitted, false);
  assert.ok(session.start());
  assert.ok(session.terminate());
  assert.equal(session.terminate(), false);
  session.connecting();
  assert.equal(session.start(), false);
  assert.equal(new Session('lifecycle').open, false);
});

test('delayed activity cannot revive expired health or extend the reconnect window', () => {
  const session = new Session('delayed');
  session.connecting();
  const deadline = session.healthDeadline;
  assert.equal(session.connectedAt(deadline), false);
  session.heartbeat(deadline);
  assert.equal(session.healthDeadline, deadline);
  session.suspend();
  session.connecting();
  assert.equal(session.connectedAt(deadline + timing.reconnect), false);
});

test('shared settings use exact control values and fixed-order UTF-8 SHA-256', async () => {
  assert.ok(validSettings(settings));
  for (const [field, value] of Object.entries({speed: '1.2', shape: 'ball', color: '#fff',
    soundMode: 'tone', hz: 2001, pitch: true, autoStopPasses: 21, volume: 1})) {
    assert.equal(validSettings({...settings, [field]: value}), false);
  }
  for (let i = 4; i <= 28; i++) assert.ok(validSettings({...settings, speed: i / 10}));
  const progress = {...Object.fromEntries(Object.entries(settings).reverse()), theta: 4, volume: 0.4};
  assert.deepEqual(settingsOf(progress), settings);
  assert.equal(await hashSettings(progress), createHash('sha256').update(JSON.stringify(settings)).digest('hex'));
});

test('refresh consumes only validated settings, never execution or identity', () => {
  const storage = new Map();
  globalThis.sessionStorage = {
    setItem: (key, value) => storage.set(key, value),
    getItem: key => storage.get(key),
    removeItem: key => storage.delete(key)
  };
  AVSession.saveSettings('abcdefghijklmnop', { version: 12, config: settings });
  const [[key, raw]] = storage;
  const record = JSON.parse(raw);
  assert.deepEqual(AVSession.restoreSettings(), settings);
  assert.equal(storage.size, 0);
  for (const alteration of [{ permitted: true }, { configuration: {...settings, speed: 10} },
    { schemaVersion: 2 }, { sessionId: '' }, { configVersion: 0 }, { savedAt: -1 }]) {
    storage.set(key, JSON.stringify({...record, ...alteration}));
    assert.equal(AVSession.restoreSettings(), null);
    assert.equal(storage.size, 0);
  }
  storage.set(key, 'invalid');
  assert.equal(AVSession.restoreSettings(), null);
  AVSession.saveSettings('abcdefghijklmnop', { version: 12, config: settings });
  AVSession.clearSettings();
  assert.equal(storage.size, 0);
});
