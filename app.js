/**
 * SSC with Kucchu Pucchu — App logic (Vanilla ES Modules + Firebase v10 Modular CDN)
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  getStorage,
  ref as storageRef,
  uploadBytes,
  getDownloadURL
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';

/* ============================================================
   PASTE YOUR FIREBASE CONFIG HERE (from Notes)
   Replace the whole object below with your real values
   ============================================================ */
const firebaseConfig = {
  apiKey: "AIzaSyDtZlbI_WW0Tlm5Le8xjrFsZraT8L88EgQ",
  authDomain: "sscwithkuchhupucchu.firebaseapp.com",
  projectId: "sscwithkuchhupucchu",
  storageBucket: "sscwithkuchhupucchu.firebasestorage.app",
  messagingSenderId: "309725428859",
  appId: "1:309725428859:web:3e82b802d17dc1298c36de",
  measurementId: "G-9SSFLMRNJD"
};

const CONFIG_PLACEHOLDER = FIREBASE_CONFIG.apiKey === 'YOUR_API_KEY';

const SUBJECTS = ['All', 'Quant', 'Reasoning', 'GS', 'English', 'Current Affairs', 'Full Length', 'Other'];
const THEME_KEY = 'ssc_kp_theme';
const PROGRESS_PREFIX = 'ssc_kp_target_progress_';

const state = {
  user: null,
  isAdmin: false,
  targets: [],
  videos: [],
  pdfs: [],
  mocks: [],
  selectedTargetId: null,
  videoFilter: 'All',
  pdfFilter: 'All',
  mockFilter: 'All',
  videoSearch: '',
  pdfSearch: '',
  mockSearch: '',
  manageKind: 'targets',
  currentPdfUrl: '',
  mockBlobUrl: null,
  mockTimerId: null,
  mockSeconds: 0,
  liveOk: false
};

let app, auth, db, storage;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function toast(message, type = '') {
  const host = $('#toastHost');
  const el = document.createElement('div');
  el.className = `toast ${type}`.trim();
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 200);
  }, 3200);
}

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `\( {y}- \){m}-${day}`;
}

function formatDateLabel(iso) {
  if (!iso) return '—';
  try {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return iso;
  }
}

function formatTime(totalSec) {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `\( {String(h).padStart(2, '0')}: \){mm}:${ss}`;
  return `\( {mm}: \){ss}`;
}

function uid() {
  return `t_\( {Date.now().toString(36)}_ \){Math.random().toString(36).slice(2, 8)}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setSync(status) {
  const pill = $('#syncPill');
  const label = $('#syncLabel');
  pill.classList.remove('live', 'offline');
  if (status === 'live') {
    pill.classList.add('live');
    label.textContent = 'Live Sync';
    state.liveOk = true;
  } else if (status === 'offline') {
    pill.classList.add('offline');
    label.textContent = 'Offline Cache';
    state.liveOk = false;
  } else {
    label.textContent = 'Connecting';
  }
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(THEME_KEY, theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'light' ? '#0d9488' : '#0b0f14';
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  applyTheme(saved === 'light' ? 'light' : 'dark');
}

function parseVideoLink(raw) {
  const url = (raw || '').trim();
  if (!url) return { kind: 'none', embedUrl: '', original: '' };

  let m =
    url.match(/(?:youtube\.com\/watch\?[^#]*v=|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{6,})/) ||
    url.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
  if (m) {
    const id = m[1];
    return {
      kind: 'youtube',
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
      original: url,
      id
    };
  }

  m = url.match(/drive\.google\.com\/file\/d\/([^/]+)/);
  if (m) {
    const id = m[1];
    return {
      kind: 'drive',
      embedUrl: `https://drive.google.com/file/d/${id}/preview`,
      original: url,
      id
    };
  }

  if (/\.(mp4|webm|ogg)(\?|$)/i.test(url)) {
    return { kind: 'direct', embedUrl: url, original: url };
  }

  return { kind: 'unknown', embedUrl: url, original: url };
}

