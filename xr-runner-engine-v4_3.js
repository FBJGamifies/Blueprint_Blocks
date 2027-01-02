/* =========================================================================
   XR 3-LANE DIAGNOSTIC RUNNER — ENGINE (v4.3.16 / 2s Dramatic Impact FX)
   ========================================================================= */
(function () {
  const DATA = window.LECTURE_DATA || {};
  const CFG = Object.assign({
    title: 'XR 3-Lane Diagnostic Runner (v4.3)',
    kicker: 'Interactive XR Raid',
    lectureTag: 'XR_v4_3',
    mode: 'classic', // 'classic' | 'socratic'
    maxHp: 100,
    hpPenalty: 15,
    hpReward: 5,
    healAmount: 25,
    healStreakStep: 4,
    stopDistanceMeters: 5,
    gateStartDistance: 95,
    gateApproachSpeed: 30,
    timerSeconds: 85,
    metaFadeMs: 3000,
    keyFadeMs: 5000,
    holdToFlagMs: 2000,
    postHoldReviewDelayMs: 500
  }, DATA.config || {});

  const LANE_COLORS = ['#ff2d78', '#00ffcc', '#ffe04a'];
  const REQUEUE_STORAGE_KEY = `fbj_xr_requeue_${CFG.lectureTag}`;
  const TELEMETRY_STORAGE_KEY = `fbj_xr_telemetry_${CFG.lectureTag}`;
  const ACTION_STORAGE_KEY = 'fbj_xr_answer_action';
  const CODEX_DATA = Array.isArray(DATA.codex) ? DATA.codex : [];
  const CODEX_TAGS = Array.isArray(DATA.codexTags) ? DATA.codexTags : [];
  const ALL_QUESTIONS = Array.isArray(DATA.questions) ? DATA.questions : [];
  const LO_VISUAL_THEMES = DATA.themes || {};

  const flaggedForRequeue = new Set();
  let activeDeck = [];
  let missedQuestions = [];
  let masteredIds = [];
  let completedHistory = [];
  let reviewingHistoryIdx = -1;
  let telemetryRecords = {};
  let gateStartTimeMs = performance.now();

  let currentIndex = 0;
  let currentLane = 1;
  let hasChosenLane = false;
  let craftVisualLane = 1;
  let playerHp = CFG.maxHp;
  let playerXp = 0;
  let bestXp = 0;
  let streak = 0;
  let bestStreak = 0;
  let correctCount = 0;
  let answeredCount = 0;
  let healCheckpointCounter = 0;
  let gateDistance = CFG.gateStartDistance;
  let isModalOpen = false;
  let isMenuOpen = false;
  let isRunFinished = false;
  let isHoldSequenceActive = false;
  let isImpactAnimating = false;
  let impactState = null;
  let isAnswerActionEnabled = true;
  let activeModalQuestion = null;
  let isHintsVisible = false;
  let isSoundEnabled = true;
  let isSfxEnabled = true;
  let isTimerEnabled = false;
  let isTimesUpFailEnabled = true;
  let timeRemaining = CFG.timerSeconds || 85;
  let timerIntervalId = null;
  let metaFadeTimeoutId = null;
  let keyFadeTimeoutId = null;
  let phaseFilter = 'all';
  let urlLoFilter = new Set();
  let codexTag = 'all';
  let lastFrameTime = 0;
  let animFrameId = null;
  let trackScrollOffset = 0;
  let particleTime = 0;
  let warpSurgeTimer = 0;
  let portalFlareLane = -1;
  let portalFlareTimer = 0;
  let audioCtx = null;
  let portalHitboxes = [];
  let isBgmPlaying = false;
  let bgmVolume = 0.35;
  let customBgmUrl = null;
  let customBgmName = '';

  const socraticState = {
    currentRung: 0,
    hintTier: 0,
    revealedLabs: false,
    rungAttempts: {},
    missedAnyRung: false
  };

  function isSocraticMode() {
    return (CFG.mode === 'socratic') || (DATA.config && DATA.config.mode === 'socratic');
  }

  function isUntimedSocratic() {
    return isSocraticMode() && (Number(CFG.timerSeconds || 0) === 0);
  }

  function resetSocraticState() {
    socraticState.currentRung = 0;
    socraticState.hintTier = 0;
    socraticState.revealedLabs = false;
    socraticState.rungAttempts = {};
    socraticState.missedAnyRung = false;
  }

  function getQuestionHint(q, hintTier) {
    const tier = typeof hintTier === 'number' ? hintTier : socraticState.hintTier;
    if (q && Array.isArray(q.hintLadder) && q.hintLadder.length > 0) {
      const idx = Math.min(Math.max(0, tier), q.hintLadder.length - 1);
      if (typeof q.hintLadder[idx] === 'string' && q.hintLadder[idx].trim()) {
        return q.hintLadder[idx].trim();
      }
    }
    return (
      (q && typeof q.clue === 'string' && q.clue.trim()) ||
      (q && typeof q.secondOrderClue === 'string' && q.secondOrderClue.trim()) ||
      (q && typeof q.phase1Pearl === 'string' && q.phase1Pearl.trim()) ||
      (q && typeof q.phase2Hallmark === 'string' && q.phase2Hallmark.trim()) ||
      (q && typeof q.phase3Secret === 'string' && q.phase3Secret.trim()) ||
      ''
    );
  }

  function getActiveSocraticRung(q) {
    if (!isSocraticMode() || !q || !Array.isArray(q.rungs) || !q.rungs.length) return null;
    const idx = Math.min(socraticState.currentRung, q.rungs.length - 1);
    return q.rungs[idx];
  }

  function getActivePromptChoicesAndAnswer(q) {
    const rung = getActiveSocraticRung(q);
    if (rung && Array.isArray(rung.choices) && rung.choices.length) {
      return {
        stem: q.stem && (rung.prompt || rung.stem) ? `${q.stem}<br><br><strong>${rung.prompt || rung.stem}</strong>` : (rung.prompt || rung.stem || q.stem),
        choices: rung.choices,
        correctIndex: typeof rung.correctIndex === 'number' ? rung.correctIndex : 0,
        rungLabel: rung.label || `Rung ${socraticState.currentRung + 1}/${q.rungs.length}`
      };
    }
    return {
      stem: q.stem,
      choices: q.choices || [],
      correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : 0,
      rungLabel: null
    };
  }

  const bgmNodes = { masterGain: null, droneOsc1: null, droneOsc2: null, noteIntervalId: null };

  // Background & Tron Cycles
  const ROYGBIV = ['#ff2d2d', '#ff8c00', '#ffe04a', '#00e676', '#2979ff', '#4b0082', '#b388ff'];
  const TRON_COLORS = ['#00ffcc', '#ff2d78', '#ffe04a', '#2979ff'];
  const DIRS = [{ dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }, { dx: 0, dy: -1 }];

  const PARTICLES = Array.from({ length: 225 }, (_, i) => ({
    dx: Math.cos(i * 2.39996) * (0.08 + Math.sqrt((i * 0.7548) % 1) * 1.15),
    dy: Math.sin(i * 2.39996) * (0.08 + Math.sqrt((i * 0.7548) % 1) * 1.15) * 0.72 - 0.16,
    z: 0.04 + ((i + 0.5) / 225) * 0.96,
    speed: (0.085 + (i % 7) * 0.018) * 1.25,
    baseSize: 1.4 + (i % 4) * 1.25,
    color: ROYGBIV[i % ROYGBIV.length]
  }));

  let LIGHT_WALLS = [];
  const BURSTS = [];
  const COLS = 64, ROWS = 48;
  const CYCLES = Array.from({ length: 4 }, (_, id) => ({
    id, gx: id % 2 === 0 ? 12 : 52, gy: id < 2 ? 14 : 36, dir: id % 2 === 0 ? 0 : 2,
    speed: 14 + id * 1.5, color: TRON_COLORS[id % TRON_COLORS.length],
    turnCd: 0.5 + Math.random(), sx: id % 2 === 0 ? 12 : 52, sy: id < 2 ? 14 : 36
  }));

  function setText(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; }

  function formatBioHtml(input) {
    let s = String(input ?? '');
    if (!s) return '';
    const tokens = [];
    const stash = (m) => {
      const key = `\u0000TOK${tokens.length}\u0000`;
      tokens.push(m);
      return key;
    };
    s = s.replace(/<\/?(?:sup|sub|br|strong|em)\b[^>]*>|&(?:alpha|beta|gamma|delta|epsilon|kappa|lambda|mu|omega|pi|sigma|tau|Alpha|Beta|Gamma|Delta|Omega|prime|ge|le|amp|lt|gt);/g, stash);
    s = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    s = s.replace(/\b(HDL|LDL|VLDL|IDL)([23])([a-c]?)\b/g, (_, p, d, suf) => stash(`${p}<sub>${d}${suf}</sub>`));
    const ionRe = /(^|[\s([/])((?:Ca|Mg|Fe|Zn|Cu|Ba)2\+|(?:Na|K|H|Li|Ag|NH4)\+|(?:Cl|F|Br|I|OH|HCO3)-|CD(?:4|8)\+)(?=$|[\s,.;:)\]/])/g;
    s = s.replace(ionRe, (full, prefix, ion) => {
      const m = ion.match(/^([A-Za-z0-9]+?)(\d*[+-])$/);
      return m ? `${prefix}${stash(`${m[1]}<sup>${m[2]}</sup>`)}` : full;
    });
    const gasRe = /(^|[\s([/])((?:P[aA]?|S[aA]?|C)?O2|CO2|H2O)(?=$|[\s,.;:)\]/])/g;
    s = s.replace(gasRe, (full, prefix, gas) => {
      const m = gas.match(/^([A-Za-z]+?)(\d+)$/);
      return m ? `${prefix}${stash(`${m[1]}<sub>${m[2]}</sub>`)}` : full;
    });
    s = s.replace(/(?:[x×]\s*)?10\^([+-]?\d+)/gi, (full, exp) => {
      const prefix = /[x×]/i.test(full) ? '&times; ' : '';
      return stash(`${prefix}10<sup>${exp}</sup>`);
    });
    const greek = [
      ['alpha', '&alpha;'], ['beta', '&beta;'], ['gamma', '&gamma;'], ['delta', '&delta;'],
      ['epsilon', '&epsilon;'], ['kappa', '&kappa;'], ['lambda', '&lambda;'], ['mu', '&mu;'],
      ['omega', '&omega;'], ['pi', '&pi;'], ['sigma', '&sigma;'], ['tau', '&tau;'],
      ['Alpha', '&Alpha;'], ['Beta', '&Beta;'], ['Gamma', '&Gamma;'], ['Delta', '&Delta;'], ['Omega', '&Omega;']
    ];
    for (const [word, ent] of greek) {
      s = s.replace(new RegExp(`\\b${word}\\b`, 'g'), () => stash(ent));
    }
    return s.replace(/\u0000TOK(\d+)\u0000/g, (_, i) => tokens[Number(i)]);
  }

  function setHtml(id, val) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = formatBioHtml(val);
  }

  function loadFlags() {
    try {
      const arr = JSON.parse(localStorage.getItem(REQUEUE_STORAGE_KEY) || '[]');
      if (Array.isArray(arr)) arr.forEach((id) => flaggedForRequeue.add(String(id)));
    } catch (e) {}
  }
  function saveFlags() { try { localStorage.setItem(REQUEUE_STORAGE_KEY, JSON.stringify(Array.from(flaggedForRequeue))); } catch (e) {} }
  function loadTelemetry() { try { const raw = localStorage.getItem(TELEMETRY_STORAGE_KEY); if (raw) telemetryRecords = JSON.parse(raw) || {}; } catch (e) {} }
  function saveTelemetry() { try { localStorage.setItem(TELEMETRY_STORAGE_KEY, JSON.stringify(telemetryRecords)); } catch (e) {} }
  function loadAnswerActionPref() {
    try {
      const saved = localStorage.getItem(ACTION_STORAGE_KEY);
      if (saved === 'false') isAnswerActionEnabled = false;
      else if (saved === 'true') isAnswerActionEnabled = true;
    } catch (e) {}
  }
  function saveAnswerActionPref() {
    try { localStorage.setItem(ACTION_STORAGE_KEY, String(isAnswerActionEnabled)); } catch (e) {}
  }

  function logTelemetryAttempt(q, isCorrect) {
    const elapsedMs = Math.max(250, Math.round(performance.now() - gateStartTimeMs));
    const rec = telemetryRecords[q.id] || { id: q.id, lo: q.lo, hits: 0, misses: 0, avgMs: elapsedMs, errorTags: {} };
    rec.avgMs = Math.round((rec.avgMs + elapsedMs) / 2);
    if (isCorrect) rec.hits += 1;
    else {
      rec.misses += 1;
      const tags = [q.angle, q.phaseFocus, ...(Array.isArray(q.errorTags) ? q.errorTags : [])].filter(Boolean);
      tags.forEach((t) => { rec.errorTags[t] = (rec.errorTags[t] || 0) + 1; });
    }
    telemetryRecords[q.id] = rec;
    saveTelemetry();
  }

  function getWeakestPatterns() {
    const counts = {};
    Object.values(telemetryRecords).forEach((rec) => {
      if (rec.misses > 0) Object.entries(rec.errorTags || {}).forEach(([tag, cnt]) => { counts[tag] = (counts[tag] || 0) + cnt; });
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }

  function syncRequeueWithMissed(q, shouldQueue) {
    if (!q || !q.id) return;
    if (shouldQueue) {
      flaggedForRequeue.add(String(q.id));
      if (!missedQuestions.some((item) => item.id === q.id)) missedQuestions.push(q);
    } else {
      flaggedForRequeue.delete(String(q.id));
      const rec = telemetryRecords[q.id];
      if (!rec || rec.misses <= 0) missedQuestions = missedQuestions.filter((item) => item.id !== q.id);
    }
    saveFlags();
    syncMissedOptionLabel();
  }

  function fisherYatesShuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function shuffleQuestionOptions(q) {
    const next = Object.assign({}, q);
    if (Array.isArray(q.choices) && q.choices.length) {
      const indexed = q.choices.map((text, idx) => ({ text, isCorrect: idx === q.correctIndex }));
      const shuffled = fisherYatesShuffle(indexed);
      next.choices = shuffled.map((item) => item.text);
      next.correctIndex = Math.max(0, shuffled.findIndex((item) => item.isCorrect));
    }
    if (Array.isArray(q.rungs) && q.rungs.length) {
      next.rungs = q.rungs.map((r) => {
        if (!Array.isArray(r.choices) || !r.choices.length) return r;
        const indexed = r.choices.map((text, idx) => ({ text, isCorrect: idx === r.correctIndex }));
        const shuffled = fisherYatesShuffle(indexed);
        return Object.assign({}, r, { choices: shuffled.map((item) => item.text), correctIndex: Math.max(0, shuffled.findIndex((item) => item.isCorrect)) });
      });
    }
    return next;
  }

  function getComboMultiplier() { return Math.min(3.0, 1.0 + streak * 0.25); }
  function getThemeForLo(loNum) { return LO_VISUAL_THEMES[String(loNum)] || LO_VISUAL_THEMES[loNum] || { tag: 'DIAGNOSTIC VOID', particleColor: '#f5dc62', gridRgb: '112, 96, 168', railColor: '#34a88f' }; }

  function ensureAudioContext() {
    if (!isSoundEnabled) return null;
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctor();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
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
      osc.connect(gain); gain.connect(ctx.destination);
      const map = {
        steer: [340, 520, 0.08, 'triangle'],
        correct: [523.25, 987.77, 0.34, 'sine'],
        heal: [440, 880, 0.28, 'sine'],
        bounce: [280, 110, 0.18, 'square'],
        wrong: [165, 38, 0.45, 'sawtooth'],
        warp: [240, 740, 0.24, 'sine']
      };
      const [f0, f1, dur, wave] = map[type] || map.steer;
      osc.type = wave; osc.frequency.setValueAtTime(f0, now); osc.frequency.exponentialRampToValueAtTime(f1, now + dur);
      gain.gain.setValueAtTime(0.11, now); gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.start(now); osc.stop(now + dur);
    } catch (e) {}
  }

  function startProceduralZombiesBgm() {
    stopProceduralZombiesBgm();
    if (!isSoundEnabled) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const master = ctx.createGain(); master.gain.setValueAtTime(bgmVolume * 0.45, ctx.currentTime); master.connect(ctx.destination);
    bgmNodes.masterGain = master;
    const d1 = ctx.createOscillator(), d2 = ctx.createOscillator(), filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.setValueAtTime(165, ctx.currentTime);
    d1.type = 'sawtooth'; d2.type = 'sawtooth';
    d1.frequency.setValueAtTime(55, ctx.currentTime); d2.frequency.setValueAtTime(55.45, ctx.currentTime);
    d1.connect(filter); d2.connect(filter); filter.connect(master);
    d1.start(); d2.start();
    bgmNodes.droneOsc1 = d1; bgmNodes.droneOsc2 = d2;
  }

  function stopProceduralZombiesBgm() {
    if (bgmNodes.noteIntervalId) { clearInterval(bgmNodes.noteIntervalId); bgmNodes.noteIntervalId = null; }
    ['droneOsc1', 'droneOsc2'].forEach((k) => { if (bgmNodes[k]) { try { bgmNodes[k].stop(); bgmNodes[k].disconnect(); } catch (e) {} bgmNodes[k] = null; } });
    if (bgmNodes.masterGain) { try { bgmNodes.masterGain.disconnect(); } catch (e) {} bgmNodes.masterGain = null; }
  }

  function syncSoundControlsUI() {
    setText('master-sound-btn', isSoundEnabled ? '🔊 Sound: ON' : '🔇 Sound: OFF');
    setText('audio-toggle-btn', (isSoundEnabled && isSfxEnabled) ? '🔊 SFX: ON' : '🔇 SFX: OFF');
    setText('menu-bgm-btn', (isSoundEnabled && isBgmPlaying) ? (customBgmUrl ? `🎵 Custom BGM: ON (${customBgmName})` : '🎵 Zombies BGM: ON') : '🎵 Zombies BGM: OFF');
    setText('bgm-vol-label', `${Math.round(bgmVolume * 100)}%`);
  }

  function syncAnswerActionUI() {
    setText('menu-action-btn', isAnswerActionEnabled ? '💥 Answer Action: ON' : '💥 Answer Action: OFF');
  }

  function renderDossierBullets(el, input) {
    if (!el) return;
    const items = (Array.isArray(input) ? input : [input])
      .flatMap((line) => String(line || '').split(/\n|<br\s*\/?>/i))
      .map((line) => line.replace(/^[\s•\-\*]+/, '').trim())
      .filter(Boolean)
      .flatMap((line) => line.split(/(?<=[.!?])\s+(?=[A-Z0-9])/))
      .map((s) => s.replace(/^[\s•\-\*]+/, '').trim())
      .filter(Boolean);
    el.innerHTML = items.map((s) => `<p class="dossier-line">• ${formatBioHtml(s)}</p>`).join('');
  }

  function syncMissedOptionLabel() {
    const opt = document.getElementById('missed-sector-option');
    if (opt) opt.textContent = `🎯 Missed & Re-Queued Gates (${missedQuestions.length})`;
  }

  function syncBackwardButtonsUI() {
    const btn = document.getElementById('menu-prev-gate-btn');
    if (btn) {
      btn.disabled = completedHistory.length === 0;
      btn.textContent = completedHistory.length > 0 ? `◀ Review Last Gate (${completedHistory.length}) [B]` : '◀ Review Last Gate [B]';
    }
  }

  function updateTelemetryBanner() {
    const banner = document.getElementById('telemetry-weakest-text');
    if (!banner) return;
    const weakest = getWeakestPatterns();
    const reqNote = flaggedForRequeue.size > 0 ? ` • Re-Queued: ${flaggedForRequeue.size}` : '';
    banner.innerHTML = weakest.length
      ? `<strong>Top Error Patterns:</strong> ${weakest.slice(0, 2).map(([t, c]) => `${formatBioHtml(t)} (${c}x)`).join(' • ')}${reqNote}`
      : `<strong>Error Telemetry:</strong> Clean run so far${reqNote}.`;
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
      return `<button type="button" class="skill-node ${isMastered ? 'is-mastered' : ''} ${isActive ? 'is-active-filter' : ''}" onclick="XRRunner.selectSectorFromTree(${c.lo})">
        <div class="skill-node-top"><span>LO ${c.lo}</span><span>${done}/${loQs.length}</span></div>
        <div class="skill-node-title">${formatBioHtml(c.entity)}</div>
        <div class="skill-node-meta">${isMastered ? '✔ MASTERED' : 'TAP TO DEPLOY'}</div>
      </button>`;
    }).join('');
    const acc = answeredCount > 0 ? `${Math.round((correctCount / answeredCount) * 100)}%` : '--%';
    setText('mastery-summary', `Mastered: ${masteredLos} / ${CODEX_DATA.length} LOs • Accuracy: ${acc}`);
    updateTelemetryBanner();
    syncBackwardButtonsUI();
  }

  function injectHelpAndNavUI() {
    const menuHeader = document.querySelector('.menu-top-header');
    if (menuHeader) {
      menuHeader.style.display = 'grid';
      menuHeader.style.gridTemplateColumns = 'auto 1fr auto';
      menuHeader.style.alignItems = 'center';
      menuHeader.style.gap = '0.75rem';
      const titleBlock = document.getElementById('drawer-title')?.parentElement || document.getElementById('drawer-kicker')?.parentElement;
      if (titleBlock && titleBlock !== menuHeader) {
        titleBlock.style.textAlign = 'center';
      }
      if (!document.getElementById('menu-top-main-menu-btn')) {
        const topHomeBtn = document.createElement('button');
        topHomeBtn.id = 'menu-top-main-menu-btn';
        topHomeBtn.type = 'button';
        topHomeBtn.className = 'btn-neon is-yellow';
        topHomeBtn.textContent = '🏠 Main Menu';
        topHomeBtn.addEventListener('click', () => PublicAPI.returnToMainMenu());
        menuHeader.prepend(topHomeBtn);
      }
    }

    if (!document.getElementById('help-backdrop')) {
      const backdrop = document.createElement('div');
      backdrop.id = 'help-backdrop';
      backdrop.className = 'modal-backdrop';
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');
      backdrop.setAttribute('aria-labelledby', 'help-modal-title');
      backdrop.innerHTML = `
        <div id="help-modal" style="width:min(92vw,760px);max-height:88dvh;background:var(--surface-modal);border:var(--neon-border-cyan);box-shadow:var(--glow-secondary);border-radius:14px;display:flex;flex-direction:column;overflow:hidden;text-align:center;color:var(--text-primary);">
          <div class="popup-header">
            <h2 id="help-modal-title" class="popup-verdict is-cyan">❓ HOW TO USE DIAGNOSTIC RUNNER</h2>
          </div>
          <div class="popup-scroll-body">
            <div class="dossier-block is-highlight">
              <h3 class="dossier-block-title">Answering &amp; Flagging</h3>
              <p class="dossier-line">• <strong>Tap / Click</strong> any lane card—or press <strong>1 / 2 / 3</strong> (or <strong>← / ↑ / →</strong>)—to lock in your answer.</p>
              <p class="dossier-line">• <strong>Hold a lane card for 2 seconds</strong> to answer AND force-flag that gate into your <strong>Missed &amp; Re-Queued</strong> deck.</p>
              <p class="dossier-line">• Press <strong>Space</strong> or <strong>Enter</strong> on the Review Dossier to advance to the next gate.</p>
            </div>
            <div class="dossier-block">
              <h3 class="dossier-block-title">Essential Keyboard Shortcuts</h3>
              <p class="dossier-line">• <strong>[M]</strong> Menu Drawer • <strong>[X]</strong> Shuffle Remaining Gates • <strong>[H]</strong> Toggle Hints / Next Hint Tier</p>
              <p class="dossier-line">• <strong>[L]</strong> Open Lab Values / ECG • <strong>[C]</strong> Master Loot Codex • <strong>[B]</strong> Review Last Gate</p>
              <p class="dossier-line">• <strong>[T]</strong> Toggle 85s Timer • <strong>[S]</strong> Skip Gate • <strong>[↓]</strong> Light / Dark Mode • <strong>[?]</strong> This Help Guide</p>
            </div>
            <div class="dossier-block">
              <h3 class="dossier-block-title">Image Lookup &amp; Re-Queuing</h3>
              <p class="dossier-line">• <strong>Highlight any medical term</strong> on the screen to pop up a floating <strong>🔍 Google Images</strong> lookup button.</p>
              <p class="dossier-line">• Missed or flagged questions are collected for a targeted <strong>Retry Missed &amp; Re-Queued</strong> run or <strong>Anki CSV Export</strong>.</p>
            </div>
          </div>
          <div class="popup-footer">
            <button type="button" class="btn-neon is-cyan" onclick="XRRunner.closeHelpModal()">✔ Got It</button>
          </div>
        </div>
      `;
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) PublicAPI.closeHelpModal();
      });
      document.body.appendChild(backdrop);
    }

    const actionsGrid = document.querySelector('.menu-actions-grid');
    if (actionsGrid && !document.getElementById('menu-action-btn')) {
      const actionBtn = document.createElement('button');
      actionBtn.id = 'menu-action-btn';
      actionBtn.type = 'button';
      actionBtn.className = 'btn-neon is-yellow';
      actionBtn.addEventListener('click', () => PublicAPI.toggleAnswerAction());
      actionsGrid.appendChild(actionBtn);
    }
    syncAnswerActionUI();

    if (actionsGrid && !document.getElementById('menu-help-btn')) {
      const helpBtn = document.createElement('button');
      helpBtn.id = 'menu-help-btn';
      helpBtn.type = 'button';
      helpBtn.className = 'btn-neon is-cyan';
      helpBtn.textContent = '❓ Help Me [?]';
      helpBtn.addEventListener('click', () => PublicAPI.openHelpFromMenu());
      actionsGrid.appendChild(helpBtn);
    }

    const summaryFooter = document.querySelector('#summary-modal .popup-footer');
    if (summaryFooter && !document.getElementById('summary-main-menu-btn')) {
      const menuBtn = document.createElement('button');
      menuBtn.id = 'summary-main-menu-btn';
      menuBtn.type = 'button';
      menuBtn.className = 'btn-neon is-yellow';
      menuBtn.textContent = '🏠 Return to Main Menu';
      menuBtn.addEventListener('click', () => PublicAPI.returnToMainMenu());
      summaryFooter.appendChild(menuBtn);
    }

    const qPin = document.querySelector('#outcome-popup-modal .popup-question-pin');
    const scrollBody = document.getElementById('outcome-scroll-body') || document.querySelector('#outcome-popup-modal .popup-scroll-body');
    if (qPin && scrollBody && !document.getElementById('question-pin-toggle-btn')) {
      const pinBtn = document.createElement('button');
      pinBtn.id = 'question-pin-toggle-btn';
      pinBtn.type = 'button';
      pinBtn.className = 'question-pin-toggle-btn';
      pinBtn.textContent = '📌 Pinned';
      pinBtn.setAttribute('aria-pressed', 'true');

      const labelEl = qPin.querySelector('.popup-question-pin-label');
      if (labelEl) {
        const headerRow = document.createElement('div');
        headerRow.className = 'question-pin-header';
        labelEl.parentNode.insertBefore(headerRow, labelEl);
        headerRow.appendChild(labelEl);
        headerRow.appendChild(pinBtn);
      } else {
        qPin.prepend(pinBtn);
      }

      let isPinned = true;
      pinBtn.addEventListener('click', () => {
        isPinned = !isPinned;
        pinBtn.setAttribute('aria-pressed', String(isPinned));
        if (isPinned) {
          qPin.classList.remove('is-unpinned');
          scrollBody.parentNode.insertBefore(qPin, scrollBody);
          pinBtn.textContent = '📌 Pinned';
        } else {
          qPin.classList.add('is-unpinned');
          scrollBody.prepend(qPin);
          scrollBody.scrollTop = 0;
          pinBtn.textContent = '🔓 Scrolling';
        }
        playSfx('steer');
      });
    }

    const outcomeFooter = document.querySelector('#outcome-popup-modal .popup-footer');
    const requeueBar = document.getElementById('requeue-checkbox-container');
    const requeueLabel = requeueBar?.querySelector('.requeue-checkbox-label') || document.querySelector('#outcome-popup-modal .requeue-checkbox-label');
    if (outcomeFooter && requeueLabel && !outcomeFooter.dataset.requeueMerged) {
      outcomeFooter.dataset.requeueMerged = 'true';
      const labelSpan = requeueLabel.querySelector('span');
      if (labelSpan) labelSpan.textContent = 'Reque';
      const centerWrap = document.createElement('div');
      centerWrap.className = 'outcome-footer-center';
      Array.from(outcomeFooter.children).forEach((child) => centerWrap.appendChild(child));
      outcomeFooter.appendChild(requeueLabel);
      outcomeFooter.appendChild(centerWrap);
      if (requeueBar) requeueBar.remove();
    }
  }

  function ensureFxCanvas(baseCanvas) {
    let fx = document.getElementById('xr-fx-canvas');
    if (!fx) {
      const host = document.getElementById('viewport-shell') || document.querySelector('.viewport-shell, .stage-wrapper') || baseCanvas?.parentElement;
      if (!host) return null;
      fx = document.createElement('canvas');
      fx.id = 'xr-fx-canvas';
      fx.setAttribute('aria-hidden', 'true');
      fx.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:25;display:block;';
      host.appendChild(fx);
    }
    return fx;
  }

  function initDynamicSelectors() {
    document.title = CFG.title;
    setText('drawer-title', CFG.title);
    setText('drawer-kicker', isSocraticMode() ? `${CFG.kicker} • SOCRATIC MODE` : CFG.kicker);
    setText('codex-title', `Master Raid Loot Codex (${CODEX_DATA.length} Objectives)`);
    setText('summary-subtitle', CFG.title);

    const sectorSelect = document.getElementById('sector-filter');
    if (sectorSelect) {
      sectorSelect.innerHTML =
        `<option value="all">All Sectors (${ALL_QUESTIONS.length} Gates)</option>` +
        CODEX_DATA.map((c) => `<option value="${c.lo}">LO ${c.lo}: ${c.entity}</option>`).join('') +
        `<option value="missed" id="missed-sector-option">🎯 Missed &amp; Re-Queued Gates (${missedQuestions.length})</option>`;
    }

    const codexPillStrip = document.getElementById('codex-tag-strip');
    if (codexPillStrip) {
      codexPillStrip.innerHTML =
        `<button type="button" class="phase-mix-pill is-selected" data-codex-tag="all" onclick="XRRunner.setCodexTag('all')">All Objectives</button>` +
        CODEX_TAGS.map((t) => `<button type="button" class="phase-mix-pill" data-codex-tag="${t.id}" onclick="XRRunner.setCodexTag('${t.id}')">${t.label}</button>`).join('');
    }
    buildSkillTree();
  }

  function matchesUrlLoFilter(q) {
    if (!urlLoFilter.size) return true;
    const loStr = String(q.lo ?? '').trim().toLowerCase();
    const titleStr = String(q.loTitle ?? '').trim().toLowerCase();
    return urlLoFilter.has(loStr) || urlLoFilter.has(titleStr);
  }

  function buildDeck(randomize, customSource) {
    const secVal = document.getElementById('sector-filter')?.value || 'all';
    const angVal = document.getElementById('angle-filter')?.value || 'all';
    let pool = Array.isArray(customSource) && customSource.length
      ? customSource.slice()
      : (secVal === 'missed'
          ? missedQuestions.slice()
          : ALL_QUESTIONS.filter((q) =>
              (secVal === 'all' ? matchesUrlLoFilter(q) : String(q.lo) === String(secVal)) &&
              (angVal === 'all' || q.angle === angVal) &&
              (phaseFilter === 'all' || q.phaseFocus === phaseFilter)
            ));
    if (!pool.length) pool = ALL_QUESTIONS.slice();
    activeDeck = (randomize ? fisherYatesShuffle(pool) : pool.slice()).map(shuffleQuestionOptions);
  }

  function getCurrentQuestion() {
    if (!activeDeck.length) buildDeck(false);
    return activeDeck[currentIndex] || activeDeck[0];
  }

  function scheduleMetadataAutoHide() {
    const metaRow = document.getElementById('question-meta-row');
    if (!metaRow) return;
    clearTimeout(metaFadeTimeoutId);
    metaRow.classList.remove('is-faded');
    metaFadeTimeoutId = setTimeout(() => metaRow.classList.add('is-faded'), CFG.metaFadeMs);
  }

  function scheduleKeyLabelsAutoHide() {
    const labels = document.querySelectorAll('.lane-key-label');
    if (!labels.length) return;
    clearTimeout(keyFadeTimeoutId);
    labels.forEach((el) => el.classList.remove('is-faded'));
    keyFadeTimeoutId = setTimeout(() => {
      labels.forEach((el) => el.classList.add('is-faded'));
    }, CFG.keyFadeMs || 5000);
  }

  function updateLaneHighlight() {
    for (let i = 0; i < 3; i++) {
      document.getElementById(`lane-${i}-card`)?.classList.toggle('is-targeted', i === currentLane);
      document.getElementById(`lane-${i}-card`)?.classList.toggle('is-selected', hasChosenLane && i === currentLane);
    }
  }

  function updateQuestionStageUI() {
    const q = getCurrentQuestion();
    if (!q) return;
    const theme = getThemeForLo(q.lo);
    const active = getActivePromptChoicesAndAnswer(q);
    setHtml('lo-badge', q.loTitle);
    setText('angle-badge', active.rungLabel ? `SOCRATIC • ${active.rungLabel}` : String(q.angle || '').replace('->', '→'));
    setText('phase-badge', q.phaseFocus);
    setHtml('corridor-badge', `CORRIDOR: ${theme.tag}`);
    setHtml('q-stem-text', active.stem);
    setHtml('q-clue-text', getQuestionHint(q, socraticState.hintTier));
    setHtml('hints-meta-ref', Array.isArray(q.hintLadder) && q.hintLadder.length
      ? `${q.loTitle} • Hint ${Math.min(socraticState.hintTier + 1, q.hintLadder.length)}/${q.hintLadder.length}`
      : `${q.loTitle} • ${q.phaseFocus}`);
    const hasEcg = Boolean(q.ecgSvg);
    const canShowPanel = Boolean(hasEcg || (q.hasLabs && q.labs?.length)) && (!isSocraticMode() || socraticState.revealedLabs || !q.gateLabs);
    const triggerRow = document.getElementById('lab-trigger-row');
    triggerRow?.classList.toggle('is-visible', canShowPanel);
    const triggerBtn = triggerRow?.querySelector('button');
    if (triggerBtn) triggerBtn.textContent = hasEcg ? '📈 ECG [L]' : '🧪 Lab Values [L]';
    for (let i = 0; i < 3; i++) {
      setHtml(`lane-${i}-text`, active.choices[i] || '');
      const card = document.getElementById(`lane-${i}-card`);
      if (card) {
        card.classList.remove('is-holding', 'is-flagged-fade', 'is-fused', 'is-selected', 'is-shattered', 'is-impact-shake', 'is-hidden-other');
        card.style.pointerEvents = '';
      }
    }
    updateLaneHighlight();
    scheduleMetadataAutoHide();
    scheduleKeyLabelsAutoHide();
    gateStartTimeMs = performance.now();
  }

  function syncTimerControlsUI() {
    const modeSel = document.getElementById('times-up-select');
    const chip = document.getElementById('timer-chip');
    if (modeSel) modeSel.value = isTimesUpFailEnabled ? 'fail' : 'hold';
    if (isUntimedSocratic()) {
      setText('menu-timer-btn', '⏱ Socratic: Untimed');
      if (chip) {
        chip.classList.add('is-off');
        chip.classList.remove('is-urgent');
        const valEl = document.getElementById('timer-val');
        if (valEl) valEl.textContent = 'SOC';
        else chip.textContent = '⏱ SOCRATIC';
      }
      return;
    }
    setText('menu-timer-btn', isTimerEnabled ? '⏱ 85s Timer: ON [T]' : '⏱ 85s Timer: OFF [T]');
    if (!chip) return;
    chip.classList.toggle('is-off', !isTimerEnabled);
    chip.classList.toggle('is-urgent', isTimerEnabled && timeRemaining <= 10);
    const valEl = document.getElementById('timer-val');
    if (valEl) valEl.textContent = isTimerEnabled ? `${timeRemaining}s` : 'OFF';
    else chip.textContent = isTimerEnabled ? `⏱ ${timeRemaining}s` : '⏱ OFF';
  }

  function startQuestionTimer() {
    clearInterval(timerIntervalId);
    timeRemaining = CFG.timerSeconds || 85;
    syncTimerControlsUI();
    if (isUntimedSocratic() || !isTimerEnabled) return;
    timerIntervalId = setInterval(() => {
      if (isModalOpen || isMenuOpen || isRunFinished || isHoldSequenceActive || isImpactAnimating || !isTimerEnabled || isUntimedSocratic()) return;
      if (timeRemaining > 0) {
        timeRemaining--;
        syncTimerControlsUI();
        if (timeRemaining === 0 && isTimesUpFailEnabled) { clearInterval(timerIntervalId); resolveGateChoice(-1); }
      }
    }, 1000);
  }

  function syncHintsUI() {
    const app = document.getElementById('xr-app');
    if (app) { app.classList.toggle('hints-visible', isHintsVisible); app.classList.toggle('hints-hidden', !isHintsVisible); }
    setText('menu-hints-btn', isHintsVisible ? '💡 Hints: ON [H]' : '💡 Hints: OFF [H]');
  }

  function updateTelemetryUI() {
    const clampedHp = Math.max(0, Math.min(CFG.maxHp, playerHp));
    const fill = document.getElementById('hp-bar-fill');
    if (fill) fill.style.width = `${clampedHp}%`;
    document.getElementById('hp-chip')?.classList.toggle('is-low', clampedHp <= 30);
    setText('hp-text', `${clampedHp}`);
    setText('xp-text', `${playerXp}`);
    setText('streak-text', `${streak}`);
    setText('progress-text', `${Math.min(currentIndex + 1, activeDeck.length)}/${activeDeck.length}`);
    syncTimerControlsUI();
    syncSoundControlsUI();
    syncBackwardButtonsUI();
  }

  function populateOutcomeModal(q, chosenLane, isCorrect, xpDelta, hpDeltaLabel, isTimesUp, isHistoryReview) {
    activeModalQuestion = q;
    const label = (q.shortAnswer && q.shortAnswer.trim()) || (q.choices && q.choices[q.correctIndex]) || 'Correct Answer';
    const prefix = isHistoryReview ? `[REVIEW ${reviewingHistoryIdx + 1}/${completedHistory.length}] ` : '';
    const v = document.getElementById('outcome-verdict');
    if (v) {
      v.innerHTML = isTimesUp
        ? `${prefix}⏱ TIME'S UP — ${formatBioHtml(label)}`
        : `${prefix}${isCorrect ? '✔ CORRECT' : '✖ INCORRECT'} — ${formatBioHtml(label)}`;
      v.className = `popup-verdict ${isCorrect ? 'is-correct' : 'is-wrong'}`;
    }
    setText('outcome-xp-delta', isCorrect ? `+${xpDelta} XP` : '+0 XP');
    setText('outcome-hp-delta', hpDeltaLabel);
    setHtml('outcome-lo-ref', `${q.loTitle} • ${String(q.angle || '').replace('->', '→')} • ${q.phaseFocus}`);
    setHtml('outcome-question-text', q.stem);
    setHtml('your-choice-text', isTimesUp ? "⏱ Time's Up (No Selection)" : ((q.choices && q.choices[chosenLane]) || ''));
    setHtml('correct-choice-text', (q.choices && q.choices[q.correctIndex]) || '');
    const box = document.getElementById('your-choice-box');
    if (box) box.className = `choice-box ${isCorrect ? 'is-right' : 'is-wrong'}`;
    renderDossierBullets(document.getElementById('dossier-explanation'), q.explanation);
    renderDossierBullets(document.getElementById('dossier-board-clue'), [q.secondOrderClue, `Quick Hint: ${getQuestionHint(q, 0)}`]);
    renderDossierBullets(document.getElementById('dossier-pathogenesis'), q.phase1Pearl);
    renderDossierBullets(document.getElementById('dossier-morphology'), q.phase2Hallmark);
    renderDossierBullets(document.getElementById('dossier-epi-tx'), q.phase3Secret);
    renderDossierBullets(document.getElementById('dossier-angle-1'), q.dossierBullets?.p1 || [q.phase1Pearl]);
    renderDossierBullets(document.getElementById('dossier-angle-2'), q.dossierBullets?.p2 || [q.phase2Hallmark]);
    renderDossierBullets(document.getElementById('dossier-angle-3'), q.dossierBullets?.p3 || [q.phase3Secret]);
    const cb = document.getElementById('requeue-question-checkbox');
    if (cb) cb.checked = !isCorrect || flaggedForRequeue.has(String(q.id)) || missedQuestions.some((m) => m.id === q.id);
    const prevBtn = document.getElementById('prev-gate-review-btn');
    if (prevBtn) prevBtn.disabled = (isHistoryReview ? reviewingHistoryIdx - 1 : completedHistory.length - 2) < 0;
    document.getElementById('outcome-backdrop')?.classList.add('is-open');
  }

  function advanceSocraticRung(q, passed) {
    if (!passed) socraticState.missedAnyRung = true;
    const totalRungs = Array.isArray(q.rungs) ? q.rungs.length : 0;
    if (socraticState.currentRung < totalRungs - 1) {
      socraticState.currentRung += 1;
      socraticState.hintTier = 0;
      socraticState.revealedLabs = true;
      return { done: false, nextRung: q.rungs[socraticState.currentRung] };
    }
    return { done: true, missedAny: socraticState.missedAnyRung };
  }

  function triggerLaneImpact(chosenLane, options = {}) {
    if (isModalOpen || isMenuOpen || isRunFinished || isImpactAnimating) return;
    clearInterval(timerIntervalId);
    currentLane = chosenLane;
    hasChosenLane = true;
    updateLaneHighlight();

    if (!isAnswerActionEnabled) {
      resolveGateChoice(chosenLane, options);
      return;
    }

    const q = getCurrentQuestion();
    const active = getActivePromptChoicesAndAnswer(q);
    const isCorrect = chosenLane === active.correctIndex;
    isImpactAnimating = true;

    // Immediately disappear the other two answer boxes
    for (let i = 0; i < 3; i++) {
      if (i !== chosenLane) {
        document.getElementById(`lane-${i}-card`)?.classList.add('is-hidden-other');
      }
    }

    playSfx('warp');
    impactState = {
      lane: chosenLane,
      isCorrect,
      phase: 'launch',
      elapsed: 0,
      launchDur: isCorrect ? 0.42 : 0.38,
      bounceDur: 0.62,
      impactDur: isCorrect ? 1.58 : 1.00,
      options,
      shards: [],
      sparks: [],
      impactX: 0,
      impactY: 0,
      detonateX: 0,
      detonateY: 0,
      bounceDir: chosenLane === 0 ? 1 : (chosenLane === 2 ? -1 : (Math.random() > 0.5 ? 1 : -1))
    };
  }

  function resolveGateChoice(chosenLane, options = {}) {
    clearInterval(timerIntervalId);
    const q = getCurrentQuestion();
    const active = getActivePromptChoicesAndAnswer(q);
    const isTimesUp = chosenLane === -1;
    const isCorrect = !isTimesUp && chosenLane === active.correctIndex;

    if (isSocraticMode() && Array.isArray(q.rungs) && q.rungs.length > 0 && !options.forceFinal) {
      const rungIdx = socraticState.currentRung;
      socraticState.rungAttempts[rungIdx] = (socraticState.rungAttempts[rungIdx] || 0) + 1;
      if (!options.skipSfx) playSfx(isCorrect ? 'correct' : 'wrong');
      const step = advanceSocraticRung(q, isCorrect);
      if (!step.done) {
        hasChosenLane = false;
        currentLane = 1;
        updateQuestionStageUI();
        return;
      }
      options.socraticMissedAny = step.missedAny;
    }

    document.getElementById('lab-backdrop')?.classList.remove('is-open');
    isModalOpen = true; isHoldSequenceActive = false; reviewingHistoryIdx = -1;
    const finalCorrect = options.socraticMissedAny === undefined ? isCorrect : !options.socraticMissedAny;
    answeredCount++;
    logTelemetryAttempt(q, finalCorrect);
    let xpDelta = 0, hpDeltaLabel = '';
    if (finalCorrect) {
      correctCount++; streak++; bestStreak = Math.max(bestStreak, streak);
      if (!masteredIds.includes(q.id)) masteredIds.push(q.id);
      const prevHp = playerHp;
      playerHp = Math.min(CFG.maxHp, playerHp + CFG.hpReward);
      hpDeltaLabel = playerHp - prevHp > 0 ? `+${playerHp - prevHp} HP` : 'MAX HP';
      xpDelta = Math.round(100 * getComboMultiplier());
      playerXp += xpDelta; bestXp = Math.max(bestXp, playerXp);
      healCheckpointCounter++;
      if (healCheckpointCounter >= CFG.healStreakStep) {
        healCheckpointCounter = 0;
        const b = playerHp;
        playerHp = Math.min(CFG.maxHp, playerHp + CFG.healAmount);
        hpDeltaLabel = playerHp - b > 0 ? `+${playerHp - b} HP` : 'MAX HP';
        if (!options.skipSfx) playSfx('heal');
      } else if (!options.skipSfx) playSfx('correct');
      if (options.forceRequeue) syncRequeueWithMissed(q, true);
    } else {
      streak = 0; healCheckpointCounter = 0;
      playerHp = Math.max(0, playerHp - CFG.hpPenalty);
      hpDeltaLabel = `-${CFG.hpPenalty} HP`;
      syncRequeueWithMissed(q, true);
      if (!options.skipSfx) playSfx('wrong');
    }
    const entry = { question: q, chosenLane, isCorrect: finalCorrect, xpDelta, hpDeltaLabel, isTimesUp };
    const idx = completedHistory.findIndex((e) => e.question.id === q.id);
    if (idx >= 0) completedHistory[idx] = entry; else completedHistory.push(entry);
    updateTelemetryUI();
    populateOutcomeModal(q, chosenLane, finalCorrect, xpDelta, hpDeltaLabel, isTimesUp, false);
  }

  function prepareNextGate() {
    resetSocraticState();
    currentLane = 1; hasChosenLane = false; craftVisualLane = 1; gateDistance = CFG.gateStartDistance;
    isHoldSequenceActive = false; isImpactAnimating = false; impactState = null; isModalOpen = false;
    warpSurgeTimer = 0.45; portalFlareLane = -1; portalFlareTimer = 0;
    updateQuestionStageUI(); updateTelemetryUI(); startQuestionTimer(); playSfx('warp');
  }

  function resetRunState() {
    currentIndex = 0; playerHp = CFG.maxHp; playerXp = 0; streak = 0; correctCount = 0; answeredCount = 0;
    healCheckpointCounter = 0; completedHistory = []; reviewingHistoryIdx = -1; isRunFinished = false; isModalOpen = false;
    isImpactAnimating = false; impactState = null;
    if (document.getElementById('sector-filter')?.value !== 'missed') missedQuestions = [];
    syncMissedOptionLabel(); prepareNextGate();
  }

  function openSummaryModal(opts = {}) {
    injectHelpAndNavUI();
    isRunFinished = true; isHoldSequenceActive = false; isImpactAnimating = false; impactState = null; clearInterval(timerIntervalId);
    const endedEarly = Boolean(opts && opts.endedEarly);
    const acc = answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0;
    const title = document.getElementById('summary-title');
    if (title) {
      title.textContent = playerHp <= 0 ? 'BIO-SUIT BREACHED (0 HP)' : (endedEarly ? 'RUN ENDED EARLY — CHOOSE NEXT ACTION' : 'DIAGNOSTIC RUN COMPLETE');
      title.className = `popup-verdict ${playerHp <= 0 ? 'is-wrong' : 'is-correct'}`;
    }
    setText('sum-xp', `${playerXp}`); setText('sum-acc', `${acc}%`); setText('sum-streak', `${bestStreak}`); setText('sum-hp', `${Math.max(0, playerHp)}`);
    const list = document.getElementById('missed-review-list');
    const retryBtn = document.getElementById('retry-missed-btn');
    if (list) {
      if (!missedQuestions.length) {
        list.innerHTML = '<div class="missed-empty">✔ FLAWLESS RUN — ZERO MISSED OR RE-QUEUED GATES!</div>';
        if (retryBtn) retryBtn.style.display = 'none';
      } else {
        list.innerHTML = missedQuestions.map((mq) => `<div class="missed-item"><strong style="color:var(--secondary)">${formatBioHtml(mq.loTitle)} • [RE-QUEUED]</strong><br>${formatBioHtml(mq.stem)}<br><strong>Correct:</strong> ${formatBioHtml((mq.choices && mq.choices[mq.correctIndex]) || '')}</div>`).join('');
        if (retryBtn) { retryBtn.style.display = 'inline-flex'; retryBtn.textContent = `🎯 Retry Missed & Re-Queued (${missedQuestions.length})`; }
      }
    }
    isModalOpen = true;
    document.getElementById('summary-backdrop')?.classList.add('is-open');
  }

  function bindHolds() {
    for (let i = 0; i < 3; i++) {
      const card = document.getElementById(`lane-${i}-card`);
      if (!card || card.dataset.holdBound === 'true') continue;
      card.dataset.holdBound = 'true';
      let holdT = null, held = false, isPointerDown = false, suppressClick = false;
      const clearHold = () => {
        if (holdT) { clearTimeout(holdT); holdT = null; }
        card.classList.remove('is-holding');
      };
      card.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        if (isModalOpen || isMenuOpen || isRunFinished || isHoldSequenceActive || isImpactAnimating) return;
        isPointerDown = true; held = false; suppressClick = false;
        currentLane = i; updateLaneHighlight();
        clearHold(); void card.offsetWidth; card.classList.add('is-holding');
        holdT = setTimeout(() => {
          if (!isPointerDown || isModalOpen || isMenuOpen || isRunFinished || isImpactAnimating) { clearHold(); return; }
          held = true; suppressClick = true; isHoldSequenceActive = true;
          syncRequeueWithMissed(getCurrentQuestion(), true);
          card.classList.remove('is-holding'); card.classList.add('is-flagged-fade');
          setTimeout(() => card.classList.remove('is-flagged-fade'), 380);
          setTimeout(() => {
            isHoldSequenceActive = false;
            triggerLaneImpact(i, { forceRequeue: true });
          }, CFG.postHoldReviewDelayMs);
        }, CFG.holdToFlagMs);
      });
      const release = (trigger) => {
        if (!isPointerDown) return;
        isPointerDown = false;
        clearHold();
        if (!held && !isHoldSequenceActive && !isImpactAnimating && !isModalOpen && !isMenuOpen && !isRunFinished && trigger) {
          suppressClick = true;
          PublicAPI.selectLaneAndResolve(i);
        }
      };
      card.addEventListener('pointerup', () => release(true));
      card.addEventListener('pointercancel', () => release(false));
      card.addEventListener('pointerleave', () => release(false));
      card.addEventListener('click', (e) => {
        if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); }
      });
    }
    const cb = document.getElementById('requeue-question-checkbox');
    if (cb && !cb.dataset.bound) {
      cb.dataset.bound = 'true';
      cb.addEventListener('change', () => { if (activeModalQuestion) { syncRequeueWithMissed(activeModalQuestion, cb.checked); updateTelemetryBanner(); } });
    }
  }

  function renderRunnerFrame(ts) {
    const canvas = document.getElementById('xr-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const fxCanvas = ensureFxCanvas(canvas);
    const fxCtx = fxCanvas ? fxCanvas.getContext('2d') : ctx;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.25);
    const w = canvas.clientWidth || 390, h = canvas.clientHeight || 360;
    const rw = Math.round(w * dpr), rh = Math.round(h * dpr);
    if (canvas.width !== rw || canvas.height !== rh) {
      canvas.width = rw; canvas.height = rh;
    }
    if (fxCanvas && (fxCanvas.width !== rw || fxCanvas.height !== rh)) {
      fxCanvas.width = rw; fxCanvas.height = rh;
    }
    if (fxCanvas && fxCtx !== ctx) {
      fxCtx.setTransform(1, 0, 0, 1, 0, 0);
      fxCtx.clearRect(0, 0, rw, rh);
    }

    const dt = lastFrameTime ? Math.min(0.05, (ts - lastFrameTime) / 1000) : 0.016;
    lastFrameTime = ts; particleTime += dt;
    if (warpSurgeTimer > 0) warpSurgeTimer = Math.max(0, warpSurgeTimer - dt);
    if (portalFlareTimer > 0) portalFlareTimer = Math.max(0, portalFlareTimer - dt);
    if (!isModalOpen && !isMenuOpen && !isRunFinished && !isHoldSequenceActive && !isImpactAnimating) {
      gateDistance = Math.max(CFG.stopDistanceMeters, gateDistance - CFG.gateApproachSpeed * dt);
      trackScrollOffset = (trackScrollOffset + dt * 0.45) % 1;
    }
    const laneSnapSpeed = isImpactAnimating ? 28 : 14;
    craftVisualLane += (currentLane - craftVisualLane) * Math.min(1, dt * laneSnapSpeed);
    const isLight = document.documentElement.classList.contains('is-inverted');
    const isVertical = w <= 600 || h > w;
    const horizonY = h * (isVertical ? 0.50 : 0.57);
    const vpX = w * 0.5, floorH = h - horizonY;

    // Camera shake offset during dramatic impact moments
    let shakeX = 0, shakeY = 0;
    if (impactState) {
      if (impactState.phase === 'bounce' && impactState.elapsed < 0.22) {
        const mag = (1 - impactState.elapsed / 0.22) * 8;
        shakeX = (Math.random() - 0.5) * mag * 2;
        shakeY = (Math.random() - 0.5) * mag * 2;
      } else if (impactState.phase === 'shatter' && impactState.elapsed < 0.35) {
        const mag = (1 - impactState.elapsed / 0.35) * 10;
        shakeX = (Math.random() - 0.5) * mag * 2;
        shakeY = (Math.random() - 0.5) * mag * 2;
      } else if (impactState.phase === 'detonate' && impactState.elapsed < 0.55) {
        const mag = (1 - impactState.elapsed / 0.55) * 15;
        shakeX = (Math.random() - 0.5) * mag * 2;
        shakeY = (Math.random() - 0.5) * mag * 2;
      }
    }

    ctx.save(); ctx.scale(dpr, dpr);
    ctx.translate(shakeX, shakeY);
    if (isLight) {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#e2e8f0');
      bg.addColorStop(0.55, '#f1f5f9');
      bg.addColorStop(1, '#e2e8f0');
      ctx.fillStyle = bg;
    } else {
      ctx.fillStyle = '#000000';
    }
    ctx.fillRect(-20, -20, w + 40, h + 40);

    const rgb = isLight ? '100,116,139' : '112,96,168';
    ctx.save(); ctx.beginPath(); ctx.rect(0, horizonY, w, floorH); ctx.clip();
    for (let i = 0; i < 16; i++) {
      const persp = Math.pow((i + trackScrollOffset) / 16, 2.35);
      const y = horizonY + persp * floorH;
      ctx.strokeStyle = `rgba(${rgb},${(0.05 + persp * 0.28).toFixed(2)})`;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    for (let c = -18; c <= 18; c++) {
      ctx.strokeStyle = `rgba(${rgb},${isLight ? 0.2 : 0.26})`;
      ctx.beginPath(); ctx.moveTo(vpX + c * w * 0.005, horizonY); ctx.lineTo(vpX + c * w * 0.11, h); ctx.stroke();
    }
    ctx.restore();

    for (let i = 0; i < PARTICLES.length; i++) {
      const p = PARTICLES[i];
      if (!isModalOpen && !isMenuOpen && !isRunFinished && !isHoldSequenceActive) { p.z -= p.speed * dt; if (p.z <= 0.03) p.z = 1; }
      const inv = 1 / (p.z + 0.14), d = 1 - p.z;
      const px = vpX + p.dx * w * 0.58 * inv * 0.22;
      const py = horizonY + p.dy * h * 0.64 * inv * 0.24;
      if (px < -10 || px > w + 10 || py < -10 || py > h + 10) continue;
      const sz = Math.max(1.4, p.baseSize * (0.28 + Math.pow(d, 2.2) * 1.9));
      ctx.globalAlpha = Math.min(0.88, Math.pow(d, 0.7) * 0.85 + 0.08);
      ctx.fillStyle = p.color; ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;

    const proj = (gx, gy) => {
      const v = Math.max(0.02, Math.min(1, gy / ROWS)), p = Math.pow(v, 2.15);
      return { x: vpX + ((gx / COLS) * 2 - 1) * (w * 0.14 + p * w * 0.6), y: horizonY + p * floorH, s: 0.2 + p * 0.9 };
    };
    if (!isModalOpen && !isMenuOpen && !isRunFinished && !isHoldSequenceActive) {
      CYCLES.forEach((c) => {
        c.turnCd -= dt;
        if (c.turnCd <= 0 || c.gx < 3 || c.gx > COLS - 3 || c.gy < 3 || c.gy > ROWS - 3) {
          LIGHT_WALLS.push({ x1: c.sx, y1: c.sy, x2: c.gx, y2: c.gy, color: c.color, owner: c.id });
          if (LIGHT_WALLS.length > 200) LIGHT_WALLS.shift();
          c.sx = c.gx; c.sy = c.gy;
          c.dir = (c.dir + (Math.random() > 0.5 ? 1 : 3)) % 4;
          c.turnCd = 0.5 + Math.random() * 1.1;
        }
        c.gx += DIRS[c.dir].dx * c.speed * dt; c.gy += DIRS[c.dir].dy * c.speed * dt;
        if (c.gx <= 0.6 || c.gx >= COLS - 0.6 || c.gy <= 0.6 || c.gy >= ROWS - 0.6) {
          const pt = proj(Math.max(1, Math.min(COLS - 1, c.gx)), Math.max(1, Math.min(ROWS - 1, c.gy)));
          for (let k = 0; k < 14; k++) {
            const a = (Math.PI * 2 * k) / 14;
            BURSTS.push({ x: pt.x, y: pt.y, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, life: 0.5, color: c.color });
          }
          LIGHT_WALLS = LIGHT_WALLS.filter((wl) => wl.owner !== c.id);
          c.gx = 8 + Math.random() * (COLS - 16); c.gy = 8 + Math.random() * (ROWS - 16);
          c.sx = c.gx; c.sy = c.gy; c.dir = Math.floor(Math.random() * 4);
        }
      });
    }
    LIGHT_WALLS.forEach((wl) => {
      const p1 = proj(wl.x1, wl.y1), p2 = proj(wl.x2, wl.y2);
      ctx.strokeStyle = wl.color; ctx.lineWidth = Math.max(1.4, 3 * ((p1.s + p2.s) / 2)); ctx.globalAlpha = 0.72;
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
    });
    CYCLES.forEach((c) => {
      const p1 = proj(c.sx, c.sy), p2 = proj(c.gx, c.gy);
      ctx.strokeStyle = c.color; ctx.lineWidth = Math.max(1.5, 3.6 * p2.s); ctx.globalAlpha = 0.92;
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
      ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(p2.x, p2.y, 4 * p2.s + 1.2, 0, Math.PI * 2); ctx.fill();
    });
    for (let i = BURSTS.length - 1; i >= 0; i--) {
      const b = BURSTS[i]; b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.life <= 0) { BURSTS.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(0, b.life * 2); ctx.fillStyle = b.color; ctx.fillRect(b.x, b.y, 4, 4);
    }
    ctx.globalAlpha = 1;

    // Collect portal hitboxes first so impact targeting always matches live card positions
    portalHitboxes = [];
    const rect = canvas.getBoundingClientRect();
    for (let l = 0; l < 3; l++) {
      const card = document.getElementById(`lane-${l}-card`);
      let box = { lane: l, x: vpX + (l - 1) * w * 0.3 - 120, y: h * 0.4, w: 240, h: 120 };
      if (card && rect.width > 0) {
        const r = card.getBoundingClientRect();
        box = { lane: l, x: r.left - rect.left, y: r.top - rect.top, w: r.width, h: r.height };
      }
      portalHitboxes.push(box);
    }

    // 3 Teal Perspective Rails
    let drawGlider = !isVertical || Boolean(impactState);
    let gliderX = 0, gliderY = h * 0.92, gliderScale = 1, gliderAlpha = 1, gliderRot = (currentLane - craftVisualLane) * 0.14;
    let gliderDamagedFlash = false;
    const baseT = Math.max(0, Math.min(1, (gliderY - horizonY) / Math.max(1, floorH)));
    gliderX = (vpX + (craftVisualLane - 1) * 28) + ((vpX + (craftVisualLane - 1) * w * 0.27) - (vpX + (craftVisualLane - 1) * 28)) * baseT;

    if (!isVertical) {
      const bx = [vpX - w * 0.27, vpX, vpX + w * 0.27];
      for (let l = 0; l < 3; l++) {
        const lit = l === currentLane;
        ctx.fillStyle = isLight ? (lit ? '#0d9488' : 'rgba(13,148,136,0.35)') : (lit ? '#00ffcc' : 'rgba(52,168,143,0.65)');
        ctx.beginPath();
        ctx.moveTo(vpX + (l - 1) * 28 - (lit ? 1.5 : 0.9), horizonY);
        ctx.lineTo(vpX + (l - 1) * 28 + (lit ? 1.5 : 0.9), horizonY);
        ctx.lineTo(bx[l] + (lit ? 5 : 3.4), h);
        ctx.lineTo(bx[l] - (lit ? 5 : 3.4), h);
        ctx.closePath(); ctx.fill();
      }
    }

    // Draw 2.0s Dramatic FX & active glider on top-layer #xr-fx-canvas (z-index: 25)
    const targetCtx = impactState ? fxCtx : ctx;
    if (impactState && fxCtx !== ctx) {
      fxCtx.save();
      fxCtx.scale(dpr, dpr);
      fxCtx.translate(shakeX, shakeY);
    }

    if (impactState) {
      const targetBox = portalHitboxes[impactState.lane] || { x: vpX - 100, y: h * 0.45, w: 200, h: 120 };
      const tx = targetBox.x + targetBox.w * 0.5;
      const tyCorrect = targetBox.y + targetBox.h * 0.5;
      const tyWrong = targetBox.y + targetBox.h + 18;
      impactState.elapsed += dt;

      if (impactState.phase === 'launch') {
        const u = Math.min(1, impactState.elapsed / impactState.launchDur);
        const ease = u * u * u; // Dramatic turbo acceleration
        const startX = isVertical ? tx : gliderX;
        const startY = isVertical ? h * 0.95 : h * 0.92;
        const destY = impactState.isCorrect ? tyCorrect : tyWrong;
        gliderX = startX + (tx - startX) * ease;
        gliderY = startY + (destY - startY) * ease;
        gliderScale = 1.05 - ease * 0.16;

        // Wide glowing thruster wake
        targetCtx.save();
        const trailGrad = targetCtx.createLinearGradient(gliderX, gliderY, startX, startY);
        trailGrad.addColorStop(0, '#ffffff');
        trailGrad.addColorStop(0.25, LANE_COLORS[impactState.lane] || '#00ffcc');
        trailGrad.addColorStop(1, 'rgba(0, 255, 204, 0)');
        targetCtx.strokeStyle = trailGrad;
        targetCtx.lineWidth = 10 * (0.4 + ease * 0.9);
        targetCtx.lineCap = 'round';
        targetCtx.beginPath();
        targetCtx.moveTo(gliderX, gliderY + 14);
        targetCtx.lineTo(startX, startY);
        targetCtx.stroke();
        targetCtx.restore();

        if (u >= 1) {
          impactState.elapsed = 0;
          impactState.impactX = tx;
          impactState.impactY = destY;
          const cardEl = document.getElementById(`lane-${impactState.lane}-card`);
          if (impactState.isCorrect) {
            impactState.phase = 'shatter';
            if (cardEl) cardEl.classList.add('is-shattered');
            playSfx('correct');
            const laneCol = LANE_COLORS[impactState.lane] || '#00ffcc';
            for (let k = 0; k < 80; k++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = 90 + Math.random() * 420;
              impactState.shards.push({
                x: targetBox.x + Math.random() * targetBox.w,
                y: targetBox.y + Math.random() * targetBox.h,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd - 90,
                rot: Math.random() * Math.PI * 2,
                vrot: (Math.random() - 0.5) * 16,
                size: 7 + Math.random() * 18,
                color: k % 4 === 0 ? '#ffffff' : laneCol
              });
            }
          } else {
            impactState.phase = 'bounce';
            if (cardEl) cardEl.classList.add('is-impact-shake');
            playSfx('bounce');
            // Initial shield-deflect spark burst
            for (let k = 0; k < 24; k++) {
              const ang = Math.PI * 0.1 + Math.random() * Math.PI * 0.8;
              const spd = 80 + Math.random() * 240;
              impactState.sparks.push({
                x: tx, y: destY - 8,
                vx: Math.cos(ang) * spd * (Math.random() > 0.5 ? 1 : -1),
                vy: Math.abs(Math.sin(ang)) * spd,
                life: 0.45 + Math.random() * 0.25,
                color: k % 2 === 0 ? '#ff2d2d' : '#ffe04a'
              });
            }
          }
        }
      } else if (impactState.phase === 'bounce') {
        const b = Math.min(1, impactState.elapsed / impactState.bounceDur);
        const easeOut = 1 - Math.pow(1 - b, 2);
        const bounceDrop = Math.min(130, Math.max(76, (h - impactState.impactY) * 0.68));
        gliderX = impactState.impactX + impactState.bounceDir * easeOut * 66;
        gliderY = impactState.impactY + easeOut * bounceDrop;
        gliderScale = 0.90 + easeOut * 0.18;
        gliderRot = impactState.bounceDir * b * Math.PI * 2.4;
        gliderDamagedFlash = Math.floor(impactState.elapsed * 24) % 2 === 0;

        // Continuous trailing damage sparks while tumbling
        if (Math.random() < 0.75) {
          impactState.sparks.push({
            x: gliderX + (Math.random() - 0.5) * 16,
            y: gliderY + (Math.random() - 0.5) * 16,
            vx: (Math.random() - 0.5) * 120,
            vy: (Math.random() - 0.5) * 120,
            life: 0.32,
            color: Math.random() > 0.5 ? '#ff8c00' : '#ff2d2d'
          });
        }

        // Deflect ring at impact point
        targetCtx.save();
        targetCtx.strokeStyle = '#ff2d2d';
        targetCtx.lineWidth = Math.max(1.2, (1 - b) * 5);
        targetCtx.globalAlpha = Math.max(0, 1 - b * 1.15);
        targetCtx.beginPath();
        targetCtx.arc(impactState.impactX, impactState.impactY - 8, 14 + b * 72, 0, Math.PI * 2);
        targetCtx.stroke();
        targetCtx.restore();

        // Update & draw tumbling sparks
        for (let k = impactState.sparks.length - 1; k >= 0; k--) {
          const sp = impactState.sparks[k];
          sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.vy += 220 * dt; sp.life -= dt;
          if (sp.life <= 0) { impactState.sparks.splice(k, 1); continue; }
          targetCtx.save();
          targetCtx.globalAlpha = Math.max(0, sp.life * 2);
          targetCtx.fillStyle = sp.color;
          targetCtx.fillRect(sp.x - 2, sp.y - 2, 4, 4);
          targetCtx.restore();
        }

        if (b >= 1) {
          impactState.phase = 'detonate';
          impactState.elapsed = 0;
          impactState.detonateX = gliderX;
          impactState.detonateY = gliderY;
          playSfx('wrong');
          const boomColors = ['#ff2d2d', '#ff5900', '#ff8c00', '#ffe04a', '#00ffcc', '#ffffff'];
          for (let k = 0; k < 90; k++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 70 + Math.random() * 440;
            impactState.shards.push({
              x: impactState.detonateX + (Math.random() - 0.5) * 22,
              y: impactState.detonateY + (Math.random() - 0.5) * 22,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 45,
              rot: Math.random() * Math.PI * 2,
              vrot: (Math.random() - 0.5) * 20,
              size: 6 + Math.random() * 16,
              color: boomColors[k % boomColors.length]
            });
          }
        }
      } else if (impactState.phase === 'shatter' || impactState.phase === 'detonate') {
        const p = Math.min(1, impactState.elapsed / impactState.impactDur);
        const cx = impactState.phase === 'shatter' ? impactState.impactX : impactState.detonateX;
        const cy = impactState.phase === 'shatter' ? impactState.impactY : impactState.detonateY;

        if (impactState.phase === 'shatter') {
          // Glider continues straight through the shattered box
          gliderX = impactState.impactX;
          gliderY = impactState.impactY - p * (h * 0.62);
          gliderScale = Math.max(0.22, 0.90 - p * 0.65);
          gliderAlpha = Math.max(0, 1 - p * 0.95);
          gliderRot = 0;

          // Brief screen-wide neon flash on shatter
          if (p < 0.22) {
            targetCtx.save();
            targetCtx.fillStyle = LANE_COLORS[impactState.lane] || '#00ffcc';
            targetCtx.globalAlpha = (1 - p / 0.22) * 0.22;
            targetCtx.fillRect(-20, -20, w + 40, h + 40);
            targetCtx.restore();
          }

          // Bright hyper-speed ribbon behind glider flying through
          targetCtx.save();
          const flyGrad = targetCtx.createLinearGradient(gliderX, gliderY, impactState.impactX, impactState.impactY + 60);
          flyGrad.addColorStop(0, '#ffffff');
          flyGrad.addColorStop(0.3, LANE_COLORS[impactState.lane] || '#00ffcc');
          flyGrad.addColorStop(1, 'rgba(0, 255, 204, 0)');
          targetCtx.strokeStyle = flyGrad;
          targetCtx.lineWidth = 7 * (1 - p * 0.6);
          targetCtx.globalAlpha = Math.max(0, 1 - p * 0.9);
          targetCtx.beginPath();
          targetCtx.moveTo(gliderX, gliderY + 12);
          targetCtx.lineTo(impactState.impactX, impactState.impactY + 60);
          targetCtx.stroke();
          targetCtx.restore();

          // Dual expanding shockwave rings
          for (let rIdx = 0; rIdx < 2; rIdx++) {
            const rp = Math.max(0, Math.min(1, p * 1.15 - rIdx * 0.14));
            if (rp <= 0) continue;
            targetCtx.save();
            targetCtx.strokeStyle = rIdx === 0 ? (LANE_COLORS[impactState.lane] || '#00ffcc') : '#ffffff';
            targetCtx.lineWidth = Math.max(1.2, (1 - rp) * 6.5);
            targetCtx.globalAlpha = Math.max(0, (1 - rp) * 0.9);
            targetCtx.beginPath();
            targetCtx.arc(cx, cy, 20 + rp * 260, 0, Math.PI * 2);
            targetCtx.stroke();
            targetCtx.restore();
          }
        } else {
          // Glider detonated in open space — massive fireball + red flash + triple rings
          drawGlider = false;
          if (p < 0.28) {
            targetCtx.save();
            targetCtx.fillStyle = '#ff2d2d';
            targetCtx.globalAlpha = (1 - p / 0.28) * 0.24;
            targetCtx.fillRect(-20, -20, w + 40, h + 40);
            targetCtx.restore();
          }
          if (p < 0.55) {
            targetCtx.save();
            const f = p / 0.55;
            const flashAlpha = (1 - f) * 0.95;
            const rad = 125 * (0.35 + f * 1.45);
            const flashGrad = targetCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
            flashGrad.addColorStop(0, `rgba(255, 255, 255, ${flashAlpha})`);
            flashGrad.addColorStop(0.32, `rgba(255, 224, 74, ${flashAlpha * 0.92})`);
            flashGrad.addColorStop(0.65, `rgba(255, 90, 0, ${flashAlpha * 0.72})`);
            flashGrad.addColorStop(1, 'rgba(255, 45, 45, 0)');
            targetCtx.fillStyle = flashGrad;
            targetCtx.beginPath();
            targetCtx.arc(cx, cy, rad, 0, Math.PI * 2);
            targetCtx.fill();
            targetCtx.restore();
          }

          // Triple expanding explosion shockwave rings
          const ringCols = ['#ffffff', '#ff8c00', '#ff2d2d'];
          for (let rIdx = 0; rIdx < 3; rIdx++) {
            const rp = Math.max(0, Math.min(1, p * 1.2 - rIdx * 0.12));
            if (rp <= 0) continue;
            targetCtx.save();
            targetCtx.strokeStyle = ringCols[rIdx];
            targetCtx.lineWidth = Math.max(1.2, (1 - rp) * 7);
            targetCtx.globalAlpha = Math.max(0, (1 - rp) * 0.92);
            targetCtx.beginPath();
            targetCtx.arc(cx, cy, 18 + rp * 250, 0, Math.PI * 2);
            targetCtx.stroke();
            targetCtx.restore();
          }
        }

        // High-density shatter shards / explosion debris
        targetCtx.save();
        for (let k = 0; k < impactState.shards.length; k++) {
          const s = impactState.shards[k];
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.vy += 260 * dt;
          s.rot += s.vrot * dt;
          targetCtx.save();
          targetCtx.translate(s.x, s.y);
          targetCtx.rotate(s.rot);
          targetCtx.globalAlpha = Math.max(0, 1 - p * 0.98);
          targetCtx.fillStyle = s.color;
          targetCtx.beginPath();
          targetCtx.moveTo(-s.size * 0.5, -s.size * 0.35);
          targetCtx.lineTo(s.size * 0.65, 0);
          targetCtx.lineTo(-s.size * 0.25, s.size * 0.55);
          targetCtx.closePath();
          targetCtx.fill();
          targetCtx.restore();
        }
        targetCtx.restore();

        if (p >= 1) {
          const finalLane = impactState.lane;
          const finalOpts = Object.assign({}, impactState.options, { skipSfx: true });
          impactState = null;
          isImpactAnimating = false;
          resolveGateChoice(finalLane, finalOpts);
        }
      }
    }

    if (drawGlider) {
      targetCtx.save();
      targetCtx.globalAlpha = gliderAlpha;
      const bob = impactState ? 0 : Math.sin(particleTime * 4.5) * 2;
      targetCtx.translate(gliderX, gliderY + bob);
      targetCtx.scale(gliderScale, gliderScale);
      targetCtx.rotate(gliderRot);
      targetCtx.fillStyle = gliderDamagedFlash ? '#ff2d2d' : (isLight ? '#1e293b' : '#0b1526');
      targetCtx.strokeStyle = gliderDamagedFlash ? '#ffe04a' : (isLight ? '#0d9488' : '#00ffcc');
      targetCtx.lineWidth = 2.6;
      targetCtx.beginPath();
      targetCtx.moveTo(0, -44); targetCtx.lineTo(44, 16); targetCtx.lineTo(14, 18); targetCtx.lineTo(0, 12); targetCtx.lineTo(-14, 18); targetCtx.lineTo(-44, 16);
      targetCtx.closePath(); targetCtx.fill(); targetCtx.stroke();
      targetCtx.fillStyle = gliderDamagedFlash ? '#ffffff' : (isLight ? '#0d9488' : '#00ffcc');
      targetCtx.beginPath(); targetCtx.moveTo(0, -20); targetCtx.lineTo(6, -2); targetCtx.lineTo(0, 10); targetCtx.lineTo(-6, -2); targetCtx.closePath(); targetCtx.fill();
      targetCtx.restore();
    }

    if (targetCtx === fxCtx && fxCtx !== ctx) {
      fxCtx.restore();
    }
    ctx.restore();
    animFrameId = requestAnimationFrame(renderRunnerFrame);
  }

  const PublicAPI = {
    isSocraticMode,
    getQuestionHint,
    formatBioHtml,
    toggleMenuDrawer() {
      isMenuOpen = !isMenuOpen;
      document.getElementById('menu-backdrop')?.classList.toggle('is-open', isMenuOpen);
      document.getElementById('menu-toggle-btn')?.setAttribute('aria-expanded', String(isMenuOpen));
      if (isMenuOpen) { injectHelpAndNavUI(); syncMissedOptionLabel(); buildSkillTree(); }
    },
    toggleAnswerAction() {
      isAnswerActionEnabled = !isAnswerActionEnabled;
      saveAnswerActionPref();
      syncAnswerActionUI();
      playSfx('steer');
    },
    toggleLightMode() { document.documentElement.classList.toggle('is-inverted'); playSfx('steer'); },
    toggleHintsBar() {
      const q = getCurrentQuestion();
      if (isHintsVisible && q && Array.isArray(q.hintLadder) && socraticState.hintTier < q.hintLadder.length - 1) {
        socraticState.hintTier += 1;
        setHtml('q-clue-text', getQuestionHint(q, socraticState.hintTier));
        setHtml('hints-meta-ref', `${q.loTitle} • Hint ${socraticState.hintTier + 1}/${q.hintLadder.length}`);
        playSfx('steer');
        return;
      }
      isHintsVisible = !isHintsVisible;
      if (isHintsVisible && q) setHtml('q-clue-text', getQuestionHint(q, socraticState.hintTier));
      syncHintsUI();
      playSfx('steer');
    },
    openHelpModal() {
      injectHelpAndNavUI();
      isModalOpen = true;
      document.getElementById('help-backdrop')?.classList.add('is-open');
    },
    closeHelpModal() {
      document.getElementById('help-backdrop')?.classList.remove('is-open');
      isModalOpen = false;
    },
    openHelpFromMenu() {
      if (isMenuOpen) this.toggleMenuDrawer();
      this.openHelpModal();
    },
    returnToMainMenu() {
      if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
        window.location.href = `${window.location.origin}/`;
      } else {
        window.location.href = '../index.html';
      }
    },
    openLabModal() {
      const q = getCurrentQuestion();
      if (!q?.ecgSvg && (!q?.hasLabs || !q.labs?.length)) return;
      socraticState.revealedLabs = true;
      const titleEl = document.querySelector('#lab-values-modal .popup-verdict');
      if (titleEl) titleEl.textContent = q.ecgSvg ? '📈 12-Lead / Rhythm ECG' : '🧪 Lab Values';
      const wrap = document.getElementById('lab-panels-wrap');
      if (wrap) {
        wrap.innerHTML = q.ecgSvg
          ? `<div class="ecg-modal-wrap">${q.ecgSvg}</div>`
          : `<div class="lab-category-block"><div class="lab-cards-grid">${q.labs.map((l) => `<div class="lab-card is-${l.status || 'normal'}"><strong>${formatBioHtml(l.name)}: ${formatBioHtml(l.value)}</strong><small>Ref: ${formatBioHtml(l.ref || '—')}</small></div>`).join('')}</div></div>`;
      }
      isModalOpen = true;
      document.getElementById('lab-backdrop')?.classList.add('is-open');
    },
    closeLabModal() { document.getElementById('lab-backdrop')?.classList.remove('is-open'); isModalOpen = false; },
    openCodex() {
      const tbody = document.getElementById('codex-tbody');
      if (tbody) tbody.innerHTML = CODEX_DATA.map((r) => `<tr><td><strong>LO ${r.lo}: ${formatBioHtml(r.entity)}</strong></td><td>${formatBioHtml(r.etiology)}</td><td>${formatBioHtml(r.pathogenesis)}</td><td>${formatBioHtml(r.hallmarks)}</td><td>${formatBioHtml(r.clinical)}</td><td>${formatBioHtml(r.management)}</td></tr>`).join('');
      isModalOpen = true; document.getElementById('codex-backdrop')?.classList.add('is-open');
    },
    closeCodex() { document.getElementById('codex-backdrop')?.classList.remove('is-open'); isModalOpen = false; },
    openCodexFromMenu() { if (isMenuOpen) this.toggleMenuDrawer(); this.openCodex(); },
    setCodexTag(tag) { codexTag = tag; },
    renderCodexTable() { this.openCodex(); },
    skipCurrentQuestion() { if (currentIndex + 1 >= activeDeck.length) openSummaryModal(); else { currentIndex++; prepareNextGate(); } },
    skipFromMenu() { if (isMenuOpen) this.toggleMenuDrawer(); this.skipCurrentQuestion(); },
    reviewPreviousGate() {
      if (!completedHistory.length) return;
      const idx = reviewingHistoryIdx > 0 ? reviewingHistoryIdx - 1 : completedHistory.length - 1;
      reviewingHistoryIdx = idx;
      const item = completedHistory[idx];
      isModalOpen = true;
      populateOutcomeModal(item.question, item.chosenLane, item.isCorrect, item.xpDelta, item.hpDeltaLabel, item.isTimesUp, true);
    },
    toggleTimerActive() {
      if (isUntimedSocratic()) return;
      isTimerEnabled = !isTimerEnabled;
      if (isTimerEnabled) startQuestionTimer();
      else { clearInterval(timerIntervalId); syncTimerControlsUI(); }
    },
    startTimedSession() {
      if (isUntimedSocratic()) return;
      isTimerEnabled = true; isTimesUpFailEnabled = true;
      if (isMenuOpen) this.toggleMenuDrawer();
      startQuestionTimer();
    },
    applyTimerSettings() { const s = document.getElementById('times-up-select'); if (s) isTimesUpFailEnabled = s.value === 'fail'; syncTimerControlsUI(); },
    toggleMasterSound() { isSoundEnabled = !isSoundEnabled; if (!isSoundEnabled) stopProceduralZombiesBgm(); syncSoundControlsUI(); },
    toggleSfx() { isSfxEnabled = !isSfxEnabled; syncSoundControlsUI(); },
    toggleBgm() { isBgmPlaying = !isBgmPlaying; if (isBgmPlaying) startProceduralZombiesBgm(); else stopProceduralZombiesBgm(); syncSoundControlsUI(); },
    updateBgmVolume(v) { bgmVolume = Math.max(0, Math.min(1, Number(v) / 100)); syncSoundControlsUI(); },
    handleCustomBgmUpload(evt) {
      const f = evt.target?.files?.[0];
      if (!f) return;
      customBgmUrl = URL.createObjectURL(f); customBgmName = f.name; isBgmPlaying = true;
      const audio = document.getElementById('custom-bgm-audio');
      if (audio) { audio.src = customBgmUrl; audio.volume = bgmVolume; audio.play().catch(() => {}); }
      syncSoundControlsUI();
    },
    applyFilters() { urlLoFilter.clear(); buildDeck(false); resetRunState(); buildSkillTree(); },
    setPhaseFilter(v) { phaseFilter = v; this.applyFilters(); },
    selectSectorFromTree(lo) { const s = document.getElementById('sector-filter'); if (s) s.value = String(lo); this.applyFilters(); if (isMenuOpen) this.toggleMenuDrawer(); },
    endRunNow() { if (isMenuOpen) this.toggleMenuDrawer(); openSummaryModal({ endedEarly: true }); },
    openSummaryModal,
    closeSummaryModal() { document.getElementById('summary-backdrop')?.classList.remove('is-open'); isModalOpen = false; },
    restartOrdered() { document.getElementById('summary-backdrop')?.classList.remove('is-open'); if (isMenuOpen) this.toggleMenuDrawer(); buildDeck(false); resetRunState(); },
    restartRandomized() { document.getElementById('summary-backdrop')?.classList.remove('is-open'); if (isMenuOpen) this.toggleMenuDrawer(); buildDeck(true); resetRunState(); },
    shuffleRemaining() {
      if (!activeDeck.length) return;
      const done = activeDeck.slice(0, currentIndex);
      const remaining = fisherYatesShuffle(activeDeck.slice(currentIndex)).map(shuffleQuestionOptions);
      activeDeck = done.concat(remaining);
      if (isMenuOpen) this.toggleMenuDrawer();
      prepareNextGate();
    },
    shuffleRemainingQuestions() { this.shuffleRemaining(); },
    retryMissedOnly() {
      if (!missedQuestions.length) return this.restartOrdered();
      const copy = missedQuestions.slice();
      document.getElementById('summary-backdrop')?.classList.remove('is-open');
      buildDeck(true, copy); resetRunState();
    },
    previewLaneTarget(i) { if (!isModalOpen && !isMenuOpen && !isImpactAnimating && currentLane !== i) { currentLane = i; updateLaneHighlight(); playSfx('steer'); } },
    selectLaneAndResolve(i) { if (!isModalOpen && !isMenuOpen && !isRunFinished && !isHoldSequenceActive && !isImpactAnimating) { triggerLaneImpact(i); } },
    scrollOutcomeBody(dy) { const b = document.getElementById('outcome-scroll-body'); if (b) b.scrollTop += dy; },
    continueToNextGate() {
      document.getElementById('outcome-backdrop')?.classList.remove('is-open');
      isModalOpen = false; isHoldSequenceActive = false; isImpactAnimating = false; impactState = null; reviewingHistoryIdx = -1; activeModalQuestion = null;
      if (playerHp <= 0 || currentIndex + 1 >= activeDeck.length) openSummaryModal();
      else { currentIndex++; prepareNextGate(); }
    },
    exportMissedToAnkiCSV() {
      if (!missedQuestions.length) return;
      const csv = missedQuestions.map((q) => `"${q.stem.replace(/"/g, '""')}","${((q.choices && q.choices[q.correctIndex]) || '').replace(/"/g, '""')}"`).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = `${CFG.lectureTag}_Missed_Anki_Cloze.csv`;
      a.click();
    }
  };

  window.XRRunner = PublicAPI;

  function init() {
    const urlParams = new URLSearchParams(window.location.search);
    const rawLos = urlParams.getAll('lo');
    if (urlParams.get('los')) rawLos.push(...urlParams.get('los').split(','));
    rawLos.map((s) => s.trim().toLowerCase()).filter(Boolean).forEach((s) => urlLoFilter.add(s));

    // Floating "Google Images" button on text highlight
    (function initGoogleImagesHighlightBtn() {
      if (document.getElementById('gimg-float-btn')) return;
      const btn = document.createElement('a');
      btn.id = 'gimg-float-btn';
      btn.target = '_blank';
      btn.rel = 'noopener noreferrer';
      btn.textContent = '🔍 Google Images';
      btn.style.cssText = `
        position: fixed; z-index: 300; display: none; padding: 6px 12px;
        border-radius: 999px; background: rgba(12, 14, 26, 0.96);
        border: 1.5px solid #00ffcc; color: #00ffcc; font-family: var(--font-label, monospace);
        font-size: 0.76rem; font-weight: 700; text-decoration: none; cursor: pointer;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.6), 0 0 14px rgba(0, 255, 204, 0.3);
        backdrop-filter: blur(6px); white-space: nowrap;
      `;
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', () => { setTimeout(() => { btn.style.display = 'none'; }, 100); });
      document.body.appendChild(btn);

      const hide = () => { btn.style.display = 'none'; };

      const showForSelection = () => {
        const sel = window.getSelection();
        const text = sel ? sel.toString().trim() : '';
        if (!text || text.length < 2 || text.length > 100 || sel.rangeCount === 0) return hide();
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        if (!rect.width && !rect.height) return hide();
        btn.href = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(text)}`;
        btn.style.display = 'inline-flex';
        const btnW = btn.offsetWidth || 135;
        const left = Math.max(10, Math.min(rect.left + rect.width / 2 - btnW / 2, window.innerWidth - btnW - 10));
        const top = rect.top > 48 ? rect.top - 40 : rect.bottom + 8;
        btn.style.left = `${Math.round(left)}px`;
        btn.style.top = `${Math.round(top)}px`;
      };

      document.addEventListener('mouseup', () => setTimeout(showForSelection, 10));
      document.addEventListener('touchend', () => setTimeout(showForSelection, 10));
      document.addEventListener('mousedown', (e) => { if (e.target !== btn) hide(); });
      window.addEventListener('scroll', hide, { passive: true });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
    })();

    loadTelemetry(); loadFlags(); loadAnswerActionPref();
    if (flaggedForRequeue.size) {
      ALL_QUESTIONS.forEach((q) => { if (flaggedForRequeue.has(String(q.id)) && !missedQuestions.some((m) => m.id === q.id)) missedQuestions.push(q); });
    }
    initDynamicSelectors(); injectHelpAndNavUI(); bindHolds(); syncHintsUI(); syncMissedOptionLabel(); buildDeck(false); updateTelemetryUI(); prepareNextGate();
    const canvas = document.getElementById('xr-canvas');
    if (canvas) {
      ensureFxCanvas(canvas);
      canvas.addEventListener('click', (evt) => {
        if (isModalOpen || isMenuOpen || isRunFinished || isHoldSequenceActive || isImpactAnimating) return;
        const r = canvas.getBoundingClientRect();
        const cx = evt.clientX - r.left, cy = evt.clientY - r.top;
        const hit = portalHitboxes.find((b) => cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h);
        if (hit) PublicAPI.selectLaneAndResolve(hit.lane);
      });
    }
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      const outcomeOpen = document.getElementById('outcome-backdrop')?.classList.contains('is-open');
      if (e.key === 'Escape') { PublicAPI.closeLabModal(); PublicAPI.closeCodex(); PublicAPI.closeSummaryModal(); PublicAPI.closeHelpModal(); if (isMenuOpen) PublicAPI.toggleMenuDrawer(); return; }
      if (outcomeOpen) {
        if (k === 'b') PublicAPI.reviewPreviousGate();
        else if (k === ' ' || k === 'enter') { e.preventDefault(); PublicAPI.continueToNextGate(); }
        return;
      }
      if (isImpactAnimating) return;
      if (k === 'm') PublicAPI.toggleMenuDrawer();
      else if (k === 'b') PublicAPI.reviewPreviousGate();
      else if (k === 'l') PublicAPI.openLabModal();
      else if (k === 'h') PublicAPI.toggleHintsBar();
      else if (k === 'c') PublicAPI.openCodex();
      else if (k === 's') PublicAPI.skipCurrentQuestion();
      else if (k === 't') PublicAPI.toggleTimerActive();
      else if (k === 'x') PublicAPI.shuffleRemaining();
      else if (e.key === '?') PublicAPI.openHelpModal();
      else if (e.key === 'ArrowDown') { e.preventDefault(); PublicAPI.toggleLightMode(); }
      else if (k === '1' || e.key === 'ArrowLeft') PublicAPI.selectLaneAndResolve(0);
      else if (k === '2' || k === 'w' || e.key === 'ArrowUp') PublicAPI.selectLaneAndResolve(1);
      else if (k === '3' || k === 'd' || e.key === 'ArrowRight') PublicAPI.selectLaneAndResolve(2);
    });
    if (animFrameId) cancelAnimationFrame(animFrameId);
    animFrameId = requestAnimationFrame(renderRunnerFrame);
  }

  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', init);
  else init();
})();