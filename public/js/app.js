const GRADIENTS = [
  'linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #312e81 100%)',
  'linear-gradient(135deg, #064e3b 0%, #0f766e 50%, #0891b2 100%)',
  'linear-gradient(135deg, #4c1d95 0%, #9d174d 55%, #be123c 100%)',
  'linear-gradient(135deg, #1e293b 0%, #334155 50%, #0f172a 100%)',
  'linear-gradient(135deg, #7c2d12 0%, #c2410c 50%, #d97706 100%)',
  'linear-gradient(135deg, #020617 0%, #172554 60%, #1d4ed8 100%)'
];

const state = {
  currentTvId: new URLSearchParams(window.location.search).get('tv') || 'tv-1',
  activeTab: 'upload',
  selectedFiles: [],
  selectedPreviewUrl: null,
  blogFile: null,
  blogPreviewUrl: null,
  selectedGradient: GRADIENTS[0],
  version: 0,
  storageMode: 'local-disk',
  networkUrls: [],
  tvsSummary: [],
  library: [],
  selectedLibraryIds: new Set(),
  selectedTargetTvIds: [], // defaults to [currentTvId] once loaded unless user chooses Library Only
  targetExplicitlySet: false,
  tv: {
    id: 'tv-1',
    name: 'TV 1',
    privacyLocked: false,
    settings: {
      duration: 6,
      transition: 'fade',
      fit: 'contain',
      showClock: true,
      showProgress: true,
      loop: true
    },
    slides: []
  }
};

// DOM Elements
const tabBtns = document.querySelectorAll('.tab-btn');
const tabPanels = document.querySelectorAll('.tab-panel');
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const selectedFilesEl = document.getElementById('selectedFiles');
const mediaUrlInput = document.getElementById('mediaUrlInput');
const mediaTypeSelect = document.getElementById('mediaTypeSelect');
const gradientPresetsEl = document.getElementById('gradientPresets');
const blogDropzone = document.getElementById('blogDropzone');
const blogFileInput = document.getElementById('blogFileInput');
const blogFileLabel = document.getElementById('blogFileLabel');
const blogUrlInput = document.getElementById('blogUrlInput');
const blogPurposeInput = document.getElementById('blogPurposeInput');
const blogBodyInput = document.getElementById('blogBodyInput');
const blogLayoutSelect = document.getElementById('blogLayoutSelect');
const blogReadModeSelect = document.getElementById('blogReadModeSelect');
const blogSpeedSelect = document.getElementById('blogSpeedSelect');
const blogGradientPresetsEl = document.getElementById('blogGradientPresets');
const sharedTextGroup = document.getElementById('sharedTextGroup');
const slideTextInput = document.getElementById('slideTextInput');
const textPosition = document.getElementById('textPosition');
const textSize = document.getElementById('textSize');
const textBackdrop = document.getElementById('textBackdrop');
const textColor = document.getElementById('textColor');
const slideDuration = document.getElementById('slideDuration');
const showNowCheckbox = document.getElementById('showNowCheckbox');
const livePreview = document.getElementById('livePreview');
const submitSlideBtn = document.getElementById('submitSlideBtn');
const clearComposerBtn = document.getElementById('clearComposerBtn');
const playlistContainer = document.getElementById('playlistContainer');
const slideCountLabel = document.getElementById('slideCountLabel');
const networkLinks = document.getElementById('networkLinks');
const connectionText = document.getElementById('connectionText');

// Library DOM
const libraryGrid = document.getElementById('libraryGrid');
const libraryCountLabel = document.getElementById('libraryCountLabel');
const libSelectedCount = document.getElementById('libSelectedCount');
const libSelectAllBtn = document.getElementById('libSelectAllBtn');
const libClearSelectBtn = document.getElementById('libClearSelectBtn');
const bulkTargetTvSelect = document.getElementById('bulkTargetTvSelect');
const bulkAddBtn = document.getElementById('bulkAddBtn');
const bulkReplaceBtn = document.getElementById('bulkReplaceBtn');
const bulkRemoveFromTvBtn = document.getElementById('bulkRemoveFromTvBtn');
const bulkDeleteLibBtn = document.getElementById('bulkDeleteLibBtn');

// Fleet DOM
const tvFleetGrid = document.getElementById('tvFleetGrid');
const activeTvTitle = document.getElementById('activeTvTitle');
const activeTvUrlPreview = document.getElementById('activeTvUrlPreview');
const openCurrentTvLink = document.getElementById('openCurrentTvLink');
const launchTvPlaylistLink = document.getElementById('launchTvPlaylistLink');
const playlistHeading = document.getElementById('playlistHeading');
const settingsHeading = document.getElementById('settingsHeading');
const copyTvUrlBtn = document.getElementById('copyTvUrlBtn');
const allTvLinksBtn = document.getElementById('allTvLinksBtn');
const renameTvBtn = document.getElementById('renameTvBtn');
const addTvBtn = document.getElementById('addTvBtn');
const targetTvChecks = document.getElementById('targetTvChecks');
const selectLibraryOnlyBtn = document.getElementById('selectLibraryOnlyBtn');
const selectOnlyCurrentTvBtn = document.getElementById('selectOnlyCurrentTvBtn');
const selectAllTvsBtn = document.getElementById('selectAllTvsBtn');
const linksModal = document.getElementById('linksModal');
const closeLinksModal = document.getElementById('closeLinksModal');
const tvLinksList = document.getElementById('tvLinksList');

// Settings DOM
const settingDuration = document.getElementById('settingDuration');
const settingTransition = document.getElementById('settingTransition');
const settingFit = document.getElementById('settingFit');
const settingLoop = document.getElementById('settingLoop');
const settingClock = document.getElementById('settingClock');
const settingProgress = document.getElementById('settingProgress');
const saveSettingsBtn = document.getElementById('saveSettingsBtn');

// Edit Modal DOM
const editModal = document.getElementById('editModal');
const editSlideId = document.getElementById('editSlideId');
const editTextLabel = document.getElementById('editTextLabel');
const editText = document.getElementById('editText');
const editBlogFields = document.getElementById('editBlogFields');
const editBlogBody = document.getElementById('editBlogBody');
const editBlogLayout = document.getElementById('editBlogLayout');
const editBlogReadMode = document.getElementById('editBlogReadMode');
const editBlogSpeed = document.getElementById('editBlogSpeed');
const editPosition = document.getElementById('editPosition');
const editSize = document.getElementById('editSize');
const editBackdrop = document.getElementById('editBackdrop');
const editColor = document.getElementById('editColor');
const editDuration = document.getElementById('editDuration');
const closeEditModal = document.getElementById('closeEditModal');
const cancelEditBtn = document.getElementById('cancelEditBtn');
const saveEditBtn = document.getElementById('saveEditBtn');

// Auth & Security DOM
const tvPrivacyBtn = document.getElementById('tvPrivacyBtn');
const privacyLockBtn = document.getElementById('privacyLockBtn');
const logoutBtn = document.getElementById('logoutBtn');
const adminEmailSubtitle = document.getElementById('adminEmailSubtitle');
const newPasswordInput = document.getElementById('newPasswordInput');
const savePasswordBtn = document.getElementById('savePasswordBtn');
const requireOtpCheckbox = document.getElementById('requireOtpCheckbox');
const smtpStatusText = document.getElementById('smtpStatusText');
const protectTvCheckbox = document.getElementById('protectTvCheckbox');
const rotateRecoveryBtn = document.getElementById('rotateRecoveryBtn');
const logoutAllBtn = document.getElementById('logoutAllBtn');
const recoveryKeyBanner = document.getElementById('recoveryKeyBanner');
const restoreBackupBtn = document.getElementById('restoreBackupBtn');
const restoreFileInput = document.getElementById('restoreFileInput');
const storageAlertSection = document.getElementById('storageAlertSection');