function gviewUrl(pdfUrl) {
  return `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(pdfUrl)}`;
}

function progressKey(date) {
  return `\( {PROGRESS_PREFIX} \){date}`;
}

function loadProgress(date) {
  try {
    const raw = localStorage.getItem(progressKey(date));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveProgress(date, map) {
  localStorage.setItem(progressKey(date), JSON.stringify(map));
}

function computeProgress(target) {
  if (!target || !Array.isArray(target.tasks) || target.tasks.length === 0) {
    return { done: 0, total: 0, pct: 0, map: {} };
  }
  const map = loadProgress(target.date);
  let done = 0;
  target.tasks.forEach((t) => {
    if (map[t.id]) done += 1;
  });
  const total = target.tasks.length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return { done, total, pct, map };
}

function navigate(view) {
  if (view === 'admin' && !state.isAdmin) {
    openModal('loginModal');
    return;
  }
  \[ ('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === view)); \]('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.nav === view));
  if (view === 'admin') renderAdminGate();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openModal(id) {
  \( (`# \){id}`)?.classList.remove('hidden');
}

function closeModal(id) {
  \( (`# \){id}`)?.classList.add('hidden');
  if (id === 'videoModal') stopVideoPlayer();
  if (id === 'mockModal') teardownMockRunner();
  if (id === 'pdfModal') {
    const frame = $('#pdfFrame');
    if (frame) frame.src = 'about:blank';
  }
}

function stopVideoPlayer() {
  const mount = $('#videoPlayerMount');
  if (mount) mount.innerHTML = '';
}

function emptyHtml(title, sub) {
  return `<div class="empty-state"><strong>\( {escapeHtml(title)}</strong> \){escapeHtml(sub)}</div>`;
}

function renderSubjectPills(containerId, active) {
  const el = \( (`# \){containerId}`);
  if (!el) return;
  el.innerHTML = SUBJECTS.map(
    (s) =>
      `<button type="button" class="pill \( {s === active ? 'active' : ''}" data-subject=" \){escapeHtml(s)}">${escapeHtml(s)}</button>`
  ).join('');
}

function filterBySubjectAndSearch(items, subject, search, fields = ['title', 'subject', 'examTag']) {
  const q = (search || '').trim().toLowerCase();
  return items.filter((item) => {
    if (subject && subject !== 'All' && item.subject !== subject) return false;
    if (!q) return true;
    return fields.some((f) => String(item[f] || '').toLowerCase().includes(q));
  });
}

function getActiveTarget() {
  if (!state.targets.length) return null;
  if (state.selectedTargetId) {
    const found = state.targets.find((t) => t.id === state.selectedTargetId);
    if (found) return found;
  }
  const today = todayISO();
  return state.targets.find((t) => t.date === today) || state.targets[0];
}

function renderHome() {
  const target = getActiveTarget();
  const titleEl = $('#homeTargetTitle');
  const dateEl = $('#homeTargetDate');
  const pctEl = $('#homeTargetPct');
  const textEl = $('#homeTargetProgressText');
  const fillEl = $('#homeTargetProgressFill');

  if (!target) {
    titleEl.textContent = 'No target published yet';
    dateEl.textContent = 'Admin will publish soon';
    pctEl.textContent = '0%';
    textEl.textContent = '0 / 0 completed';
    fillEl.style.width = '0%';
  } else {
    const { done, total, pct } = computeProgress(target);
    titleEl.textContent = target.title || 'Daily Target';
    dateEl.textContent = formatDateLabel(target.date);
    pctEl.textContent = `${pct}%`;
    textEl.textContent = `${done} / ${total} completed`;
    fillEl.style.width = `${pct}%`;
  }

  \( ('#homeMockCount').textContent = ` \){state.mocks.length} test${state.mocks.length === 1 ? '' : 's'}`;
  \( ('#homePdfCount').textContent = ` \){state.pdfs.length} file${state.pdfs.length === 1 ? '' : 's'}`;
  \( ('#homeVideoCount').textContent = ` \){state.videos.length} class${state.videos.length === 1 ? '' : 'es'}`;
}

function renderTargetDateSelect() {
  const sel = $('#targetDateSelect');
  if (!sel) return;
  if (!state.targets.length) {
    sel.innerHTML = '<option value="">No targets</option>';
    return;
  }
  const current = getActiveTarget();
  sel.innerHTML = state.targets
    .map(
      (t) =>
        `<option value="${escapeHtml(t.id)}" \( {current && current.id === t.id ? 'selected' : ''}> \){escapeHtml(
          formatDateLabel(t.date)
        )} — ${escapeHtml(t.title || 'Target')}</option>`
    )
    .join('');
}

function renderTargetView() {
  renderTargetDateSelect();
  const target = getActiveTarget();
  const list = $('#targetTaskList');

  if (!target) {
    $('#targetViewTitle').textContent = 'No target yet';
    $('#targetViewDate').textContent = '—';
    $('#targetViewPct').textContent = '0%';
    $('#targetViewProgressText').textContent = '0 / 0 completed';
    $('#targetViewProgressFill').style.width = '0%';
    $('#targetViewNote').classList.add('hidden');
    list.innerHTML = emptyHtml('Nothing scheduled', 'When admin publishes a daily target, it appears here live.');
    return;
  }

  const { done, total, pct, map } = computeProgress(target);
  $('#targetViewTitle').textContent = target.title || 'Daily Target';
  $('#targetViewDate').textContent = formatDateLabel(target.date);
  \( ('#targetViewPct').textContent = ` \){pct}%`;
  \( ('#targetViewProgressText').textContent = ` \){done} / ${total} completed`;
  \( ('#targetViewProgressFill').style.width = ` \){pct}%`;

  const note = $('#targetViewNote');
  if (target.note) {
    note.textContent = target.note;
    note.classList.remove('hidden');
  } else {
    note.classList.add('hidden');
  }

  if (!target.tasks?.length) {
    list.innerHTML = emptyHtml('No tasks', 'This target has no checklist items yet.');
    return;
  }

  list.innerHTML = target.tasks
    .map((task) => {
      const checked = !!map[task.id];
      return `
        <label class="task-item ${checked ? 'done' : ''}">
          <input type="checkbox" class="task-check" data-task-id="\( {escapeHtml(task.id)}" data-date=" \){escapeHtml(
        target.date
      )}" ${checked ? 'checked' : ''} />
          <div class="task-body">
            <div class="task-subject">${escapeHtml(task.subject || 'Task')}</div>
            <div class="task-desc">${escapeHtml(task.description || '')}</div>
          </div>
        </label>`;
    })
    .join('');
}

function renderVideos() {
  renderSubjectPills('videoSubjectPills', state.videoFilter);
  const list = $('#videoList');
  const items = filterBySubjectAndSearch(state.videos, state.videoFilter, state.videoSearch);
  if (!items.length) {
    list.innerHTML = emptyHtml('No videos', 'Published video classes will show up here in real time.');
    return;
  }
  list.innerHTML = items
    .map((v) => {
      const created = v.createdAtLabel || '';
      return `
      <article class="item-card">
        <h3>${escapeHtml(v.title)}</h3>
        <div class="meta-row">
          <span class="badge badge-primary">${escapeHtml(v.subject || '')}</span>
          <span class="badge">${escapeHtml(v.examTag || '')}</span>
          \( {created ? `<span class="badge"> \){escapeHtml(created)}</span>` : ''}
        </div>
        \( {v.description ? `<p class="item-desc"> \){escapeHtml(v.description)}</p>` : ''}
        <div class="item-actions">
          <button type="button" class="btn btn-primary btn-sm" data-watch-video="${escapeHtml(v.id)}">Watch Video</button>
        </div>
      </article>`;
    })
    .join('');
}

function openVideoPlayer(video) {
  const parsed = parseVideoLink(video.videoUrl || video.embedUrl || '');
  $('#videoModalTitle').textContent = video.title || 'Video';
  $('#videoModalSubject').textContent = video.subject || '';
  $('#videoModalDesc').textContent = video.description || '';
  const link = $('#videoExternalLink');
  link.href = video.videoUrl || parsed.original || '#';

  const mount = $('#videoPlayerMount');
  mount.innerHTML = '';

  if (parsed.kind === 'direct') {
    const vid = document.createElement('video');
    vid.className = 'player-video';
    vid.controls = true;
    vid.playsInline = true;
    vid.src = parsed.embedUrl;
    mount.appendChild(vid);
  } else if (parsed.kind === 'youtube' || parsed.kind === 'drive' || parsed.kind === 'unknown') {
    const iframe = document.createElement('iframe');
    iframe.className = 'player-frame';
    iframe.src = parsed.embedUrl || video.embedUrl || video.videoUrl;
    iframe.allow =
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    mount.appendChild(iframe);
  } else {
    mount.innerHTML = `<p class="item-desc">Unable to embed this link. Use the external link below.</p>`;
  }

  openModal('videoModal');
}

function renderPdfs() {
  renderSubjectPills('pdfSubjectPills', state.pdfFilter);
  const list = $('#pdfList');
  const items = filterBySubjectAndSearch(state.pdfs, state.pdfFilter, state.pdfSearch, [
    'title',
    'subject',
    'examTag',
    'fileName'
  ]);
  if (!items.length) {
    list.innerHTML = emptyHtml('No PDFs', 'Admin can upload notes or paste a PDF URL.');
    return;
  }
  list.innerHTML = items
    .map((p) => {
      const size = p.sizeLabel ? `<span class="badge">${escapeHtml(p.sizeLabel)}</span>` : '';
      const file = p.fileName ? `<span class="badge">${escapeHtml(p.fileName)}</span>` : '';
      return `
      <article class="item-card">
        <h3>${escapeHtml(p.title)}</h3>
        <div class="meta-row">
          <span class="badge badge-primary">${escapeHtml(p.subject || '')}</span>
          <span class="badge">${escapeHtml(p.examTag || '')}</span>
          \( {file} \){size}
        </div>
        <div class="item-actions">
          <button type="button" class="btn btn-primary btn-sm" data-read-pdf="${escapeHtml(p.id)}">Read PDF</button>
          <a class="btn btn-ghost btn-sm" href="${escapeHtml(p.pdfUrl)}" target="_blank" rel="noopener noreferrer">Open / Download</a>
        </div>
      </article>`;
    })
    .join('');
}

function openPdfReader(pdf) {
  state.currentPdfUrl = pdf.pdfUrl;
  $('#pdfModalTitle').textContent = pdf.title || 'PDF';
  $('#pdfOpenExternal').href = pdf.pdfUrl;
  setPdfFrame(pdf.pdfUrl, 'direct');
  openModal('pdfModal');
}

function setPdfFrame(url, mode) {
  const frame = $('#pdfFrame');
  if (!frame || !url) return;
  if (mode === 'gview' && !url.startsWith('data:')) {
    frame.src = gviewUrl(url);
  } else {
    frame.src = url;
  }
}

function renderMocks() {
  renderSubjectPills('mockSubjectPills', state.mockFilter);
  const list = $('#mockList');
  const items = filterBySubjectAndSearch(state.mocks, state.mockFilter, state.mockSearch);
  if (!items.length) {
    list.innerHTML = emptyHtml('No mock tests', 'HTML mock tests published by admin appear here.');
    return;
  }
  list.innerHTML = items
    .map((m) => {
      return `
      <article class="item-card">
        <h3>${escapeHtml(m.title)}</h3>
        <div class="meta-row">
          <span class="badge badge-primary">${escapeHtml(m.subject || '')}</span>
          <span class="badge">${escapeHtml(m.examTag || '')}</span>
          <span class="badge">HTML Test</span>
        </div>
        <div class="item-actions">
          <button type="button" class="btn btn-primary btn-sm" data-start-mock="${escapeHtml(m.id)}">Start Test</button>
        </div>
      </article>`;
    })
    .join('');
}

function startMockRunner(mock) {
  teardownMockRunner(false);
  const html = mock.htmlContent || '';
  if (!html.trim()) {
    toast('This mock test has no HTML content.', 'error');
    return;
  }
  const blob = new Blob([html], { type: 'text/html' });
  state.mockBlobUrl = URL.createObjectURL(blob);
  const frame = $('#mockFrame');
  frame.src = state.mockBlobUrl;
  $('#mockModalTitle').textContent = mock.title || 'Mock Test';
  state.mockSeconds = 0;
  $('#mockTimer').textContent = formatTime(0);
  state.mockTimerId = setInterval(() => {
    state.mockSeconds += 1;
    $('#mockTimer').textContent = formatTime(state.mockSeconds);
  }, 1000);
  openModal('mockModal');
}

function teardownMockRunner(close = true) {
  if (state.mockTimerId) {
    clearInterval(state.mockTimerId);
    state.mockTimerId = null;
  }
  const frame = $('#mockFrame');
  if (frame) frame.src = 'about:blank';
  if (state.mockBlobUrl) {
    URL.revokeObjectURL(state.mockBlobUrl);
    state.mockBlobUrl = null;
  }
  const modal = $('#mockModal .modal');
  modal?.classList.remove('full');
  if (close) closeModal('mockModal');
}

function renderAdminGate() {
  const gate = $('#adminGate');
  const studio = $('#adminStudio');
  if (state.isAdmin) {
    gate.classList.add('hidden');
    studio.classList.remove('hidden');
    renderManageList();
  } else {
    gate.classList.remove('hidden');
    studio.classList.add('hidden');
  }
  $('#adminBadge').classList.toggle('hidden', !state.isAdmin);
  $('#homeAdminQuick')?.classList.toggle('hidden', !state.isAdmin);
}

function setAdminTab(name) {
  \[ ('.admin-tab').forEach((t) => t.classList.toggle('active', t.dataset.adminTab === name)); \]('.admin-panel').forEach((p) => p.classList.toggle('active', p.dataset.adminPanel === name));
}

function ensureTaskRows(min = 1) {
  const box = $('#taskBuilder');
  if (!box) return;
  if (!box.children.length) {
    for (let i = 0; i < min; i++) addTaskRow();
  }
}

function addTaskRow(subject = 'Quant', description = '') {
  const box = $('#taskBuilder');
  const row = document.createElement('div');
  row.className = 'task-builder-row';
  row.innerHTML = `
    <select aria-label="Subject">
      <option>Quant</option>
      <option>Reasoning</option>
      <option>GS</option>
      <option>English</option>
      <option>Current Affairs</option>
      <option>Other</option>
    </select>
    <input type="text" placeholder="Task details" value="${escapeHtml(description)}" />
    <button type="button" class="btn btn-ghost btn-sm task-remove">Remove</button>`;
  const sel = row.querySelector('select');
  sel.value = subject;
  row.querySelector('.task-remove').addEventListener('click', () => {
    row.remove();
  });
  box.appendChild(row);
}

function collectTaskRows() {
  return \[ ('#taskBuilder .task-builder-row')
    .map((row) => {
      const subject = row.querySelector('select')?.value || 'Other';
      const description = row.querySelector('input')?.value?.trim() || '';
      return { id: uid(), subject, description };
    })
    .filter((t) => t.description);
}

function renderManageList() {
  const list = $('#manageList');
  if (!list) return;
  const kind = state.manageKind;
  let items = [];
  if (kind