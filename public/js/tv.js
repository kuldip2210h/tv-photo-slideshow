const tvStage = document.getElementById('tvStage');
const tvClock = document.getElementById('tvClock');
const clockTime = document.getElementById('clockTime');
const clockDate = document.getElementById('clockDate');
const tvProgressWrap = document.getElementById('tvProgressWrap');
const tvProgressBar = document.getElementById('tvProgressBar');
const tvCounter = document.getElementById('tvCounter');
const tvNameBadge = document.getElementById('tvNameBadge');
const btnPrev = document.getElementById('btnPrev');
const btnPlayPause = document.getElementById('btnPlayPause');
const btnNext = document.getElementById('btnNext');
const btnFullscreen = document.getElementById('btnFullscreen');

const tvPrivacyCurtain = document.getElementById('tvPrivacyCurtain');
const tvLockOverlay = document.getElementById('tvLockOverlay');
const tvEmailInput = document.getElementById('tvEmailInput');
const tvPasswordInput = document.getElementById('tvPasswordInput');
const tvUnlockBtn = document.getElementById('tvUnlockBtn');
const tvLockError = document.getElementById('tvLockError');

function detectTvId() {
  const params = new URLSearchParams(window.location.search);
  const queryId = params.get('tvId') || params.get('id');
  if (queryId) return normalizeClientTvId(queryId);

  const match = /^\/tv\/([^/]+)\/?$/i.exec(window.location.pathname);
  if (match && match[1]) return normalizeClientTvId(match[1]);
  return 'tv-1';
}

function normalizeClientTvId(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (/^\d{1,3}$/.test(clean)) return `tv-${Number(clean)}`;
  return clean.replace(/[^a-z0-9-_]/g, '') || 'tv-1';
}

const currentTvId = detectTvId();

const player = {
  tvName: currentTvId.toUpperCase().replace('-', ' '),
  settings: {
    duration: 6,
    transition: 'fade',
    fit: 'contain',
    showClock: true,
    showProgress: true,
    loop: true
  },
  slides: [],
  currentIndex: 0,
  paused: false,
  loadingSlide: false,
  transitionToken: 0,
  slideStartTime: 0,
  currentDurationMs: 6000,
  remainingMs: 6000,
  rafId: null,
  hudTimer: null
};

const preloadCache = new Map();

function preloadMedia(url, timeoutMs = 15000) {
  if (!url) return Promise.resolve(true);
  if (preloadCache.has(url)) return preloadCache.get(url);

  const p = new Promise((resolve) => {
    const img = new Image();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (!ok) preloadCache.delete(url);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(true), timeoutMs);
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(() => finish(true)).catch(() => finish(true));
      } else {
        finish(true);
      }
    };
    img.onerror = () => finish(false);
    img.src = url;
  });

  preloadCache.set(url, p);
  return p;
}

function preloadUpcoming(currentIdx, activeSlides) {
  if (!activeSlides || activeSlides.length <= 1) return;
  for (let offset = 1; offset <= 2; offset++) {
    const nextIdx = (currentIdx + offset) % activeSlides.length;
    const nextSlideObj = activeSlides[nextIdx];
    if (nextSlideObj && nextSlideObj.url) {
      preloadMedia(nextSlideObj.url);
    }
  }
}

function getActiveSlides() {
  return (player.slides || []).filter((s) => s.active !== false);
}

function parseBlogParagraphs(rawText) {
  const rawParagraphs = String(rawText || '').replaceAll('\r\n', '\n').split('\n');
  const blocks = [];
  for (const para of rawParagraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      blocks.push({ isBlank: true, words: [] });
      continue;
    }
    const words = trimmed.split(/\s+/).filter(Boolean);
    if (words.length > 0) {
      blocks.push({ isBlank: false, words });
    }
  }
  return blocks;
}