// Login Overlay DOM
const studioLockOverlay = document.getElementById('studioLockOverlay');
const authTitle = document.getElementById('authTitle');
const authSubtitle = document.getElementById('authSubtitle');
const authLoginPanel = document.getElementById('authLoginPanel');
const authOtpPanel = document.getElementById('authOtpPanel');
const authForgotPanel = document.getElementById('authForgotPanel');
const loginEmailInput = document.getElementById('loginEmailInput');
const loginPasswordInput = document.getElementById('loginPasswordInput');
const loginSubmitBtn = document.getElementById('loginSubmitBtn');
const googleSignInWrap = document.getElementById('googleSignInWrap');
const authLinksRow = document.getElementById('authLinksRow');
const openForgotBtn = document.getElementById('openForgotBtn');
const loginOtpInput = document.getElementById('loginOtpInput');
const verifyOtpBtn = document.getElementById('verifyOtpBtn');
const backToLoginFromOtpBtn = document.getElementById('backToLoginFromOtpBtn');
const forgotEmailInput = document.getElementById('forgotEmailInput');
const sendForgotOtpBtn = document.getElementById('sendForgotOtpBtn');
const resetCodeInput = document.getElementById('resetCodeInput');
const resetNewPasswordInput = document.getElementById('resetNewPasswordInput');
const resetPasswordBtn = document.getElementById('resetPasswordBtn');
const backToLoginBtn = document.getElementById('backToLoginBtn');
const unlockError = document.getElementById('unlockError');

const toastEl = document.getElementById('toast');
let toastTimer = null;
let studioEventSource = null;
let studioPollTimer = null;
let lastSecAt = '';
let googleInitialized = false;
let securityState = {
  needsInitialSetup: false,
  authenticated: false,
  adminEmail: 'kuldip2210h@gmail.com',
  protectTv: false,
  privacyLocked: false,
  requireEmailOtp: false,
  gmailSmtpConfigured: false,
  googleClientId: null,
  syncMode: 'sse'
};

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3500);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getTvShortPath(tvId) {
  const m = /^tv-(\d+)$/.exec(tvId);
  return m ? `/tv/${m[1]}` : `/tv/${tvId}`;
}

function getTvShortLabel(tvId) {
  const m = /^tv-(\d+)$/.exec(tvId);
  return m ? m[1] : tvId;
}

function getBaseOrigin() {
  return window.location.origin;
}

async function safeFetchJson(url, options = {}) {
  const res = await fetch(url, { credentials: 'same-origin', ...options });
  if (res.status === 401 && !url.includes('/api/auth/')) {
    try {
      const checkRes = await fetch('/api/auth/status', { credentials: 'same-origin' });
      const checkData = await checkRes.json();
      if (!checkData.authenticated) {
        securityState = checkData;
        updateSecurityUI();
      }
    } catch {}
  }
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: res.status === 413 ? 'File is too large (max 4 MB per photo/GIF on cloud).' : (text || `HTTP ${res.status}`) };
  }
  return { res, data };
}

function showAuthStep(step) {
  unlockError.textContent = '';
  authLoginPanel.hidden = step !== 'login' && step !== 'setup';
  authOtpPanel.hidden = step !== 'otp';
  authForgotPanel.hidden = step !== 'forgot';

  if (step === 'setup') {
    authTitle.textContent = 'Create Admin Password';
    authSubtitle.textContent = `First-time activation for ${securityState.adminEmail}`;
    loginSubmitBtn.textContent = 'Create Password & Open Admin';
    authLinksRow.hidden = true;
  } else if (step === 'otp') {
    authTitle.textContent = 'Gmail Verification';
    authSubtitle.textContent = `Enter the 6-digit code sent to ${securityState.adminEmail}`;
  } else if (step === 'forgot') {
    authTitle.textContent = 'Forgot / Reset Password';
    authSubtitle.textContent = `Reset using Gmail OTP or Recovery Key for ${securityState.adminEmail}`;
  } else {
    authTitle.textContent = 'Admin Login';
    authSubtitle.textContent = `Authorized Gmail: ${securityState.adminEmail}`;
    loginSubmitBtn.textContent = 'Sign In to Admin Panel';
    authLinksRow.hidden = false;
  }
}

function maybeInitGoogleSignIn() {
  if (googleInitialized || !securityState.googleClientId || securityState.needsInitialSetup) return;
  googleInitialized = true;
  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.async = true;
  script.onload = () => {
    if (!window.google?.accounts?.id) return;
    window.google.accounts.id.initialize({
      client_id: securityState.googleClientId,
      callback: async (response) => {
        unlockError.textContent = '';
        const { res, data } = await safeFetchJson('/api/auth/google', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credential: response.credential })
        });
        if (!res.ok) {
          unlockError.textContent = data.error || 'Google sign-in denied.';
          return;
        }
        await onAuthSuccess();
      }
    });
    window.google.accounts.id.renderButton(googleSignInWrap, {
      theme: 'filled_black',
      size: 'large',
      width: 340
    });
  };
  document.head.appendChild(script);
}

function initGradientPresets() {
  [gradientPresetsEl, blogGradientPresetsEl].forEach((container) => {
    if (!container) return;
    container.innerHTML = '';
    GRADIENTS.forEach((grad, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `gradient-swatch ${idx === 0 ? 'active' : ''}`;
      btn.style.background = grad;
      btn.title = `Theme ${idx + 1}`;
      btn.addEventListener('click', () => {
        state.selectedGradient = grad;
        document.querySelectorAll('.gradient-swatch').forEach((el) => el.classList.remove('active'));
        document.querySelectorAll(`.gradient-swatch:nth-child(${idx + 1})`).forEach((el) => el.classList.add('active'));
        renderPreview();
      });
      container.appendChild(btn);
    });
  });
}

function getComposerTextStyle() {
  return {
    position: textPosition.value,
    size: textSize.value,
    backdrop: textBackdrop.value,
    color: textColor.value,
    bgGradient: state.selectedGradient
  };
}

function renderPreview() {
  const style = getComposerTextStyle();
  livePreview.innerHTML = '';

  const layer = document.createElement('div');
  layer.className = 'slide-layer active';
  layer.style.position = 'absolute';

  if (state.activeTab === 'blog') {
    const blogImgUrl = state.blogPreviewUrl || blogUrlInput.value.trim() || null;
    const purpose = blogPurposeInput.value.trim() || 'Purpose / Title (Sticky)';
    const bodyText = blogBodyInput.value.trim() || 'Your full blog text will scroll smoothly from bottom to top here...';
    const layout = blogLayoutSelect.value || 'split';
    const speed = blogSpeedSelect.value || 'slow';
    const speedSec = speed === 'fast' ? 8 : speed === 'medium' ? 12 : 18;

    layer.style.background = style.bgGradient;
    if (blogImgUrl) {
      const bg = document.createElement('img');
      bg.className = 'slide-ambient-bg';
      bg.src = blogImgUrl;
      bg.alt = '';
      layer.appendChild(bg);
    }

    const container = document.createElement('div');
    container.className = `blog-slide-container layout-${layout}`;

    if (blogImgUrl) {
      const mediaPane = document.createElement('div');
      mediaPane.className = 'blog-media-pane';
      const img = document.createElement('img');
      img.src = blogImgUrl;
      img.alt = 'Blog Image';
      mediaPane.appendChild(img);
      container.appendChild(mediaPane);
    }

    const textPane = document.createElement('div');
    textPane.className = 'blog-text-pane';
    textPane.style.color = style.color;

    const purposeEl = document.createElement('div');
    purposeEl.className = 'blog-purpose-sticky';
    purposeEl.textContent = purpose;
    textPane.appendChild(purposeEl);

    const readMode = blogReadModeSelect.value || 'char';
    const viewport = document.createElement('div');
    viewport.className = 'blog-scroll-viewport';
    const track = document.createElement('div');
    track.className = 'blog-scroll-track';

    if (readMode === 'paragraph') {
      const previewParas = bodyText.replaceAll('\r\n', '\n').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 4);
      const readingParaIdx = previewParas.length > 1 ? 1 : 0;
      previewParas.forEach((para, idx) => {
        const pEl = document.createElement('p');
        pEl.className = `blog-para-block ${idx === readingParaIdx ? 'reading' : idx < readingParaIdx ? 'read' : ''}`;
        pEl.textContent = para;
        track.appendChild(pEl);
      });
    } else if (readMode === 'word') {
      const previewWords = bodyText.replaceAll('\r\n', ' ').trim().split(/\s+/).filter(Boolean).slice(0, 32);
      const pEl = document.createElement('p');
      pEl.className = 'blog-paragraph';
      const readingWordIdx = Math.min(3, Math.max(0, previewWords.length - 1));
      previewWords.forEach((w, wIdx) => {
        const span = document.createElement('span');
        span.className = `blog-word ${wIdx === readingWordIdx ? 'reading' : wIdx < readingWordIdx ? 'read' : ''}`;
        span.textContent = w;
        pEl.appendChild(span);
        if (wIdx < previewWords.length - 1) {
          pEl.appendChild(document.createTextNode(' '));
        }
      });
      track.appendChild(pEl);
    } else {
      const previewWords = bodyText.replaceAll('\r\n', ' ').trim().split(/\s+/).filter(Boolean).slice(0, 32);
      const pEl = document.createElement('p');
      pEl.className = 'blog-paragraph';
      const readingCharIdx = Math.min(12, Math.max(0, previewWords.join('').length - 1));
      let cIdx = 0;
      previewWords.forEach((w, wIdx) => {
        const wrap = document.createElement('span');
        wrap.className = 'blog-word-wrap';
        Array.from(w).forEach((ch) => {
          const span = document.createElement('span');
          span.className = `blog-char ${cIdx === readingCharIdx ? 'reading' : cIdx < readingCharIdx ? 'read' : ''}`;
          span.textContent = ch;
          wrap.appendChild(span);
          cIdx += 1;
        });
        pEl.appendChild(wrap);
        if (wIdx < previewWords.length - 1) {
          pEl.appendChild(document.createTextNode(' '));
        }
      });
      track.appendChild(pEl);
    }
    viewport.appendChild(track);
    textPane.appendChild(viewport);

    container.appendChild(textPane);
    layer.appendChild(container);
    livePreview.appendChild(layer);
    return;
  }

  const text = slideTextInput.value.trim();
  let mediaUrl = null;
  let isTextOnly = false;

  if (state.activeTab === 'upload') {
    mediaUrl = state.selectedPreviewUrl;
  } else if (state.activeTab === 'url') {
    mediaUrl = mediaUrlInput.value.trim() || null;
  } else {
    isTextOnly = true;
  }

  if (isTextOnly || !mediaUrl) {
    layer.style.background = isTextOnly
      ? style.bgGradient
      : 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)';
  } else {
    const bg = document.createElement('img');
    bg.className = 'slide-ambient-bg';
    bg.src = mediaUrl;
    bg.alt = '';
    layer.appendChild(bg);

    const img = document.createElement('img');
    img.className = `slide-media fit-${state.tv.settings.fit || 'contain'}`;
    img.src = mediaUrl;
    img.alt = 'Preview';
    layer.appendChild(img);
  }

  const displayText = text || (!mediaUrl && !isTextOnly ? 'Live Preview — Upload 10+ photos or write text' : '');
  if (displayText) {
    const wrap = document.createElement('div');
    wrap.className = `slide-text-wrap pos-${style.position}`;

    const box = document.createElement('div');
    box.className = `slide-text-box size-${style.size} backdrop-${style.backdrop}`;
    box.style.color = style.color;
    if (!text && !mediaUrl && !isTextOnly) {
      box.style.opacity = '0.55';
    }
    box.textContent = displayText;
    wrap.appendChild(box);
    layer.appendChild(wrap);
  }

  livePreview.appendChild(layer);
}

