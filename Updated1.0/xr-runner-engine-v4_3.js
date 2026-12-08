/* =========================================================================
   XR 3-LANE DIAGNOSTIC RUNNER — SHARED ENGINE (v4.1 MODULAR)
   Includes:
   - 4-Band Cockpit + 150 Square Pixel-Dust Synthwave Void (or Custom Background)
   - Backward Gate Review ([B] / Prev Gate) to inspect any completed question
   - Custom Background Image Uploader + Clear toggle (persisted via localStorage)
   - Tri-Color Lab Modal [L] (compatible with Step 3 & Step 4 modules)
   - ErrorPatternTelemetry (tracks misses, latency, and errorTags)
   - One-Click Anki Cloze CSV Exporter (missed gates + weak tags)
   - Full Kino der Toten Procedural Zombies BGM + Custom MP3/WAV + SFX
   ========================================================================= */
(function () {
  const DATA = window.LECTURE_DATA || {};
  const GAME_CONFIG = Object.assign({
    title: 'Diagnostic Runner (v4.3)',
    kicker: 'Interactive XR Raid',
    lectureTag: 'FBJ_Lecture',
    maxHp: 100,
    hpPenalty: 15,
    hpReward: 5,
    healAmount: 25,
    healStreakStep: 4,
    stopDistanceMeters: 5,
    gateStartDistance: 95,
    gateApproachSpeed: 24,
    timerSeconds: 85,
    metaFadeMs: 3000
  }, DATA.config || {});

  const LANE_COLORS = ['#ff2d78', '#00ffcc', '#ffe04a'];

  const DEFAULT_THEME_CYCLE = [
    { tag: 'DIAGNOSTIC VOID • GOLDEN PIXEL DUST', particleColor: '#e8cf58', gridRgb: '108, 92, 172', railColor: '#34a88f' },
    { tag: 'DIAGNOSTIC VOID • AMBER SPARK DUST', particleColor: '#f2a86b', gridRgb: '122, 82, 160', railColor: '#34a88f' },
    { tag: 'DIAGNOSTIC VOID • COOL CYAN PIXELS', particleColor: '#66e6d6', gridRgb: '92, 108, 174', railColor: '#34a88f' },
    { tag: 'DIAGNOSTIC VOID • CRIMSON-GOLD DUST', particleColor: '#ff6b8b', gridRgb: '132, 78, 148', railColor: '#34a88f' },
    { tag: 'DIAGNOSTIC VOID • VIOLET-GOLD PIXELS', particleColor: '#c8a8ff', gridRgb: '118, 92, 184', railColor: '#34a88f' },
    { tag: 'DIAGNOSTIC VOID • MINT-TEAL PIXELS', particleColor: '#5ef2d6', gridRgb: '86, 114, 168', railColor: '#34a88f' }
  ];

  const LO_VISUAL_THEMES = DATA.themes || {};
  const CODEX_DATA = Array.isArray(DATA.codex) ? DATA.codex : [];
  const CODEX_TAGS = Array.isArray(DATA.codexTags) ? DATA.codexTags : [
    { id: 'cat_1', label: 'Group 1' },
    { id: 'cat_2', label: 'Group 2' },
    { id: 'cat_3', label: 'Group 3' }
  ];
  const LAB_CATEGORY_ORDER = Array.isArray(DATA.labCategoryOrder) ? DATA.labCategoryOrder : [
    'CBC', 'CMP', 'Purine & Acid-Base', 'Electrolytes & Renal', 'Synovial Fluid & Polarimetry', 'Serology', 'Specialized Biomarkers'
  ];
  const ALL_QUESTIONS = Array.isArray(DATA.questions) ? DATA.questions : [];

  // =========================================================================
  // ERROR PATTERN & LATENCY TELEMETRY STORE
  // =========================================================================
  const ErrorTelemetry = {
    storageKey: `fbj_xr_telemetry_${GAME_CONFIG.lectureTag}`,
    records: {},
    gateStartTime: performance.now(),

    startGateTimer() {
      this.gateStartTime = performance.now();
    },

    logAttempt(q, isCorrect, chosenLane) {
      const elapsedMs = Math.max(250, Math.round(performance.now() - this.gateStartTime));
      const rec = this.records[q.id] || {
        id: q.id,
        lo: q.lo,
        loTitle: q.loTitle,
        shortAnswer: q.shortAnswer || '',
        hits: 0,
        misses: 0,
        avgMs: elapsedMs,
        errorTags: {},
        lastMissedChoice: ''
      };
      rec.avgMs = Math.round((rec.avgMs + elapsedMs) / 2);

      if (isCorrect) {
        rec.hits += 1;
      } else {
        rec.misses += 1;
        rec.lastMissedChoice = chosenLane === -1 ? 'TIMEOUT (85s)' : (q.choices[chosenLane] || '');
        const tags = [
          q.angle,
          q.phaseFocus,
          ...(Array.isArray(q.errorTags) ? q.errorTags : [])
        ].filter(Boolean);
        tags.forEach((tag) => {
          rec.errorTags[tag] = (rec.errorTags[tag] || 0) + 1;
        });
      }
      this.records[q.id] = rec;
      this.save();
    },

    getWeakestPatterns() {
      const counts = {};
      Object.values(this.records).forEach((rec) => {
        if (rec.misses > 0) {
          Object.entries(rec.errorTags || {}).forEach(([tag, cnt]) => {
            counts[tag] = (counts[tag] || 0) + cnt;
          });
        }
      });
      return Object.entries(counts).sort((a, b) => b[1] - a[1]);
    },

    save() {
      try { localStorage.setItem(this.storageKey, JSON.stringify(this.records)); } catch (e) {}
    },

    load() {
      try {
        const raw = localStorage.getItem(this.storageKey);
        if (raw) this.records = JSON.parse(raw);
      } catch (e) {}
    },

    reset() {
      this.records = {};
      try { localStorage.removeItem(this.storageKey); } catch (e) {}
    }
  };

  // =========================================================================
  // ANKI / ANKIDROID CLOZE CSV EXPORTER
  // =========================================================================
  function exportMissedToAnkiCSV() {
    const pool = missedQuestions.length
      ? missedQuestions
      : ALL_QUESTIONS.filter((q) => (ErrorTelemetry.records[q.id]?.misses || 0) > 0);

    const statusEl = document.getElementById('menu-status-msg');
    if (!pool.length) {
      if (statusEl) statusEl.textContent = 'Zero missed gates recorded yet — nothing to export to Anki.';
      return;
    }

    const rows = pool.map((q) => {
      const correctAns = q.choices[q.correctIndex] || q.shortAnswer || '';
      const frontCloze = `${q.stem}<br><br><b>Target:</b> {{c1::${correctAns}}}`;
      const extraBack = [
        `<b>Explanation:</b> ${q.explanation}`,
        `<b>2nd-Order Clue:</b> ${q.secondOrderClue}`,
        `<b>Phase 1:</b> ${q.phase1Pearl}`,
        `<b>Phase 2:</b> ${q.phase2Hallmark}`,
        `<b>Phase 3:</b> ${q.phase3Secret}`
      ].filter(Boolean).join('<br>');

      const cleanTags = [
        GAME_CONFIG.lectureTag,
        `LO_${q.lo}`,
        String(q.phaseFocus || '').replace(/[^a-zA-Z0-9]+/g, '_'),
        ...(Array.isArray(q.errorTags) ? q.errorTags.map((t) => String(t).replace(/[^a-zA-Z0-9]+/g, '_')) : [])
      ].filter(Boolean).join(' ');

      return [frontCloze, extraBack, cleanTags]
        .map((val) => `"${String(val).replace(/"/g, '""')}"`)
        .join(',');
    });

    const csvBlob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(csvBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${GAME_CONFIG.lectureTag}_Missed_Anki_Cloze.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    if (statusEl) statusEl.textContent = `Exported ${pool.length} missed cloze cards to Anki CSV!`;
  }

  // =========================================================================
  // RUNTIME STATE & COMPLETED HISTORY STACK
  // =========================================================================
  let activeDeck = [];
  let missedQuestions = [];
  let masteredIds = [];
  // History stack for backward review of completed questions:
  // [{ deckIndex, question, chosenLane, isCorrect, xpDelta, hpDeltaLabel, isTimesUp }]
  let completedHistory = [];
  let reviewingHistoryIdx = -1; // -1 when live, >= 0 when browsing completedHistory

  let currentIndex = 0;
  let currentLane = 1;
  let hasChosenLane = false;
  let craftVisualLane = 1;
  let playerHp = GAME_CONFIG.maxHp;
  let playerXp = 0;
  let bestXp = 0;
  let streak = 0;
  let bestStreak = 0;
  let correctCount = 0;
  let answeredCount = 0;
  let healCheckpointCounter = 0;
  let gateDistance = GAME_CONFIG.gateStartDistance;
  let isStoppedAtGate = false;
  let isModalOpen = false;
  let isMenuOpen = false;
  let isRunFinished = false;
  let isHintsVisible = false;
  let isSoundEnabled = true;
  let isSfxEnabled = true;
  let isTimerEnabled = false;
  let isTimesUpFailEnabled = true;
  let timeRemaining = GAME_CONFIG.timerSeconds;
  let timerIntervalId = null;
  let metaFadeTimeoutId = null;
  let phaseFilter = 'all';
  let codexTag = 'all';
  let lastFrameTime = 0;
  let animFrameId = null;
  let trackScrollOffset = 0;
  let particleTime = 0;
  let warpSurgeTimer = 0;
  let portalFlareLane = -1;
  let portalFlareTimer = 0;
  let lastSteerSfxTime = 0;
  let audioCtx = null;
  let portalHitboxes = [];
  let isBgmPlaying = false;
  let bgmVolume = 0.35;
  let customBgmUrl = null;
  let customBgmName = '';

  // Custom Background State
  const CUSTOM_BG_STORAGE_KEY = 'fbj_xr_custom_bg_v1';
  let customBgDataUrl = null;
  let customBgImg = null;
  let customBgName = '';
  let customBgDim = 0.42;

  const bgmNodes = {
    masterGain: null,
    droneOsc1: null,
    droneOsc2: null,
    lfoOsc: null,
    noiseSource: null,
    noteIntervalId: null,
    stepIndex: 0
  };

  const PARALLAX_PARTICLES = Array.from({ length: 150 }, (_, idx) => {
    const theta = idx * 2.399963229728653;
    const radiusBias = 0.08 + Math.sqrt(((idx * 0.754877666) % 1)) * 1.15;
    return {
      dx: Math.cos(theta) * radiusBias,
      dy: Math.sin(theta) * radiusBias * 0.72 - 0.16,
      z: 0.04 + ((idx + 0.5) / 150) * 0.96,
      speed: 0.085 + (idx % 7) * 0.018,
      baseSize: 1.4 + (idx % 4) * 1.25
    };
  });

  function getThemeForLo(loNum) {
    if (LO_VISUAL_THEMES[loNum]) return LO_VISUAL_THEMES[loNum];
    const idx = Math.abs((Number(loNum) || 1) - 1) % DEFAULT_THEME_CYCLE.length;
    return DEFAULT_THEME_CYCLE[idx];
  }

  // =========================================================================
  // AUDIO ENGINE
  // =========================================================================
  function ensureAudioContext() {
    if (!isSoundEnabled) return null;
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctor();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playSfx(type) {
    if (!isSoundEnabled || !isSfxEnabled) return;
    try {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      if (type === 'steer') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.07);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.start(now);
        osc.stop(now + 0.08);
      } else if (type === 'correct') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.07);
        osc.frequency.setValueAtTime(783.99, now + 0.14);
        gain.gain.setValueAtTime(0.13, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.start(now);
        osc.stop(now + 0.28);
      } else if (type === 'heal') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.22);
        gain.gain.setValueAtTime(0.13, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        osc.start(now);
        osc.stop(now + 0.25);
      } else if (type === 'wrong') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(175, now);
        osc.frequency.exponentialRampToValueAtTime(75, now + 0.26);
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
        osc.start(now);
        osc.stop(now + 0.27);
      } else if (type === 'warp') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(260, now);
        osc.frequency.exponentialRampToValueAtTime(680, now + 0.15);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.start(now);
        osc.stop(now + 0.16);
      }
    } catch (e) {}
  }

  function triggerHauntedPianoNote(ctx, dest, freq) {
    const now = ctx.currentTime;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const env = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    osc1.type = 'triangle';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);
    osc2.frequency.setValueAtTime(freq * 2.003, now);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + 1.4);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.14, now + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.65);
    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(env);
    env.connect(dest);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 1.7);
    osc2.stop(now + 1.7);
  }

  function startProceduralZombiesBgm() {
    stopProceduralZombiesBgm();
    if (!isSoundEnabled) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const master = ctx.createGain();
    master.gain.setValueAtTime(bgmVolume * 0.45, ctx.currentTime);
    master.connect(ctx.destination);
    bgmNodes.masterGain = master;

    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.setValueAtTime(165, ctx.currentTime);
    droneFilter.Q.setValueAtTime(2.5, ctx.currentTime);
    const droneGain = ctx.createGain();
    droneGain.gain.setValueAtTime(0.18, ctx.currentTime);
    const d1 = ctx.createOscillator();
    const d2 = ctx.createOscillator();
    d1.type = 'sawtooth';
    d2.type = 'sawtooth';
    d1.frequency.setValueAtTime(55.0, ctx.currentTime);
    d2.frequency.setValueAtTime(55.45, ctx.currentTime);
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.14, ctx.currentTime);
    lfoGain.gain.setValueAtTime(48, ctx.currentTime);
    lfo.connect(lfoGain);
    lfoGain.connect(droneFilter.frequency);
    d1.connect(droneFilter);
    d2.connect(droneFilter);
    droneFilter.connect(droneGain);
    droneGain.connect(master);
    d1.start();
    d2.start();
    lfo.start();
    bgmNodes.droneOsc1 = d1;
    bgmNodes.droneOsc2 = d2;
    bgmNodes.lfoOsc = lfo;

    const bufSize = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = (Math.random() * 2 - 1) * 0.35;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    noise.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.setValueAtTime(950, ctx.currentTime);
    noiseFilter.Q.setValueAtTime(1.4, ctx.currentTime);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.025, ctx.currentTime);
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(master);
    noise.start();
    bgmNodes.noiseSource = noise;

    const hauntedPattern = [
      440.00, 523.25, 493.88, 392.00,
      440.00, 329.63, 349.23, 329.63,
      440.00, 523.25, 587.33, 523.25,
      493.88, 392.00, 329.63, 0
    ];
    bgmNodes.stepIndex = 0;
    const stepNote = () => {
      if (!isSoundEnabled || !isBgmPlaying || !bgmNodes.masterGain) return;
      const freq = hauntedPattern[bgmNodes.stepIndex % hauntedPattern.length];
      bgmNodes.stepIndex++;
      if (freq > 0) triggerHauntedPianoNote(ctx, bgmNodes.masterGain, freq);
    };
    stepNote();
    bgmNodes.noteIntervalId = setInterval(stepNote, 620);
  }

  function stopProceduralZombiesBgm() {
    if (bgmNodes.noteIntervalId) { clearInterval(bgmNodes.noteIntervalId); bgmNodes.noteIntervalId = null; }
    ['droneOsc1', 'droneOsc2', 'lfoOsc', 'noiseSource'].forEach((k) => {
      if (bgmNodes[k]) {
        try { bgmNodes[k].stop(); } catch (e) {}
        try { bgmNodes[k].disconnect(); } catch (e) {}
        bgmNodes[k] = null;
      }
    });
    if (bgmNodes.masterGain) { try { bgmNodes.masterGain.disconnect(); } catch (e) {} bgmNodes.masterGain = null; }
  }

  function syncSoundControlsUI() {
    const masterBtn = document.getElementById('master-sound-btn');
    const sfxBtn = document.getElementById('audio-toggle-btn');
    const menuBgmBtn = document.getElementById('menu-bgm-btn');
    const volLabel = document.getElementById('bgm-vol-label');
    if (masterBtn) masterBtn.textContent = isSoundEnabled ? '🔊 Sound: ON' : '🔇 Sound: OFF';
    if (sfxBtn) sfxBtn.textContent = (isSoundEnabled && isSfxEnabled) ? '🔊 SFX: ON' : '🔇 SFX: OFF';
    const bgmActive = isSoundEnabled && isBgmPlaying;
    if (menuBgmBtn) {
      menuBgmBtn.textContent = bgmActive
        ? (customBgmUrl ? `🎵 Custom BGM: ON (${customBgmName})` : '🎵 Zombies BGM: ON')
        : (customBgmUrl ? '🎵 Custom BGM: OFF' : '🎵 Zombies BGM: OFF');
    }
    if (volLabel) volLabel.textContent = `${Math.round(bgmVolume * 100)}%`;
  }

  // =========================================================================
  // CUSTOM BACKGROUND IMAGE HANDLER
  // =========================================================================
  function loadCustomBgFromDataUrl(dataUrl, labelName) {
    if (!dataUrl) {
      customBgDataUrl = null;
      customBgImg = null;
      customBgName = '';
      syncCustomBgUI();
      return;
    }
    const img = new Image();
    img.onload = () => {
      customBgDataUrl = dataUrl;
      customBgImg = img;
      customBgName = labelName || 'Custom Image';
      syncCustomBgUI();
    };
    img.onerror = () => {
      customBgDataUrl = null;
      customBgImg = null;
      customBgName = '';
      syncCustomBgUI();
    };
    img.src = dataUrl;
  }

  function syncCustomBgUI() {
    const clearBtn = document.getElementById('clear-bg-btn');
    const uploadBtn = document.getElementById('upload-bg-btn');
    const dimLbl = document.getElementById('bg-dim-label');
    if (uploadBtn) {
      uploadBtn.textContent = customBgImg ? `🖼 BG: ${customBgName}` : '🖼 Custom BG Image';
      uploadBtn.classList.toggle('is-active', Boolean(customBgImg));
    }
    if (clearBtn) {
      clearBtn.disabled = !customBgImg;
    }
    if (dimLbl) {
      dimLbl.textContent = `${Math.round(customBgDim * 100)}%`;
    }
  }

  function handleCustomBgUpload(evt) {
    const file = evt.target && evt.target.files ? evt.target.files[0] : null;
    if (!file) return;
    const shortName = file.name.length > 15 ? file.name.slice(0, 12) + '…' : file.name;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      loadCustomBgFromDataUrl(dataUrl, shortName);
      try {
        localStorage.setItem(CUSTOM_BG_STORAGE_KEY, JSON.stringify({ dataUrl, name: shortName, dim: customBgDim }));
      } catch (e) {}
      const statusEl = document.getElementById('menu-status-msg');
      if (statusEl) statusEl.textContent = `Custom background applied (${shortName}).`;
    };
    reader.readAsDataURL(file);
  }

  function clearCustomBg() {
    customBgDataUrl = null;
    customBgImg = null;
    customBgName = '';
    try { localStorage.removeItem(CUSTOM_BG_STORAGE_KEY); } catch (e) {}
    const input = document.getElementById('bg-file-input');
    if (input) input.value = '';
    syncCustomBgUI();
    const statusEl = document.getElementById('menu-status-msg');
    if (statusEl) statusEl.textContent = 'Restored default 3D synthwave grid background.';
  }

  function updateCustomBgDim(val) {
    customBgDim = Math.max(0, Math.min(0.85, Number(val) / 100));
    syncCustomBgUI();
    if (customBgDataUrl) {
      try {
        localStorage.setItem(CUSTOM_BG_STORAGE_KEY, JSON.stringify({ dataUrl: customBgDataUrl, name: customBgName, dim: customBgDim }));
      } catch (e) {}
    }
  }

  // =========================================================================
  // DECK, UI & BACKWARD REVIEW
  // =========================================================================
  function fisherYatesShuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function shuffleQuestionOptions(q) {
    const indexed = q.choices.map((text, idx) => ({ text, isCorrect: idx === q.correctIndex }));
    const shuffled = fisherYatesShuffle(indexed);
    return {
      ...q,
      choices: shuffled.map((item) => item.text),
      correctIndex: shuffled.findIndex((item) => item.isCorrect)
    };
  }

  function getComboMultiplier() {
    return Math.min(3.0, 1.0 + streak * 0.25);
  }

  function initDynamicSelectors() {
    document.title = GAME_CONFIG.title;
    const titleEl = document.getElementById('drawer-title');
    const kickerEl = document.getElementById('drawer-kicker');
    const codexTitle = document.getElementById('codex-title');
    const sumSub = document.getElementById('summary-subtitle');
    if (titleEl) titleEl.textContent = GAME_CONFIG.title;
    if (kickerEl) kickerEl.textContent = GAME_CONFIG.kicker;
    if (codexTitle) codexTitle.textContent = `Master Raid Loot Codex (${CODEX_DATA.length} Objectives)`;
    if (sumSub) sumSub.textContent = GAME_CONFIG.title;

    const sectorSelect = document.getElementById('sector-filter');
    if (sectorSelect) {
      sectorSelect.innerHTML =
        `<option value="all">All Sectors (${ALL_QUESTIONS.length} Gates)</option>` +
        CODEX_DATA.map((c) => {
          const meta = c.badgeMeta ? ` (${c.badgeMeta})` : '';
          return `<option value="${c.lo}">LO ${c.lo}: ${c.entity}${meta}</option>`;
        }).join('') +
        `<option value="missed" id="missed-sector-option">🎯 Missed Gates Only (${missedQuestions.length})</option>`;
    }

    const codexPillStrip = document.getElementById('codex-tag-strip');
    if (codexPillStrip) {
      codexPillStrip.innerHTML =
        `<button type="button" class="phase-mix-pill is-selected" data-codex-tag="all" onclick="XRRunner.setCodexTag('all')">All Objectives</button>` +
        CODEX_TAGS.map((t) => `<button type="button" class="phase-mix-pill" data-codex-tag="${t.id}" onclick="XRRunner.setCodexTag('${t.id}')">${t.label}</button>`).join('');
    }

    buildSkillTree();
  }

  function syncMissedOptionLabel() {
    const opt = document.getElementById('missed-sector-option');
    if (opt) opt.textContent = `🎯 Missed Gates Only (${missedQuestions.length})`;
  }

  function syncBackwardButtonsUI() {
    const hasHistory = completedHistory.length > 0;
    const menuPrevBtn = document.getElementById('menu-prev-gate-btn');
    if (menuPrevBtn) {
      menuPrevBtn.disabled = !hasHistory;
      menuPrevBtn.textContent = hasHistory
        ? `◀ Review Last Gate (${completedHistory.length}) [B]`
        : '◀ Review Last Gate [B]';
    }
  }

  function updateTelemetryBanner() {
    const bannerText = document.getElementById('telemetry-weakest-text');
    if (!bannerText) return;
    const weakest = ErrorTelemetry.getWeakestPatterns();
    if (!weakest.length) {
      bannerText.innerHTML = '<strong>Error Telemetry:</strong> Clean run so far — miss patterns &amp; response latency log automatically.';
    } else {
      const top2 = weakest.slice(0, 2).map(([tag, cnt]) => `${tag} (${cnt}x)`).join(' • ');
      bannerText.innerHTML = `<strong>Top Error Patterns:</strong> ${top2}`;
    }
  }

  function buildSkillTree() {
    const grid = document.getElementById('skill-tree-grid');
    if (!grid) return;
    const secVal = document.getElementById('sector-filter')?.value || 'all';
    let masteredLos = 0;
    grid.innerHTML = CODEX_DATA.map((c) => {
      const loQs = ALL_QUESTIONS.filter((q) => q.lo === c.lo);
      const done = loQs.filter((q) => masteredIds.includes(q.id)).length;
      const isMastered = done === loQs.length && loQs.length > 0;
      if (isMastered) masteredLos++;
      const isActive = String(secVal) === String(c.lo);
      const metaTag = c.badgeMeta ? ` • ${c.badgeMeta}` : '';
      return `<button type="button" class="skill-node ${isMastered ? 'is-mastered' : ''} ${isActive ? 'is-active-filter' : ''}" onclick="XRRunner.selectSectorFromTree(${c.lo})">
        <div class="skill-node-top"><span>LO ${c.lo}${metaTag}</span><span>${done}/${loQs.length}</span></div>
        <div class="skill-node-title">${c.entity}</div>
        <div class="skill-node-meta">${isMastered ? '✔ MASTERED' : 'TAP TO DEPLOY'}</div>
      </button>`;
    }).join('');
    const sumEl = document.getElementById('mastery-summary');
    const acc = answeredCount > 0 ? `${Math.round((correctCount / answeredCount) * 100)}%` : '--%';
    if (sumEl) sumEl.textContent = `Mastered: ${masteredLos} / ${CODEX_DATA.length} LOs • Accuracy: ${acc}`;
    updateTelemetryBanner();
    syncBackwardButtonsUI();
  }

  function buildDeck(randomize, customSource) {
    const secVal = document.getElementById('sector-filter')?.value || 'all';
    const angVal = document.getElementById('angle-filter')?.value || 'all';
    const msgEl = document.getElementById('menu-status-msg');
    let pool;

    if (Array.isArray(customSource) && customSource.length > 0) {
      pool = customSource.slice();
    } else if (secVal === 'missed') {
      pool = missedQuestions.filter((q) => (angVal === 'all' || q.angle === angVal) && (phaseFilter === 'all' || q.phaseFocus === phaseFilter));
    } else {
      pool = ALL_QUESTIONS.filter((q) => {
        const matchLo = secVal === 'all' || String(q.lo) === String(secVal);
        const matchAng = angVal === 'all' || q.angle === angVal;
        const matchPha = phaseFilter === 'all' || q.phaseFocus === phaseFilter;
        return matchLo && matchAng && matchPha;
      });
    }

    if (!pool.length) {
      pool = ALL_QUESTIONS.slice();
      if (msgEl) {
        msgEl.textContent = secVal === 'missed'
          ? `No missed gates yet — loaded all ${ALL_QUESTIONS.length} gates.`
          : `No gates matched that filter combo — restored all ${ALL_QUESTIONS.length} gates.`;
      }
    } else if (msgEl) {
      msgEl.textContent = `Active Queue: ${pool.length} gates ready.`;
    }

    const ordered = randomize ? fisherYatesShuffle(pool) : pool.slice();
    activeDeck = ordered.map(shuffleQuestionOptions);
  }

  function getCurrentQuestion() {
    if (!activeDeck.length) buildDeck(false);
    return activeDeck[currentIndex] || activeDeck[0];
  }

  function scheduleMetadataAutoHide() {
    const metaRow = document.getElementById('question-meta-row');
    if (!metaRow) return;
    if (metaFadeTimeoutId) { clearTimeout(metaFadeTimeoutId); metaFadeTimeoutId = null; }
    metaRow.classList.remove('is-faded');
    metaFadeTimeoutId = setTimeout(() => { metaRow.classList.add('is-faded'); }, GAME_CONFIG.metaFadeMs);
  }

  function updateLaneHighlight() {
    for (let i = 0; i < 3; i++) {
      const card = document.getElementById(`lane-${i}-card`);
      if (card) {
        card.classList.toggle('is-targeted', i === currentLane);
        card.classList.toggle('is-selected', hasChosenLane && i === currentLane);
      }
    }
  }

  function updateQuestionStageUI() {
    const q = getCurrentQuestion();
    const theme = getThemeForLo(q.lo);
    const loBadge = document.getElementById('lo-badge');
    const angleBadge = document.getElementById('angle-badge');
    const phaseBadge = document.getElementById('phase-badge');
    const corridorBadge = document.getElementById('corridor-badge');
    const stemEl = document.getElementById('q-stem-text');
    const clueEl = document.getElementById('q-clue-text');
    const hintRefEl = document.getElementById('hints-meta-ref');
    const labRow = document.getElementById('lab-trigger-row');

    if (loBadge) loBadge.textContent = q.loTitle;
    if (angleBadge) angleBadge.textContent = q.angle.replace('->', '→');
    if (phaseBadge) phaseBadge.textContent = q.phaseFocus;
    if (corridorBadge) corridorBadge.textContent = `CORRIDOR: ${theme.tag}`;
    if (stemEl) stemEl.textContent = q.stem;
    if (clueEl) clueEl.textContent = q.clue;
    if (hintRefEl) hintRefEl.textContent = `${q.loTitle} • ${q.phaseFocus}`;
    if (labRow) labRow.classList.toggle('is-visible', Boolean(q.hasLabs && q.labs && q.labs.length));

    for (let i = 0; i < 3; i++) {
      const txt = document.getElementById(`lane-${i}-text`);
      if (txt) txt.textContent = q.choices[i] || '';
    }

    updateLaneHighlight();
    scheduleMetadataAutoHide();
    ErrorTelemetry.startGateTimer();
  }

  function syncTimerControlsUI() {
    const modeSel = document.getElementById('times-up-select');
    const menuTimerBtn = document.getElementById('menu-timer-btn');
    const chip = document.getElementById('timer-chip');
    if (modeSel) modeSel.value = isTimesUpFailEnabled ? 'fail' : 'hold';
    if (menuTimerBtn) {
      menuTimerBtn.textContent = isTimerEnabled ? '⏱ 85s Timer: ON [T]' : '⏱ 85s Timer: OFF [T]';
      menuTimerBtn.classList.toggle('is-active', isTimerEnabled);
    }
    if (!chip) return;
    chip.classList.remove('is-off', 'is-hold', 'is-urgent');
    const vig = document.getElementById('vignette-overlay');
    const isUrgentTick = isTimerEnabled && timeRemaining > 0 && timeRemaining <= 10 && !isModalOpen && !isMenuOpen && !isRunFinished;
    if (vig) vig.classList.toggle('is-timer-urgent', isUrgentTick);
    if (!isTimerEnabled) { chip.textContent = '⏱ OFF'; chip.classList.add('is-off'); }
    else if (timeRemaining === 0 && !isTimesUpFailEnabled) { chip.textContent = '⏱ HOLD'; chip.classList.add('is-hold'); }
    else { chip.textContent = `⏱ ${timeRemaining}s`; if (timeRemaining <= 10) chip.classList.add('is-urgent'); }
  }

  function startQuestionTimer() {
    if (timerIntervalId) clearInterval(timerIntervalId);
    timeRemaining = GAME_CONFIG.timerSeconds;
    syncTimerControlsUI();
    if (!isTimerEnabled) return;
    timerIntervalId = setInterval(() => {
      if (isModalOpen || isMenuOpen || isRunFinished || !isTimerEnabled) return;
      if (timeRemaining > 0) {
        timeRemaining--;
        syncTimerControlsUI();
        if (timeRemaining === 0) {
          if (isTimesUpFailEnabled) { clearInterval(timerIntervalId); resolveGateChoice(-1); }
          else { syncTimerControlsUI(); }
        }
      }
    }, 1000);
  }

  function syncHintsUI() {
    const app = document.getElementById('xr-app');
    const menuBtn = document.getElementById('menu-hints-btn');
    if (app) { app.classList.toggle('hints-visible', isHintsVisible); app.classList.toggle('hints-hidden', !isHintsVisible); }
    if (menuBtn) { menuBtn.textContent = isHintsVisible ? '💡 Hints: ON [H]' : '💡 Hints: OFF [H]'; menuBtn.classList.toggle('is-active', isHintsVisible); }
  }

  function updateTelemetryUI() {
    const hpText = document.getElementById('hp-text');
    const hpChip = document.getElementById('hp-chip');
    const xpText = document.getElementById('xp-text');
    const streakText = document.getElementById('streak-text');
    const progText = document.getElementById('progress-text');
    const clampedHp = Math.max(0, playerHp);
    if (hpText) hpText.textContent = `${clampedHp}`;
    if (hpChip) hpChip.classList.toggle('is-low', clampedHp <= 30);
    if (xpText) xpText.textContent = `${playerXp}`;
    if (streakText) streakText.textContent = `${streak}`;
    if (progText) progText.textContent = `${Math.min(currentIndex + 1, activeDeck.length)}/${activeDeck.length}`;
    syncTimerControlsUI();
    syncSoundControlsUI();
    syncHintsUI();
    syncBackwardButtonsUI();
  }

  function renderDossierBullets(el, lines) {
    if (!el) return;
    const items = (Array.isArray(lines) ? lines : [lines])
      .flatMap((line) => String(line || '').split(/\n|<br\s*\/?>/i))
      .map((line) => line.replace(/^\s*[•\-\*]\s*/, '').trim())
      .filter(Boolean);
    el.innerHTML = items.map((line) => `<p class="dossier-line">• ${line}</p>`).join('');
  }

  function resolveGateChoice(chosenLane) {
    if (timerIntervalId) clearInterval(timerIntervalId);
    document.getElementById('lab-backdrop')?.classList.remove('is-open');
    isModalOpen = true; document.getElementById('vignette-overlay')?.classList.remove('is-timer-urgent');
    reviewingHistoryIdx = -1;

    const q = getCurrentQuestion();
    const isTimesUp = chosenLane === -1;
    const isCorrect = !isTimesUp && chosenLane === q.correctIndex;
    answeredCount++;

    ErrorTelemetry.logAttempt(q, isCorrect, chosenLane);

    let xpDelta = 0;
    let hpDeltaLabel = '';

    if (isCorrect) {
      correctCount++;
      streak++;
      if (streak > bestStreak) bestStreak = streak;
      if (!masteredIds.includes(q.id)) masteredIds.push(q.id);
      const prevHp = playerHp;
      playerHp = Math.min(GAME_CONFIG.maxHp, playerHp + GAME_CONFIG.hpReward);
      const smallGain = playerHp - prevHp;
      hpDeltaLabel = smallGain > 0 ? `+${smallGain} HP` : 'MAX HP';
      xpDelta = Math.round(100 * getComboMultiplier());
      playerXp += xpDelta;
      if (playerXp > bestXp) bestXp = playerXp;
      healCheckpointCounter++;
      playSfx('correct');
      if (healCheckpointCounter >= GAME_CONFIG.healStreakStep) {
        healCheckpointCounter = 0;
        const beforeHeal = playerHp;
        playerHp = Math.min(GAME_CONFIG.maxHp, playerHp + GAME_CONFIG.healAmount);
        const gained = playerHp - beforeHeal;
        hpDeltaLabel = gained > 0 ? `+${gained} HP` : 'MAX HP';
        triggerVignette('heal');
        showHealToast(gained > 0 ? gained : GAME_CONFIG.healAmount);
        playSfx('heal');
      }
    } else {
      streak = 0;
      healCheckpointCounter = 0;
      playerHp = Math.max(0, playerHp - GAME_CONFIG.hpPenalty);
      hpDeltaLabel = `-${GAME_CONFIG.hpPenalty} HP`;
      if (!missedQuestions.some((item) => item.id === q.id)) missedQuestions.push(q);
      syncMissedOptionLabel();
      triggerVignette('damage');
      playSfx('wrong');
    }

    // Record completed attempt in history stack for backward review
    const existingIdx = completedHistory.findIndex((item) => item.question.id === q.id);
    const entry = {
      deckIndex: currentIndex,
      question: q,
      chosenLane,
      isCorrect,
      xpDelta,
      hpDeltaLabel,
      isTimesUp
    };
    if (existingIdx >= 0) completedHistory[existingIdx] = entry;
    else completedHistory.push(entry);

    updateTelemetryUI();
    populateOutcomeModal(q, chosenLane, isCorrect, xpDelta, hpDeltaLabel, isTimesUp, false);
    persistAppState();
  }

  function populateOutcomeModal(q, chosenLane, isCorrect, xpDelta, hpDeltaLabel, isTimesUp, isHistoryReview) {
    const verdict = document.getElementById('outcome-verdict');
    const xpBadge = document.getElementById('outcome-xp-delta');
    const hpBadge = document.getElementById('outcome-hp-delta');
    const loRef = document.getElementById('outcome-lo-ref');
    const qText = document.getElementById('outcome-question-text');
    const yourBox = document.getElementById('your-choice-box');
    const yourText = document.getElementById('your-choice-text');
    const rightText = document.getElementById('correct-choice-text');
    const expEl = document.getElementById('dossier-explanation');
    const clueEl = document.getElementById('dossier-board-clue');
    const pathEl = document.getElementById('dossier-pathogenesis');
    const morphEl = document.getElementById('dossier-morphology');
    const txEl = document.getElementById('dossier-epi-tx');
    const ang1El = document.getElementById('dossier-angle-1');
    const ang2El = document.getElementById('dossier-angle-2');
    const ang3El = document.getElementById('dossier-angle-3');
    const prevBtn = document.getElementById('prev-gate-review-btn');
    const contBtn = document.getElementById('continue-runner-btn');
    const backdrop = document.getElementById('outcome-backdrop');
    const scrollBody = document.getElementById('outcome-scroll-body');

    const correctAnswerLabel = (q.shortAnswer && q.shortAnswer.trim())
      ? q.shortAnswer.trim()
      : (q.choices[q.correctIndex] || q.loTitle || 'Correct Answer');

    const histPrefix = isHistoryReview
      ? `[REVIEW ${reviewingHistoryIdx + 1}/${completedHistory.length}] `
      : '';

    if (verdict) {
      verdict.textContent = isTimesUp
        ? `${histPrefix}⏱ TIME'S UP — ${correctAnswerLabel}`
        : (isCorrect ? `${histPrefix}✔ CORRECT — ${correctAnswerLabel}` : `${histPrefix}✖ INCORRECT — ${correctAnswerLabel}`);
      verdict.className = `popup-verdict ${isCorrect ? 'is-correct' : 'is-wrong'}`;
    }
    if (xpBadge) xpBadge.textContent = isCorrect ? `+${xpDelta} XP` : (isTimesUp ? '+0 XP (Time Expired)' : '+0 XP (Missed)');
    if (hpBadge) hpBadge.textContent = hpDeltaLabel;
    if (loRef) loRef.textContent = `${q.loTitle} • ${q.angle.replace('->', '→')} • ${q.phaseFocus}`;
    if (qText) qText.textContent = q.stem;

    if (yourBox) { yourBox.classList.remove('is-right', 'is-wrong'); yourBox.classList.add(isCorrect ? 'is-right' : 'is-wrong'); }
    if (yourText) yourText.textContent = isTimesUp ? "⏱ Time's Up (No Selection)" : (q.choices[chosenLane] || '');
    if (rightText) rightText.textContent = q.choices[q.correctIndex] || '';

    const expParts = String(q.explanation || '').split(/\s+Distractor exclusion:\s*/i);
    if (expParts.length > 1) {
      renderDossierBullets(expEl, [expParts[0], `Distractor exclusion: ${expParts[1]}`]);
    } else {
      const expSentences = String(q.explanation || '').split(/(?<=\.)\s+/).filter(Boolean);
      renderDossierBullets(expEl, expSentences.length ? expSentences : [q.explanation]);
    }
    renderDossierBullets(clueEl, [q.secondOrderClue, `Quick Hint: ${q.clue}`]);
    renderDossierBullets(pathEl, [q.phase1Pearl]);
    renderDossierBullets(morphEl, [q.phase2Hallmark]);
    renderDossierBullets(txEl, [q.phase3Secret]);
    renderDossierBullets(ang1El, q.dossierBullets?.p1 || [q.phase1Pearl]);
    renderDossierBullets(ang2El, q.dossierBullets?.p2 || [q.phase2Hallmark]);
    renderDossierBullets(ang3El, q.dossierBullets?.p3 || [q.phase3Secret]);

    // Configure Backward Review button in Outcome Modal footer
    if (prevBtn) {
      const targetHistIdx = isHistoryReview ? reviewingHistoryIdx - 1 : completedHistory.length - 2;
      prevBtn.disabled = targetHistIdx < 0;
      prevBtn.textContent = targetHistIdx >= 0
        ? `◀ Prev Completed (${targetHistIdx + 1}/${completedHistory.length}) [B]`
        : '◀ Prev Completed [B]';
    }

    if (contBtn) {
      if (isHistoryReview && reviewingHistoryIdx < completedHistory.length - 1) {
        contBtn.textContent = `▶ Next Completed (${reviewingHistoryIdx + 2}/${completedHistory.length}) [Space]`;
      } else if (isHistoryReview) {
        contBtn.textContent = '▶ Return to Active Gate [Space / Enter]';
      } else if (playerHp <= 0) {
        contBtn.textContent = '⚠ HP DEPLETED — VIEW SUMMARY';
      } else if (currentIndex + 1 >= activeDeck.length) {
        contBtn.textContent = '🏁 FINISH RUN — VIEW SUMMARY';
      } else {
        contBtn.textContent = '▶ Continue Runner [Space / Enter]';
      }
    }

    if (scrollBody) scrollBody.scrollTop = 0;
    if (backdrop) backdrop.classList.add('is-open');
  }

  function reviewPreviousGate() {
    if (!completedHistory.length) return;
    if (isMenuOpen) {
      isMenuOpen = false;
      document.getElementById('menu-backdrop')?.classList.remove('is-open');
    }
    const outcomeOpen = document.getElementById('outcome-backdrop')?.classList.contains('is-open');
    let targetIdx;
    if (outcomeOpen && reviewingHistoryIdx >= 0) {
      targetIdx = reviewingHistoryIdx - 1;
    } else if (outcomeOpen) {
      // Currently viewing the just-answered gate (last element in completedHistory), step back one
      targetIdx = completedHistory.length - 2;
    } else {
      // Currently on active live gate, open the most recently completed gate
      targetIdx = completedHistory.length - 1;
    }
    if (targetIdx < 0) return;

    reviewingHistoryIdx = targetIdx;
    isModalOpen = true; document.getElementById('vignette-overlay')?.classList.remove('is-timer-urgent');
    const item = completedHistory[targetIdx];
    playSfx('steer');
    populateOutcomeModal(
      item.question,
      item.chosenLane,
      item.isCorrect,
      item.xpDelta,
      item.hpDeltaLabel,
      item.isTimesUp,
      true
    );
  }

  function triggerVignette(type) {
    const vig = document.getElementById('vignette-overlay');
    const shell = document.getElementById('viewport-shell');
    if (vig) {
      vig.classList.remove('is-damage', 'is-heal');
      void vig.offsetWidth;
      vig.classList.add(type === 'damage' ? 'is-damage' : 'is-heal');
      setTimeout(() => vig.classList.remove('is-damage', 'is-heal'), 420);
    }
    if (type === 'damage' && shell) {
      shell.classList.remove('shake-anim');
      void shell.offsetWidth;
      shell.classList.add('shake-anim');
    }
  }

  function showHealToast(amount) {
    const toast = document.getElementById('heal-toast');
    if (!toast) return;
    toast.textContent = `✚ STREAK BONUS +${amount} HP`;
    toast.classList.add('is-visible');
    setTimeout(() => toast.classList.remove('is-visible'), 2000);
  }

  function prepareNextGate() {
    currentLane = 1;
    hasChosenLane = false;
    craftVisualLane = 1;
    gateDistance = GAME_CONFIG.gateStartDistance;
    isStoppedAtGate = false;
    warpSurgeTimer = 0.45;
    portalFlareLane = -1;
    portalFlareTimer = 0;
    reviewingHistoryIdx = -1;
    document.getElementById('lab-backdrop')?.classList.remove('is-open');
    for (let i = 0; i < 3; i++) document.getElementById(`lane-${i}-card`)?.classList.remove('is-fused', 'is-selected');
    updateQuestionStageUI();
    updateTelemetryUI();
    startQuestionTimer();
    playSfx('warp');
  }

  function resetRunState() {
    currentIndex = 0;
    playerHp = GAME_CONFIG.maxHp;
    playerXp = 0;
    streak = 0;
    correctCount = 0;
    answeredCount = 0;
    healCheckpointCounter = 0;
    completedHistory = [];
    reviewingHistoryIdx = -1;
    if (document.getElementById('sector-filter')?.value !== 'missed') missedQuestions = [];
    isRunFinished = false;
    isModalOpen = false;
    syncMissedOptionLabel();
    prepareNextGate();
    updateTelemetryUI();
  }

  function openSummaryModal() {
    isRunFinished = true;
    if (timerIntervalId) clearInterval(timerIntervalId);
    const sumTitle = document.getElementById('summary-title');
    const sumSub = document.getElementById('summary-subtitle');
    const sumXp = document.getElementById('sum-xp');
    const sumAcc = document.getElementById('sum-acc');
    const sumStreak = document.getElementById('sum-streak');
    const sumHp = document.getElementById('sum-hp');
    const missedList = document.getElementById('missed-review-list');
    const retryBtn = document.getElementById('retry-missed-btn');
    const backdrop = document.getElementById('summary-backdrop');
    const acc = answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0;

    if (sumTitle) {
      sumTitle.textContent = playerHp <= 0 ? 'BIO-SUIT BREACHED (0 HP)' : 'DIAGNOSTIC RUN COMPLETE';
      sumTitle.className = `popup-verdict ${playerHp <= 0 ? 'is-wrong' : 'is-correct'}`;
    }
    if (sumSub) sumSub.textContent = `Completed ${answeredCount} of ${activeDeck.length} gates (${correctCount} correct) • Best XP: ${bestXp}`;
    if (sumXp) sumXp.textContent = `${playerXp}`;
    if (sumAcc) sumAcc.textContent = `${acc}%`;
    if (sumStreak) sumStreak.textContent = `${bestStreak}`;
    if (sumHp) sumHp.textContent = `${Math.max(0, playerHp)}`;

    if (missedList) {
      if (!missedQuestions.length) {
        missedList.innerHTML = '<div class="missed-empty">✔ FLAWLESS RUN — ZERO MISSED DIAGNOSTIC GATES!</div>';
        if (retryBtn) retryBtn.style.display = 'none';
      } else {
        missedList.innerHTML = missedQuestions.map((mq) => {
          const correctOpt = mq.choices[mq.correctIndex] || '';
          return `<div class="missed-item"><strong style="color:var(--secondary)">${mq.loTitle}</strong><br>${mq.stem}<br><strong>Correct:</strong> ${correctOpt}<br><span style="color:var(--on-surface-variant)"><strong>Clue:</strong> ${mq.clue}</span></div>`;
        }).join('');
        if (retryBtn) { retryBtn.style.display = 'inline-flex'; retryBtn.textContent = `🎯 Retry Missed Gates (${missedQuestions.length})`; }
      }
    }
    if (backdrop) backdrop.classList.add('is-open');
    persistAppState();
  }

  function closeAllModals() {
    ['outcome-backdrop', 'codex-backdrop', 'summary-backdrop', 'lab-backdrop'].forEach((id) => {
      document.getElementById(id)?.classList.remove('is-open');
    });
    isModalOpen = false;
    reviewingHistoryIdx = -1;
  }

  function renderCodexTable() {
    const tbody = document.getElementById('codex-tbody');
    if (!tbody) return;
    const query = (document.getElementById('codex-search')?.value || '').trim().toLowerCase();
    const rows = CODEX_DATA.filter((item) => {
      if (codexTag !== 'all' && item.tag !== codexTag) return false;
      if (!query) return true;
      const blob = `${item.lo} ${item.entity} ${item.etiology} ${item.pathogenesis} ${item.hallmarks} ${item.clinical} ${item.management}`.toLowerCase();
      return blob.includes(query);
    });
    if (!rows.length) { tbody.innerHTML = '<tr><td colspan="6">No matching entities found.</td></tr>'; return; }
    tbody.innerHTML = rows.map((r) => {
      const metaTag = r.badgeMeta ? ` • ${r.badgeMeta}` : '';
      return `<tr>
        <td class="amboss-scan-target"><small style="color:var(--primary);font-family:var(--font-label);">LO ${r.lo}${metaTag}</small><br><strong>${r.entity}</strong></td>
        <td class="amboss-scan-target">${r.etiology}</td>
        <td class="amboss-scan-target">${r.pathogenesis}</td>
        <td class="amboss-scan-target">${r.hallmarks}</td>
        <td class="amboss-scan-target">${r.clinical}</td>
        <td class="amboss-scan-target">${r.management}</td>
      </tr>`;
    }).join('');
  }

  // =========================================================================
  // 3D XR RUNNER CANVAS RENDERER (SUPPORTS CUSTOM BACKGROUND IMAGE)
  // =========================================================================
  function drawCustomBackgroundCover(ctx, cssW, cssH) {
    if (!customBgImg || !customBgImg.width || !customBgImg.height) return false;
    const imgRatio = customBgImg.width / customBgImg.height;
    const boxRatio = cssW / Math.max(1, cssH);
    let drawW, drawH, offsetX, offsetY;
    if (imgRatio > boxRatio) {
      drawH = cssH;
      drawW = cssH * imgRatio;
      offsetX = (cssW - drawW) * 0.5;
      offsetY = 0;
    } else {
      drawW = cssW;
      drawH = cssW / imgRatio;
      offsetX = 0;
      offsetY = (cssH - drawH) * 0.5;
    }
    ctx.drawImage(customBgImg, offsetX, offsetY, drawW, drawH);
    if (customBgDim > 0) {
      ctx.fillStyle = `rgba(7, 7, 16, ${customBgDim.toFixed(2)})`;
      ctx.fillRect(0, 0, cssW, cssH);
    }
    return true;
  }

  function drawPixelStarfield(ctx, cssW, cssH, vpX, horizonY, theme, dt, warpMult) {
    const spreadX = cssW * 0.58;
    const spreadY = cssH * 0.64;
    ctx.save();
    ctx.fillStyle = theme.particleColor || '#e8cf58';
    for (let i = 0; i < PARALLAX_PARTICLES.length; i++) {
      const p = PARALLAX_PARTICLES[i];
      if (!isModalOpen && !isMenuOpen && !isRunFinished) {
        p.z -= p.speed * dt * warpMult;
        if (p.z <= 0.03) p.z = 1.0;
      }
      const invZ = 1 / (p.z + 0.14);
      const normDepth = 1 - p.z;
      const px = vpX + p.dx * spreadX * (invZ * 0.22);
      const py = horizonY + p.dy * spreadY * (invZ * 0.24);
      if (px < -16 || px > cssW + 16 || py < -16 || py > cssH + 16) continue;
      const sz = Math.min(10.5, Math.max(1.2, p.baseSize * (0.28 + Math.pow(normDepth, 2.2) * 1.9)));
      const alpha = Math.min(0.88, Math.pow(normDepth, 0.7) * 0.85 + 0.08);
      ctx.globalAlpha = alpha;
      ctx.fillRect(Math.round(px - sz * 0.5), Math.round(py - sz * 0.5), sz, sz);
    }
    ctx.restore();
  }

  function renderRunnerFrame(timestamp) {
    const canvas = document.getElementById('xr-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.25);
    const cssW = canvas.clientWidth || 390;
    const cssH = canvas.clientHeight || 360;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const dt = lastFrameTime ? Math.min(0.05, (timestamp - lastFrameTime) / 1000) : 0.016;
    lastFrameTime = timestamp;
    particleTime += dt;
    if (warpSurgeTimer > 0) warpSurgeTimer = Math.max(0, warpSurgeTimer - dt);
    if (portalFlareTimer > 0) portalFlareTimer = Math.max(0, portalFlareTimer - dt);

    const warpFrac = warpSurgeTimer / 0.45;
    const warpSpeedMult = 1 + warpFrac * 4.2;

    if (!isModalOpen && !isMenuOpen && !isRunFinished) {
      if (gateDistance > GAME_CONFIG.stopDistanceMeters) {
        gateDistance = Math.max(GAME_CONFIG.stopDistanceMeters, gateDistance - GAME_CONFIG.gateApproachSpeed * dt);
        trackScrollOffset = (trackScrollOffset + dt * 2.1 * warpSpeedMult) % 1;
      } else {
        trackScrollOffset = (trackScrollOffset + dt * 0.35) % 1;
        if (!isStoppedAtGate) {
          isStoppedAtGate = true;
          for (let i = 0; i < 3; i++) document.getElementById(`lane-${i}-card`)?.classList.add('is-fused');
        }
      }
    }
    craftVisualLane += (currentLane - craftVisualLane) * Math.min(1, dt * 14);

    const q = getCurrentQuestion();
    const theme = getThemeForLo(q.lo);
    const isPortraitCompact = cssW <= 600;
    const horizonY = cssH * (isPortraitCompact ? 0.50 : 0.57);
    const vpX = cssW * 0.5;
    const floorH = cssH - horizonY;

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Custom Background Image OR Default Midnight Void + Wireframe Floor
    const hasCustomBg = drawCustomBackgroundCover(ctx, cssW, cssH);

    if (!hasCustomBg) {
      const bgGrad = ctx.createLinearGradient(0, 0, 0, cssH);
      bgGrad.addColorStop(0, '#070710');
      bgGrad.addColorStop(Math.max(0.1, horizonY / cssH), '#090915');
      bgGrad.addColorStop(1, '#0d0d1c');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, cssW, cssH);

      const gridRgb = theme.gridRgb || '108, 92, 172';
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizonY, cssW, floorH);
      ctx.clip();

      const rowCount = 16;
      ctx.lineWidth = 1;
      for (let i = 0; i < rowCount; i++) {
        const t = (i + trackScrollOffset) / rowCount;
        const persp = Math.pow(t, 2.35);
        const y = horizonY + persp * floorH;
        ctx.strokeStyle = `rgba(${gridRgb}, ${(0.04 + persp * 0.34).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(cssW, y);
        ctx.stroke();
      }

      const colSpan = 22;
      const bottomSpacing = cssW * 0.11;
      for (let c = -colSpan; c <= colSpan; c++) {
        const xBot = vpX + c * bottomSpacing;
        const xTop = vpX + c * (bottomSpacing * 0.045);
        const distFade = Math.max(0.08, 1 - Math.abs(c) / (colSpan + 2));
        const lineGrad = ctx.createLinearGradient(xTop, horizonY, xBot, cssH);
        lineGrad.addColorStop(0, `rgba(${gridRgb}, 0.02)`);
        lineGrad.addColorStop(0.35, `rgba(${gridRgb}, ${(0.18 * distFade).toFixed(3)})`);
        lineGrad.addColorStop(1, `rgba(${gridRgb}, ${(0.34 * distFade).toFixed(3)})`);
        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(xTop, horizonY);
        ctx.lineTo(xBot, cssH);
        ctx.stroke();
      }
      ctx.restore();

      const fogGrad = ctx.createLinearGradient(0, horizonY - 24, 0, horizonY + 46);
      fogGrad.addColorStop(0, 'rgba(8, 8, 18, 0)');
      fogGrad.addColorStop(0.5, 'rgba(8, 8, 18, 0.85)');
      fogGrad.addColorStop(1, 'rgba(8, 8, 18, 0)');
      ctx.fillStyle = fogGrad;
      ctx.fillRect(0, horizonY - 24, cssW, 70);

      drawPixelStarfield(ctx, cssW, cssH, vpX, horizonY, theme, dt, warpSpeedMult);
    }

    // 2. Three Sleek Teal Perspective Track Beams
    const laneTrackBottomX = isPortraitCompact ? [vpX - cssW * 0.44, vpX, vpX + cssW * 0.44] : [vpX - cssW * 0.27, vpX, vpX + cssW * 0.27];
    const laneTrackTopX = [vpX - 28, vpX, vpX + 28];

    for (let l = 0; l < 3; l++) {
      const isTargetedLane = l === currentLane;
      const railGrad = ctx.createLinearGradient(laneTrackTopX[l], horizonY, laneTrackBottomX[l], cssH);
      railGrad.addColorStop(0, 'rgba(52, 168, 143, 0.05)');
      railGrad.addColorStop(0.28, isTargetedLane ? '#00ffcc' : 'rgba(52, 168, 143, 0.65)');
      railGrad.addColorStop(1, isTargetedLane ? '#00ffcc' : 'rgba(52, 168, 143, 0.85)');
      ctx.save();
      ctx.fillStyle = railGrad;
      if (isTargetedLane) { ctx.shadowColor = '#00ffcc'; ctx.shadowBlur = 12; }
      const topHalf = isTargetedLane ? 1.4 : 0.9;
      const botHalf = isTargetedLane ? 5.5 : 3.6;
      ctx.beginPath();
      ctx.moveTo(laneTrackTopX[l] - topHalf, horizonY);
      ctx.lineTo(laneTrackTopX[l] + topHalf, horizonY);
      ctx.lineTo(laneTrackBottomX[l] + botHalf, cssH);
      ctx.lineTo(laneTrackBottomX[l] - botHalf, cssH);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 3. Three Neon Portal Frames Fusing 1:1 Onto Answer Cards
    const depthProgress = 1 - Math.min(1, Math.max(0, (gateDistance - GAME_CONFIG.stopDistanceMeters) / (GAME_CONFIG.gateStartDistance - GAME_CONFIG.stopDistanceMeters)));
    const easeProgress = Math.pow(depthProgress, 1.35);
    const canvasRect = canvas.getBoundingClientRect();
    portalHitboxes = [];

    for (let laneIdx = 0; laneIdx < 3; laneIdx++) {
      const cardEl = document.getElementById(`lane-${laneIdx}-card`);
      const spreadFrac = laneIdx - 1;
      let targetCx = vpX + spreadFrac * (cssW * 0.31);
      let targetCy = cssH * 0.52;
      let targetW = isPortraitCompact ? (cssW - 16) : Math.min(cssW * 0.29, 350);
      let targetH = isPortraitCompact ? 92 : 148;

      if (cardEl && canvasRect.width > 0) {
        const r = cardEl.getBoundingClientRect();
        if (r.width > 10 && r.height > 10) {
          targetCx = (r.left - canvasRect.left) + r.width * 0.5;
          targetCy = (r.top - canvasRect.top) + r.height * 0.5;
          targetW = r.width;
          targetH = r.height;
        }
      }
      const startCx = vpX + spreadFrac * 26;
      const startCy = horizonY - 4;
      const gx = startCx + (targetCx - startCx) * easeProgress;
      const gy = startCy + (targetCy - startCy) * easeProgress;
      const gw = 24 + (targetW - 24) * easeProgress;
      const gh = 20 + (targetH - 20) * easeProgress;
      const fusePad = easeProgress * 3;
      const boxX = gx - gw * 0.5 - fusePad;
      const boxY = gy - gh * 0.5 - fusePad;
      const boxW = gw + fusePad * 2;
      const boxH = gh + fusePad * 2;
      portalHitboxes.push({ lane: laneIdx, x: boxX, y: boxY, w: boxW, h: boxH });

      const pColor = LANE_COLORS[laneIdx];
      const isTargeted = laneIdx === currentLane;
      const isFlaring = portalFlareLane === laneIdx && portalFlareTimer > 0;
      const isFusedNow = depthProgress >= 0.98;

      ctx.save();
      ctx.strokeStyle = pColor;
      ctx.fillStyle = pColor;
      ctx.lineWidth = isFlaring ? 6.5 : (isFusedNow ? (isTargeted ? 4.5 : 3.2) : (isTargeted ? 4 : 2.8));
      ctx.shadowColor = pColor;
      ctx.shadowBlur = isFlaring ? 26 : (isFusedNow ? (isTargeted ? 20 : 12) : (isTargeted ? 14 : 7));
      ctx.globalAlpha = isFlaring ? 0.28 : (isTargeted ? 0.14 : 0.06);
      if (typeof ctx.roundRect === 'function') {
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, boxH, 8);
        ctx.fill();
        ctx.globalAlpha = isTargeted ? 0.98 : (isFusedNow ? 0.82 : 0.72);
        ctx.stroke();
      } else {
        ctx.fillRect(boxX, boxY, boxW, boxH);
        ctx.globalAlpha = isTargeted ? 0.98 : (isFusedNow ? 0.82 : 0.72);
        ctx.strokeRect(boxX, boxY, boxW, boxH);
      }
      ctx.restore();
    }

    // 4. Teal Diamond Player Craft
    const craftY = cssH * (isPortraitCompact ? 0.91 : 0.93);
    const craftT = Math.max(0, Math.min(1, (craftY - horizonY) / Math.max(1, floorH)));
    const interpRailTop = vpX + (craftVisualLane - 1) * 28;
    const interpRailBot = vpX + (craftVisualLane - 1) * (isPortraitCompact ? cssW * 0.44 : cssW * 0.27);
    const craftX = interpRailTop + (interpRailBot - interpRailTop) * craftT;
    const hoverBob = Math.sin(particleTime * 4.5) * 2;
    const bankTilt = (currentLane - craftVisualLane) * 0.12;
    const craftHalfW = isPortraitCompact ? 34 : 52;
    const craftHalfH = isPortraitCompact ? 38 : 54;

    ctx.save();
    ctx.translate(craftX, craftY + hoverBob);
    ctx.rotate(bankTilt);
    ctx.shadowColor = '#00e6b8';
    ctx.shadowBlur = 16;
    const craftGrad = ctx.createLinearGradient(0, -craftHalfH, 0, craftHalfH * 0.6);
    craftGrad.addColorStop(0, '#50caa8');
    craftGrad.addColorStop(1, '#268b72');
    ctx.fillStyle = craftGrad;
    ctx.beginPath();
    ctx.moveTo(0, -craftHalfH);
    ctx.lineTo(craftHalfW, 0);
    ctx.lineTo(0, craftHalfH);
    ctx.lineTo(-craftHalfW, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 255, 204, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    animFrameId = requestAnimationFrame(renderRunnerFrame);
  }

  // =========================================================================
  // PERSISTENCE & PUBLIC API
  // =========================================================================
  async function persistAppState() {
    if (!window.notebookAppApi || typeof window.notebookAppApi.setAppState !== 'function') return;
    try {
      await window.notebookAppApi.setAppState({
        bestXp,
        bestStreak,
        masteredIds,
        isHintsVisible,
        isSoundEnabled,
        isSfxEnabled,
        isTimerEnabled,
        isTimesUpFailEnabled,
        bgmVolume,
        phaseFilter,
        sectorFilter: document.getElementById('sector-filter')?.value || 'all',
        angleFilter: document.getElementById('angle-filter')?.value || 'all'
      });
    } catch (e) {}
  }

  async function restoreAppState() {
    ErrorTelemetry.load();
    try {
      const rawBg = localStorage.getItem(CUSTOM_BG_STORAGE_KEY);
      if (rawBg) {
        const parsed = JSON.parse(rawBg);
        if (typeof parsed.dim === 'number') {
          customBgDim = parsed.dim;
          const dimSlider = document.getElementById('bg-dim-slider');
          if (dimSlider) dimSlider.value = String(Math.round(customBgDim * 100));
        }
        if (parsed.dataUrl) {
          loadCustomBgFromDataUrl(parsed.dataUrl, parsed.name || 'Saved Image');
        }
      }
    } catch (e) {}
    syncCustomBgUI();

    if (!window.notebookAppApi || typeof window.notebookAppApi.getAppState !== 'function') return;
    try {
      const s = await window.notebookAppApi.getAppState();
      if (!s) return;
      if (typeof s.bestXp === 'number') bestXp = s.bestXp;
      if (typeof s.bestStreak === 'number') bestStreak = s.bestStreak;
      if (Array.isArray(s.masteredIds)) masteredIds = s.masteredIds;
      if (typeof s.isHintsVisible === 'boolean') isHintsVisible = s.isHintsVisible;
      if (typeof s.isSoundEnabled === 'boolean') isSoundEnabled = s.isSoundEnabled;
      if (typeof s.isSfxEnabled === 'boolean') isSfxEnabled = s.isSfxEnabled;
      if (typeof s.isTimerEnabled === 'boolean') isTimerEnabled = s.isTimerEnabled;
      if (typeof s.isTimesUpFailEnabled === 'boolean') isTimesUpFailEnabled = s.isTimesUpFailEnabled;
      if (typeof s.bgmVolume === 'number') {
        bgmVolume = s.bgmVolume;
        const slider = document.getElementById('bgm-volume-slider');
        if (slider) slider.value = String(Math.round(bgmVolume * 100));
      }
      if (s.phaseFilter) {
        phaseFilter = s.phaseFilter;
        document.querySelectorAll('.phase-mix-pill[data-phase]').forEach((p) => { p.classList.toggle('is-selected', p.dataset.phase === phaseFilter); });
      }
      const sf = document.getElementById('sector-filter');
      const af = document.getElementById('angle-filter');
      if (sf && s.sectorFilter) sf.value = s.sectorFilter;
      if (af && s.angleFilter) af.value = s.angleFilter;
    } catch (e) {}
  }

  function openLabModal() {
    const q = getCurrentQuestion();
    if (!q || !q.hasLabs || !Array.isArray(q.labs) || !q.labs.length) return;
    const wrap = document.getElementById('lab-panels-wrap');
    const titleEl = document.getElementById('lab-modal-title');
    if (titleEl) titleEl.textContent = `🧪 Diagnostic Lab Profile — ${q.loTitle}`;
    if (wrap) {
      const grouped = {};
      q.labs.forEach((lab) => {
        const cat = lab.category || 'General Labs';
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push(lab);
      });
      const orderedCats = LAB_CATEGORY_ORDER.filter((c) => grouped[c]).concat(
        Object.keys(grouped).filter((c) => !LAB_CATEGORY_ORDER.includes(c))
      );
      wrap.innerHTML = orderedCats.map((cat) => {
        const cardsHtml = grouped[cat].map((lab) => {
          const st = lab.status || 'normal';
          const isPos = String(lab.value).toUpperCase().includes('POSITIVE');
          const pillText = isPos ? 'POSITIVE' : (st === 'high' ? 'HIGH' : (st === 'low' ? 'LOW' : 'NORMAL'));
          const refVal = lab.ref || lab.normal || '—';
          return `<div class="lab-card is-${st} amboss-scan-target">
            <span class="lab-status-pill">${pillText}</span>
            <span class="lab-card-val">${lab.name}: ${lab.value}</span>
            <span class="lab-card-ref">(Ref: ${refVal})</span>
          </div>`;
        }).join('');
        return `<div class="lab-category-block"><h3 class="lab-category-title">${cat}</h3><div class="lab-cards-grid">${cardsHtml}</div></div>`;
      }).join('');
    }
    isModalOpen = true; document.getElementById('vignette-overlay')?.classList.remove('is-timer-urgent');
    document.getElementById('lab-backdrop')?.classList.add('is-open');
    playSfx('steer');
  }

  function closeLabModal() {
    document.getElementById('lab-backdrop')?.classList.remove('is-open');
    if (!document.getElementById('outcome-backdrop')?.classList.contains('is-open') &&
        !document.getElementById('codex-backdrop')?.classList.contains('is-open') &&
        !document.getElementById('summary-backdrop')?.classList.contains('is-open')) {
      isModalOpen = false;
    }
  }

  const PublicAPI = {
    toggleMenuDrawer() {
      isMenuOpen = !isMenuOpen;
      const backdrop = document.getElementById('menu-backdrop');
      const btn = document.getElementById('menu-toggle-btn');
      if (backdrop) backdrop.classList.toggle('is-open', isMenuOpen);
      if (btn) { btn.classList.toggle('is-active', isMenuOpen); btn.setAttribute('aria-expanded', String(isMenuOpen)); }
      if (isMenuOpen) { syncMissedOptionLabel(); buildSkillTree(); }
    },
    toggleHintsBar() {
      isHintsVisible = !isHintsVisible;
      syncHintsUI();
      playSfx('steer');
      persistAppState();
    },
    openLabModal,
    closeLabModal,
    openCodex() {
      isModalOpen = true; document.getElementById('vignette-overlay')?.classList.remove('is-timer-urgent');
      renderCodexTable();
      document.getElementById('codex-backdrop')?.classList.add('is-open');
    },
    closeCodex() {
      document.getElementById('codex-backdrop')?.classList.remove('is-open');
      if (!document.getElementById('outcome-backdrop')?.classList.contains('is-open') &&
          !document.getElementById('summary-backdrop')?.classList.contains('is-open') &&
          !document.getElementById('lab-backdrop')?.classList.contains('is-open')) {
        isModalOpen = false;
      }
    },
    openCodexFromMenu() { if (isMenuOpen) this.toggleMenuDrawer(); this.openCodex(); },
    setCodexTag(tag) {
      codexTag = tag;
      document.querySelectorAll('.phase-mix-pill[data-codex-tag]').forEach((p) => { p.classList.toggle('is-selected', p.dataset.codexTag === tag); });
      renderCodexTable();
    },
    renderCodexTable,
    skipCurrentQuestion() {
      if (isModalOpen || isRunFinished) return;
      if (timerIntervalId) clearInterval(timerIntervalId);
      playSfx('steer');
      if (currentIndex + 1 >= activeDeck.length) { openSummaryModal(); return; }
      currentIndex++;
      prepareNextGate();
    },
    skipFromMenu() { if (isMenuOpen) this.toggleMenuDrawer(); this.skipCurrentQuestion(); },
    reviewPreviousGate,
    toggleTimerActive() {
      if (isRunFinished) return;
      isTimerEnabled = !isTimerEnabled;
      if (isTimerEnabled) { startQuestionTimer(); playSfx('steer'); }
      else { if (timerIntervalId) clearInterval(timerIntervalId); syncTimerControlsUI(); }
      persistAppState();
    },
    startTimedSession() {
      isTimerEnabled = true;
      isTimesUpFailEnabled = true;
      if (isMenuOpen) this.toggleMenuDrawer();
      syncTimerControlsUI();
      startQuestionTimer();
      playSfx('warp');
      persistAppState();
    },
    applyTimerSettings() {
      const modeSel = document.getElementById('times-up-select');
      if (modeSel) isTimesUpFailEnabled = modeSel.value === 'fail';
      syncTimerControlsUI();
      persistAppState();
    },
    toggleMasterSound() {
      isSoundEnabled = !isSoundEnabled;
      const customAudio = document.getElementById('custom-bgm-audio');
      if (!isSoundEnabled) { stopProceduralZombiesBgm(); if (customAudio) customAudio.pause(); }
      else if (isBgmPlaying) {
        if (customBgmUrl && customAudio) { stopProceduralZombiesBgm(); customAudio.volume = bgmVolume; customAudio.play().catch(() => {}); }
        else { startProceduralZombiesBgm(); }
      }
      syncSoundControlsUI();
      persistAppState();
    },
    toggleSfx() {
      isSfxEnabled = !isSfxEnabled;
      if (isSfxEnabled && !isSoundEnabled) isSoundEnabled = true;
      syncSoundControlsUI();
      persistAppState();
    },
    toggleBgm() {
      const customAudio = document.getElementById('custom-bgm-audio');
      isBgmPlaying = !isBgmPlaying;
      if (isBgmPlaying) {
        if (!isSoundEnabled) isSoundEnabled = true;
        if (customBgmUrl && customAudio) { stopProceduralZombiesBgm(); customAudio.volume = bgmVolume; customAudio.play().catch(() => {}); }
        else { startProceduralZombiesBgm(); }
      } else {
        stopProceduralZombiesBgm();
        if (customAudio) customAudio.pause();
      }
      syncSoundControlsUI();
      persistAppState();
    },
    updateBgmVolume(val) {
      bgmVolume = Math.max(0, Math.min(1, Number(val) / 100));
      const customAudio = document.getElementById('custom-bgm-audio');
      if (customAudio) customAudio.volume = bgmVolume;
      if (bgmNodes.masterGain && audioCtx) bgmNodes.masterGain.gain.setTargetAtTime(bgmVolume * 0.45, audioCtx.currentTime, 0.05);
      syncSoundControlsUI();
      persistAppState();
    },
    handleCustomBgmUpload(evt) {
      const file = evt.target && evt.target.files ? evt.target.files[0] : null;
      if (!file) return;
      if (customBgmUrl) URL.revokeObjectURL(customBgmUrl);
      customBgmUrl = URL.createObjectURL(file);
      customBgmName = file.name.length > 16 ? file.name.slice(0, 13) + '…' : file.name;
      isSoundEnabled = true;
      isBgmPlaying = true;
      const customAudio = document.getElementById('custom-bgm-audio');
      stopProceduralZombiesBgm();
      if (customAudio) { customAudio.src = customBgmUrl; customAudio.volume = bgmVolume; customAudio.play().catch(() => {}); }
      syncSoundControlsUI();
      persistAppState();
    },
    handleCustomBgUpload,
    clearCustomBg,
    updateCustomBgDim,
    applyFilters() { buildDeck(false); resetRunState(); buildSkillTree(); persistAppState(); },
    setPhaseFilter(val) {
      phaseFilter = val;
      document.querySelectorAll('.phase-mix-pill[data-phase]').forEach((p) => { p.classList.toggle('is-selected', p.dataset.phase === val); });
      this.applyFilters();
    },
    selectSectorFromTree(loNum) {
      const sel = document.getElementById('sector-filter');
      if (sel) sel.value = String(loNum);
      this.applyFilters();
      if (isMenuOpen) this.toggleMenuDrawer();
    },
    restartOrdered() { closeAllModals(); if (isMenuOpen) this.toggleMenuDrawer(); buildDeck(false); resetRunState(); },
    restartRandomized() { closeAllModals(); if (isMenuOpen) this.toggleMenuDrawer(); buildDeck(true); resetRunState(); },
    retryMissedOnly() {
      if (!missedQuestions.length) return;
      const copy = missedQuestions.slice();
      closeAllModals();
      buildDeck(true, copy);
      resetRunState();
    },
    handleResetMastery(btn) {
      if (!btn) return;
      if (btn.dataset.armed !== 'true') {
        btn.dataset.armed = 'true';
        btn.textContent = '⚠ Confirm Reset?';
        setTimeout(() => {
          if (btn.dataset.armed === 'true') { btn.dataset.armed = 'false'; btn.textContent = '⚠ Reset Mastery'; }
        }, 3200);
        return;
      }
      btn.dataset.armed = 'false';
      btn.textContent = '⚠ Reset Mastery';
      masteredIds = [];
      missedQuestions = [];
      completedHistory = [];
      reviewingHistoryIdx = -1;
      bestXp = 0;
      bestStreak = 0;
      phaseFilter = 'all';
      ErrorTelemetry.reset();
      const sf = document.getElementById('sector-filter');
      const af = document.getElementById('angle-filter');
      if (sf) sf.value = 'all';
      if (af) af.value = 'all';
      document.querySelectorAll('.phase-mix-pill[data-phase]').forEach((p) => { p.classList.toggle('is-selected', p.dataset.phase === 'all'); });
      syncMissedOptionLabel();
      buildDeck(false);
      resetRunState();
      buildSkillTree();
      persistAppState();
    },
    previewLaneTarget(laneIndex) {
      if (isModalOpen || isMenuOpen || isRunFinished || laneIndex < 0 || laneIndex > 2) return;
      if (currentLane !== laneIndex) {
        currentLane = laneIndex;
        updateLaneHighlight();
        const now = performance.now();
        if (now - lastSteerSfxTime > 95) { lastSteerSfxTime = now; playSfx('steer'); }
      }
    },
    selectLaneAndResolve(laneIndex) {
      if (isModalOpen || isMenuOpen || isRunFinished || laneIndex < 0 || laneIndex > 2) return;
      currentLane = laneIndex;
      hasChosenLane = true;
      portalFlareLane = laneIndex;
      portalFlareTimer = 0.35;
      updateLaneHighlight();
      playSfx('steer');
      resolveGateChoice(laneIndex);
    },
    scrollOutcomeBody(deltaY) {
      const body = document.getElementById('outcome-scroll-body');
      if (!body) return;
      if (typeof body.scrollBy === 'function') body.scrollBy({ top: deltaY, behavior: 'smooth' });
      else body.scrollTop += deltaY;
    },
    continueToNextGate() {
      // If browsing completed history, step forward through completed gates until returning to live gate
      if (reviewingHistoryIdx >= 0) {
        if (reviewingHistoryIdx < completedHistory.length - 1) {
          reviewingHistoryIdx += 1;
          const nextHist = completedHistory[reviewingHistoryIdx];
          playSfx('steer');
          populateOutcomeModal(
            nextHist.question,
            nextHist.chosenLane,
            nextHist.isCorrect,
            nextHist.xpDelta,
            nextHist.hpDeltaLabel,
            nextHist.isTimesUp,
            true
          );
          return;
        }
        // Reached end of completed history -> close review modal and return to current live gate
        reviewingHistoryIdx = -1;
        document.getElementById('outcome-backdrop')?.classList.remove('is-open');
        isModalOpen = false;
        return;
      }

      document.getElementById('outcome-backdrop')?.classList.remove('is-open');
      isModalOpen = false;
      if (playerHp <= 0 || currentIndex + 1 >= activeDeck.length) { openSummaryModal(); return; }
      currentIndex++;
      prepareNextGate();
    },
    exportMissedToAnkiCSV
  };

  window.XRRunner = PublicAPI;

  async function init() {
    initDynamicSelectors();
    await restoreAppState();
    syncHintsUI();
    syncMissedOptionLabel();
    buildDeck(false);
    updateTelemetryUI();
    prepareNextGate();

    const canvas = document.getElementById('xr-canvas');
    if (canvas) {
      canvas.addEventListener('click', (evt) => {
        if (isModalOpen || isMenuOpen || isRunFinished) return;
        const rect = canvas.getBoundingClientRect();
        const cx = evt.clientX - rect.left;
        const cy = evt.clientY - rect.top;
        for (let i = 0; i < portalHitboxes.length; i++) {
          const b = portalHitboxes[i];
          if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) { PublicAPI.selectLaneAndResolve(b.lane); return; }
        }
      });
      const hoverHandler = (evt) => {
        if (isModalOpen || isMenuOpen || isRunFinished) return;
        const rect = canvas.getBoundingClientRect();
        const cx = evt.clientX - rect.left;
        const cy = evt.clientY - rect.top;
        for (let i = 0; i < portalHitboxes.length; i++) {
          const b = portalHitboxes[i];
          if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) { PublicAPI.previewLaneTarget(b.lane); return; }
        }
      };
      canvas.addEventListener('mousemove', hoverHandler);
      canvas.addEventListener('pointermove', hoverHandler);
    }

    window.addEventListener('keydown', (e) => {
      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      if (activeTag === 'INPUT' || activeTag === 'SELECT' || activeTag === 'TEXTAREA') {
        if (e.key === 'Escape') { PublicAPI.closeCodex(); PublicAPI.closeLabModal(); if (isMenuOpen) PublicAPI.toggleMenuDrawer(); }
        return;
      }
      const key = e.key.toLowerCase();
      const outcomeOpen = document.getElementById('outcome-backdrop')?.classList.contains('is-open');
      const codexOpen = document.getElementById('codex-backdrop')?.classList.contains('is-open');
      const labOpen = document.getElementById('lab-backdrop')?.classList.contains('is-open');

      if (e.key === 'Escape') {
        if (labOpen) { PublicAPI.closeLabModal(); return; }
        if (codexOpen) { PublicAPI.closeCodex(); return; }
        if (isMenuOpen) { PublicAPI.toggleMenuDrawer(); return; }
      }
      if (labOpen) { if (key === 'l') { e.preventDefault(); PublicAPI.closeLabModal(); } return; }
      if (codexOpen) { if (key === 'c') { e.preventDefault(); PublicAPI.closeCodex(); } return; }
      if (outcomeOpen) {
        if (key === 'b') { e.preventDefault(); PublicAPI.reviewPreviousGate(); }
        else if (key === ' ' || key === 'enter') { e.preventDefault(); PublicAPI.continueToNextGate(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); PublicAPI.scrollOutcomeBody(140); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); PublicAPI.scrollOutcomeBody(-140); }
        return;
      }
      if (key === 'm') { e.preventDefault(); PublicAPI.toggleMenuDrawer(); return; }
      if (isMenuOpen || isRunFinished) return;

      if (key === 'b') { e.preventDefault(); PublicAPI.reviewPreviousGate(); }
      else if (key === 'l') { e.preventDefault(); PublicAPI.openLabModal(); }
      else if (key === 'h') { e.preventDefault(); PublicAPI.toggleHintsBar(); }
      else if (key === 'c') { e.preventDefault(); PublicAPI.openCodex(); }
      else if (key === 's') { e.preventDefault(); PublicAPI.skipCurrentQuestion(); }
      else if (key === 't') { e.preventDefault(); PublicAPI.toggleTimerActive(); }
      else if (key === '1' || key === 'a' || e.key === 'ArrowLeft') { e.preventDefault(); PublicAPI.selectLaneAndResolve(0); }
      else if (key === '2' || key === 'w' || e.key === 'ArrowUp') { e.preventDefault(); PublicAPI.selectLaneAndResolve(1); }
      else if (key === '3' || key === 'd' || e.key === 'ArrowRight') { e.preventDefault(); PublicAPI.selectLaneAndResolve(2); }
    });

    if (animFrameId) cancelAnimationFrame(animFrameId);
    animFrameId = requestAnimationFrame(renderRunnerFrame);

    if (window.notebookAppApi && typeof window.notebookAppApi.notifyAppReady === 'function') {
      window.notebookAppApi.notifyAppReady();
    }
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