function getCharReadingMs(ch, speed = 'slow', isWordEnd = false) {
  const isSentenceEnd = /[.!?]/.test(ch);
  const isPause = /[,;:\u2014-]/.test(ch);

  if (speed === 'fast') {
    return 100 + (isWordEnd ? 90 : 0) + (isSentenceEnd ? 260 : isPause ? 150 : 0);
  }
  if (speed === 'medium') {
    return 175 + (isWordEnd ? 155 : 0) + (isSentenceEnd ? 450 : isPause ? 260 : 0);
  }
  // slow (default): calm human-readable letter-by-letter pace
  return 280 + (isWordEnd ? 260 : 0) + (isSentenceEnd ? 800 : isPause ? 450 : 0);
}

function computeWordReadingMs(word, speed = 'slow') {
  const chars = Array.from(word);
  let total = 0;
  for (let i = 0; i < chars.length; i++) {
    total += getCharReadingMs(chars[i], speed, i === chars.length - 1);
  }
  return total;
}

function computeBlogReadingPlan(slide) {
  const blocks = parseBlogParagraphs(slide.blogBody || '');
  const bStyle = slide.blogStyle || {};
  const speed = bStyle.scrollSpeed || 'slow';
  const readMode = ['char', 'word', 'paragraph'].includes(bStyle.readMode) ? bStyle.readMode : 'char';
  const timeline = [];
  let totalMs = 0;
  let itemIndex = 0;

  for (const block of blocks) {
    if (block.isBlank) continue;
    if (readMode === 'paragraph') {
      let paraMs = 0;
      for (const word of block.words) {
        paraMs += computeWordReadingMs(word, speed);
      }
      timeline.push({ itemIndex, startMs: totalMs, endMs: totalMs + paraMs });
      totalMs += paraMs;
      itemIndex += 1;
    } else if (readMode === 'word') {
      for (const word of block.words) {
        const ms = computeWordReadingMs(word, speed);
        timeline.push({ itemIndex, startMs: totalMs, endMs: totalMs + ms });
        totalMs += ms;
        itemIndex += 1;
      }
    } else {
      for (const word of block.words) {
        const chars = Array.from(word);
        for (let i = 0; i < chars.length; i++) {
          const ms = getCharReadingMs(chars[i], speed, i === chars.length - 1);
          timeline.push({ itemIndex, startMs: totalMs, endMs: totalMs + ms });
          totalMs += ms;
          itemIndex += 1;
        }
      }
    }
  }

  // Add brief 1.5s ending pause after last item
  totalMs = Math.max(8000, totalMs + 1500);
  return { blocks, readMode, timeline, totalMs };
}

function computeBlogScrollSeconds(slide) {
  return Math.ceil(computeBlogReadingPlan(slide).totalMs / 1000);
}

let activeBlogController = null;