function handleFilesSelected(fileList) {
  const incoming = Array.from(fileList || []).filter((f) => f.type.startsWith('image/') || /\.(jpg|jpeg|png|gif|webp|bmp|avif)$/i.test(f.name));
  if (incoming.length === 0) {
    showToast('Please select JPG, PNG, GIF, or WebP files.');
    return;
  }

  if (state.selectedPreviewUrl) {
    URL.revokeObjectURL(state.selectedPreviewUrl);
    state.selectedPreviewUrl = null;
  }

  state.selectedFiles = incoming;
  state.selectedPreviewUrl = URL.createObjectURL(incoming[0]);
  renderSelectedFiles();
  renderPreview();
}

function renderSelectedFiles() {
  selectedFilesEl.innerHTML = '';
  state.selectedFiles.forEach((file) => {
    const chip = document.createElement('div');
    chip.className = 'file-chip';
    const thumbUrl = URL.createObjectURL(file);
    const img = document.createElement('img');
    img.src = thumbUrl;
    img.onload = () => URL.revokeObjectURL(thumbUrl);
    const label = document.createElement('span');
    label.textContent = `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`;
    chip.appendChild(img);
    chip.appendChild(label);
    selectedFilesEl.appendChild(chip);
  });
}

function handleBlogFileSelected(file) {
  if (!file) return;
  if (!file.type.startsWith('image/') && !/\.(jpg|jpeg|png|gif|webp|bmp|avif)$/i.test(file.name)) {
    showToast('Please select a JPG, PNG, GIF, or WebP image for the Blog.');
    return;
  }
  if (state.blogPreviewUrl) {
    URL.revokeObjectURL(state.blogPreviewUrl);
    state.blogPreviewUrl = null;
  }
  state.blogFile = file;
  state.blogPreviewUrl = URL.createObjectURL(file);
  blogFileLabel.textContent = `Selected: ${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`;
  renderPreview();
}

function clearComposer() {
  state.selectedFiles = [];
  if (state.selectedPreviewUrl) {
    URL.revokeObjectURL(state.selectedPreviewUrl);
    state.selectedPreviewUrl = null;
  }
  state.blogFile = null;
  if (state.blogPreviewUrl) {
    URL.revokeObjectURL(state.blogPreviewUrl);
    state.blogPreviewUrl = null;
  }
  fileInput.value = '';
  blogFileInput.value = '';
  blogFileLabel.textContent = 'Upload Blog Image / GIF (Optional)';
  blogUrlInput.value = '';
  blogPurposeInput.value = '';
  blogBodyInput.value = '';
  selectedFilesEl.innerHTML = '';
  mediaUrlInput.value = '';
  slideTextInput.value = '';
  slideDuration.value = '';
  renderPreview();
}

function getSelectedTargetTvIds() {
  return Array.from(targetTvChecks.querySelectorAll('input[type="checkbox"]:checked')).map((el) => el.value);
}

function renderTargetTvCheckboxes() {
  const selectedSet = state.targetExplicitlySet
    ? new Set(state.selectedTargetTvIds)
    : new Set([state.currentTvId]);

  targetTvChecks.innerHTML = '';
  state.tvsSummary.forEach((item) => {
    const lbl = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = item.id;
    cb.checked = selectedSet.has(item.id);
    cb.addEventListener('change', () => {
      state.targetExplicitlySet = true;
      state.selectedTargetTvIds = Array.from(targetTvChecks.querySelectorAll('input:checked')).map((x) => x.value);
    });
    lbl.appendChild(cb);
    lbl.appendChild(document.createTextNode(item.name));
    targetTvChecks.appendChild(lbl);
  });
}

function renderBulkTargetSelect() {
  const prevVal = bulkTargetTvSelect.value;
  bulkTargetTvSelect.innerHTML = '';
  state.tvsSummary.forEach((item) => {
    const opt = document.createElement('option');
    opt.value = item.id;
    opt.textContent = `${item.name} (${item.activeSlides})`;
    bulkTargetTvSelect.appendChild(opt);
  });
  if (prevVal && state.tvsSummary.some((t) => t.id === prevVal)) {
    bulkTargetTvSelect.value = prevVal;
  } else {
    bulkTargetTvSelect.value = state.currentTvId;
  }
}

let lastLibraryDomSig = '';

function updateLibraryCardsInPlace() {
  const items = state.library || [];
  const itemMap = new Map(items.map((it) => [it.id, it]));
  libraryGrid.querySelectorAll('.lib-card[data-lib-id]').forEach((card) => {
    const id = card.dataset.libId;
    const item = itemMap.get(id);
    if (!item) return;
    const isSelected = state.selectedLibraryIds.has(id);
    card.classList.toggle('selected', isSelected);
    const cb = card.querySelector('.lib-select-cb');
    if (cb) cb.checked = isSelected;

    const assignedSet = new Set(item.assignedTvs || []);
    card.querySelectorAll('.lib-tv-btn[data-tv-id]').forEach((btn) => {
      const tid = btn.dataset.tvId;
      btn.classList.toggle('on', assignedSet.has(tid));
    });
    const info = card.querySelector('.lib-tv-count');
    if (info) info.textContent = `On ${assignedSet.size} TV(s)`;
  });
}

