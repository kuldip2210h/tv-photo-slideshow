const GRADIENTS = [
  'linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #312e81 100%)',
  'linear-gradient(135deg, #064e3b 0%, #0f766e 50%, #0891b2 100%)',
  'linear-gradient(135deg, #4c1d95 0%, #9d174d 55%, #be123c 100%)',
  'linear-gradient(135deg, #1e293b 0%, #334155 50%, #0f172a 100%)',
  'linear-gradient(135deg, #7c2d12 0%, #c2410c 50%, #d97706 100%)',
  'linear-gradient(135deg, #020617 0%, #172554 60%, #1d4ed8 100%)'
];

const state = {
  activeTab: 'upload',
  selectedFiles: [],
  selectedPreviewUrl: null,
  selectedGradient: GRADIENTS[0],
  serverState: {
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
const editText = document.getElementById('editText');
const editPosition = document.getElementById('editPosition');
const editSize = document.getElementById('editSize');
const editBackdrop = document.getElementById('editBackdrop');
const editColor = document.getElementById('editColor');
const editDuration = document.getElementById('editDuration');
const closeEditModal = document.getElementById('closeEditModal');
const cancelEditBtn = document.getElementById('cancelEditBtn');
const saveEditBtn = document.getElementById('saveEditBtn');

const toastEl = document.getElementById('toast');
let toastTimer = null;

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3000);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function initGradientPresets() {
  gradientPresetsEl.innerHTML = '';
  GRADIENTS.forEach((grad, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `gradient-swatch ${idx === 0 ? 'active' : ''}`;
    btn.style.background = grad;
    btn.title = `Theme ${idx + 1}`;
    btn.addEventListener('click', () => {
      state.selectedGradient = grad;
      document.querySelectorAll('.gradient-swatch').forEach((el) => el.classList.remove('active'));
      btn.classList.add('active');
      renderPreview();
    });
    gradientPresetsEl.appendChild(btn);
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
  const text = slideTextInput.value.trim();
  const style = getComposerTextStyle();

  let mediaUrl = null;
  let isTextOnly = false;

  if (state.activeTab === 'upload') {
    mediaUrl = state.selectedPreviewUrl;
  } else if (state.activeTab === 'url') {
    mediaUrl = mediaUrlInput.value.trim() || null;
  } else {
    isTextOnly = true;
  }

  livePreview.innerHTML = '';

  const layer = document.createElement('div');
  layer.className = 'slide-layer active';
  layer.style.position = 'absolute';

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
    img.className = `slide-media fit-${state.serverState.settings.fit || 'contain'}`;
    img.src = mediaUrl;
    img.alt = 'Preview';
    layer.appendChild(img);
  }

  const displayText = text || (!mediaUrl && !isTextOnly ? 'Live Preview — Select a photo/GIF or write text' : '');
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

function clearComposer() {
  state.selectedFiles = [];
  if (state.selectedPreviewUrl) {
    URL.revokeObjectURL(state.selectedPreviewUrl);
    state.selectedPreviewUrl = null;
  }
  fileInput.value = '';
  selectedFilesEl.innerHTML = '';
  mediaUrlInput.value = '';
  slideTextInput.value = '';
  slideDuration.value = '';
  renderPreview();
}

async function safeFetchJson(url, options = {}) {
  const res = await fetch(url, options);
  if (res.status === 401 && typeof securityState !== 'undefined' && !url.includes('/api/auth/')) {
    securityState.authenticated = false;
    updateSecurityUI();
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

async function submitSlide() {
  submitSlideBtn.disabled = true;
  const origLabel = submitSlideBtn.textContent;
  submitSlideBtn.textContent = 'Sending...';

  try {
    const text = slideTextInput.value.trim();
    const textStyle = getComposerTextStyle();
    const duration = slideDuration.value ? Number(slideDuration.value) : null;
    const showNow = showNowCheckbox.checked;

    if (state.activeTab === 'upload') {
      if (state.selectedFiles.length === 0) {
        showToast('Select at least one JPG or GIF file to upload.');
        return;
      }

      let uploadedCount = 0;
      let latestState = null;

      // Upload files individually so multi-photo batches don't exceed serverless payload limits
      for (let i = 0; i < state.selectedFiles.length; i++) {
        const file = state.selectedFiles[i];
        submitSlideBtn.textContent = state.selectedFiles.length > 1
          ? `Uploading ${i + 1}/${state.selectedFiles.length}...`
          : 'Uploading...';
        const formData = new FormData();
        formData.append('files', file);
        formData.append('text', text);
        formData.append('textStyle', JSON.stringify(textStyle));
        if (duration) formData.append('duration', String(duration));
        formData.append('showNow', String(showNow && i === 0));

        const { res, data } = await safeFetchJson('/api/slides/upload', { method: 'POST', body: formData });
        if (!res.ok) throw new Error(data.error || `Upload failed for ${file.name}`);
        uploadedCount += (data.slides || []).length;
        latestState = data.state;
      }

      if (latestState) applyServerState(latestState);
      clearComposer();
      showToast(`Uploaded ${uploadedCount} slide(s) to TV slideshow!`);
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
        body: JSON.stringify({ url, type, text, textStyle, duration, showNow })
      });
      if (!res.ok) throw new Error(data.error || 'Failed to add URL');
      applyServerState(data.state);
      clearComposer();
      showToast('Media URL added to TV slideshow!');
    } else {
      if (!text) {
        showToast('Write some text for the text slide.');
        return;
      }
      const { res, data } = await safeFetchJson('/api/slides/url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'text', text, textStyle, duration, showNow })
      });
      if (!res.ok) throw new Error(data.error || 'Failed to create text slide');
      applyServerState(data.state);
      clearComposer();
      showToast('Text slide added to TV slideshow!');
    }
  } catch (err) {
    showToast(err.message || 'Something went wrong.');
  } finally {
    submitSlideBtn.disabled = false;
    submitSlideBtn.textContent = origLabel;
  }
}

function renderPlaylist() {
  const slides = state.serverState.slides || [];
  const activeCount = slides.filter((s) => s.active !== false).length;
  slideCountLabel.textContent = `${activeCount} active of ${slides.length} total slides`;

  if (slides.length === 0) {
    playlistContainer.innerHTML = '<p style="color: var(--muted); font-size: 0.9rem;">No slides yet. Upload a JPG, send a GIF, or add a text slide on the left.</p>';
    return;
  }

  playlistContainer.innerHTML = '';
  slides.forEach((slide, index) => {
    const item = document.createElement('div');
    item.className = `slide-item ${slide.active === false ? 'inactive' : ''}`;

    // Thumbnail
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

    // Meta
    const meta = document.createElement('div');
    meta.className = 'slide-meta';
    const badgeClass = slide.type === 'gif' ? 'gif' : slide.type === 'text' ? 'text' : '';
    const title = slide.text || slide.originalName || 'Photo Slide';
    const durText = slide.duration ? `${slide.duration}s` : `${state.serverState.settings.duration}s`;
    meta.innerHTML = `
      <div style="display:flex; align-items:center; gap:6px; margin-bottom:3px;">
        <span class="badge ${badgeClass}">${escapeHtml(slide.type || 'image')}</span>
        <span style="font-size:0.74rem; color:var(--muted);">#${index + 1} · ${durText}</span>
      </div>
      <h4>${escapeHtml(title)}</h4>
      <p>${escapeHtml(slide.originalName || slide.url || 'Text Announcement')}</p>
    `;

    // Actions
    const actions = document.createElement('div');
    actions.className = 'slide-actions';

    const showBtn = document.createElement('button');
    showBtn.className = 'btn btn-sm btn-accent';
    showBtn.textContent = 'Show';
    showBtn.title = 'Jump TV to this slide';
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
    delBtn.title = 'Delete slide';
    delBtn.onclick = () => deleteSlide(slide.id);

    actions.append(showBtn, upBtn, downBtn, editBtn, toggleBtn, delBtn);
    item.append(thumb, meta, actions);
    playlistContainer.appendChild(item);
  });
}

async function moveSlide(index, delta) {
  const slides = [...state.serverState.slides];
  const target = index + delta;
  if (target < 0 || target >= slides.length) return;
  const [moved] = slides.splice(index, 1);
  slides.splice(target, 0, moved);

  const orderedIds = slides.map((s) => s.id);
  const res = await fetch('/api/slides/reorder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderedIds })
  });
  const data = await res.json();
  if (res.ok) applyServerState(data.state);
}

async function toggleSlideActive(slide) {
  const res = await fetch(`/api/slides/${slide.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active: slide.active === false })
  });
  const data = await res.json();
  if (res.ok) applyServerState(data.state);
}

async function deleteSlide(id) {
  if (!confirm('Delete this slide from the slideshow?')) return;
  const res = await fetch(`/api/slides/${id}`, { method: 'DELETE' });
  const data = await res.json();
  if (res.ok) {
    applyServerState(data.state);
    showToast('Slide removed.');
  } else {
    showToast(data.error || 'Failed to remove slide.');
  }
}

function openEditModal(slide) {
  editSlideId.value = slide.id;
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
  const payload = {
    text: editText.value,
    duration: editDuration.value ? Number(editDuration.value) : null,
    textStyle: {
      position: editPosition.value,
      size: editSize.value,
      backdrop: editBackdrop.value,
      color: editColor.value
    }
  };

  const res = await fetch(`/api/slides/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (res.ok) {
    applyServerState(data.state);
    closeModal();
    showToast('Slide updated!');
  } else {
    showToast(data.error || 'Failed to update slide.');
  }
}

async function sendTvControl(action, slideId = null) {
  await fetch('/api/tv/control', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, slideId })
  });
}

