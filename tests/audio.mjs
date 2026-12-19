import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('../audio.js', import.meta.url), 'utf8');

function fixture() {
  let now = 0;
  const timers = new Map();
  const pulses = [];
  const gains = [];
  const window = {
    setTimeout(fn, delay) {
      const id = {};
      timers.set(id, { fn, at: now + delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); }
  };
  window.window = window;
  runInNewContext(script, window);
  const engine = new window.BilateralAudioEngine();
  engine.ctx = {
    state: 'running',
    currentTime: 0,
    createGain() {
      const gain = {
        gain: { setValueAtTime() {} },
        connect() { this.connected = true; },
        disconnect() { this.connected = false; }
      };
      gains.push(gain);
      return gain;
    }
  };
  engine.compressor = {};
  engine.unlock = async () => true;
  engine._playHarmonicPulse = (pan, hz, gain) => {
    assert.ok(gain.connected);
    pulses.push([pan, hz]);
  };
  function advance(ms) {
    const target = now + ms;
    while (true) {
      const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > target) break;
      const [id, event] = next;
      timers.delete(id);
      now = event.at;
      event.fn();
    }
    now = target;
  }
  return { engine, pulses, gains, timers, advance };
}

test('dual channel test preserves the two channel cues and cleans up', async () => {
  const f = fixture();
  assert.equal(await f.engine.playChannelTest('both'), true);
  f.advance(1260);
  assert.deepEqual(f.pulses, [[-1, 528], [-1, 660], [1, 639], [1, 798.75]]);
  assert.equal(f.timers.size, 0);
  assert.equal(f.gains[0].connected, false);
});

test('cancel and immediate stop cancel all delayed cues and disconnect active test audio', async () => {
  for (const method of ['cancelAudioTest', 'stopNow']) {
    const f = fixture();
    await f.engine.playChannelTest('both');
    f.engine[method]();
    f.advance(2000);
    assert.deepEqual(f.pulses, [[-1, 528]]);
    assert.equal(f.timers.size, 0);
    assert.equal(f.gains[0].connected, false);
    assert.equal(await f.engine.playChannelTest('right'), true);
    f.advance(1000);
    assert.deepEqual(f.pulses.slice(1), [[1, 639], [1, 798.75]]);
  }
});

test('starting another test replaces every previous delayed cue', async () => {
  const f = fixture();
  await f.engine.playChannelTest('both');
  await f.engine.playChannelTest('right');
  assert.equal(f.gains[0].connected, false);
  f.advance(2000);
  assert.deepEqual(f.pulses, [[-1, 528], [1, 639], [1, 798.75]]);
  assert.equal(f.timers.size, 0);
});

test('pending audio unlock cannot create a test after cancellation or replacement', async () => {
  const f = fixture();
  let release;
  f.engine.unlock = () => new Promise(resolve => { release = resolve; });
  const pending = f.engine.playChannelTest('both');
  f.engine.cancelAudioTest();
  release(true);
  assert.equal(await pending, false);
  assert.equal(f.gains.length, 0);
  assert.equal(f.timers.size, 0);

  const replaced = f.engine.playChannelTest('both');
  const finishOld = release;
  f.engine.unlock = async () => true;
  await f.engine.playChannelTest('right');
  finishOld(true);
  assert.equal(await replaced, false);
  f.advance(2000);
  assert.deepEqual(f.pulses, [[1, 639], [1, 798.75]]);
});