function renderLibrary() {
  const items = state.library || [];
  libraryCountLabel.textContent = `${items.length} media item(s) in library — click TV numbers (1–10) or select multiple photos to assign in bulk`;
  libSelectedCount.textContent = `${state.selectedLibraryIds.size} selected`;

  if (items.length === 0) {
    lastLibraryDomSig = 'empty';
    libraryGrid.innerHTML = '<p style="color:var(--muted); font-size:0.9rem;">No uploaded photos/GIFs yet. Upload 10+ photos below and assign any subset to any TV!</p>';
    return;
  }

  const domSig = items.map((i) => `${i.id}:${i.url || ''}:${i.text || ''}`).join('|') + '::' + state.tvsSummary.map((t) => t.id).join(',');
  if (domSig === lastLibraryDomSig && libraryGrid.querySelector('.lib-card')) {
    updateLibraryCardsInPlace();
    return;
  }
  lastLibraryDomSig = domSig;

  libraryGrid.innerHTML = '';
  items.forEach((item) => {
    const isSelected = state.selectedLibraryIds.has(item.id);
    const assignedSet = new Set(item.assignedTvs || []);

    const card = document.createElement('div');
    card.className = `lib-card ${isSelected ? 'selected' : ''}`;
    card.dataset.libId = item.id;

    const thumb = document.createElement('div');
    thumb.className = 'lib-thumb';
    if (item.type === 'text' || !item.url) {
      thumb.style.background = item.textStyle?.bgGradient || GRADIENTS[0];
      thumb.textContent = (item.text || 'Text Slide').slice(0, 60);
    } else {
      const img = document.createElement('img');
      img.src = item.url;
      img.alt = item.originalName || 'Media';
      img.loading = 'lazy';
      thumb.appendChild(img);
    }

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'lib-select-cb';
    cb.checked = isSelected;
    cb.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', () => {
      if (cb.checked) state.selectedLibraryIds.add(item.id);
      else state.selectedLibraryIds.delete(item.id);
      renderLibrary();
    });

    const badge = document.createElement('span');
    badge.className = `badge lib-type-badge ${item.type === 'gif' ? 'gif' : item.type === 'text' ? 'text' : item.type === 'blog' ? 'blog' : ''}`;
    badge.textContent = item.type || 'image';

    thumb.appendChild(cb);
    thumb.appendChild(badge);
    thumb.addEventListener('click', () => {
      if (state.selectedLibraryIds.has(item.id)) state.selectedLibraryIds.delete(item.id);
      else state.selectedLibraryIds.add(item.id);
      renderLibrary();
    });

    const title = document.createElement('div');
    title.style.cssText = 'font-size:0.82rem; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;';
    title.textContent = item.text || item.originalName || 'Media';

    const pills = document.createElement('div');
    pills.className = 'lib-tv-pills';
    state.tvsSummary.forEach((tvItem) => {
      const isOn = assignedSet.has(tvItem.id);
      const pBtn = document.createElement('button');
      pBtn.type = 'button';
      pBtn.className = `lib-tv-btn ${isOn ? 'on' : ''}`;
      pBtn.dataset.tvId = tvItem.id;
      pBtn.textContent = getTvShortLabel(tvItem.id);
      pBtn.title = `${isOn ? 'Remove from' : 'Show on'} ${tvItem.name}`;
      pBtn.addEventListener('click', () => {
        const currentlyOn = pBtn.classList.contains('on');
        toggleLibraryItemOnTv(item.id, tvItem.id, !currentlyOn);
      });
      pills.appendChild(pBtn);
    });

    const footer = document.createElement('div');
    footer.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:6px; margin-top:2px;';
    const info = document.createElement('span');
    info.className = 'lib-tv-count';
    info.style.cssText = 'font-size:0.74rem; color:var(--muted);';
    info.textContent = `On ${assignedSet.size} TV(s)`;
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-sm btn-danger';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', () => deleteLibraryItem(item.id));
    footer.append(info, delBtn);

    card.append(thumb, title, pills, footer);
    libraryGrid.appendChild(card);
  });
}

async function toggleLibraryItemOnTv(libraryId, tvId, assigned) {
  const { res, data } = await safeFetchJson('/api/library/toggle-tv', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ libraryId, tvId, assigned, activeTvId: state.currentTvId })
  });
  if (res.ok) {
    applyServerPayload(data);
    showToast(assigned ? `Added to ${tvId.toUpperCase()}` : `Removed from ${tvId.toUpperCase()}`);
  } else {
    showToast(data.error || 'Could not update TV assignment.');
  }
}

async function bulkAssignLibrary(mode) {
  const libraryIds = Array.from(state.selectedLibraryIds);
  if (libraryIds.length === 0) {
    showToast('Select photos/GIFs from the Media Library first.');
    return;
  }
  const targetTvId = bulkTargetTvSelect.value || state.currentTvId;
  if (mode === 'replace' && !confirm(`Replace all slides on ${targetTvId.toUpperCase()} with these ${libraryIds.length} selected item(s)?`)) {
    return;
  }

  const { res, data } = await safeFetchJson('/api/library/assign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      libraryIds,
      tvIds: [targetTvId],
      mode,
      showNow: mode === 'replace',
      activeTvId: state.currentTvId
    })
  });
  if (res.ok) {
    applyServerPayload(data);
    const verb = mode === 'replace' ? 'Replaced playlist on' : mode === 'remove' ? 'Removed from' : 'Added to';
    showToast(`${verb} ${targetTvId.toUpperCase()} (${libraryIds.length} item(s))!`);
  } else {
    showToast(data.error || 'Bulk action failed.');
  }
}

async function deleteLibraryItem(libraryId) {
  if (!confirm('Delete this media permanently from Library and all TVs?')) return;
  const { res, data } = await safeFetchJson(`/api/library/${encodeURIComponent(libraryId)}?tvId=${encodeURIComponent(state.currentTvId)}`, {
    method: 'DELETE'
  });
  if (res.ok) {
    state.selectedLibraryIds.delete(libraryId);
    applyServerPayload(data);
    showToast('Media deleted permanently.');
  } else {
    showToast(data.error || 'Delete failed.');
  }
}

async function bulkDeleteLibrary() {
  const ids = Array.from(state.selectedLibraryIds);
  if (ids.length === 0) {
    showToast('Select items to delete first.');
    return;
  }
  if (!confirm(`Delete ${ids.length} selected item(s) permanently from Library and all TVs?`)) return;
  for (const id of ids) {
    const { res, data } = await safeFetchJson(`/api/library/${encodeURIComponent(id)}?tvId=${encodeURIComponent(state.currentTvId)}`, {
      method: 'DELETE'
    });
    if (res.ok) {
      state.selectedLibraryIds.delete(id);
      applyServerPayload(data);
    }
  }
  showToast(`Deleted ${ids.length} item(s).`);
}