async function saveSettings() {
  const payload = {
    duration: Number(settingDuration.value) || 6,
    transition: settingTransition.value,
    fit: settingFit.value,
    loop: settingLoop.checked,
    showClock: settingClock.checked,
    showProgress: settingProgress.checked
  };
  const res = await fetch('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (res.ok) {
    applyServerState(data.state);
    showToast('TV slideshow settings saved!');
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

function applyServerState(nextState) {
  if (!nextState) return;
  state.serverState = nextState;
  syncSettingsInputs(nextState.settings || {});
  renderPlaylist();
  renderPreview();
}

// Security, Privacy & Backup DOM
const privacyLockBtn = document.getElementById('privacyLockBtn');
const logoutBtn = document.getElementById('logoutBtn');
const pinStatusBadge = document.getElementById('pinStatusBadge');
const newPinInput = document.getElementById('newPinInput');
const savePinBtn = document.getElementById('savePinBtn');
const protectTvCheckbox = document.getElementById('protectTvCheckbox');
const disablePinRow = document.getElementById('disablePinRow');
const currentPinForDisable = document.getElementById('currentPinForDisable');
const disablePinBtn = document.getElementById('disablePinBtn');
const restoreBackupBtn = document.getElementById('restoreBackupBtn');
const restoreFileInput = document.getElementById('restoreFileInput');
const studioLockOverlay = document.getElementById('studioLockOverlay');
const unlockPinInput = document.getElementById('unlockPinInput');
const unlockPinBtn = document.getElementById('unlockPinBtn');
const unlockError = document.getElementById('unlockError');

let studioEventSource = null;
let studioPollTimer = null;
let lastSecAt = '';
let securityState = { pinEnabled: false, authenticated: true, protectTv: true, privacyLocked: false };

function startStudioSyncLoop() {
  if (studioPollTimer) clearInterval(studioPollTimer);
  studioPollTimer = setInterval(async () => {
    if (securityState.pinEnabled && !securityState.authenticated) return;
    try {
      const ver = Number(state.serverState?.version || 0);
      const { res, data } = await safeFetchJson(`/api/sync?version=${ver}&secAt=${encodeURIComponent(lastSecAt)}`);
      if (!res.ok || !data.changed) return;
      if (data.secAt) lastSecAt = data.secAt;
      securityState.protectTv = data.protectTv;
      securityState.privacyLocked = data.privacyLocked;
      updateSecurityUI();
      if (data.state) applyServerState(data.state);
    } catch {}
  }, 5000);
}

function updateSecurityUI() {
  pinStatusBadge.textContent = securityState.pinEnabled ? 'PIN Active' : 'No PIN';
  pinStatusBadge.className = `badge ${securityState.pinEnabled ? 'gif' : 'text'}`;
  logoutBtn.hidden = !securityState.pinEnabled;
  disablePinRow.style.display = securityState.pinEnabled ? 'flex' : 'none';
  protectTvCheckbox.checked = securityState.protectTv !== false;
  privacyLockBtn.textContent = securityState.privacyLocked ? '🔒 Privacy Lock: ON' : '🔒 Privacy Lock: OFF';
  privacyLockBtn.classList.toggle('btn-danger', Boolean(securityState.privacyLocked));
  studioLockOverlay.classList.toggle('open', Boolean(securityState.pinEnabled && !securityState.authenticated));
}

async function loadInitialState() {
  const res = await fetch('/api/state');
  if (res.status === 401) {
    securityState.authenticated = false;
    updateSecurityUI();
    return;
  }
  const data = await res.json();
  applyServerState(data);

  if (Array.isArray(data.networkUrls) && data.networkUrls.length > 0) {
    const storageHint = data.storageMode === 'ephemeral-tmp'
      ? '<div style="margin-top:6px;color:#fcd34d;">⚠️ Temporary cloud storage active — connect Neon Postgres (DATABASE_URL) in Vercel Storage so photos never reset between cold starts.</div>'
      : '';
    networkLinks.innerHTML = data.networkUrls
      .map((u) => `<div>Studio: <code>${escapeHtml(u)}</code> · TV: <code>${escapeHtml(u)}/tv</code></div>`)
      .join('') + storageHint;
  }
}

function connectSSE() {
  if (studioEventSource) {
    studioEventSource.close();
  }
  const es = new EventSource('/api/events');
  studioEventSource = es;
  es.addEventListener('connected', () => {
    connectionText.textContent = 'Live Sync Connected';
  });
  es.addEventListener('state', (e) => {
    try {
      const next = JSON.parse(e.data);
      applyServerState(next);
    } catch {}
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

async function initStudio() {
  const authRes = await fetch('/api/auth/status');
  securityState = await authRes.json();
  updateSecurityUI();
  if (!securityState.pinEnabled || securityState.authenticated) {
    await loadInitialState();
    connectSSE();
    startStudioSyncLoop();
  }
}

async function unlockStudio() {
  unlockError.textContent = '';
  const pin = unlockPinInput.value.trim();
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin })
  });
  const data = await res.json();
  if (!res.ok) {
    unlockError.textContent = data.error || 'Invalid PIN';
    return;
  }
  unlockPinInput.value = '';
  securityState = { ...securityState, ...data, authenticated: true };
  updateSecurityUI();
  await loadInitialState();
  connectSSE();
  startStudioSyncLoop();
}

async function savePin() {
  const pin = newPinInput.value.trim();
  if (pin.length < 4) {
    showToast('PIN must be at least 4 characters.');
    return;
  }
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin, protectTv: protectTvCheckbox.checked })
  });
  const data = await res.json();
  if (!res.ok) {
    showToast(data.error || 'Failed to save PIN.');
    return;
  }
  newPinInput.value = '';
  securityState.pinEnabled = true;
  securityState.authenticated = true;
  securityState.protectTv = data.protectTv;
  updateSecurityUI();
  showToast('Security PIN enabled! Your studio & data are protected.');
}