function buildSlideElement(slide) {
  const layer = document.createElement('div');
  layer.className = 'slide-layer';
  layer.dataset.slideId = slide.id;

  const style = slide.textStyle || {};

  if (slide.type === 'blog') {
    const bStyle = slide.blogStyle || {};
    const layout = bStyle.layout === 'stacked' ? 'stacked' : 'split';
    const plan = computeBlogReadingPlan(slide);
    layer.style.background = style.bgGradient || 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #312e81 100%)';

    if (slide.url) {
      const bg = document.createElement('img');
      bg.className = 'slide-ambient-bg';
      bg.src = slide.url;
      bg.alt = '';
      layer.appendChild(bg);
    }

    const container = document.createElement('div');
    container.className = `blog-slide-container layout-${layout}`;

    if (slide.url) {
      const mediaPane = document.createElement('div');
      mediaPane.className = 'blog-media-pane';
      const img = document.createElement('img');
      img.src = slide.url;
      img.alt = slide.text || 'Blog Image';
      mediaPane.appendChild(img);
      container.appendChild(mediaPane);
    }

    const textPane = document.createElement('div');
    textPane.className = 'blog-text-pane';
    textPane.style.color = style.color || '#ffffff';

    const purposeEl = document.createElement('div');
    purposeEl.className = 'blog-purpose-sticky';
    purposeEl.textContent = slide.text || slide.originalName || 'Blog';
    textPane.appendChild(purposeEl);

    const viewport = document.createElement('div');
    viewport.className = 'blog-scroll-viewport';
    const track = document.createElement('div');
    track.className = 'blog-scroll-track';

    const elements = [];
    let itemCounter = 0;
    plan.blocks.forEach((block) => {
      if (block.isBlank) {
        const spacer = document.createElement('div');
        spacer.className = 'blog-line-spacer';
        track.appendChild(spacer);
        return;
      }
      const pEl = document.createElement('p');
      pEl.className = plan.readMode === 'paragraph' ? 'blog-para-block' : 'blog-paragraph';

      if (plan.readMode === 'paragraph') {
        pEl.textContent = block.words.join(' ');
        if (itemCounter === 0) pEl.classList.add('reading');
        elements.push(pEl);
        itemCounter += 1;
      } else if (plan.readMode === 'word') {
        block.words.forEach((word, wIdx) => {
          const wSpan = document.createElement('span');
          wSpan.className = 'blog-word';
          if (itemCounter === 0) wSpan.classList.add('reading');
          wSpan.textContent = word;
          pEl.appendChild(wSpan);
          if (wIdx < block.words.length - 1) {
            pEl.appendChild(document.createTextNode(' '));
          }
          elements.push(wSpan);
          itemCounter += 1;
        });
      } else {
        block.words.forEach((word, wIdx) => {
          const wordWrap = document.createElement('span');
          wordWrap.className = 'blog-word-wrap';
          Array.from(word).forEach((ch) => {
            const chSpan = document.createElement('span');
            chSpan.className = 'blog-char';
            if (itemCounter === 0) chSpan.classList.add('reading');
            chSpan.textContent = ch;
            chSpan._wordWrap = wordWrap;
            wordWrap.appendChild(chSpan);
            elements.push(chSpan);
            itemCounter += 1;
          });
          pEl.appendChild(wordWrap);
          if (wIdx < block.words.length - 1) {
            pEl.appendChild(document.createTextNode(' '));
          }
        });
      }
      track.appendChild(pEl);
    });

    viewport.appendChild(track);
    textPane.appendChild(viewport);

    container.appendChild(textPane);
    layer.appendChild(container);
    layer._blogPlan = { ...plan, viewport, track, elements };
    return layer;
  }

  if (slide.type === 'text' || !slide.url) {
    layer.style.background = style.bgGradient || 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #312e81 100%)';
  } else {
    const bg = document.createElement('img');
    bg.className = 'slide-ambient-bg';
    bg.src = slide.url;
    bg.alt = '';
    layer.appendChild(bg);

    const media = document.createElement('img');
    const fitClass = player.settings.fit === 'cover' ? 'fit-cover' : 'fit-contain';
    const photoClass = slide.type === 'gif' ? 'is-gif' : 'is-photo';
    media.className = `slide-media ${fitClass} ${photoClass}`;
    media.src = slide.url;
    media.alt = slide.text || slide.originalName || 'TV Slide';
    media.onerror = () => {
      bg.style.display = 'none';
      media.style.display = 'none';
      layer.style.background = '#000';
    };
    layer.appendChild(media);
  }

  if (slide.text && slide.text.trim()) {
    const wrap = document.createElement('div');
    wrap.className = `slide-text-wrap pos-${style.position || 'bottom'}`;

    const box = document.createElement('div');
    box.className = `slide-text-box size-${style.size || 'medium'} backdrop-${style.backdrop || 'glass'}`;
    box.style.color = style.color || '#ffffff';
    box.textContent = slide.text;

    wrap.appendChild(box);
    layer.appendChild(wrap);
  }

  return layer;
}

function applyStageSettings() {
  tvStage.className = `tv-stage transition-${player.settings.transition || 'fade'}`;
  tvClock.hidden = player.settings.showClock === false;
  tvProgressWrap.style.display = player.settings.showProgress === false ? 'none' : 'block';
  tvNameBadge.textContent = player.tvName;
  document.title = `${player.tvName} — Slideshow`;
}

