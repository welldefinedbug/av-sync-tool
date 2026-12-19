(function (global) {
  'use strict';

  const { settingsOf, sameSettings, restoreSettings, saveSettings, clearSettings } = global.AVSession;
  const AudioEngine = global.BilateralAudioEngine;
  const { HostSyncManager, ClientSyncManager } = global.AVSync;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  // Ekran uyku moduna girmesin (destekleyen tarayıcılarda)
  let wakeLockSentinel = null;
  async function requestWakeLock() {
    try {
      if (!('wakeLock' in navigator) || wakeLockSentinel) return;
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      if (!wakeLockWanted) return releaseWakeLock();
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
      });
    } catch (e) {
      wakeLockSentinel = null;
    }
  }
  function releaseWakeLock() {
    if (wakeLockSentinel) {
      try {
        wakeLockSentinel.release();
      } catch (e) {}
      wakeLockSentinel = null;
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wakeLockWanted) requestWakeLock();
  });
  let wakeLockWanted = false;

  function hexToRgba(hex, alpha) {
    const clean = hex.replace('#', '');
    const full =
      clean.length === 3
        ? clean
            .split('')
            .map((c) => c + c)
            .join('')
        : clean;
    const num = parseInt(full, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function resizeCanvasToDisplaySize(canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(global.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(rect.width * dpr));
    const targetH = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    return {
      width: rect.width,
      height: rect.height,
      dpr
    };
  }

  function renderStimulus(canvas, xNorm, shape, colorHex, isPreview) {
    if (!canvas) return;
    const { width, height, dpr } = resizeCanvasToDisplaySize(canvas);
    if (width <= 0 || height <= 0) return;

    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);

    // Calm dark backdrop
    ctx.fillStyle = '#06090d';
    ctx.fillRect(0, 0, width, height);

    const margin = isPreview ? Math.max(24, width * 0.07) : Math.max(48, width * 0.08);
    const halfTravel = Math.max(10, width / 2 - margin);
    const x = width / 2 + clamp(xNorm, -1, 1) * halfTravel;
    const y = height / 2;

    if (isPreview) {
      // Subtle center reference & path track on Host preview only
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(margin, y);
      ctx.lineTo(width - margin, y);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.beginPath();
      ctx.moveTo(width / 2, y - 10);
      ctx.lineTo(width / 2, y + 10);
      ctx.stroke();
    }

    if (shape === 'line') {
      const barWidth = isPreview ? 4 : 6;
      const barHeight = height * (isPreview ? 0.62 : 0.68);
      const halfH = barHeight / 2;
      const glowRadius = isPreview ? 18 : 34;

      // Soft outer halo
      const haloGrad = ctx.createRadialGradient(x, y, 2, x, y, glowRadius * 1.5);
      haloGrad.addColorStop(0, hexToRgba(colorHex, 0.42));
      haloGrad.addColorStop(0.55, hexToRgba(colorHex, 0.14));
      haloGrad.addColorStop(1, hexToRgba(colorHex, 0));

      ctx.fillStyle = haloGrad;
      ctx.fillRect(x - glowRadius * 1.5, y - halfH - 18, glowRadius * 3, barHeight + 36);

      ctx.save();
      ctx.shadowColor = hexToRgba(colorHex, 0.85);
      ctx.shadowBlur = isPreview ? 12 : 24;
      ctx.fillStyle = colorHex;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x - barWidth / 2, y - halfH, barWidth, barHeight, barWidth / 2);
      } else {
        ctx.rect(x - barWidth / 2, y - halfH, barWidth, barHeight);
      }
      ctx.fill();

      // Subtle bright core
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.beginPath();
      const coreW = barWidth * 0.45;
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x - coreW / 2, y - halfH + 2, coreW, barHeight - 4, coreW / 2);
      } else {
        ctx.rect(x - coreW / 2, y - halfH + 2, coreW, barHeight - 4);
      }
      ctx.fill();
      ctx.restore();
    } else {
      // Glowing horizontal orb
      const minDim = Math.min(width, height);
      const radius = isPreview
        ? clamp(minDim * 0.11, 10, 18)
        : clamp(minDim * 0.045, 18, 38);

      const outerGlow = ctx.createRadialGradient(x, y, radius * 0.2, x, y, radius * 3.1);
      outerGlow.addColorStop(0, hexToRgba(colorHex, 0.55));
      outerGlow.addColorStop(0.35, hexToRgba(colorHex, 0.24));
      outerGlow.addColorStop(0.7, hexToRgba(colorHex, 0.06));
      outerGlow.addColorStop(1, hexToRgba(colorHex, 0));

      ctx.fillStyle = outerGlow;
      ctx.beginPath();
      ctx.arc(x, y, radius * 3.1, 0, Math.PI * 2);
      ctx.fill();

      const bodyGrad = ctx.createRadialGradient(
        x - radius * 0.22,
        y - radius * 0.22,
        radius * 0.08,
        x,
        y,
        radius
      );
      bodyGrad.addColorStop(0, '#ffffff');
      bodyGrad.addColorStop(0.35, colorHex);
      bodyGrad.addColorStop(1, hexToRgba(colorHex, 0.92));

      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /* ==========================================
     INSTANT TOOLTIP CONTROLLER
     ========================================== */
  function initTooltipController() {
    const tooltipEl = document.getElementById('custom-tooltip');
    if (!tooltipEl) return () => {};

    let activeTarget = null;
    let showTimer = null;

    function positionTooltip(target) {
      const rect = target.getBoundingClientRect();
      const tipRect = tooltipEl.getBoundingClientRect();
      const gap = 10;
      const pad = 12;

      let left = rect.left + rect.width / 2 - tipRect.width / 2;
      left = clamp(left, pad, global.innerWidth - tipRect.width - pad);

      let top = rect.top - tipRect.height - gap;
      if (top < pad) {
        top = rect.bottom + gap;
      }
      top = clamp(top, pad, global.innerHeight - tipRect.height - pad);

      tooltipEl.style.left = `${Math.round(left)}px`;
      tooltipEl.style.top = `${Math.round(top)}px`;
    }

    function showFor(target) {
      const text = target.getAttribute('data-tooltip');
      if (!text) return;
      activeTarget = target;
      tooltipEl.textContent = text;
      tooltipEl.setAttribute('aria-hidden', 'false');
      tooltipEl.classList.add('visible');
      positionTooltip(target);
    }

    function hide() {
      if (showTimer) {
        clearTimeout(showTimer);
        showTimer = null;
      }
      activeTarget = null;
      tooltipEl.classList.remove('visible');
      tooltipEl.setAttribute('aria-hidden', 'true');
    }

    function handleEnter(event) {
      const target = event.target.closest('[data-tooltip]');
      if (!target) return;
      if (activeTarget === target) return;

      if (showTimer) clearTimeout(showTimer);
      showTimer = setTimeout(() => {
        showFor(target);
      }, 110);
    }

    function handleLeave(event) {
      if (!activeTarget) {
        if (showTimer) {
          clearTimeout(showTimer);
          showTimer = null;
        }
        return;
      }
      const related = event.relatedTarget;
      if (related && activeTarget.contains(related)) return;
      const nextTarget = related && related.closest ? related.closest('[data-tooltip]') : null;
      if (nextTarget === activeTarget) return;
      hide();
    }

    document.addEventListener('mouseover', handleEnter);
    document.addEventListener('mouseout', handleLeave);
    document.addEventListener('focusin', handleEnter);
    document.addEventListener('focusout', hide);
    global.addEventListener('scroll', hide, true);
    global.addEventListener('resize', hide);

    return () => {
      hide();
      document.removeEventListener('mouseover', handleEnter);
      document.removeEventListener('mouseout', handleLeave);
      document.removeEventListener('focusin', handleEnter);
      document.removeEventListener('focusout', hide);
      global.removeEventListener('scroll', hide, true);
      global.removeEventListener('resize', hide);
    };
  }

  /* ==========================================
     HOST MODE CONTROLLER
     ========================================== */
  function initHostMode() {
    const hostView = document.getElementById('host-view');
    const patientView = document.getElementById('patient-view');
    patientView.classList.add('hidden');
    hostView.classList.remove('hidden');

    const audio = new AudioEngine();
    audio.setVolume(0.5);
    audio.setEnabled(false);

    const state = {
      status: 'idle', // 'idle' | 'running' | 'stopping'
      speed: 1.2,
      autoStopPasses: 0,
      shape: 'orb',
      color: '#22c55e',
      soundMode: 'sweep',
      hz: 528,
      pitch: 'mid',
      passCount: 0,
      elapsedMs: 0,
      theta: 0,
      lastPeakIdx: 0,
      stopTargetTheta: 0
    };

    Object.assign(state, restoreSettings());
    let leavingPage = false;

    // DOM Elements
    const canvas = document.getElementById('host-preview-canvas');
    const statusBadge = document.getElementById('patient-status-badge');
    const statusText = document.getElementById('patient-status-text');
    const networkStatusEl = document.getElementById('network-status');
    const networkStatusText = document.getElementById('network-status-text');
    const networkRetryBtn = document.getElementById('network-retry-btn');
    const invitePreview = document.getElementById('invite-url-preview');
    const copyInviteBtn = document.getElementById('copy-invite-btn');
    const copyInviteLabel = document.getElementById('copy-invite-label');
    const newSessionBtn = document.getElementById('new-session-btn');

    const startStopBtn = document.getElementById('start-stop-btn');
    const startStopIcon = document.getElementById('start-stop-icon');
    const startStopLabel = document.getElementById('start-stop-label');
    const transportHintEl = document.getElementById('transport-hint');
    const localTestBadge = document.getElementById('local-test-badge');
    const presenceCheckBar = document.getElementById('presence-check-bar');
    const stillHereBtn = document.getElementById('still-here-btn');
    const presenceCountdownEl = document.getElementById('presence-countdown');
    const guardrailNoticeEl = document.getElementById('guardrail-notice');
    const resetCounterBtn = document.getElementById('reset-counter-btn');
    const passCountEl = document.getElementById('pass-count-value');
    const setTimerEl = document.getElementById('set-timer-value');

    const speedSlider = document.getElementById('speed-slider');
    const speedValueEl = document.getElementById('speed-value');
    const speedPresetBtns = document.querySelectorAll('[data-speed]');
    const autoStopBtns = document.querySelectorAll('#autostop-group [data-passes]');

    const shapeOrbBtn = document.getElementById('shape-orb-btn');
    const shapeLineBtn = document.getElementById('shape-line-btn');
    const colorSwatchBtns = document.querySelectorAll('#color-swatches [data-color]');

    const soundModeBtns = document.querySelectorAll('[data-sound-mode]');
    const hzControlBlock = document.getElementById('hz-control-block');
    const hzBtns = document.querySelectorAll('#hz-selector-group [data-hz]');
    const hzSlider = document.getElementById('hz-custom-slider');
    const hzInput = document.getElementById('hz-custom-input');
    const HZ_MIN = 100;
    const HZ_MAX = 2000;
    const hzToPos = (hz) => Math.round((Math.log(hz / HZ_MIN) / Math.log(HZ_MAX / HZ_MIN)) * 1000);
    const posToHz = (pos) => Math.round(HZ_MIN * Math.pow(HZ_MAX / HZ_MIN, pos / 1000));
    const pitchControlBlock = document.getElementById('pitch-control-block');
    const pitchBtns = document.querySelectorAll('#pitch-selector-group [data-pitch]');

    const hostAudioToggle = document.getElementById('host-audio-toggle');
    const previewToggleBtn = document.getElementById('preview-toggle-btn');
    const previewBar = document.getElementById('preview-bar');
    const previewBadge = document.getElementById('preview-badge');
    const previewApplyBtn = document.getElementById('preview-apply-btn');
    const previewCancelBtn = document.getElementById('preview-cancel-btn');
    const previewReplayBtn = null;
    const applyModePreviewBtn = document.getElementById('apply-mode-preview');
    const applyModeInstantBtn = document.getElementById('apply-mode-instant');
    const liveCanvas = document.getElementById('host-live-canvas');
    const stageWrapper = document.querySelector('.mini-stage-wrapper');
    const dualLabel = document.getElementById('dual-preview-label');
    const previewBarText = document.getElementById('preview-bar-text');
    const hostVolumeRow = document.getElementById('host-volume-row');
    const hostVolumeSlider = document.getElementById('host-volume-slider');

    const LOCAL_TEST_LIMIT_MS = 10000;
    const PRESENCE_MIN_MS = 40000;
    const PRESENCE_MAX_MS = 50000;
    const PRESENCE_GRACE_MS = 15000;

    let hostMonitorOn = false;

    // Önizleme: ayarlar yalnızca bu bilgisayarda denenir, "Uygula" ile katılımcıya gider.
    let previewOn = false;
    let live = null;
    let pvTheta = 0;
    let pvLastPeak = 0;
    // Kötüye kullanım önlemi: önizleme sınırsız oynatılamaz
    const PREVIEW_LIMIT_MS = 10000;
    const PREVIEW_COOLDOWN_MS = 3000;
    let pvWasDual = false;
    let pvPlaying = false;
    let pvRunMs = 0;
    let previewStartedAt = 0;
    let pvCooldownUntil = 0;
    let pvLabelShown = '';
    // Katılımcıda geçerli (canlı) ayarlar
    const L = () => sync.confirmed?.config || (previewOn && live ? live : state);
    const verification = document.getElementById('config-status');
    let verified = false;
    const previewDirty = () => previewOn && !sameSettings(state, live);
    let patientState = {
      connected: false,
      audioReady: false,
      sameBrowser: false
    };
    let runElapsedMs = 0;
    let runStartedAt = 0;
    let guardTimer = null;
    let previewTimer = null;
    let nextPresenceAtMs = 0;
    let presencePromptActive = false;
    let presenceDeadlineAtMs = 0;
    let lastPresenceSecShown = -1;
    let lastTestSecShown = -1;
    let noticeTimer = null;

    function randomPresenceIntervalMs() {
      return PRESENCE_MIN_MS + Math.random() * (PRESENCE_MAX_MS - PRESENCE_MIN_MS);
    }

    function showGuardrailNotice(message) {
      if (!guardrailNoticeEl) return;
      if (noticeTimer) {
        clearTimeout(noticeTimer);
        noticeTimer = null;
      }
      if (!message) {
        guardrailNoticeEl.classList.add('hidden');
        guardrailNoticeEl.textContent = '';
        return;
      }
      guardrailNoticeEl.textContent = message;
      guardrailNoticeEl.classList.remove('hidden');
      noticeTimer = setTimeout(() => {
        guardrailNoticeEl.classList.add('hidden');
        noticeTimer = null;
      }, 7000);
    }

    function resetPresenceCheck() {
      presencePromptActive = false;
      lastPresenceSecShown = -1;
      if (presenceCheckBar) {
        presenceCheckBar.classList.add('hidden');
      }
    }

    function confirmHostPresence() {
      if (!presencePromptActive || state.status !== 'running') return;
      checkGuardrails();
      if (state.status !== 'running') return;
      resetPresenceCheck();
      nextPresenceAtMs = runElapsedMs + randomPresenceIntervalMs();
    }

    const sync = new HostSyncManager({
      getTheta: () => state.theta,
      onDesired: saveSettings,
      onStart: beginPlayback,
      onStop: stopPlayback,
      onSessionEnded: () => {
        if (!leavingPage) clearSettings();
        invitePreview.textContent = 'Oturum kapandı. Yeni oturum oluşturun.';
        copyInviteBtn.disabled = true;
        verification.textContent = '';
        if (previewOn) cancelPreview();
      },
      onVerification: (status, reason, retained) => {
        verified = status === 'confirmed';
        const labels = {
          pending: 'Ayarlar doğrulanıyor…',
          confirmed: 'Katılımcı ayarları doğrulandı.',
          rejected: retained
            ? 'Yeni ayarlar uygulanamadı. Son geçerli ayarlar korundu.'
            : 'Yeni ayarlar uygulanamadı. Mevcut ayarlar doğrulanamadı.',
          timeout: 'Ayarlar doğrulanamadı. Akış durduruldu.'
        };
        verification.textContent = labels[status];
        if (status === 'rejected' || status === 'timeout') showGuardrailNotice(labels[status]);
        if (verified && !previewOn) syncAudioConfig();
        updateControlsUI();
      },
      onPatientStatusChange: (info) => {
        const wasConnected = patientState.connected;
        patientState = {
          connected: Boolean(info.connected),
          audioReady: Boolean(info.audioReady),
          sameBrowser: Boolean(info.sameBrowser)
        };
        const latencySuffix =
          !patientState.sameBrowser && typeof info.rttMs === 'number' ? ` · ${info.rttMs} ms` : '';

        if (!patientState.connected) {
          verified = false;
          verification.textContent = '';
          statusBadge.setAttribute('data-state', 'waiting');
          statusText.textContent = 'Katılımcı Bekleniyor';
          if (wasConnected && sync.session.open) {
            showGuardrailNotice('Katılımcı bağlantısı kesildiği için akış otomatik durduruldu.');
          }
        } else if (!patientState.audioReady) {
          statusBadge.setAttribute('data-state', 'connected');
          statusText.textContent = patientState.sameBrowser
            ? 'Test Sekmesi Bağlandı · Ses Bekleniyor'
            : 'Katılımcı Bağlandı · Ses Bekleniyor' + latencySuffix;
        } else {
          statusBadge.setAttribute('data-state', 'ready');
          statusText.textContent = patientState.sameBrowser
            ? 'Yerel Test Hazır · 10 sn Sınırı'
            : 'Katılımcı Hazır · Ses Açık' + latencySuffix;
        }

        updateControlsUI();
      },
      onNetworkStatusChange: (status, detail) => {
        if (!networkStatusEl) return;
        const errorMessages = {
          'unavailable-id': 'Bu oturum kimliği başka bir sekmede kullanılıyor. Sayfayı yenileyin.',
          network: 'Ağ hatası: sinyal sunucusuna ulaşılamıyor.',
          'server-error': 'Sinyal sunucusu hata verdi. Biraz sonra tekrar deneyin.',
          'socket-error': 'Sunucu bağlantısı (soket) hatası.',
          'socket-closed': 'Sunucu bağlantısı kapandı.',
          'browser-incompatible': 'Bu tarayıcı uzak bağlantıyı desteklemiyor.'
        };
        const map = {
          connecting: ['pending', 'Sinyal sunucusuna bağlanılıyor…', false],
          ready: ['ok', 'Sunucu bağlantısı hazır', false],
          timeout: ['error', 'Sunucuya 12 sn içinde bağlanılamadı. İnternetinizi kontrol edip tekrar deneyin.', true],
          disconnected: ['pending', 'Sunucu bağlantısı koptu, yeniden bağlanılıyor…', true],
          error: ['error', errorMessages[detail] || `Bağlantı hatası (${detail || 'bilinmiyor'}).`, true],
          'local-only': ['error', 'Uzak bağlantı kullanılamıyor; yalnızca aynı tarayıcıda test edilebilir.', false]
        };
        const entry = map[status];
        if (!entry) return;
        networkStatusEl.setAttribute('data-state', entry[0]);
        networkStatusText.textContent = entry[1];
        networkRetryBtn.classList.toggle('hidden', !entry[2]);
      }
    });

    if (networkRetryBtn) {
      listen(networkRetryBtn, 'click', () => sync.retryNetwork());
    }

    function refreshInviteUrl() {
      copyInviteBtn.disabled = true;
      try {
        sync.startNewSession(settingsOf(previewOn ? live : state));
        invitePreview.textContent = sync.getInviteUrl();
        copyInviteBtn.disabled = false;
        showGuardrailNotice('');
      } catch {
        sync.destroy({ notifyEnd: true });
        const message = typeof global.crypto?.getRandomValues !== 'function'
          ? 'Tarayıcınız güvenli oturum oluşturmayı desteklemiyor.'
          : 'Oturum oluşturulamadı.';
        invitePreview.textContent = message;
        networkStatusEl.setAttribute('data-state', 'error');
        networkStatusText.textContent = message + ' Yeni oturum oluşturmayı deneyin.';
        networkRetryBtn.classList.add('hidden');
        showGuardrailNotice(message);
      }
    }

    function syncAudioConfig() {
      const config = previewOn || state.status === 'idle' ? state : L();
      audio.setConfig(config);
      if (hostMonitorOn && state.status === 'running' && config.soundMode === 'sweep') audio.startSweep();
    }

    function updateControlsUI() {
      const runningOrStopping = state.status === 'running' || state.status === 'stopping';
      const isLocked = !patientState.connected && !runningOrStopping;

      startStopBtn.setAttribute('data-running', String(runningOrStopping));
      startStopBtn.setAttribute('data-locked', String(isLocked));
      startStopBtn.setAttribute('aria-disabled', String(isLocked));

      if (localTestBadge) {
        localTestBadge.classList.toggle('hidden', !(patientState.connected && patientState.sameBrowser));
      }

      if (isLocked) {
        startStopIcon.textContent = '🔒';
        startStopLabel.textContent = 'Katılımcı Bağlantısı Bekleniyor';
        startStopBtn.setAttribute(
          'data-tooltip',
          'Tek başına kontrolsüz kullanımı önlemek için akış yalnızca bir katılımcı oturuma bağlandığında başlatılabilir.'
        );
        if (transportHintEl) {
          transportHintEl.innerHTML =
            'Başlatmak için önce katılımcı bağlantısını paylaşın · Ayarları denemek için "Ayarları Önizle"';
        }
      } else if (sync.startPending) {
        startStopIcon.textContent = '■';
        startStopLabel.textContent = 'Başlatmayı İptal Et';
      } else if (state.status === 'running') {
        startStopIcon.textContent = '■';
        if (patientState.sameBrowser) {
          const remainSec = Math.max(0, Math.ceil((LOCAL_TEST_LIMIT_MS - runElapsedMs) / 1000));
          startStopLabel.textContent = `Durdur (Test · ${remainSec} sn)`;
        } else {
          startStopLabel.textContent = 'Durdur';
        }
        startStopBtn.setAttribute(
          'data-tooltip',
          'Görsel ve işitsel akışı durdurur; ışık yumuşakça ekranın ortasına dönüp durur.'
        );
        if (transportHintEl) {
          transportHintEl.innerHTML = patientState.sameBrowser
            ? 'Yerel ön izleme 10 saniye sonunda otomatik durur · Kısayol: <kbd>Boşluk</kbd>'
            : 'Kısayol: <kbd>Boşluk</kbd> ile durdur · Aktivite onayı çıktığında <kbd>Enter</kbd> ile onaylayın';
        }
      } else if (state.status === 'stopping') {
        startStopIcon.textContent = '■';
        startStopLabel.textContent = 'Merkeze Dönüyor...';
      } else {
        startStopIcon.textContent = '▶';
        startStopLabel.textContent = patientState.sameBrowser ? 'Testi Başlat (10 sn)' : 'Başlat';
        startStopBtn.setAttribute(
          'data-tooltip',
          patientState.sameBrowser
            ? 'Tek bilgisayarda en fazla 10 saniyelik ön izleme başlatır. Kesintisiz oturum için bağlantıyı farklı bir cihazda açın.'
            : 'Görsel ve işitsel akışı başlatır. Uzun turlarda 40–50 sn aralıklarla yönetici aktivite onayı sorulur.'
        );
        if (transportHintEl) {
          transportHintEl.innerHTML = patientState.sameBrowser
            ? 'Aynı tarayıcıda 10 saniye test modu aktif · Kısayol: <kbd>Boşluk</kbd>'
            : 'Kısayol: <kbd>Boşluk</kbd> tuşu ile başlatıp durdurabilirsiniz';
        }
      }

      passCountEl.textContent = String(state.passCount);
      setTimerEl.textContent = formatDuration(state.elapsedMs);

      speedSlider.value = String(state.speed);
      speedValueEl.textContent = `${state.speed.toFixed(1)} geçiş/sn`;

      speedPresetBtns.forEach((btn) => {
        const presetVal = parseFloat(btn.getAttribute('data-speed'));
        btn.classList.toggle('active', Math.abs(presetVal - state.speed) < 0.05);
      });

      autoStopBtns.forEach((btn) => {
        const passes = parseInt(btn.getAttribute('data-passes'), 10);
        btn.classList.toggle('active', passes === state.autoStopPasses);
      });

      shapeOrbBtn.classList.toggle('active', state.shape === 'orb');
      shapeLineBtn.classList.toggle('active', state.shape === 'line');

      colorSwatchBtns.forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-color') === state.color);
      });

      soundModeBtns.forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-sound-mode') === state.soundMode);
      });

      const showHz = state.soundMode === 'sweep' || state.soundMode === 'pulse';
      const showPitch = state.soundMode === 'click' || state.soundMode === 'ticktock';
      hzControlBlock.classList.toggle('hidden', !showHz);
      pitchControlBlock.classList.toggle('hidden', !showPitch);

      hzBtns.forEach((btn) => {
        btn.classList.toggle('active', parseInt(btn.getAttribute('data-hz'), 10) === state.hz);
      });
      if (hzSlider && document.activeElement !== hzSlider) hzSlider.value = String(hzToPos(state.hz));
      if (hzInput && document.activeElement !== hzInput) hzInput.value = String(state.hz);

      pitchBtns.forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-pitch') === state.pitch);
      });
      updatePreviewUI();
    }

    // Ayar değişince: 'preview' (önce önizle) | 'instant' (hemen uygula). Hiçbir şey saklanmaz.
    let applyMode = 'preview';
    const isPlayingNow = () => state.status === 'running' || state.status === 'stopping';
    function setApplyMode(mode) {
      if (mode === applyMode) return;
      applyMode = mode;
      if (mode === 'instant' && previewOn && isDual()) applyPreview();
      if (applyModePreviewBtn && applyModeInstantBtn) {
        applyModePreviewBtn.classList.toggle('active', mode === 'preview');
        applyModeInstantBtn.classList.toggle('active', mode === 'instant');
        applyModePreviewBtn.setAttribute('aria-checked', String(mode === 'preview'));
        applyModeInstantBtn.setAttribute('aria-checked', String(mode === 'instant'));
      }
      updateControlsUI();
    }

    function updatePreviewUI() {
      const dual = isDual();
      if (previewToggleBtn) {
        previewToggleBtn.setAttribute('aria-pressed', String(previewOn));
        const instantLock = applyMode === 'instant' && isPlayingNow();
        previewToggleBtn.disabled = instantLock || (!isPlayingNow() && !previewOn && performance.now() < pvCooldownUntil);
        previewToggleBtn.setAttribute(
          'data-tooltip',
          instantLock
            ? "'Hemen uygula' modunda değişiklikler zaten canlı. Önizlemek için 'Ayar değişince: Önce önizle' seçin."
            : 'Ayarları yalnızca kendi ekranınızda dener; katılımcı etkilenmez.'
        );
        if (!previewOn || dual) {
          pvLabelShown = '';
          previewToggleBtn.textContent = previewOn ? 'Önizlemeyi Kapat' : 'Ayarları Önizle';
        }
      }
      if (previewBar) previewBar.classList.toggle('hidden', !dual);
      if (previewBarText) {
        previewBarText.textContent =
          'Canlı akış sürerken taslak ayarı deneyin. "Uygula" katılımcıya yumuşak geçişle ulaşır.';
      }
      if (previewBadge) previewBadge.classList.toggle('hidden', !previewOn || dual);
      const livePill = document.getElementById('stage-live-pill');
      if (livePill) livePill.textContent = previewOn ? 'Önizleme' :
        (verified && isPlayingNow() ? 'Canlı Ön İzleme' : 'Yerel Ön İzleme');
      if (dualLabel) dualLabel.textContent = verified ? 'Katılımcıya Görünen' : 'Son Doğrulanan Ayarlar';
      if (previewApplyBtn) {
        previewApplyBtn.disabled = !previewDirty();
        previewApplyBtn.textContent = 'Katılımcıya Uygula';
      }
    }

    // Katılımcıya bir şey oynatılırken: canlı + önizleme yan yana ("Buradayım" denetimi zaten çalışır)
    const isDual = () => previewOn && (state.status === 'running' || state.status === 'stopping');

    // Akış başlamışken bir ayar değişirse çift görünüm kendiliğinden açılır
    function beforeSettingChange() {
      if (applyMode === 'instant') return;
      if (!previewOn && (state.status === 'running' || state.status === 'stopping')) {
        setPreview(true);
      }
    }

    function setPreview(on) {
      if (on === previewOn) return;
      if (on) {
        const playing = state.status === 'running' || state.status === 'stopping';
        if (!playing && performance.now() < pvCooldownUntil) return;
        live = settingsOf(state);
        previewOn = true;
        pvWasDual = playing;
        pvPlaying = true;
        if (!playing) limitPreview();
        pvTheta = 0;
        pvLastPeak = 0;
      } else {
        previewOn = false;
        pvPlaying = false;
        live = null;
      }
      updateControlsUI();
    }

    function limitPreview() {
      clearTimeout(previewTimer);
      pvRunMs = 0;
      previewStartedAt = performance.now();
      previewTimer = setTimeout(() => {
        if (previewOn && !isDual()) cancelPreviewKeep();
      }, PREVIEW_LIMIT_MS);
    }

    function afterPreviewEnds() {
      clearTimeout(previewTimer);
      if (pvPlaying && !pvWasDual) pvCooldownUntil = performance.now() + PREVIEW_COOLDOWN_MS;
      pvPlaying = false;
      syncAudioConfig();
      if (state.status !== 'running') audio.stopSweep();
      updateControlsUI();
    }

    function cancelPreview() {
      if (!previewOn) return;
      Object.assign(state, live);
      previewOn = false;
      live = null;
      afterPreviewEnds();
    }

    function applyPreview() {
      if (!previewOn) return;
      previewOn = false;
      live = null;
      afterPreviewEnds();
      broadcastUpdate();
    }

    function broadcastUpdate() {
      if (!previewOn) sync.update(settingsOf(state));
    }

    function startStimulation() {
      if (!patientState.connected) {
        showGuardrailNotice('Akışı başlatmak için önce bir katılımcının oturuma bağlanması gerekir.');
        return;
      }
      if (previewOn) applyPreview();
      if (hostMonitorOn) audio.unlock();
      sync.start(settingsOf(state));
      updateControlsUI();
    }

    function beginPlayback() {
      wakeLockWanted = true;
      requestWakeLock();
      showGuardrailNotice('');
      resetPresenceCheck();
      runElapsedMs = 0;
      lastTestSecShown = -1;
      nextPresenceAtMs = randomPresenceIntervalMs();
      state.status = 'running';
      runStartedAt = performance.now();
      guardTimer = setInterval(checkGuardrails, 250);
      syncAudioConfig();
      updateControlsUI();
    }

    function stopPlayback(immediate) {
      clearInterval(guardTimer);
      resetPresenceCheck();
      wakeLockWanted = false;
      releaseWakeLock();
      if (immediate) {
        state.status = 'idle';
        state.theta = state.lastPeakIdx = 0;
        if (previewOn) cancelPreview();
        audio.stopNow();
      } else if (state.status === 'running') {
        state.status = 'stopping';
        state.stopTargetTheta = Math.ceil(state.theta / Math.PI) * Math.PI;
        audio.stopSweep();
      }
      updateControlsUI();
    }

    function initiateStop(reasonMessage = '') {
      sync.stop(true, false);
      if (reasonMessage) showGuardrailNotice(reasonMessage);
    }

    function toggleStartStop() {
      if (sync.startPending || state.status === 'running') {
        initiateStop();
      } else if (state.status === 'idle' || state.status === 'stopping') {
        startStimulation();
      }
    }

    if (stillHereBtn) {
      listen(stillHereBtn, 'click', confirmHostPresence);
    }

    // Event Listeners
    listen(copyInviteBtn, 'click', async () => {
      const url = sync.getInviteUrl();
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
      } catch (err) {
        const tmp = document.createElement('textarea');
        tmp.value = url;
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand('copy');
        document.body.removeChild(tmp);
      }
      copyInviteBtn.classList.add('btn-copied');
      copyInviteLabel.textContent = 'Kopyalandı!';
      setTimeout(() => {
        copyInviteBtn.classList.remove('btn-copied');
        copyInviteLabel.textContent = 'Davet Bağlantısını Kopyala';
      }, 2000);
    });

    listen(newSessionBtn, 'click', () => {
      if (previewOn) cancelPreview();
      setApplyMode('preview');
      state.passCount = 0;
      state.elapsedMs = 0;
      refreshInviteUrl();
      updateControlsUI();
    });

    listen(startStopBtn, 'click', toggleStartStop);
    if (applyModePreviewBtn) listen(applyModePreviewBtn, 'click', () => setApplyMode('preview'));
    if (applyModeInstantBtn) listen(applyModeInstantBtn, 'click', () => setApplyMode('instant'));
    if (previewToggleBtn) {
      listen(previewToggleBtn, 'click', () => {
        if (previewOn) {
          if (state.status === 'idle') cancelPreviewKeep();
          else cancelPreview();
        } else setPreview(true);
      });
    }
    if (previewApplyBtn) {
      listen(previewApplyBtn, 'click', () => {
        if (state.status === 'idle' || !previewDirty()) cancelPreviewKeep();
        else applyPreview();
      });
    }
    if (previewCancelBtn) listen(previewCancelBtn, 'click', cancelPreview);
    if (previewReplayBtn) listen(previewReplayBtn, 'click', () => {});
    // Oturum başlamamışken "Hazır" = ayarları koru, önizlemeyi kapat
    function cancelPreviewKeep() {
      if (!previewOn) return;
      previewOn = false;
      live = null;
      afterPreviewEnds();
    }

    listen(resetCounterBtn, 'click', () => {
      state.passCount = 0;
      state.elapsedMs = 0;
      updateControlsUI();
      broadcastUpdate();
    });

    listen(speedSlider, 'input', () => {
      beforeSettingChange();
      state.speed = parseFloat(speedSlider.value);
      updateControlsUI();
      broadcastUpdate();
    });

    speedPresetBtns.forEach((btn) => {
      listen(btn, 'click', () => {
        beforeSettingChange();
        state.speed = parseFloat(btn.getAttribute('data-speed'));
        updateControlsUI();
        broadcastUpdate();
      });
    });

    autoStopBtns.forEach((btn) => {
      listen(btn, 'click', () => {
        beforeSettingChange();
        state.autoStopPasses = parseInt(btn.getAttribute('data-passes'), 10);
        updateControlsUI();
        broadcastUpdate();
      });
    });

    listen(shapeOrbBtn, 'click', () => {
      beforeSettingChange();
      state.shape = 'orb';
      updateControlsUI();
      broadcastUpdate();
    });

    listen(shapeLineBtn, 'click', () => {
      beforeSettingChange();
      state.shape = 'line';
      updateControlsUI();
      broadcastUpdate();
    });

    colorSwatchBtns.forEach((btn) => {
      listen(btn, 'click', () => {
        beforeSettingChange();
        state.color = btn.getAttribute('data-color');
        updateControlsUI();
        broadcastUpdate();
      });
    });

    soundModeBtns.forEach((btn) => {
      listen(btn, 'click', () => {
        beforeSettingChange();
        state.soundMode = btn.getAttribute('data-sound-mode');
        syncAudioConfig();
        updateControlsUI();
        broadcastUpdate();
      });
    });

    hzBtns.forEach((btn) => {
      listen(btn, 'click', () => {
        beforeSettingChange();
        state.hz = parseInt(btn.getAttribute('data-hz'), 10);
        syncAudioConfig();
        updateControlsUI();
        broadcastUpdate();
      });
    });

    const applyCustomHz = (hz) => {
      if (!Number.isFinite(hz)) return;
      beforeSettingChange();
      state.hz = Math.min(HZ_MAX, Math.max(HZ_MIN, Math.round(hz)));
      syncAudioConfig();
      updateControlsUI();
      broadcastUpdate();
    };
    if (hzSlider) {
      listen(hzSlider, 'input', () => applyCustomHz(posToHz(Number(hzSlider.value))));
    }
    if (hzInput) {
      listen(hzInput, 'change', () => {
        applyCustomHz(Number(hzInput.value));
        hzInput.value = String(state.hz);
      });
    }

    pitchBtns.forEach((btn) => {
      listen(btn, 'click', () => {
        beforeSettingChange();
        state.pitch = btn.getAttribute('data-pitch');
        syncAudioConfig();
        updateControlsUI();
        broadcastUpdate();
      });
    });

    listen(hostAudioToggle, 'click', async () => {
      hostMonitorOn = !hostMonitorOn;
      hostAudioToggle.setAttribute('aria-checked', String(hostMonitorOn));
      hostAudioToggle.setAttribute('aria-pressed', String(hostMonitorOn));
      hostVolumeRow.classList.toggle('disabled', !hostMonitorOn);

      if (hostMonitorOn) {
        await audio.unlock();
        if (!hostMonitorOn || !sync.session?.open) return;
        audio.setVolume(parseFloat(hostVolumeSlider.value));
        audio.setEnabled(true);
        syncAudioConfig();
      } else {
        audio.setEnabled(false);
      }
    });

    listen(hostVolumeSlider, 'input', () => {
      audio.setVolume(parseFloat(hostVolumeSlider.value));
    });

    // Keyboard shortcuts: Spacebar toggles Start/Stop; Enter confirms presence check
    function handleKeyDown(event) {
      if (event.code === 'Enter' && presencePromptActive) {
        event.preventDefault();
        confirmHostPresence();
        return;
      }
      if (event.code === 'Space') {
        const tag = event.target && event.target.tagName ? event.target.tagName.toUpperCase() : '';
        if (tag === 'TEXTAREA' || (tag === 'INPUT' && event.target.type !== 'range')) {
          return;
        }
        event.preventDefault();
        toggleStartStop();
      }
    }
    listen(document, 'keydown', handleKeyDown);

    function checkGuardrails() {
      if (state.status !== 'running') return;
      runElapsedMs = performance.now() - runStartedAt;
      // Guardrail 1: 10-second cap for same-browser local testing
      if (state.status === 'running' && patientState.sameBrowser) {
        const remainTestSec = Math.max(0, Math.ceil((LOCAL_TEST_LIMIT_MS - runElapsedMs) / 1000));
        if (remainTestSec !== lastTestSecShown) {
          lastTestSecShown = remainTestSec;
          startStopLabel.textContent = `Durdur (Test · ${remainTestSec} sn)`;
        }
        if (runElapsedMs >= LOCAL_TEST_LIMIT_MS) {
          initiateStop('Yerel tek bilgisayar ön izlemesi 10 saniye sonunda otomatik durduruldu.');
        }
      }

      // Guardrail 2: Random 40–50s "Buradayım" host presence check on remote sessions
      if (state.status === 'running' && !patientState.sameBrowser) {
        if (!presencePromptActive && runElapsedMs >= nextPresenceAtMs) {
          presencePromptActive = true;
          presenceDeadlineAtMs = nextPresenceAtMs + PRESENCE_GRACE_MS;
          lastPresenceSecShown = -1;
          if (presenceCheckBar) {
            presenceCheckBar.classList.remove('hidden');
          }
        }

        if (presencePromptActive) {
          const remainPresenceSec = Math.max(
            0,
            Math.ceil((presenceDeadlineAtMs - runElapsedMs) / 1000)
          );
          if (remainPresenceSec !== lastPresenceSecShown) {
            lastPresenceSecShown = remainPresenceSec;
            if (presenceCountdownEl) {
              presenceCountdownEl.textContent = String(remainPresenceSec);
            }
          }
          if (runElapsedMs >= presenceDeadlineAtMs) {
            initiateStop('Yönetici aktivite onayı alınmadığı için akış otomatik durduruldu.');
          }
        }
      }

    }

    // Animation loop
    let lastTime = performance.now();
    let lastTimerDisplayedSec = -1;
    let rafId = null;

    function tick(now) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      if (state.status === 'running') {
        sync.checkHealth();
        checkGuardrails();
      }

      if (state.status === 'running') {
        const dtMs = dt * 1000;
        state.elapsedMs += dtMs;

        state.theta += Math.PI * L().speed * dt;

        // Katılımcı akışı kendi saatiyle sürdürür; yönetici ekranı onun konumuna yetişir.
        const rep = sync.patientReport;
        if (rep && rep.status === 'running' && performance.now() - rep.at < 4000) {
          const ageSec = (performance.now() - rep.at) / 1000 + (sync.rttMs || 0) / 2000;
          const target = rep.theta + Math.PI * L().speed * ageSec;
          const diff = target - state.theta;
          if (Math.abs(diff) > 1) {
            state.theta = target;
            state.lastPeakIdx = Math.floor((state.theta + Math.PI / 2) / Math.PI);
          } else {
            state.theta += diff * Math.min(1, dt * 3);
          }
        }

        const peakIdx = Math.floor((state.theta + Math.PI / 2) / Math.PI);
        if (peakIdx > state.lastPeakIdx) {
          state.lastPeakIdx = peakIdx;
          state.passCount += 1;
          passCountEl.textContent = String(state.passCount);

          const side = peakIdx % 2 === 1 ? 1 : -1;
          if (hostMonitorOn && !previewOn) {
            audio.triggerEdge(side);
          }

          if (L().autoStopPasses > 0 && state.passCount >= L().autoStopPasses) {
            initiateStop();
          }
        }

        const currentSec = Math.floor(state.elapsedMs / 1000);
        if (currentSec !== lastTimerDisplayedSec) {
          lastTimerDisplayedSec = currentSec;
          setTimerEl.textContent = formatDuration(state.elapsedMs);
        }

        if (hostMonitorOn && !previewOn && L().soundMode === 'sweep' && state.status === 'running') {
          audio.updateSweep(Math.sin(state.theta), L().hz);
        }
      } else if (state.status === 'stopping') {
        const returnSpeed = Math.max(0.9, L().speed);
        const step = Math.PI * returnSpeed * dt;
        const remaining = state.stopTargetTheta - state.theta;

        if (remaining <= step || Math.abs(remaining) < 0.01) {
          state.theta = 0;
          state.lastPeakIdx = 0;
          state.status = 'idle';
          audio.stopSweep();
          updateControlsUI();
          broadcastUpdate();
        } else {
          state.theta += step;
        }
      }

      if (previewOn) {
        // Taslak ayarların yerel önizlemesi (katılımcıya gönderilmez)
        const dual = isDual();
        if (dual !== pvWasDual) {
          pvWasDual = dual;
          // Oturum bitince sınırlı moda geç: 10 sn'yi yeniden say
          if (!dual) {
            limitPreview();
            pvPlaying = true;
          }
        }
        if (dual && !pvPlaying) pvPlaying = true;
        if (pvPlaying) {
          pvRunMs = performance.now() - previewStartedAt;
          pvTheta += Math.PI * state.speed * dt;
          const pvPeak = Math.floor((pvTheta + Math.PI / 2) / Math.PI);
          if (pvPeak > pvLastPeak) {
            pvLastPeak = pvPeak;
            if (hostMonitorOn) audio.triggerEdge(pvPeak % 2 === 1 ? 1 : -1);
          }
          if (hostMonitorOn) {
            if (state.soundMode === 'sweep') {
              audio.startSweep();
              audio.updateSweep(Math.sin(pvTheta), state.hz);
            } else if (audio.sweepNodes) {
              audio.stopSweep();
            }
          }
          if (!dual && pvRunMs >= PREVIEW_LIMIT_MS) {
            // 10 sn doldu: önizleme kapanır, ayarlar korunur, kısa bekleme başlar
            cancelPreviewKeep();
            return void (rafId = global.requestAnimationFrame(tick));
          }
        }
        if (liveCanvas) {
          liveCanvas.classList.toggle('hidden', !dual);
          stageWrapper.classList.toggle('dual', dual);
          if (dualLabel) dualLabel.classList.toggle('hidden', !dual);
          if (dual) {
            renderStimulus(liveCanvas, Math.sin(state.theta), L().shape, L().color, true);
          }
        }
        renderStimulus(canvas, pvPlaying ? Math.sin(pvTheta) : 0, state.shape, state.color, true);
        if (previewToggleBtn && !dual) {
          const label = `Önizlemeyi Durdur (${Math.max(0, Math.ceil((PREVIEW_LIMIT_MS - pvRunMs) / 1000))} sn)`;
          if (label !== pvLabelShown) {
            pvLabelShown = label;
            previewToggleBtn.textContent = label;
          }
        }
      } else {
        if (previewToggleBtn && !isDual()) {
          const cd = Math.ceil((pvCooldownUntil - performance.now()) / 1000);
          const label = cd > 0 ? `Ayarları Önizle (${cd} sn)` : 'Ayarları Önizle';
          if (label !== pvLabelShown) {
            pvLabelShown = label;
            previewToggleBtn.textContent = label;
            const idleLock = cd > 0 && state.status === 'idle';
            previewToggleBtn.disabled = idleLock || (applyMode === 'instant' && isPlayingNow());
          }
        }
        if (liveCanvas && !liveCanvas.classList.contains('hidden')) {
          liveCanvas.classList.add('hidden');
          stageWrapper.classList.remove('dual');
          if (dualLabel) dualLabel.classList.add('hidden');
          pvWasDual = false;
        }
        const xNorm = state.status === 'idle' ? 0 : Math.sin(state.theta);
        const display = isPlayingNow() ? L() : state;
        renderStimulus(canvas, xNorm, display.shape, display.color, true);
      }

      rafId = global.requestAnimationFrame(tick);
    }

    global.__avDebug = () => ({ role: 'host', ...state, previewOn, pvPlaying, applyMode });
    refreshInviteUrl();
    syncAudioConfig();
    updateControlsUI();
    rafId = global.requestAnimationFrame(tick);

    return (pageHide = false) => {
      leavingPage = pageHide;
      if (rafId) global.cancelAnimationFrame(rafId);
      clearTimeout(previewTimer);
      clearInterval(guardTimer);
      if (noticeTimer) clearTimeout(noticeTimer);
      audio.setEnabled(false);
      sync.destroy({ notifyEnd: true });
    };
  }

  /* ==========================================
     PATIENT FULLSCREEN VIEW CONTROLLER
     ========================================== */
  function initPatientMode(sessionId) {
    const hostView = document.getElementById('host-view');
    const patientView = document.getElementById('patient-view');
    hostView.classList.add('hidden');
    patientView.classList.remove('hidden');

    const audio = new AudioEngine();
    audio.setVolume(0.7);
    audio.setEnabled(false);

    const state = {
      status: 'idle',
      speed: 1.2,
      speedEff: 1.2,
      autoStopPasses: 0,
      shape: 'orb',
      color: '#22c55e',
      soundMode: 'sweep',
      hz: 528,
      pitch: 'mid',
      theta: 0,
      lastPeakIdx: 0,
      stopTargetTheta: 0
    };

    const stopBtn = document.getElementById('patient-stop-btn');
    let audioTestLabelTimer;
    let resetAudioTestLabel;
    let audioTestUiGeneration = 0;
    stopBtn.classList.add('hidden');
    const canvas = document.getElementById('patient-canvas');
    const welcomeCard = document.getElementById('patient-welcome-card');
    const lockedCard = document.getElementById('patient-locked-card');
    const endedCard = document.getElementById('patient-ended-card');

    const testLeftBtn = document.getElementById('patient-test-left-btn');
    const testRightBtn = document.getElementById('patient-test-right-btn');
    const joinBtn = document.getElementById('patient-join-btn');
    const welcomeStatusEl = document.getElementById('patient-welcome-status');

    const controlsBar = document.getElementById('patient-controls');
    const connDot = document.getElementById('patient-conn-dot');
    const connText = document.getElementById('patient-conn-text');
    const volumeSlider = document.getElementById('patient-volume-slider');
    const barTestBtn = document.getElementById('patient-bar-test-btn');
    const fullscreenBtn = document.getElementById('patient-fullscreen-btn');

    let hasJoined = false;
    let hideControlsTimer = null;

    function revealControlsAndScheduleHide() {
      if (!hasJoined) return;
      controlsBar.classList.remove('auto-hidden');
      if (hideControlsTimer) {
        clearTimeout(hideControlsTimer);
        hideControlsTimer = null;
      }
      if (state.status === 'running') {
        hideControlsTimer = setTimeout(() => {
          if (hasJoined && state.status === 'running') {
            controlsBar.classList.add('auto-hidden');
          }
        }, 2200);
      }
    }

    function getAppliedSettings() {
      return { ...settingsOf(state), soundMode: audio.soundMode, hz: audio.hz, pitch: audio.pitch };
    }

    function applySettings(config) {
      const previous = settingsOf(state);
      try {
        audio.setConfig(config);
        const accepted = { ...config, soundMode: audio.soundMode, hz: audio.hz, pitch: audio.pitch };
        if (!sameSettings(config, accepted)) throw new Error('Ses ayarları uygulanamadı.');
        if (hasJoined && state.status === 'running' && config.soundMode === 'sweep' &&
            previous.soundMode !== 'sweep') audio.startSweep();
        Object.assign(state, accepted);
        if (state.status === 'idle') state.speedEff = state.speed;
        return getAppliedSettings();
      } catch (error) {
        let restored = false;
        try {
          audio.setConfig(previous);
          if (hasJoined && state.status === 'running' && previous.soundMode === 'sweep') audio.startSweep();
          Object.assign(state, previous);
          if (state.status === 'idle') state.speedEff = state.speed;
          restored = sameSettings(previous, getAppliedSettings());
        } catch {
          // An unsuccessful restoration cannot establish the prior settings.
        }
        const failure = new Error('Ayarlar uygulanamadı.', { cause: error });
        failure.previousSettingsRestored = restored;
        throw failure;
      }
    }

    function beginPlayback(theta, oneWayMs) {
      if (state.status === 'idle') {
        state.theta = theta + Math.PI * state.speed * oneWayMs / 1000;
        state.lastPeakIdx = Math.floor((state.theta + Math.PI / 2) / Math.PI);
      }
      state.status = 'running';
      wakeLockWanted = true;
      requestWakeLock();
      stopBtn.classList.remove('hidden');
      if (hasJoined && state.soundMode === 'sweep') audio.startSweep();
      revealControlsAndScheduleHide();
    }

    function clearAudioTestLabel() {
      audioTestUiGeneration++;
      clearTimeout(audioTestLabelTimer);
      audioTestLabelTimer = null;
      resetAudioTestLabel?.();
      resetAudioTestLabel = null;
    }

    function cancelAudioTest() {
      clearAudioTestLabel();
      audio.cancelAudioTest();
    }

    async function runAudioTest(button, channel, activeLabel, idleLabel, duration) {
      if (!sync.session.open) return;
      clearAudioTestLabel();
      const generation = audioTestUiGeneration;
      const played = await audio.playChannelTest(channel);
      if (!played || generation !== audioTestUiGeneration || !sync.session.open) return;
      button.textContent = activeLabel;
      resetAudioTestLabel = () => { button.textContent = idleLabel; };
      audioTestLabelTimer = setTimeout(clearAudioTestLabel, duration);
      revealControlsAndScheduleHide();
    }

    function stopPlayback(immediate) {
      wakeLockWanted = false;
      releaseWakeLock();
      cancelAudioTest();
      if (!immediate && state.status === 'running') {
        state.status = 'stopping';
        state.stopTargetTheta = Math.ceil(state.theta / Math.PI) * Math.PI;
        audio.stopSweep();
      } else {
        state.status = 'idle';
        state.theta = state.lastPeakIdx = 0;
        audio.stopNow();
      }
      stopBtn.classList.add('hidden');
      revealControlsAndScheduleHide();
    }

    const sync = new ClientSyncManager({
      sessionId,
      applySettings,
      getAppliedSettings,
      onStart: beginPlayback,
      onStop: stopPlayback,
      getLocalProgress: () => ({ theta: state.theta, status: state.status }),
      onConnectionStatus: (connState, detail) => {
        if (connState === 'connected') {
          welcomeStatusEl.textContent = 'Yönetici oturumuna bağlanıldı. Hazır olduğunuzda katılabilirsiniz.';
          connDot.style.backgroundColor = 'var(--accent)';
          connText.textContent = 'Bağlı';
        } else if (connState === 'connecting') {
          welcomeStatusEl.textContent = 'Yönetici oturumuna bağlanılıyor...';
          connDot.style.backgroundColor = 'var(--warning)';
          connText.textContent = 'Bağlanıyor';
        } else if (connState === 'timeout') {
          const hints = {
            'peer-unavailable': 'Oturum bulunamadı. Yönetici sayfası kapalı olabilir veya link eski; yöneticiden yeni link isteyin.',
            network: 'Ağ hatası: sinyal sunucusuna ulaşılamıyor. İnternetinizi kontrol edin.'
          };
          welcomeStatusEl.textContent =
            (hints[detail] || 'Yöneticiye 15 sn içinde bağlanılamadı.') + ' Otomatik olarak yeniden denenmeye devam ediliyor.';
          connDot.style.backgroundColor = 'var(--danger)';
          connText.textContent = 'Bağlantı Kurulamadı';
        } else if (connState === 'locked') {
          welcomeStatusEl.textContent = 'Bu oturum şu anda dolu.';
          connDot.style.backgroundColor = 'var(--danger)';
          connText.textContent = 'Oturum Dolu';
        } else if (connState === 'ended') {
          connDot.style.backgroundColor = 'var(--danger)';
          connText.textContent = 'Oturum Kapandı';
        }
      },
      onLocked: () => {
        welcomeCard.classList.add('hidden');
        controlsBar.classList.add('hidden');
        lockedCard.classList.remove('hidden');
        audio.setEnabled(false);
      },
      onSessionEnded: () => {
        welcomeCard.classList.add('hidden');
        controlsBar.classList.add('hidden');
        endedCard.classList.remove('hidden');
        state.status = 'idle';
        state.theta = 0;
        audio.setEnabled(false);
      }
    });

    listen(stopBtn, 'click', () => sync.stop());
    welcomeCard.classList.remove('hidden');
    endedCard.classList.add('hidden');
    lockedCard.classList.add('hidden');
    controlsBar.classList.add('hidden');
    sync.connect();
    global.__avDebug = () => ({ role: 'patient', ...state });

    listen(testLeftBtn, 'click', () =>
      runAudioTest(testLeftBtn, 'left', '◄ Sol Çalıyor...', '◄ Sol Kulaklık', 900));

    listen(testRightBtn, 'click', () =>
      runAudioTest(testRightBtn, 'right', 'Sağ Çalıyor... ►', 'Sağ Kulaklık ►', 900));

    listen(joinBtn, 'click', async () => {
      await audio.unlock();
      if (!sync.session.open) return;
      audio.setVolume(parseFloat(volumeSlider.value));
      audio.setEnabled(true);
      audio.setConfig({
        soundMode: state.soundMode,
        hz: state.hz,
        pitch: state.pitch
      });

      hasJoined = true;
      welcomeCard.classList.add('hidden');
      controlsBar.classList.remove('hidden');

      sync.audioReady = audio.isUnlocked();

      if (state.status === 'running' && state.soundMode === 'sweep') {
        audio.startSweep();
      }
      revealControlsAndScheduleHide();
    });

    listen(volumeSlider, 'input', () => {
      audio.setVolume(parseFloat(volumeSlider.value));
      revealControlsAndScheduleHide();
    });

    listen(barTestBtn, 'click', () =>
      runAudioTest(barTestBtn, 'both', 'Sol ► Sağ...', 'Sol / Sağ Test', 1200));

    listen(fullscreenBtn, 'click', async () => {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        } else {
          await document.exitFullscreen();
        }
      } catch (err) {
        // Fullscreen may be blocked in non-interactive iframe
      }
      revealControlsAndScheduleHide();
    });

    function onFullscreenChange() {
      fullscreenBtn.textContent = document.fullscreenElement ? 'Tam Ekrandan Çık' : 'Tam Ekran';
    }
    listen(document, 'fullscreenchange', onFullscreenChange);

    // Reveal floating controls on user pointer/touch activity
    ['mousemove', 'pointerdown', 'touchstart'].forEach((evt) => {
      listen(patientView, evt, revealControlsAndScheduleHide, { passive: true });
    });

    // Animation loop
    let lastTime = performance.now();
    let rafId = null;

    function tick(now) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      if (state.status === 'running') sync.checkHealth();

      if (state.status === 'running') {
        // Hız değişimlerini 0.5–1 sn'de yumuşakça uygula
        state.speedEff += (state.speed - state.speedEff) * Math.min(1, dt / 0.35);
        state.theta += Math.PI * state.speedEff * dt;
        const peakIdx = Math.floor((state.theta + Math.PI / 2) / Math.PI);
        if (peakIdx > state.lastPeakIdx) {
          state.lastPeakIdx = peakIdx;
          const side = peakIdx % 2 === 1 ? 1 : -1;
          if (hasJoined) {
            audio.triggerEdge(side);
          }
        }
        if (hasJoined && state.soundMode === 'sweep') {
          audio.updateSweep(Math.sin(state.theta), state.hz);
        }
      } else if (state.status === 'stopping') {
        const returnSpeed = Math.max(0.9, state.speedEff);
        const step = Math.PI * returnSpeed * dt;
        const remaining = state.stopTargetTheta - state.theta;
        if (remaining <= step || Math.abs(remaining) < 0.01) {
          state.theta = 0;
          state.lastPeakIdx = 0;
          state.status = 'idle';
          audio.stopSweep();
          revealControlsAndScheduleHide();
        } else {
          state.theta += step;
        }
      }

      const xNorm = state.status === 'idle' ? 0 : Math.sin(state.theta);
      renderStimulus(canvas, xNorm, state.shape, state.color, false);

      rafId = global.requestAnimationFrame(tick);
    }

    rafId = global.requestAnimationFrame(tick);

    return () => {
      if (rafId) global.cancelAnimationFrame(rafId);
      cancelAudioTest();
      if (hideControlsTimer) clearTimeout(hideControlsTimer);
      audio.setEnabled(false);
      sync.destroy();
    };
  }

  /* ==========================================
     BOOTSTRAP & ROUTER
     ========================================== */
  function parseSessionId() {
    const match = global.location.hash.match(/^#oturum=([a-z0-9]+)$/i);
    return match ? match[1] : null;
  }

  let cleanupTooltip = null;
  let cleanupMode = null;
  let handlers;

  function listen(target, type, callback, options) {
    target.addEventListener(type, callback, { ...options, signal: handlers.signal });
  }

  function leaveMode(pageHide) {
    handlers?.abort();
    cleanupMode?.(pageHide);
    cleanupMode = null;
  }

  function boot() {
    leaveMode(false);
    handlers = new AbortController();
    if (!cleanupTooltip) {
      cleanupTooltip = initTooltipController();
    }

    const sessionId = parseSessionId();
    if (sessionId) {
      cleanupMode = initPatientMode(sessionId);
    } else {
      cleanupMode = initHostMode();
    }
  }

  if (document.readyState === 'loading') {
    global.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
  global.addEventListener('hashchange', boot);
  global.addEventListener('pagehide', () => leaveMode(true));
  global.addEventListener('pageshow', event => {
    if (event.persisted) boot();
  });
})(window);
