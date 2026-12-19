import assert from 'node:assert/strict';

const waitStatus = (page, status) => page.waitForFunction(s => window.__avDebug?.().status === s, status);
const invite = page => page.locator('#invite-url-preview').textContent();
const verified = page => page.waitForFunction(() => document.querySelector('#config-status')?.textContent.includes('doğrulandı'));

// Exercise the real host UI when secure session allocation is unavailable.
export async function sessionCreation(browser, base) {
  const context = await browser.newContext({serviceWorkers: 'block'});
  await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
  await context.routeWebSocket('**/*', () => {});
  await context.addInitScript(() => {
    Object.defineProperty(crypto, 'getRandomValues', { configurable: true, value: undefined });
  });
  const host = await context.newPage();
  const errors = [];
  host.on('pageerror', e => errors.push(e.message));
  await host.goto(base);
  await waitStatus(host, 'idle');
  assert.match(await invite(host), /güvenli oturum oluşturmayı desteklemiyor/);
  assert.equal(await host.locator('#copy-invite-btn').isDisabled(), true);
  assert.equal(await host.locator('#start-stop-btn').getAttribute('aria-disabled'), 'true');
  assert.equal(await host.locator('#network-status').getAttribute('data-state'), 'error');
  // Configuration edits remain safe when no session was allocated.
  await host.click('[data-speed="1.9"]');
  await host.evaluate(() => { delete crypto.getRandomValues; });
  await host.click('#new-session-btn');
  assert.match(await invite(host), /#oturum=[a-z0-9]+/);
  assert.equal(await host.locator('#copy-invite-btn').isEnabled(), true);
  assert.equal(await host.evaluate(() => window.__avDebug().speed), 1.9);

  // Failure while replacing an existing invitation must not leave it shareable.
  await host.evaluate(() => {
    Object.defineProperty(crypto, 'getRandomValues', { configurable: true, value: undefined });
  });
  await host.click('#new-session-btn');
  assert.match(await invite(host), /güvenli oturum oluşturmayı desteklemiyor/);
  assert.equal(await host.locator('#copy-invite-btn').isDisabled(), true);
  assert.equal(await host.evaluate(() => sessionStorage.getItem('avsync.host.v1')), null);
  assert.deepEqual(errors, []);
  await context.close();
}

export async function lifecycle(browser, base) {
  const context = await browser.newContext({serviceWorkers: 'block'});
  await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
  await context.routeWebSocket('**/*', () => {});
  const host = await context.newPage();
  const participant = await context.newPage();
  await host.goto(base);
  await waitStatus(host, 'idle');
  const old = await invite(host);
  await participant.goto(old);
  await verified(host);
  await participant.click('#patient-join-btn');
  await host.click('[data-speed="1.9"]');
  await host.click('#start-stop-btn');
  await waitStatus(participant, 'running');
  // Start overlapping local test requests, then STOP whilst a cue is pending.
  await participant.evaluate(() => {
    const engine = window.BilateralAudioEngine.prototype;
    const play = engine.playChannelTest;
    const pulse = engine._playHarmonicPulse;
    window.testPulseCount = 0;
    engine.playChannelTest = function (...args) {
      window.testEngine = this;
      return play.apply(this, args);
    };
    engine._playHarmonicPulse = function (...args) {
      if (args[2]) window.testPulseCount++;
      return pulse.apply(this, args);
    };
    const button = document.querySelector('#patient-bar-test-btn');
    button.click();
    button.click();
  });
  await participant.waitForFunction(() => window.testPulseCount > 0);
  const stoppedAt = await participant.evaluate(() => {
    document.querySelector('#patient-stop-btn').click();
    if (window.testEngine.testGain !== null || window.testEngine.testTimers.size !== 0)
      throw Error('Audio test not cancelled by STOP');
    return window.testPulseCount;
  });
  await waitStatus(host, 'idle');
  await participant.waitForTimeout(650);
  assert.equal(await participant.evaluate(() => window.testPulseCount), stoppedAt);
  await host.click('#start-stop-btn');
  await waitStatus(participant, 'running');
  await participant.evaluate(() => {
    const engine = window.BilateralAudioEngine.prototype;
    const setConfig = engine.setConfig;
    engine.setConfig = function (settings) {
      if (settings.soundMode === 'pulse') throw Error('test rejection');
      return setConfig.call(this, settings);
    };
  });
  await host.click('#apply-mode-instant');
  await host.click('[data-sound-mode="pulse"]');
  await host.waitForFunction(() => document.querySelector('#config-status').textContent.includes('uygulanamadı'));
  assert.deepEqual(await participant.evaluate(() => {
    const s = window.__avDebug();
    return [s.soundMode, s.status];
  }), ['sweep', 'running']);
  await host.click('[data-sound-mode="sweep"]');
  await verified(host);
  await participant.click('#patient-stop-btn');
  await waitStatus(host, 'idle');
  await waitStatus(participant, 'idle');
  await host.click('#start-stop-btn');
  await waitStatus(participant, 'running');
  await host.reload();
  await waitStatus(host, 'idle');
  assert.equal(await host.evaluate(() => window.__avDebug().speed), 1.9);
  assert.notEqual(await invite(host), old);
  await waitStatus(participant, 'idle');
  const record = await host.evaluate(() => JSON.parse(sessionStorage.getItem('avsync.host.v1')));
  assert.equal(record.configuration.speed, 1.9);
  assert.equal(Object.hasOwn(record, 'permitted'), false);
  await host.click('#new-session-btn');
  assert.notEqual(await host.evaluate(() => JSON.parse(sessionStorage.getItem('avsync.host.v1')).sessionId), record.sessionId);
  await host.evaluate(() => { location.hash = 'oturum=unused'; });
  await host.waitForSelector('#patient-view:not(.hidden)');
  assert.equal(await host.evaluate(() => sessionStorage.getItem('avsync.host.v1')), null);
  await context.close();
}

// An uncertain component application must not be accepted from stale readback.
export async function uncertainApplication(browser, base) {
  const context = await browser.newContext({serviceWorkers: 'block'});
  await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
  await context.routeWebSocket('**/*', () => {});
  const host = await context.newPage();
  const participant = await context.newPage();
  const errors = [];
  for (const page of [host, participant]) page.on('pageerror', e => errors.push(e.message));
  await host.goto(base);
  await waitStatus(host, 'idle');
  await participant.goto(await invite(host));
  await verified(host);
  await participant.click('#patient-join-btn');
  await host.click('#start-stop-btn');
  await waitStatus(participant, 'running');
  await participant.evaluate(() => {
    const engine = window.BilateralAudioEngine.prototype;
    const setConfig = engine.setConfig;
    let failed = false;
    engine.setConfig = function (settings) {
      if (settings.soundMode === 'pulse') {
        this.hz = 440;
        failed = true;
        throw Error('test component failure');
      }
      if (failed) throw Error('test restoration failure');
      return setConfig.call(this, settings);
    };
  });
  await host.click('#apply-mode-instant');
  await host.click('[data-sound-mode="pulse"]');
  await host.waitForFunction(() =>
    document.querySelector('#guardrail-notice').textContent.includes('Mevcut ayarlar doğrulanamadı'));
  await waitStatus(participant, 'idle');
  await waitStatus(host, 'idle');
  assert.match(await host.locator('#config-status').textContent(), /doğrulanamadı/);
  assert.deepEqual(errors, []);
  await context.close();
}

// Route the bundled PeerJS signaling exchange entirely inside this test.
// ICE uses local candidates. Chromium negotiates and carries the data itself.
export async function rtc(browser, base, simulated = false) {
  const context = await browser.newContext({serviceWorkers: 'block'});
  const peers = new Map();
  await context.route('**/*', route => {
    if (simulated && route.request().url().endsWith('/vendor/peerjs.min.js')) {
      return route.fulfill({contentType: 'text/javascript', body: '(' + simulatePeer.toString() + ')()'});
    }
    if (route.request().url().startsWith(base)) return route.continue();
    if (new URL(route.request().url()).pathname.endsWith('/id')) {
      return route.fulfill({body: 'local-peer', headers: {'Access-Control-Allow-Origin': '*'}});
    }
    return route.abort();
  });
  await context.routeWebSocket('**/*', ws => {
    const src = new URL(ws.url()).searchParams.get('id');
    peers.set(src, ws);
    ws.onMessage(data => {
      const message = JSON.parse(data);
      peers.get(message.dst)?.send(JSON.stringify({...message, src}));
    });
    setTimeout(() => ws.send(JSON.stringify({type: 'OPEN'})), 50);
  });
  await context.addInitScript(() => {
    window.TestBus = window.BroadcastChannel;
    window.BroadcastChannel = undefined;
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(options) { super({...options, iceServers: []}); }
      createDataChannel(...args) {
        const channel = super.createDataChannel(...args);
        if (args[0] !== '_PEERJSTEST') {
          window.testChannel = channel;
          this.addEventListener('icecandidate', event => {
            window.iceAvailable ??= !!event.candidate;
          });
        }
        return channel;
      }
    };
  });
  const host = await context.newPage();
  const participant = await context.newPage();
  const errors = [];
  for (const page of [host, participant]) page.on('pageerror', e => errors.push(e.message));
  await host.goto(base);
  await waitStatus(host, 'idle');
  await participant.goto(await invite(host));
  if (!simulated) {
    await participant.waitForFunction(() => window.iceAvailable !== undefined);
    assert.deepEqual(await participant.evaluate(() => {
      const channel = window.testChannel;
      return [channel.ordered, channel.maxRetransmits, channel.maxPacketLifeTime];
    }), [true, null, null]);
    if (!await participant.evaluate(() => window.iceAvailable)) {
      await context.close();
      return rtc(browser, base, true);
    }
  }
  await verified(host);
  await participant.click('#patient-join-btn');
  await host.click('#start-stop-btn');
  await waitStatus(participant, 'running');
  await host.click('#apply-mode-instant');
  await host.click('[data-sound-mode="pulse"]');
  await host.click('#shape-line-btn');
  await host.click('[data-speed="1.9"]');
  await participant.waitForFunction(() => {
    const s = window.__avDebug();
    return s.soundMode === 'pulse' && s.shape === 'line' && s.speedEff > 1.85 && s.theta > 0;
  });
  await verified(host);
  await participant.evaluate(() => window.testChannel.close());
  await waitStatus(host, 'idle');
  await waitStatus(participant, 'idle');
  await verified(host);
  assert.equal(await participant.evaluate(() => window.__avDebug().status), 'idle');
  await host.click('#start-stop-btn');
  await waitStatus(participant, 'running');
  const cdp = await context.newCDPSession(host);
  // Freeze host JS delivery while the participant clock continues to run.
  await cdp.send('Debugger.enable');
  await cdp.send('Debugger.pause');
  try {
    await participant.waitForFunction(() => window.__avDebug().status === 'idle', null, {timeout: 12000});
  } finally {
    await cdp.send('Debugger.resume');
    await cdp.detach();
  }
  await waitStatus(host, 'idle');
  await verified(host);
  await host.click('#start-stop-btn');
  await host.waitForSelector('#presence-check-bar:not(.hidden)', { timeout: 55000 });
  await waitStatus(participant, 'idle');
  await waitStatus(host, 'idle');
  assert.deepEqual(errors, []);
  if (simulated) console.warn('Real ICE unavailable. PeerJS transport simulated for this run.');
  await context.close();
}