function renderTvFleet() {
  tvFleetGrid.innerHTML = '';
  state.tvsSummary.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tv-pill ${item.id === state.currentTvId ? 'active' : ''}`;
    btn.innerHTML = `
      <span>📺 ${escapeHtml(item.name)}</span>
      <span class="tv-pill-count">${item.activeSlides}</span>
      ${item.privacyLocked ? '<span title="Privacy Locked">🔒</span>' : ''}
    `;
    btn.addEventListener('click', () => switchTv(item.id));
    tvFleetGrid.appendChild(btn);
  });

  const tvPath = getTvShortPath(state.currentTvId);
  const fullUrl = `${getBaseOrigin()}${tvPath}`;
  activeTvTitle.textContent = `Selected: ${state.tv.name}`;
  activeTvUrlPreview.textContent = fullUrl;
  openCurrentTvLink.href = tvPath;
  openCurrentTvLink.textContent = `▶ Open ${state.tv.name}`;
  launchTvPlaylistLink.href = tvPath;
  playlistHeading.textContent = `${state.tv.name} Playlist & Remote`;
  settingsHeading.textContent = `${state.tv.name} Slideshow Settings`;

  renderTargetTvCheckboxes();
  renderBulkTargetSelect();
  renderNetworkLinks();
}

function renderNetworkLinks() {
  const tvPath = getTvShortPath(state.currentTvId);
  const urls = Array.isArray(state.networkUrls) && state.networkUrls.length > 0
    ? state.networkUrls
    : [window.location.origin];
  const storageHint = state.storageMode === 'ephemeral-tmp'
    ? '<div style="margin-top:6px;color:#fcd34d;">⚠️ Temporary cloud storage active — connect Neon Postgres (DATABASE_URL) in Vercel Storage so photos never reset between cold starts.</div>'
    : '';

  networkLinks.innerHTML = urls
    .map((u) => `<div>${escapeHtml(state.tv.name)}: <code>${escapeHtml(u)}${escapeHtml(tvPath)}</code></div>`)
    .join('') + storageHint;
}

async function switchTv(tvId) {
  state.currentTvId = tvId;
  state.targetExplicitlySet = false;
  state.selectedTargetTvIds = [tvId];
  const url = new URL(window.location.href);
  url.searchParams.set('tv', tvId);
  window.history.replaceState({}, '', url);
  await loadInitialState();
}

async function submitSlide() {
  submitSlideBtn.disabled = true;
  const origLabel = submitSlideBtn.textContent;
  submitSlideBtn.textContent = 'Uploading...';

  try {
    const text = slideTextInput.value.trim();
    const textStyle = getComposerTextStyle();
    const duration = slideDuration.value ? Number(slideDuration.value) : null;
    const showNow = showNowCheckbox.checked;
    const targetTvIds = getSelectedTargetTvIds();

    if (state.activeTab === 'upload') {
      if (state.selectedFiles.length === 0) {
        showToast('Select at least one JPG or GIF file to upload.');
        return;
      }

      let uploadedCount = 0;
      let latestPayload = null;

      for (let i = 0; i < state.selectedFiles.length; i++) {
        const file = state.selectedFiles[i];
        submitSlideBtn.textContent = state.selectedFiles.length > 1
          ? `Uploading ${i + 1}/${state.selectedFiles.length}...`
          : 'Uploading...';
        const formData = new FormData();
        formData.append('files', file);
        formData.append('tvId', state.currentTvId);
        formData.append('tvIds', JSON.stringify(targetTvIds));
        formData.append('text', text);
        formData.append('textStyle', JSON.stringify(textStyle));
        if (duration) formData.append('duration', String(duration));
        formData.append('showNow', String(showNow && i === 0));

        const { res, data } = await safeFetchJson('/api/slides/upload', { method: 'POST', body: formData });
        if (!res.ok) throw new Error(data.error || `Upload failed for ${file.name}`);
        uploadedCount += (data.libraryItems || []).length;
        latestPayload = data;
      }

      if (latestPayload) applyServerPayload(latestPayload);
      clearComposer();
      showToast(
        targetTvIds.length > 0
          ? `Uploaded ${uploadedCount} item(s) to Library & ${targetTvIds.length} TV(s)!`
          : `Uploaded ${uploadedCount} item(s) to Media Library! Select & assign to any TV above.`
      );
    } else if (state.activeTab === 'url') {
      const url = mediaUrlInput.value.trim();
      if (!url) {
        showToast('Enter a valid GIF or JPG URL.');
        return;
      }
      const type = mediaTypeSelect.value === 'auto' ? undefined : mediaTypeSelect.value;
      const { res, data } = await safeFetchJson('/api/slides/url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tvId: state.currentTvId, tvIds: targetTvIds, url, type, text, textStyle, duration, showNow })
      });
      if (!res.ok) throw new Error(data.error || 'Failed to add URL');
      applyServerPayload(data);
      clearComposer();
      showToast(`Media URL added to Library${targetTvIds.length ? ` & ${targetTvIds.length} TV(s)` : ''}!`);
    } else if (state.activeTab === 'blog') {
      const purpose = blogPurposeInput.value.trim();
      const blogBody = blogBodyInput.value.trim();
      const blogUrl = blogUrlInput.value.trim();
      const blogStyle = {
        layout: blogLayoutSelect.value || 'split',
        readMode: blogReadModeSelect.value || 'char',
        scrollSpeed: blogSpeedSelect.value || 'slow'
      };
      if (!purpose && !blogBody) {
        showToast('Enter a Blog Purpose / Heading or Full Blog Text.');
        return;
      }

      if (state.blogFile) {
        const formData = new FormData();
        formData.append('files', state.blogFile);
        formData.append('type', 'blog');
        formData.append('tvId', state.currentTvId);
        formData.append('tvIds', JSON.stringify(targetTvIds));
        formData.append('text', purpose);
        formData.append('blogBody', blogBody);
        formData.append('blogStyle', JSON.stringify(blogStyle));
        formData.append('textStyle', JSON.stringify(textStyle));
        if (duration) formData.append('duration', String(duration));
        formData.append('showNow', String(showNow));

        const { res, data } = await safeFetchJson('/api/slides/upload', { method: 'POST', body: formData });
        if (!res.ok) throw new Error(data.error || 'Failed to upload Blog');
        applyServerPayload(data);
      } else {
        const { res, data } = await safeFetchJson('/api/slides/url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tvId: state.currentTvId,
            tvIds: targetTvIds,
            type: 'blog',
            url: blogUrl || null,
            text: purpose,
            blogBody,
            blogStyle,
            textStyle,
            duration,
            showNow
          })
        });
        if (!res.ok) throw new Error(data.error || 'Failed to create Blog');
        applyServerPayload(data);
      }
      clearComposer();
      showToast(`Blog added to Library${targetTvIds.length ? ` & ${targetTvIds.length} TV(s)` : ''}!`);
    } else {
      if (!text) {
        showToast('Write some text for the text slide.');
        return;
      }
      const { res, data } = await safeFetchJson('/api/slides/url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tvId: state.currentTvId, tvIds: targetTvIds, type: 'text', text, textStyle, duration, showNow })
      });
      if (!res.ok) throw new Error(data.error || 'Failed to create text slide');
      applyServerPayload(data);
      clearComposer();
      showToast(`Text slide added to Library${targetTvIds.length ? ` & ${targetTvIds.length} TV(s)` : ''}!`);
    }
  } catch (err) {
    showToast(err.message || 'Something went wrong.');
  } finally {
    submitSlideBtn.disabled = false;
    submitSlideBtn.textContent = origLabel;
  }
}

function renderPlaylist() {
  const slides = state.tv.slides || [];
  const activeCount = slides.filter((s) => s.active !== false).length;
  slideCountLabel.textContent = `${activeCount} active of ${slides.length} total slides on ${state.tv.name}`;

  if (slides.length === 0) {
    playlistContainer.innerHTML = `<p style="color: var(--muted); font-size: 0.9rem;">No slides on ${escapeHtml(state.tv.name)} yet. Assign photos from the Media Library above or upload below.</p>`;
    return;
  }

  playlistContainer.innerHTML = '';
  slides.forEach((slide, index) => {
    const item = document.createElement('div');
    item.className = `slide-item ${slide.active === false ? 'inactive' : ''}`;

    const thumb = document.createElement('div');
    thumb.className = 'slide-thumb';
    if (slide.type === 'text' || !slide.url) {
      thumb.style.background = slide.textStyle?.bgGradient || GRADIENTS[0];
      thumb.textContent = (slide.text || 'Text Slide').slice(0, 36);
    } else {
      const img = document.createElement('img');
      img.src = slide.url;
      img.alt = slide.originalName || 'Slide';
      thumb.appendChild(img);
    }

    const meta = document.createElement('div');
    meta.className = 'slide-meta';
    const badgeClass = slide.type === 'gif' ? 'gif' : slide.type === 'text' ? 'text' : slide.type === 'blog' ? 'blog' : '';
    const title = slide.text || slide.originalName || 'Photo Slide';
    const durText = slide.duration ? `${slide.duration}s` : `${state.tv.settings.duration}s`;
    meta.innerHTML = `
      <div style="display:flex; align-items:center; gap:6px; margin-bottom:3px;">
        <span class="badge ${badgeClass}">${escapeHtml(slide.type || 'image')}</span>
        <span style="font-size:0.74rem; color:var(--muted);">#${index + 1} · ${durText}</span>
      </div>
      <h4>${escapeHtml(title)}</h4>
      <p>${escapeHtml(slide.originalName || slide.url || 'Text Announcement')}</p>
    `;

    const actions = document.createElement('div');
    actions.className = 'slide-actions';

    const showBtn = document.createElement('button');
    showBtn.className = 'btn btn-sm btn-accent';
    showBtn.textContent = 'Show';
    showBtn.title = `Jump ${state.tv.name} to this slide`;
    showBtn.onclick = () => sendTvControl('jump', slide.id);

    const upBtn = document.createElement('button');
    upBtn.className = 'btn btn-sm';
    upBtn.textContent = '↑';
    upBtn.disabled = index === 0;
    upBtn.onclick = () => moveSlide(index, -1);

    const downBtn = document.createElement('button');
    downBtn.className = 'btn btn-sm';
    downBtn.textContent = '↓';
    downBtn.disabled = index === slides.length - 1;
    downBtn.onclick = () => moveSlide(index, 1);

    const editBtn = document.createElement('button');
    editBtn.className = 'btn btn-sm';
    editBtn.textContent = 'Edit';
    editBtn.onclick = () => openEditModal(slide);

    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'btn btn-sm';
    toggleBtn.textContent = slide.active === false ? 'Enable' : 'Hide';
    toggleBtn.onclick = () => toggleSlideActive(slide);

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-sm btn-danger';
    delBtn.textContent = '✕';
    delBtn.title = `Remove from ${state.tv.name}`;
    delBtn.onclick = () => deleteSlide(slide.id);

    actions.append(showBtn, upBtn, downBtn, editBtn, toggleBtn, delBtn);
    item.append(thumb, meta, actions);
    playlistContainer.appendChild(item);
  });
}

async function moveSlide(index, delta) {
  const slides = [...state.tv.slides];
  const target = index + delta;
  if (target < 0 || target >= slides.length) return;
  const [moved] = slides.splice(index, 1);
  slides.splice(target, 0, moved);

  const orderedIds = slides.map((s) => s.id);
  const { res, data } = await safeFetchJson('/api/slides/reorder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tvId: state.currentTvId, orderedIds })
  });
  if (res.ok) applyServerPayload(data);
}

async function toggleSlideActive(slide) {
  const { res, data } = await safeFetchJson(`/api/slides/${slide.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tvId: state.currentTvId, active: slide.active === false })
  });
  if (res.ok) applyServerPayload(data);
}