function renderEmptyState() {
  tvStage.innerHTML = '';
  const layer = document.createElement('div');
  layer.className = 'slide-layer active';
  layer.style.background = '#000';
  tvStage.appendChild(layer);
  tvCounter.textContent = '0 / 0';
  tvProgressBar.style.width = '0%';
}

async function showSlideAt(index) {
  const activeSlides = getActiveSlides();
  if (activeSlides.length === 0) {
    renderEmptyState();
    return;
  }

  if (index >= activeSlides.length) {
    index = player.settings.loop !== false ? 0 : activeSlides.length - 1;
  }
  if (index < 0) {
    index = player.settings.loop !== false ? activeSlides.length - 1 : 0;
  }

  player.currentIndex = index;
  const slide = activeSlides[index];
  const myToken = ++player.transitionToken;
  player.loadingSlide = true;

  // Wait for image/GIF to finish downloading before hiding previous slide (prevents blank screens!)
  let loadedOk = true;
  if (slide.type !== 'text' && slide.url) {
    loadedOk = await preloadMedia(slide.url);
    if (myToken !== player.transitionToken) return;
  }

  if (!loadedOk && (!slide.text || !slide.text.trim()) && activeSlides.length > 1) {
    player.loadingSlide = false;
    setTimeout(() => nextSlide(), 300);
    return;
  }

  const prevLayer = tvStage.querySelector('.slide-layer.active');
  const nextLayer = buildSlideElement(slide);
  tvStage.appendChild(nextLayer);

  void nextLayer.offsetWidth;
  nextLayer.classList.add('active');

  if (prevLayer) {
    prevLayer.classList.remove('active');
    prevLayer.classList.add('leaving');
    setTimeout(() => {
      if (prevLayer.parentNode === tvStage) {
        prevLayer.remove();
      }
    }, 950);
  }

  tvCounter.textContent = `${index + 1} / ${activeSlides.length}`;

  const defaultSec = slide.type === 'blog' ? computeBlogScrollSeconds(slide) : (Number(player.settings.duration) || 6);
  const rawDuration = Number(slide.duration) || 0;
  const sec = slide.type === 'blog' ? Math.max(rawDuration, defaultSec) : (rawDuration || defaultSec);
  player.currentDurationMs = Math.max(2000, sec * 1000);
  player.remainingMs = player.currentDurationMs;
  player.slideStartTime = performance.now();
  player.loadingSlide = false;
  tvProgressBar.style.width = '0%';

  if (slide.type === 'blog' && nextLayer._blogPlan) {
    const bp = nextLayer._blogPlan;
    const scale = bp.totalMs > 0 ? (player.currentDurationMs / bp.totalMs) : 1;
    const scaledTimeline = bp.timeline.map((t) => ({
      itemIndex: t.itemIndex,
      startMs: t.startMs * scale,
      endMs: t.endMs * scale
    }));
    const initialY = Math.round((bp.viewport.clientHeight || 300) * 0.14);
    bp.track.style.transform = `translateY(${initialY}px)`;
    activeBlogController = {
      readMode: bp.readMode,
      viewport: bp.viewport,
      track: bp.track,
      elements: bp.elements,
      timeline: scaledTimeline,
      activeIdx: scaledTimeline[0]?.itemIndex ?? -1,
      currentY: initialY,
      targetY: initialY
    };
  } else {
    activeBlogController = null;
  }

  preloadUpcoming(index, activeSlides);
}

function nextSlide() {
  const activeSlides = getActiveSlides();
  if (activeSlides.length === 0) return;
  if (player.settings.loop === false && player.currentIndex >= activeSlides.length - 1) {
    setPaused(true);
    return;
  }
  showSlideAt(player.currentIndex + 1);
}

function prevSlide() {
  const activeSlides = getActiveSlides();
  if (activeSlides.length === 0) return;
  showSlideAt(player.currentIndex - 1);
}

function setPaused(paused) {
  player.paused = paused;
  document.body.classList.toggle('is-paused', paused);
  btnPlayPause.textContent = paused ? '▶ Play' : '⏸ Pause';
  if (!paused) {
    player.slideStartTime = performance.now() - (player.currentDurationMs - player.remainingMs);
  }
}

