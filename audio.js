(function (global) {
  'use strict';

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  class BilateralAudioEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.compressor = null;
      this.noiseBuffer = null;

      this.enabled = false;
      this.volume = 0.7;
      this.soundMode = 'sweep'; // 'sweep' | 'pulse' | 'click' | 'ticktock' | 'silent'
      this.hz = 528;
      this.pitch = 'mid'; // 'low' | 'mid' | 'high'

      this.transients = new Set();
      this.testGeneration = 0;
      this.testTimers = new Set();
      this.testGain = null;
      this.sweepNodes = null;
      this.sweepStoppingTimer = null;
    }

    isUnlocked() {
      return Boolean(this.ctx && this.ctx.state === 'running');
    }

    async unlock() {
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) {
          return false;
        }
        this.ctx = new AudioCtx();

        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
        this.compressor.knee.setValueAtTime(18, this.ctx.currentTime);
        this.compressor.ratio.setValueAtTime(4, this.ctx.currentTime);
        this.compressor.attack.setValueAtTime(0.004, this.ctx.currentTime);
        this.compressor.release.setValueAtTime(0.15, this.ctx.currentTime);

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(
          this.enabled ? this.volume : 0.0001,
          this.ctx.currentTime
        );

        this.masterGain.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);

        this._createNoiseBuffer();
      }

      if (this.ctx.state === 'suspended') {
        try {
          await this.ctx.resume();
        } catch (err) {
          return false;
        }
      }

      return this.ctx.state === 'running';
    }

    _createNoiseBuffer() {
      if (!this.ctx) return;
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.06);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleRate * 0.012));
      }
      this.noiseBuffer = buffer;
    }

    setEnabled(enabled) {
      this.enabled = Boolean(enabled);
      if (!this.ctx || !this.masterGain) return;
      const now = this.ctx.currentTime;
      const target = this.enabled ? clamp(this.volume, 0, 1) : 0.0001;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.linearRampToValueAtTime(target, now + (this.enabled ? 0.6 : 0.04));

      if (!this.enabled) {
        this.stopSweep();
      }
    }

    setVolume(volume) {
      this.volume = clamp(Number(volume) || 0, 0, 1);
      if (!this.ctx || !this.masterGain) return;
      if (this.enabled) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.setTargetAtTime(Math.max(0.0001, this.volume), now, 0.02);
      }
    }

    setConfig({ soundMode, hz, pitch }) {
      const prevMode = this.soundMode;
      if (soundMode) this.soundMode = soundMode;
      if (hz) this.hz = clamp(Number(hz), 100, 2000);
      if (pitch) this.pitch = pitch;

      if (prevMode === 'sweep' && this.soundMode !== 'sweep') {
        this.stopSweep();
      } else if (this.sweepNodes && this.ctx) {
        this._glideSweepFrequency(this.hz);
      }
    }

    _glideSweepFrequency(hz) {
      if (!this.sweepNodes || !this.ctx) return;
      const now = this.ctx.currentTime;
      const { osc1, osc2, osc3, filter } = this.sweepNodes;
      osc1.frequency.setTargetAtTime(hz, now, 0.02);
      osc2.frequency.setTargetAtTime(hz * 2, now, 0.02);
      osc3.frequency.setTargetAtTime(hz * 1.5, now, 0.02);
      filter.frequency.setTargetAtTime(Math.min(hz * 3.5, 4200), now, 0.03);
    }

    startSweep() {
      if (!this.enabled || this.soundMode !== 'sweep') return;
      if (!this.isUnlocked()) return;

      if (this.sweepStoppingTimer) {
        clearTimeout(this.sweepStoppingTimer);
        this.sweepStoppingTimer = null;
      }

      if (this.sweepNodes) {
        const now = this.ctx.currentTime;
        this.sweepNodes.envelopeGain.gain.cancelScheduledValues(now);
        this.sweepNodes.envelopeGain.gain.setValueAtTime(
          Math.max(0.0001, this.sweepNodes.envelopeGain.gain.value),
          now
        );
        this.sweepNodes.envelopeGain.gain.linearRampToValueAtTime(0.32, now + 0.3);
        this._glideSweepFrequency(this.hz);
        return;
      }

      const now = this.ctx.currentTime;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const osc3 = this.ctx.createOscillator();

      osc1.type = 'sine';
      osc2.type = 'sine';
      osc3.type = 'sine';

      osc1.frequency.setValueAtTime(this.hz, now);
      osc2.frequency.setValueAtTime(this.hz * 2, now);
      osc3.frequency.setValueAtTime(this.hz * 1.5, now);

      const g1 = this.ctx.createGain();
      const g2 = this.ctx.createGain();
      const g3 = this.ctx.createGain();
      g1.gain.setValueAtTime(0.78, now);
      g2.gain.setValueAtTime(0.15, now);
      g3.gain.setValueAtTime(0.07, now);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(this.hz * 3.5, 4200), now);
      filter.Q.setValueAtTime(0.7, now);

      const envelopeGain = this.ctx.createGain();
      envelopeGain.gain.setValueAtTime(0.0001, now);
      envelopeGain.gain.linearRampToValueAtTime(0.32, now + 0.3);

      const modGain = this.ctx.createGain();
      modGain.gain.setValueAtTime(0.75, now);

      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(0, now);

      osc1.connect(g1);
      osc2.connect(g2);
      osc3.connect(g3);
      g1.connect(filter);
      g2.connect(filter);
      g3.connect(filter);
      filter.connect(envelopeGain);
      envelopeGain.connect(modGain);
      modGain.connect(panner);
      panner.connect(this.masterGain);

      osc1.start(now);
      osc2.start(now);
      osc3.start(now);

      this.sweepNodes = {
        osc1,
        osc2,
        osc3,
        filter,
        envelopeGain,
        modGain,
        panner
      };
    }

    updateSweep(panNorm, hz) {
      if (!this.sweepNodes || !this.ctx || !this.enabled || this.soundMode !== 'sweep') {
        return;
      }
      const now = this.ctx.currentTime;
      const pan = clamp(panNorm, -0.98, 0.98);
      this.sweepNodes.panner.pan.setTargetAtTime(pan, now, 0.015);
      const presence = 0.72 + 0.28 * Math.abs(pan);
      this.sweepNodes.modGain.gain.setTargetAtTime(presence, now, 0.02);

      if (hz && Math.abs(hz - this.hz) > 0.5) {
        this.hz = hz;
        this._glideSweepFrequency(this.hz);
      }
    }

    stopNow() {
      this.cancelAudioTest();
      for (const node of this.transients) node.disconnect();
      this.transients.clear();
      clearTimeout(this.sweepStoppingTimer);
      this.sweepStoppingTimer = null;
      const nodes = this.sweepNodes;
      if (!nodes) return;
      nodes.panner.disconnect();
      for (const osc of [nodes.osc1, nodes.osc2, nodes.osc3]) osc.stop();
      this.sweepNodes = null;
    }

    trackTransient(panner, source) {
      this.transients.add(panner);
      source.onended = () => this.transients.delete(panner);
    }

    stopSweep() {
      if (!this.sweepNodes || !this.ctx) return;
      const nodes = this.sweepNodes;
      const now = this.ctx.currentTime;

      nodes.envelopeGain.gain.cancelScheduledValues(now);
      nodes.envelopeGain.gain.setValueAtTime(
        Math.max(0.0001, nodes.envelopeGain.gain.value),
        now
      );
      nodes.envelopeGain.gain.linearRampToValueAtTime(0.0001, now + 0.22);

      if (this.sweepStoppingTimer) {
        clearTimeout(this.sweepStoppingTimer);
      }

      this.sweepStoppingTimer = setTimeout(() => {
        if (this.sweepNodes !== nodes) return;
        try {
          nodes.osc1.stop();
          nodes.osc2.stop();
          nodes.osc3.stop();
          nodes.osc1.disconnect();
          nodes.osc2.disconnect();
          nodes.osc3.disconnect();
          nodes.panner.disconnect();
        } catch (err) {
          // Ignore already-stopped oscillators
        }
        this.sweepNodes = null;
        this.sweepStoppingTimer = null;
      }, 260);
    }

    triggerEdge(side) {
      if (!this.enabled || this.volume <= 0.001) return;
      if (this.soundMode === 'sweep' || this.soundMode === 'silent') return;
      if (!this.isUnlocked()) return;

      const panVal = clamp(side * 0.95, -1, 1);

      if (this.soundMode === 'pulse') {
        this._playHarmonicPulse(panVal, this.hz);
      } else if (this.soundMode === 'click') {
        this._playSoftClick(panVal, this.pitch);
      } else if (this.soundMode === 'ticktock') {
        this._playWoodenTickTock(panVal, side, this.pitch);
      }
    }

    _playHarmonicPulse(panVal, hz, targetGainNode = null) {
      const now = this.ctx.currentTime;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc1.type = 'sine';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(hz, now);
      osc2.frequency.setValueAtTime(hz * 2, now);

      const g1 = this.ctx.createGain();
      const g2 = this.ctx.createGain();
      g1.gain.setValueAtTime(1.0, now);
      g2.gain.setValueAtTime(0.18, now);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.36, now + 0.016);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(panVal, now);

      osc1.connect(g1);
      osc2.connect(g2);
      g1.connect(env);
      g2.connect(env);
      env.connect(panner);
      this.trackTransient(panner, osc1);
      panner.connect(targetGainNode || this.masterGain);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.36);
      osc2.stop(now + 0.36);
    }

    _playSoftClick(panVal, pitch) {
      const presets = {
        low: { startHz: 320, endHz: 140, dur: 0.045 },
        mid: { startHz: 580, endHz: 240, dur: 0.038 },
        high: { startHz: 960, endHz: 420, dur: 0.032 }
      };
      const cfg = presets[pitch] || presets.mid;
      const now = this.ctx.currentTime;

      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(cfg.startHz, now);
      osc.frequency.exponentialRampToValueAtTime(cfg.endHz, now + cfg.dur);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.45, now + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, now + cfg.dur);

      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(panVal, now);

      osc.connect(env);
      env.connect(panner);
      this.trackTransient(panner, osc);
      panner.connect(this.masterGain);

      osc.start(now);
      osc.stop(now + cfg.dur + 0.02);
    }

    _playWoodenTickTock(panVal, side, pitch) {
      const presets = {
        low: { right: 440, left: 330 },
        mid: { right: 660, left: 495 },
        high: { right: 920, left: 690 }
      };
      const cfg = presets[pitch] || presets.mid;
      const bodyHz = side >= 0 ? cfg.right : cfg.left;
      const now = this.ctx.currentTime;

      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(panVal, now);
      panner.connect(this.masterGain);

      // Resonant wooden body (triangle)
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(bodyHz * 1.04, now);
      osc.frequency.exponentialRampToValueAtTime(bodyHz, now + 0.03);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(bodyHz * 2.4, now);

      const bodyEnv = this.ctx.createGain();
      bodyEnv.gain.setValueAtTime(0.0001, now);
      bodyEnv.gain.linearRampToValueAtTime(0.42, now + 0.003);
      bodyEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

      osc.connect(filter);
      filter.connect(bodyEnv);
      bodyEnv.connect(panner);
      this.trackTransient(panner, osc);
      osc.start(now);
      osc.stop(now + 0.08);

      // Crisp transient wooden strike (filtered noise)
      if (this.noiseBuffer) {
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(bodyHz * 2.2, now);
        bp.Q.setValueAtTime(3.2, now);

        const noiseEnv = this.ctx.createGain();
        noiseEnv.gain.setValueAtTime(0.0001, now);
        noiseEnv.gain.linearRampToValueAtTime(0.32, now + 0.002);
        noiseEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

        noise.connect(bp);
        bp.connect(noiseEnv);
        noiseEnv.connect(panner);
        noise.start(now);
        noise.stop(now + 0.025);
      }
    }

    cancelAudioTest() {
      this.testGeneration++;
      for (const timer of this.testTimers) clearTimeout(timer);
      this.testTimers.clear();
      if (this.testGain) {
        this.testGain.disconnect();
        this.testGain = null;
      }
    }

    async playChannelTest(channel) {
      if (!['left', 'right', 'both'].includes(channel)) return false;
      this.cancelAudioTest();
      const generation = this.testGeneration;
      const ok = await this.unlock();
      if (generation !== this.testGeneration || !ok || !this.ctx || !this.compressor) return false;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(clamp(Math.max(0.35, this.volume), 0.1, 1), this.ctx.currentTime);
      gain.connect(this.compressor);
      this.testGain = gain;

      const current = () => generation === this.testGeneration && this.testGain === gain;
      const schedule = (fn, delay) => {
        const timer = setTimeout(() => {
          this.testTimers.delete(timer);
          if (current()) fn();
        }, delay);
        this.testTimers.add(timer);
      };
      const pulse = (side, harmonic = 1) => {
        if (current() && this.ctx.state === 'running') {
          this._playHarmonicPulse(side === 'left' ? -1 : 1,
            (side === 'left' ? 528 : 639) * harmonic, gain);
        }
      };

      const first = channel === 'right' ? 'right' : 'left';
      pulse(first);
      schedule(() => pulse(first, 1.25), 170);
      if (channel === 'both') {
        schedule(() => pulse('right'), 360);
        schedule(() => pulse('right', 1.25), 530);
      }
      schedule(() => this.cancelAudioTest(), channel === 'both' ? 1260 : 900);
      return true;
    }
  }

  global.BilateralAudioEngine = BilateralAudioEngine;
})(window);