async function deleteSlide(id) {
  if (!confirm(`Remove this slide from ${state.tv.name}? (It stays in Media Library if used there)`)) return;
  const { res, data } = await safeFetchJson(`/api/slides/${id}?tvId=${encodeURIComponent(state.currentTvId)}`, {
    method: 'DELETE'
  });
  if (res.ok) {
    applyServerPayload(data);
    showToast('Slide removed from TV.');
  } else {
    showToast(data.error || 'Failed to remove slide.');
  }
}

function openEditModal(slide) {
  editSlideId.value = slide.id;
  editSlideId.dataset.slideType = slide.type || 'image';
  const isBlog = slide.type === 'blog';
  editTextLabel.textContent = isBlog ? 'Purpose / Sticky Heading' : 'Text';
  editBlogFields.hidden = !isBlog;
  if (isBlog) {
    editBlogBody.value = slide.blogBody || '';
    editBlogLayout.value = slide.blogStyle?.layout || 'split';
    editBlogReadMode.value = slide.blogStyle?.readMode || 'char';
    editBlogSpeed.value = slide.blogStyle?.scrollSpeed || 'slow';
  }
  editText.value = slide.text || '';
  editPosition.value = slide.textStyle?.position || 'bottom';
  editSize.value = slide.textStyle?.size || 'medium';
  editBackdrop.value = slide.textStyle?.backdrop || 'glass';
  editColor.value = slide.textStyle?.color || '#ffffff';
  editDuration.value = slide.duration || '';
  editModal.classList.add('open');
}

function closeModal() {
  editModal.classList.remove('open');
}