function updateBlogTeleprompter(elapsed) {
  const ctrl = activeBlogController;
  if (!ctrl || !ctrl.timeline || ctrl.timeline.length === 0) return;

  let currentItem = ctrl.timeline[ctrl.timeline.length - 1];
  for (let i = 0; i < ctrl.timeline.length; i++) {
    if (elapsed < ctrl.timeline[i].endMs) {
      currentItem = ctrl.timeline[i];
      break;
    }
  }

  const nextIdx = currentItem.itemIndex;
  if (nextIdx !== ctrl.activeIdx) {
    const prevIdx = ctrl.activeIdx;
    ctrl.activeIdx = nextIdx;
    if (prevIdx >= 0 && nextIdx > prevIdx && nextIdx - prevIdx <= 40) {
      for (let i = prevIdx; i < nextIdx; i++) {
        const el = ctrl.elements[i];
        if (el) {
          el.classList.remove('reading');
          el.classList.add('read');
        }
      }
      const nextEl = ctrl.elements[nextIdx];
      if (nextEl) {
        nextEl.classList.remove('read');
        nextEl.classList.add('reading');
      }
    } else {
      ctrl.elements.forEach((el, idx) => {
        if (!el) return;
        el.classList.toggle('reading', idx === nextIdx);
        el.classList.toggle('read', idx < nextIdx);
      });
    }
  }

  const activeEl = ctrl.elements[nextIdx];
  const measureEl = activeEl?._wordWrap || activeEl;
  if (measureEl) {
    const vpHeight = ctrl.viewport.clientHeight || 360;
    const maxStartY = Math.round(vpHeight * 0.14);
    if (ctrl.readMode === 'paragraph' && measureEl.offsetHeight > vpHeight * 0.65) {
      const dur = Math.max(1, currentItem.endMs - currentItem.startMs);
      const frac = Math.min(1, Math.max(0, (elapsed - currentItem.startMs) / dur));
      const startY = vpHeight * 0.14 - measureEl.offsetTop;
      const endY = vpHeight * 0.72 - (measureEl.offsetTop + measureEl.offsetHeight);
      ctrl.targetY = Math.min(maxStartY, Math.round(startY + (endY - startY) * frac));
    } else {
      const itemCenter = measureEl.offsetTop + measureEl.offsetHeight / 2;
      const idealY = Math.round(vpHeight * 0.36 - itemCenter);
      ctrl.targetY = Math.min(maxStartY, idealY);
    }
  }

  ctrl.currentY += (ctrl.targetY - ctrl.currentY) * 0.06;
  ctrl.track.style.transform = `translateY(${ctrl.currentY.toFixed(2)}px)`;
}

function tick(now) {
  const activeSlides = getActiveSlides();
  if (!player.paused && !player.loadingSlide && activeSlides.length > 0) {
    const elapsed = now - player.slideStartTime;
    player.remainingMs = Math.max(0, player.currentDurationMs - elapsed);
    const pct = Math.min(100, (elapsed / player.currentDurationMs) * 100);
    tvProgressBar.style.width = `${pct}%`;

    updateBlogTeleprompter(elapsed);

    if (elapsed >= player.currentDurationMs) {
      if (activeSlides.length === 1) {
        player.slideStartTime = now;
        if (activeBlogController) {
          const resetY = Math.round((activeBlogController.viewport.clientHeight || 300) * 0.14);
          activeBlogController.currentY = resetY;
          activeBlogController.targetY = resetY;
        }
      } else {
        nextSlide();
      }
    }
  }
  player.rafId = requestAnimationFrame(tick);
}

