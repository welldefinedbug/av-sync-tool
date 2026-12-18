(function (global) {
  'use strict';

  const timing = Object.freeze({
    heartbeat: 1200,
    loss: 5000,
    reconnect: 60000,
    confirmation: 3000,
    transmission: 100,
    signaling: 12000,
    retry: 2600,
    connectionNotice: 15000
  });

  // Only this document can remember which sessions have ended.
  const endedSessions = new Set();

  class Session {
    constructor(id) {
      this.id = id;
      this.state = endedSessions.has(id) ? 'TERMINATED' : 'OPEN';
      this.connection = this.open ? 'WAITING' : 'DISCONNECTED';
      this.permitted = false;
      this.healthDeadline = Infinity;
      this.reconnectDeadline = Infinity;
    }

    get open() { return this.state === 'OPEN'; }
    get connected() { return this.connection === 'CONNECTED'; }

    connecting() {
      if (!this.open || this.connected) return;
      this.connection = 'CONNECTING';
      this.healthDeadline = performance.now() + timing.loss;
    }

    connectedAt(now) {
      if (this.connection !== 'CONNECTING' || now >= this.reconnectDeadline ||
          now >= this.healthDeadline) return false;
      this.connection = 'CONNECTED';
      this.reconnectDeadline = Infinity;
      this.heartbeat(now);
      return true;
    }

    heartbeat(now) {
      if (this.connected && now < this.healthDeadline) this.healthDeadline = now + timing.loss;
    }

    start() {
      if (!this.connected || performance.now() >= this.healthDeadline) return false;
      this.permitted = true;
      return true;
    }

    stop() {
      this.permitted = false;
    }

    suspend() {
      if (!this.open) return;
      this.stop();
      this.connection = 'DISCONNECTED';
      // A failed retry must never extend the original window.
      this.reconnectDeadline = Math.min(this.reconnectDeadline,
        Math.min(performance.now(), this.healthDeadline) + timing.reconnect);
      this.healthDeadline = Infinity;
    }

    terminate() {
      if (!this.open) return false;
      this.stop();
      this.state = 'TERMINATED';
      this.connection = 'DISCONNECTED';
      this.healthDeadline = this.reconnectDeadline = Infinity;
      endedSessions.add(this.id);
      return true;
    }
  }

  const fields = Object.freeze(['speed', 'shape', 'color', 'soundMode', 'hz', 'pitch', 'autoStopPasses']);
  const settingsOf = source => Object.fromEntries(fields.map(key => [key, source[key]]));
  const sameSettings = (a, b) => fields.every(key => a[key] === b[key]);

  function validSettings(c) {
    return !!c && typeof c === 'object' && !Array.isArray(c) &&
      Object.keys(c).length === fields.length && fields.every(key => Object.hasOwn(c, key)) &&
      Number.isFinite(c.speed) && c.speed >= 0.4 && c.speed <= 2.8 && Number.isInteger(c.speed * 10) &&
      ['orb', 'line'].includes(c.shape) &&
      ['#22c55e', '#38bdf8', '#f59e0b', '#fb7185', '#f8fafc'].includes(c.color) &&
      ['sweep', 'pulse', 'click', 'ticktock', 'silent'].includes(c.soundMode) &&
      Number.isInteger(c.hz) && c.hz >= 100 && c.hz <= 2000 &&
      ['low', 'mid', 'high'].includes(c.pitch) &&
      [0, 20, 24, 30, 40].includes(c.autoStopPasses);
  }

  async function hashSettings(config) {
    const bytes = new TextEncoder().encode(JSON.stringify(settingsOf(config)));
    const digest = await global.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  }

  global.AVSession = { Session, timing, settingsOf, sameSettings, validSettings, hashSettings };
})(window);