async function saveSlideEdit() {
  const id = editSlideId.value;
  const isBlog = editSlideId.dataset.slideType === 'blog';
  const payload = {
    tvId: state.currentTvId,
    text: editText.value,
    duration: editDuration.value ? Number(editDuration.value) : null,
    textStyle: {
      position: editPosition.value,
      size: editSize.value,
      backdrop: editBackdrop.value,
      color: editColor.value
    }
  };
  if (isBlog) {
    payload.blogBody = editBlogBody.value;
    payload.blogStyle = {
      layout: editBlogLayout.value,
      readMode: editBlogReadMode.value,
      scrollSpeed: editBlogSpeed.value
    };
  }

  const { res, data } = await safeFetchJson(`/api/slides/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (res.ok) {
    applyServerPayload(data);
    closeModal();
    showToast('Slide updated!');
  } else {
    showToast(data.error || 'Failed to update slide.');
  }
}

async function sendTvControl(action, slideId = null) {
  await safeFetchJson('/api/tv/control', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tvId: state.currentTvId, action, slideId })
  });
}

async function saveSettings() {
  const payload = {
    tvId: state.currentTvId,
    duration: Number(settingDuration.value) || 6,
    transition: settingTransition.value,
    fit: settingFit.value,
    loop: settingLoop.checked,
    showClock: settingClock.checked,
    showProgress: settingProgress.checked
  };
  const { res, data } = await safeFetchJson('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (res.ok) {
    applyServerPayload(data);
    showToast(`${state.tv.name} slideshow settings saved!`);
  }
}

function syncSettingsInputs(settings) {
  settingDuration.value = settings.duration ?? 6;
  settingTransition.value = settings.transition || 'fade';
  settingFit.value = settings.fit || 'contain';
  settingLoop.checked = settings.loop !== false;
  settingClock.checked = settings.showClock !== false;
  settingProgress.checked = settings.showProgress !== false;
}

function applyServerPayload(payload) {
  if (!payload) return;
  if (payload.version) state.version = payload.version;
  if (payload.storageMode) state.storageMode = payload.storageMode;
  if (Array.isArray(payload.networkUrls)) state.networkUrls = payload.networkUrls;
  if (Array.isArray(payload.tvsSummary)) state.tvsSummary = payload.tvsSummary;
  if (Array.isArray(payload.library)) state.library = payload.library;
  if (payload.tv) state.tv = payload.tv;

  if (storageAlertSection) {
    storageAlertSection.hidden =
      state.storageMode !== 'ephemeral-tmp' &&
      state.storageMode !== 'blob-suspended' &&
      state.storageMode !== 'postgres-quota-exceeded';
    if (state.storageMode === 'postgres-quota-exceeded') {
      storageAlertSection.firstElementChild.innerHTML =
        '<strong>⚠️ Connected Neon Postgres Quota Exceeded (Temporary Mode Active):</strong> ' +
        'Aapke Neon database (<code>neon-cinereous-tree</code>) ki free monthly compute limit (100 CU-hours) cross ho gayi hai. ' +
        'Purani photos safe hain par temporarily hidden hain. ' +
        'Permanent fix: Vercel Dashboard → <strong>tv-photo-slideshow</strong> → <strong>Storage</strong> me Neon plan upgrade karein ya naya Postgres/Storage connect karein (ya 1st date ko free quota auto-reset hone par wapas chalega). ' +
        'Ab TV polling bhi 30s + cache par optimize kar di gayi hai taaki dobara limit cross na ho.';
    } else if (state.storageMode === 'blob-suspended') {
      storageAlertSection.firstElementChild.innerHTML =
        '<strong>⚠️ Connected Vercel Blob Store is Suspended (Quota Exceeded):</strong> ' +
        'Aapka Blob store (<code>privatechat-store</code>) suspended hai — isliye photos save nahi ho pa rahi! ' +
        'Storage tab me <strong>Neon</strong> (Marketplace Postgres) connect karein (512 MB free, <code>DATABASE_URL</code> auto-set hoga).';
    }
  }

  syncSettingsInputs(state.tv.settings || {});
  renderTvFleet();
  renderLibrary();
  renderPlaylist();
  renderPreview();
  updateSecurityUI();
}

function updateSecurityUI() {
  adminEmailSubtitle.textContent = `Authorized Gmail: ${securityState.adminEmail}`;
  loginEmailInput.value = securityState.adminEmail;
  forgotEmailInput.value = securityState.adminEmail;
  protectTvCheckbox.checked = securityState.protectTv === true;
  requireOtpCheckbox.checked = securityState.requireEmailOtp === true;
  smtpStatusText.textContent = securityState.gmailSmtpConfigured
    ? 'Gmail SMTP Active'
    : 'Needs GMAIL_APP_PASSWORD env';

  tvPrivacyBtn.textContent = state.tv.privacyLocked ? '🔒 This TV Lock: ON' : '🔒 This TV Lock: OFF';
  tvPrivacyBtn.classList.toggle('btn-danger', Boolean(state.tv.privacyLocked));

  privacyLockBtn.textContent = securityState.privacyLocked ? '🔒 Lock All TVs: ON' : '🔒 Lock All TVs: OFF';
  privacyLockBtn.classList.toggle('btn-danger', Boolean(securityState.privacyLocked));

  const locked = !securityState.authenticated;
  studioLockOverlay.classList.toggle('open', locked);
  if (locked && authForgotPanel.hidden && authOtpPanel.hidden) {
    showAuthStep(securityState.needsInitialSetup ? 'setup' : 'login');
    maybeInitGoogleSignIn();
  }
}

async function loadInitialState() {
  const { res, data } = await safeFetchJson(`/api/state?tvId=${encodeURIComponent(state.currentTvId)}`);
  if (res.status === 401) {
    securityState.authenticated = false;
    updateSecurityUI();
    return;
  }
  if (data.globalPrivacyLocked !== undefined) {
    securityState.privacyLocked = data.globalPrivacyLocked;
  }
  applyServerPayload(data);
}

function connectSSE() {
  if (securityState.syncMode === 'poll') {
    connectionText.textContent = 'Live Cloud Sync Active';
    return;
  }
  if (studioEventSource) studioEventSource.close();
  const es = new EventSource(`/api/events?tvId=${encodeURIComponent(state.currentTvId)}`);
  studioEventSource = es;
  es.addEventListener('connected', () => {
    connectionText.textContent = 'Live Sync Connected';
  });
  es.addEventListener('state', () => {
    loadInitialState();
  });
  es.addEventListener('security', (e) => {
    try {
      const sec = JSON.parse(e.data);
      securityState.protectTv = sec.protectTv;
      securityState.privacyLocked = sec.privacyLocked;
      updateSecurityUI();
    } catch {}
  });
  es.onerror = () => {
    connectionText.textContent = 'Reconnecting...';
  };
}

function startStudioSyncLoop() {
  if (studioPollTimer) clearInterval(studioPollTimer);
  const runSync = async () => {
    if (!securityState.authenticated || document.hidden) return;
    try {
      const { res, data } = await safeFetchJson(
        `/api/sync?tvId=${encodeURIComponent(state.currentTvId)}&version=${state.version}&secAt=${encodeURIComponent(lastSecAt)}`
      );
      if (!res.ok || !data.changed) return;
      if (data.secAt) lastSecAt = data.secAt;
      securityState.protectTv = data.protectTv;
      securityState.privacyLocked = data.globalPrivacyLocked;
      applyServerPayload(data);
    } catch {}
  };
  studioPollTimer = setInterval(runSync, 20000);
}

async function onAuthSuccess() {
  securityState.authenticated = true;
  securityState.needsInitialSetup = false;
  updateSecurityUI();
  await loadInitialState();
  connectSSE();
  startStudioSyncLoop();
}

function showConnectionRetryError(msg) {
  authTitle.textContent = '⚠️ Connection Error';
  authSubtitle.textContent = msg || 'Server se connection nahi ho pa raha.';
  authLoginPanel.hidden = true;
  authOtpPanel.hidden = true;
  authForgotPanel.hidden = true;
  unlockError.innerHTML = '';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-primary';
  btn.style.marginTop = '12px';
  btn.textContent = '🔄 Retry Connection';
  btn.addEventListener('click', () => {
    authTitle.textContent = 'Checking Session...';
    authSubtitle.textContent = 'Verifying your Admin access...';
    unlockError.textContent = '';
    initStudio();
  });
  unlockError.appendChild(btn);
}

async function initStudio() {
  try {
    const { res, data } = await safeFetchJson('/api/auth/status');
    if (!res.ok) {
      const errMsg = data?.error || `Server returned error (${res.status}).`;
      showConnectionRetryError(errMsg);
      showToast(errMsg);
      return;
    }
    unlockError.textContent = '';
    securityState = data;
    updateSecurityUI();
    if (securityState.authenticated) {
      await onAuthSuccess();
    }
  } catch {
    showConnectionRetryError('Network error connecting to server.');
    showToast('Network error connecting to server.');
  }
}

async function handleLoginOrSetup() {
  unlockError.textContent = '';
  const email = loginEmailInput.value.trim();
  const password = loginPasswordInput.value.trim();

  if (securityState.needsInitialSetup) {
    const { res, data } = await safeFetchJson('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, protectTv: protectTvCheckbox.checked })
    });
    if (!res.ok) {
      unlockError.textContent = data.error || 'Setup failed';
      return;
    }
    loginPasswordInput.value = '';
    if (data.recoveryKey) {
      recoveryKeyBanner.hidden = false;
      recoveryKeyBanner.textContent = `SAVE THIS RECOVERY KEY (used if you forget password): ${data.recoveryKey}`;
      showToast('Admin password created! Save your Recovery Key shown in Security panel.');
    }
    await onAuthSuccess();
    return;
  }

  const { res, data } = await safeFetchJson('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  if (!res.ok) {
    unlockError.textContent = data.error || 'Invalid Gmail or Password';
    return;
  }
  loginPasswordInput.value = '';
  if (data.otpRequired) {
    showAuthStep('otp');
    return;
  }
  await onAuthSuccess();
}

async function verifyLoginOtp() {
  unlockError.textContent = '';
  const otp = loginOtpInput.value.trim();
  const { res, data } = await safeFetchJson('/api/auth/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ otp })
  });
  if (!res.ok) {
    unlockError.textContent = data.error || 'Invalid OTP';
    return;
  }
  loginOtpInput.value = '';
  await onAuthSuccess();
}

async function sendForgotOtp() {
  unlockError.textContent = '';
  const email = forgotEmailInput.value.trim();
  const { res, data } = await safeFetchJson('/api/auth/forgot', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email })
  });
  if (!res.ok) {
    unlockError.textContent = data.error || 'Could not send OTP';
    return;
  }
  unlockError.style.color = data.smtpConfigured ? '#6ee7b7' : '#fcd34d';
  unlockError.textContent = data.message;
}

async function resetPassword() {
  unlockError.style.color = '#fca5a5';
  unlockError.textContent = '';
  const email = forgotEmailInput.value.trim();
  const code = resetCodeInput.value.trim();
  const newPassword = resetNewPasswordInput.value.trim();

  const { res, data } = await safeFetchJson('/api/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code, newPassword })
  });
  if (!res.ok) {
    unlockError.textContent = data.error || 'Password reset failed';
    return;
  }
  resetCodeInput.value = '';
  resetNewPasswordInput.value = '';
  showToast('Password reset successful!');
  await onAuthSuccess();
}

async function savePassword() {
  const password = newPasswordInput.value.trim();
  if (password.length < 6) {
    showToast('Password must be at least 6 characters.');
    return;
  }
  const { res, data } = await safeFetchJson('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: securityState.adminEmail, password, protectTv: protectTvCheckbox.checked })
  });
  if (!res.ok) {
    showToast(data.error || 'Failed to update password.');
    return;
  }
  newPasswordInput.value = '';
  showToast('Admin password updated!');
}

async function rotateRecoveryKey() {
  const { res, data } = await safeFetchJson('/api/auth/rotate-recovery', { method: 'POST' });
  if (res.ok && data.recoveryKey) {
    recoveryKeyBanner.hidden = false;
    recoveryKeyBanner.textContent = `NEW RECOVERY KEY (save safely): ${data.recoveryKey}`;
    showToast('New Recovery Key generated & older sessions revoked!');
  }
}

async function logoutAllDevices() {
  if (!confirm('Log out ALL browsers and devices from Admin & locked TVs?')) return;
  await safeFetchJson('/api/auth/logout-all', { method: 'POST' });
  securityState.authenticated = false;
  if (studioEventSource) studioEventSource.close();
  if (studioPollTimer) clearInterval(studioPollTimer);
  updateSecurityUI();
  showToast('Logged out all devices!');
}

async function toggleGlobalPrivacyLock() {
  const nextVal = !securityState.privacyLocked;
  const { res, data } = await safeFetchJson('/api/security', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ privacyLocked: nextVal })
  });
  if (res.ok) {
    securityState.privacyLocked = data.privacyLocked;
    updateSecurityUI();
    showToast(nextVal ? 'All TVs locked for privacy!' : 'All TVs resumed.');
  }
}

async function toggleCurrentTvPrivacy() {
  const nextVal = !state.tv.privacyLocked;
  const { res, data } = await safeFetchJson(`/api/tvs/${encodeURIComponent(state.currentTvId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ privacyLocked: nextVal })
  });
  if (res.ok) {
    applyServerPayload(data);
    showToast(nextVal ? `${state.tv.name} hidden (Privacy Lock ON)` : `${state.tv.name} resumed.`);
  }
}

async function updateProtectTv() {
  const { res, data } = await safeFetchJson('/api/security', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ protectTv: protectTvCheckbox.checked })
  });
  if (res.ok) {
    securityState.protectTv = data.protectTv;
    updateSecurityUI();
    showToast(data.protectTv ? 'All TV Displays now require login.' : 'TV Displays play directly while Admin remains locked.');
  }
}