function applyTvData(tvObj, preserveCurrent = true) {
  if (!tvObj) return;
  const prevSlides = getActiveSlides();
  const prevCurrentId = prevSlides[player.currentIndex]?.id;
  const prevFit = player.settings.fit;

  player.tvName = tvObj.name || player.tvName;
  player.settings = { ...player.settings, ...(tvObj.settings || {}) };
  player.slides = Array.isArray(tvObj.slides) ? tvObj.slides : [];
  applyStageSettings();

  const activeSlides = getActiveSlides();
  if (activeSlides.length === 0) {
    renderEmptyState();
    return;
  }

  if (preserveCurrent && prevCurrentId) {
    const sameIdx = activeSlides.findIndex((s) => s.id === prevCurrentId);
    if (sameIdx !== -1) {
      const prevSig = JSON.stringify(prevSlides[player.currentIndex]);
      const nextSig = JSON.stringify(activeSlides[sameIdx]);
      player.currentIndex = sameIdx;
      tvCounter.textContent = `${sameIdx + 1} / ${activeSlides.length}`;
      if (prevSig !== nextSig || prevFit !== player.settings.fit) {
        showSlideAt(sameIdx);
      }
      return;
    }
  }

  showSlideAt(Math.min(player.currentIndex, activeSlides.length - 1));
}

function handleControl(cmd) {
  if (!cmd || !cmd.action) return;
  if (cmd.tvId && cmd.tvId !== currentTvId) return;

  switch (cmd.action) {
    case 'next':
      nextSlide();
      break;
    case 'prev':
      prevSlide();
      break;
    case 'pause':
      setPaused(true);
      break;
    case 'play':
      setPaused(false);
      break;
    case 'jump': {
      const activeSlides = getActiveSlides();
      const idx = activeSlides.findIndex((s) => s.id === cmd.slideId);
      if (idx !== -1) {
        showSlideAt(idx);
      }
      break;
    }
    case 'reload':
      loadState();
      break;
  }
}

function updatePrivacyCurtain(locked) {
  tvPrivacyCurtain.classList.toggle('open', Boolean(locked));
}

let tvEventSource = null;
let tvPollTimer = null;
let tvLastVersion = 0;
let tvLastSecAt = '';
let tvLastCommandId = null;

function trackCommandFromTv(tvObj, isInitialLoad = false) {
  if (!tvObj) return;
  if (tvObj.lastCommand && tvObj.lastCommand.id && tvObj.lastCommand.id !== tvLastCommandId) {
    tvLastCommandId = tvObj.lastCommand.id;
    if (!isInitialLoad) {
      handleControl(tvObj.lastCommand);
    }
  }
}

async function loadState() {
  const res = await fetch(`/api/state?tvId=${encodeURIComponent(currentTvId)}`);
  if (res.status === 401) {
    tvLockOverlay.classList.add('open');
    return false;
  }
  const data = await res.json();
  if (data.version) tvLastVersion = data.version;
  updatePrivacyCurtain(data.privacyLocked);
  applyTvData(data.tv, false);
  trackCommandFromTv(data.tv, true);
  return true;
}

function startTvSyncLoop() {
  if (tvPollTimer) clearInterval(tvPollTimer);
  const pollMs = tvSyncMode === 'poll' ? 30000 : 15000;
  const runSync = async () => {
    if (document.hidden) return;
    try {
      const res = await fetch(`/api/sync?tvId=${encodeURIComponent(currentTvId)}&version=${tvLastVersion}&secAt=${encodeURIComponent(tvLastSecAt)}`);
      if (res.status === 401) {
        tvLockOverlay.classList.add('open');
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      if (!data.changed) return;
      if (data.version) tvLastVersion = data.version;
      if (data.secAt) tvLastSecAt = data.secAt;
      updatePrivacyCurtain(data.privacyLocked);
      if (data.tv) {
        applyTvData(data.tv, true);
        trackCommandFromTv(data.tv, false);
      }
    } catch {}
  };
  tvPollTimer = setInterval(runSync, pollMs);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) runSync();
  });
}