async function disablePin() {
  const currentPin = currentPinForDisable.value.trim();
  const res = await fetch('/api/security', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ disablePin: true, currentPin })
  });
  const data = await res.json();
  if (!res.ok) {
    showToast(data.error || 'Could not remove PIN.');
    return;
  }
  currentPinForDisable.value = '';
  securityState.pinEnabled = false;
  updateSecurityUI();
  showToast('PIN lock removed.');
}

async function togglePrivacyLock() {
  const nextVal = !securityState.privacyLocked;
  const res = await fetch('/api/security', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ privacyLocked: nextVal })
  });
  if (res.ok) {
    const data = await res.json();
    securityState.privacyLocked = data.privacyLocked;
    updateSecurityUI();
    showToast(nextVal ? 'Privacy Lock ON — TV screen hidden!' : 'Privacy Lock OFF — TV resumed.');
  }
}

async function updateProtectTv() {
  if (!securityState.pinEnabled) return;
  const res = await fetch('/api/security', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ protectTv: protectTvCheckbox.checked })
  });
  if (res.ok) {
    const data = await res.json();
    securityState.protectTv = data.protectTv;
    updateSecurityUI();
    showToast(data.protectTv ? 'TV Display is now PIN-protected.' : 'TV Display is open on local Wi-Fi.');
  }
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
    const res = await fetch('/api/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Restore failed');
    applyServerState(data.state);
    showToast(`Backup restored! Added ${data.added} slide(s).`);
  } catch (err) {
    showToast(err.message || 'Invalid backup JSON file.');
  } finally {
    restoreFileInput.value = '';
  }
}

// Event Wiring
tabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    state.activeTab = tab;
    tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
    tabPanels.forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
    if (tab === 'text') {
      textPosition.value = 'center';
      textSize.value = 'large';
    }
    renderPreview();
  });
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

[mediaUrlInput, slideTextInput, textPosition, textSize, textBackdrop, textColor].forEach((el) => {
  el.addEventListener('input', renderPreview);
  el.addEventListener('change', renderPreview);
});

submitSlideBtn.addEventListener('click', submitSlide);
clearComposerBtn.addEventListener('click', clearComposer);
saveSettingsBtn.addEventListener('click', saveSettings);
savePinBtn.addEventListener('click', savePin);
disablePinBtn.addEventListener('click', disablePin);
privacyLockBtn.addEventListener('click', togglePrivacyLock);
protectTvCheckbox.addEventListener('change', updateProtectTv);
logoutBtn.addEventListener('click', logoutStudio);
unlockPinBtn.addEventListener('click', unlockStudio);
unlockPinInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') unlockStudio(); });
restoreBackupBtn.addEventListener('click', () => restoreFileInput.click());
restoreFileInput.addEventListener('change', (e) => handleRestoreFile(e.target.files[0]));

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