async function updateRequireOtp() {
  const { res, data } = await safeFetchJson('/api/security', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requireEmailOtp: requireOtpCheckbox.checked })
  });
  if (!res.ok) {
    requireOtpCheckbox.checked = false;
    showToast(data.error || 'Could not enable Gmail OTP.');
    return;
  }
  securityState.requireEmailOtp = data.requireEmailOtp;
  showToast(data.requireEmailOtp ? 'Gmail 6-digit OTP enabled for logins!' : 'Gmail 2FA OTP disabled.');
}

async function logoutStudio() {
  await fetch('/api/auth/logout', { method: 'POST' });
  if (studioEventSource) studioEventSource.close();
  securityState.authenticated = false;
  updateSecurityUI();
}

async function handleRestoreFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const { res, data } = await safeFetchJson(`/api/restore?tvId=${encodeURIComponent(state.currentTvId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed)
    });
    if (!res.ok) throw new Error(data.error || 'Restore failed');
    await loadInitialState();
    showToast(`Backup restored! Added ${data.added} slide(s).`);
  } catch (err) {
    showToast(err.message || 'Invalid backup JSON file.');
  } finally {
    restoreFileInput.value = '';
  }
}

async function renameCurrentTv() {
  const nextName = prompt(`Enter new name for ${state.tv.name}:`, state.tv.name);
  if (!nextName || !nextName.trim()) return;
  const { res, data } = await safeFetchJson(`/api/tvs/${encodeURIComponent(state.currentTvId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: nextName.trim() })
  });
  if (res.ok) {
    applyServerPayload(data);
    showToast(`Renamed to "${data.tv.name}".`);
  } else {
    showToast(data.error || 'Could not rename TV.');
  }
}

async function addNewTv() {
  const nextName = prompt('Enter name for new TV (e.g. TV 11 - Reception):', '');
  if (nextName === null) return;
  const { res, data } = await safeFetchJson('/api/tvs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: nextName.trim() })
  });
  if (res.ok) {
    state.currentTvId = data.tv.id;
    applyServerPayload(data);
    showToast(`Added ${data.tv.name}!`);
  } else {
    showToast(data.error || 'Could not add TV.');
  }
}

function copyText(str, msg) {
  navigator.clipboard?.writeText(str).then(() => showToast(msg)).catch(() => showToast(str));
}

function openAllTvLinksModal() {
  const origin = getBaseOrigin();
  tvLinksList.innerHTML = '';
  state.tvsSummary.forEach((item) => {
    const fullUrl = `${origin}${getTvShortPath(item.id)}`;
    const row = document.createElement('div');
    row.className = 'tv-link-row';
    row.innerHTML = `
      <div>
        <strong>${escapeHtml(item.name)}</strong> (${item.activeSlides} active)<br />
        <code>${escapeHtml(fullUrl)}</code>
      </div>
      <div style="display:flex; gap:6px;">
        <button class="btn btn-sm" type="button">Copy</button>
        <a class="btn btn-sm btn-accent" href="${escapeHtml(getTvShortPath(item.id))}" target="_blank" rel="noopener">Open ↗</a>
      </div>
    `;
    row.querySelector('button').addEventListener('click', () => copyText(fullUrl, `Copied ${item.name} link!`));
    tvLinksList.appendChild(row);
  });
  linksModal.classList.add('open');
}

// Event Wiring
tabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    state.activeTab = tab;
    tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
    tabPanels.forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
    sharedTextGroup.hidden = tab === 'blog';
    if (tab === 'text') {
      textPosition.value = 'center';
      textSize.value = 'large';
    }
    renderPreview();
  });
});

blogDropzone.addEventListener('click', () => blogFileInput.click());
blogFileInput.addEventListener('change', (e) => handleBlogFileSelected(e.target.files[0]));
blogDropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  blogDropzone.classList.add('dragover');
});
blogDropzone.addEventListener('dragleave', () => blogDropzone.classList.remove('dragover'));
blogDropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  blogDropzone.classList.remove('dragover');
  handleBlogFileSelected(e.dataTransfer.files[0]);
});

dropzone.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', (e) => handleFilesSelected(e.target.files));

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  handleFilesSelected(e.dataTransfer.files);
});

[mediaUrlInput, slideTextInput, textPosition, textSize, textBackdrop, textColor, blogUrlInput, blogPurposeInput, blogBodyInput, blogLayoutSelect, blogReadModeSelect, blogSpeedSelect].forEach((el) => {
  el.addEventListener('input', renderPreview);
  el.addEventListener('change', renderPreview);
});

submitSlideBtn.addEventListener('click', submitSlide);
clearComposerBtn.addEventListener('click', clearComposer);
saveSettingsBtn.addEventListener('click', saveSettings);
savePasswordBtn.addEventListener('click', savePassword);
rotateRecoveryBtn.addEventListener('click', rotateRecoveryKey);
if (logoutAllBtn) logoutAllBtn.addEventListener('click', logoutAllDevices);
tvPrivacyBtn.addEventListener('click', toggleCurrentTvPrivacy);
privacyLockBtn.addEventListener('click', toggleGlobalPrivacyLock);
protectTvCheckbox.addEventListener('change', updateProtectTv);
requireOtpCheckbox.addEventListener('change', updateRequireOtp);
logoutBtn.addEventListener('click', logoutStudio);

// Auth overlay wiring
loginSubmitBtn.addEventListener('click', handleLoginOrSetup);
loginPasswordInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') handleLoginOrSetup(); });
verifyOtpBtn.addEventListener('click', verifyLoginOtp);
openForgotBtn.addEventListener('click', () => showAuthStep('forgot'));
backToLoginBtn.addEventListener('click', () => showAuthStep('login'));
backToLoginFromOtpBtn.addEventListener('click', () => showAuthStep('login'));
sendForgotOtpBtn.addEventListener('click', sendForgotOtp);
resetPasswordBtn.addEventListener('click', resetPassword);

// Backup & Fleet wiring
restoreBackupBtn.addEventListener('click', () => restoreFileInput.click());
restoreFileInput.addEventListener('change', (e) => handleRestoreFile(e.target.files[0]));

copyTvUrlBtn.addEventListener('click', () => {
  const fullUrl = `${getBaseOrigin()}${getTvShortPath(state.currentTvId)}`;
  copyText(fullUrl, `Copied ${state.tv.name} link!`);
});
allTvLinksBtn.addEventListener('click', openAllTvLinksModal);
closeLinksModal.addEventListener('click', () => linksModal.classList.remove('open'));
linksModal.addEventListener('click', (e) => { if (e.target === linksModal) linksModal.classList.remove('open'); });
renameTvBtn.addEventListener('click', renameCurrentTv);
addTvBtn.addEventListener('click', addNewTv);

// Target TV multi-select wiring
selectLibraryOnlyBtn.addEventListener('click', () => {
  state.targetExplicitlySet = true;
  state.selectedTargetTvIds = [];
  renderTargetTvCheckboxes();
});
selectOnlyCurrentTvBtn.addEventListener('click', () => {
  state.targetExplicitlySet = true;
  state.selectedTargetTvIds = [state.currentTvId];
  renderTargetTvCheckboxes();
});
selectAllTvsBtn.addEventListener('click', () => {
  state.targetExplicitlySet = true;
  state.selectedTargetTvIds = state.tvsSummary.map((t) => t.id);
  renderTargetTvCheckboxes();
});

// Central Library bulk wiring
libSelectAllBtn.addEventListener('click', () => {
  state.library.forEach((l) => state.selectedLibraryIds.add(l.id));
  renderLibrary();
});
libClearSelectBtn.addEventListener('click', () => {
  state.selectedLibraryIds.clear();
  renderLibrary();
});
bulkAddBtn.addEventListener('click', () => bulkAssignLibrary('add'));
bulkReplaceBtn.addEventListener('click', () => bulkAssignLibrary('replace'));
bulkRemoveFromTvBtn.addEventListener('click', () => bulkAssignLibrary('remove'));
bulkDeleteLibBtn.addEventListener('click', bulkDeleteLibrary);

document.querySelectorAll('[data-tv-action]').forEach((btn) => {
  btn.addEventListener('click', () => sendTvControl(btn.dataset.tvAction));
});

closeEditModal.addEventListener('click', closeModal);
cancelEditBtn.addEventListener('click', closeModal);
saveEditBtn.addEventListener('click', saveSlideEdit);
editModal.addEventListener('click', (e) => {
  if (e.target === editModal) closeModal();
});

initGradientPresets();
renderPreview();
initStudio();