function connectSSE() {
  if (tvSyncMode === 'poll') return;
  if (tvEventSource) tvEventSource.close();
  const es = new EventSource(`/api/events?tvId=${encodeURIComponent(currentTvId)}`);
  tvEventSource = es;
  es.addEventListener('state', (e) => {
    try {
      const payload = JSON.parse(e.data);
      if (payload.version) tvLastVersion = payload.version;
      const tvObj = payload.tvs ? payload.tvs[currentTvId] : payload.tv;
      if (tvObj) {
        updatePrivacyCurtain(tvObj.privacyLocked);
        applyTvData(tvObj, true);
        trackCommandFromTv(tvObj, false);
      }
    } catch {}
  });
  es.addEventListener('control', (e) => {
    try {
      handleControl(JSON.parse(e.data));
    } catch {}
  });
  es.addEventListener('security', (e) => {
    try {
      const sec = JSON.parse(e.data);
      if (sec.privacyLocked) {
        updatePrivacyCurtain(true);
      } else {
        loadState();
      }
      if (sec.protectTv) {
        initTv();
      }
    } catch {}
  });
}

async function unlockTv() {
  tvLockError.textContent = '';
  const email = (tvEmailInput?.value || '').trim();
  const password = (tvPasswordInput?.value || '').trim();
  if (!email || !password) {
    tvLockError.textContent = 'Enter Gmail and Password.';
    return;
  }
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const data = await res.json();
  if (!res.ok) {
    tvLockError.textContent = data.error || 'Invalid Gmail or Password';
    return;
  }
  if (data.otpRequired) {
    tvLockError.textContent = 'Gmail 2FA OTP is enabled — please sign in via /admin on this browser first.';
    return;
  }
  if (tvPasswordInput) tvPasswordInput.value = '';
  tvLockOverlay.classList.remove('open');
  await loadState();
  connectSSE();
  startTvSyncLoop();
}

let tvSyncMode = 'sse';

async function initTv() {
  try {
    const authRes = await fetch('/api/auth/status');
    if (!authRes.ok) {
      setTimeout(initTv, 15000);
      return;
    }
    const auth = await authRes.json();
    tvSyncMode = auth.syncMode || 'sse';
    if (tvEmailInput && auth.adminEmail) tvEmailInput.value = auth.adminEmail;
    updatePrivacyCurtain(auth.privacyLocked);
    if (auth.protectTv && !auth.authenticated) {
      tvLockOverlay.classList.add('open');
      return;
    }
    tvLockOverlay.classList.remove('open');
    const ok = await loadState();
    if (ok) {
      connectSSE();
      startTvSyncLoop();
    } else {
      setTimeout(initTv, 15000);
    }
  } catch {
    setTimeout(initTv, 15000);
  }
}

tvUnlockBtn.addEventListener('click', unlockTv);
if (tvPasswordInput) {
  tvPasswordInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') unlockTv(); });
}

function updateClock() {
  const now = new Date();
  clockTime.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  clockDate.textContent = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

function showHudTemporarily() {
  document.body.classList.add('hud-visible');
  clearTimeout(player.hudTimer);
  player.hudTimer = setTimeout(() => {
    document.body.classList.remove('hud-visible');
  }, 3200);
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

btnPrev.addEventListener('click', () => { prevSlide(); showHudTemporarily(); });
btnNext.addEventListener('click', () => { nextSlide(); showHudTemporarily(); });
btnPlayPause.addEventListener('click', () => { setPaused(!player.paused); showHudTemporarily(); });
btnFullscreen.addEventListener('click', () => { toggleFullscreen(); showHudTemporarily(); });

document.addEventListener('mousemove', showHudTemporarily);
document.addEventListener('touchstart', showHudTemporarily);
document.addEventListener('keydown', (e) => {
  showHudTemporarily();
  if (e.code === 'Space') {
    e.preventDefault();
    setPaused(!player.paused);
  } else if (e.code === 'ArrowRight') {
    nextSlide();
  } else if (e.code === 'ArrowLeft') {
    prevSlide();
  } else if (e.key === 'f' || e.key === 'F') {
    toggleFullscreen();
  }
});

updateClock();
setInterval(updateClock, 10000);
showHudTemporarily();
initTv();
player.rafId = requestAnimationFrame(tick);