// Fallback for local browsers without usable ICE candidates.
function simulatePeer() {
  class Emitter {
    handlers = {};
    on(type, fn) { this.handlers[type] = fn; }
    emit(type, value) { this.handlers[type]?.(value); }
  }
  class Connection extends Emitter {
    constructor(id) {
      super();
      this.channel = new window.TestBus(id);
      this.channel.onmessage = ({data}) => {
        if (data === 'open') this.emit('open');
        else if (data === 'close') this.close();
        else this.emit('data', data);
      };
      this.open = true;
    }
    send(data) { this.channel.postMessage(data); }
    close() {
      if (!this.open) return;
      this.open = false;
      this.send('close');
      this.channel.close();
      this.emit('close');
    }
  }
  window.Peer = class extends Emitter {
    constructor(id) {
      super();
      this.bus = new window.TestBus('discovery');
      this.bus.onmessage = ({data}) => {
        if (data.host !== id) return;
        const conn = new Connection(data.id);
        this.emit('connection', conn);
        conn.send('open');
      };
      this.open = true;
      queueMicrotask(() => this.emit('open'));
    }
    connect(host) {
      const id = crypto.randomUUID();
      this.bus.postMessage({host, id});
      return window.testChannel = new Connection(id);
    }
    destroy() { this.bus.close(); }
  };
}
