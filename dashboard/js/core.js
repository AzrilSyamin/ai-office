// AI Office dashboard: shared state, API helper and small helpers.
// Plain JS ES module, no build step.

import { portrait } from '../avatar.js';

const KEY = document.querySelector('meta[name="office-key"]').content;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SWATCH = ['#FF6B6B', '#FF9F1C', '#2EC4B6', '#3A86FF', '#06D6A0', '#F15BB5', '#8D6E63', '#118AB2', '#8338EC', '#E0524F'];
const SKINS = ['#F7D7B5', '#F3C7A2', '#F0C8A0', '#EDB98A', '#E3AE7C', '#C98E5E', '#A8724A', '#7A4E2E'];
const HAIRS = ['#1A1A1A', '#2B2233', '#6B4423', '#A0522D', '#C9A26B', '#8D93A5'];


async function api(path, method = 'GET', body) {
  const res = await fetch(`/api/${path}`, {
    method, headers: { 'X-Office-Key': KEY, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

// ------------------------------------------------------------------ state
const S = {
  office: null, staff: [], projects: [], inbox: [], approvals: [],
  view: 'office', staffSeg: 'active', settings: 'general',
  sel: { staff: null, project: null, inbox: null },
  okOpen: false, dirty: new Set(), project: null,
  status: { people: {}, banner: null },
};
const views = ['office', 'staff', 'projects', 'inbox', 'settings'];

async function load(areas = ['office', 'staff', 'projects', 'inbox', 'approvals']) {
  const map = { office: 'office', staff: 'staff', projects: 'projects', inbox: 'inbox', approvals: 'approvals' };
  // Unknown areas (for example "tasks", which arrives by its own live event) are ignored.
  await Promise.all(areas.filter((a) => map[a]).map(async (a) => { S[a] = await api(map[a]); }));
  if (areas.includes('projects') && S.sel.project) S.project = await api(`projects/${encodeURIComponent(S.sel.project)}`).catch(() => null);
}


// View state for this tab (zoom, pan, open chats). A normal refresh keeps it; a hard refresh
// (Ctrl+Shift+R) or a new tab starts at the default.
const VKEY = 'aio.view';
if ($('meta[name="fresh"]').content === '1') sessionStorage.removeItem(VKEY);
const V = Object.assign({ zoom: 1.4, panX: 0, panY: 0, open: ['pa'], min: [], full: '' }, JSON.parse(sessionStorage.getItem(VKEY) || '{}'));
const saveView = () => sessionStorage.setItem(VKEY, JSON.stringify(V));

// ------------------------------------------------------------------ helpers
const pa = () => S.office.pa;
const staffById = (id) => S.staff.find((s) => s.id === id) || (S.office.archived || []).find((s) => s.id === id);
const av = (s, cls = '') => `<span class="av ${cls}">${portrait(s.colour, s.look)}</span>`;
const paAv = () => av({ colour: pa().colour, look: pa().look || { scarf: true, skin: '#F2C9A0' } });
const MGR = '<span class="mgr" title="Manager: oversees all staff"><img src="assets/emoji/star.png" alt="">Manager</span>';
const nameOf = (id) => (id === 'boss' ? 'You' : (staffById(id) || {}).name || id || '');
function when(iso) {
  if (!iso) return '';
  const d = new Date(iso); if (isNaN(d)) return esc(iso);
  const s = (Date.now() - d) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
let toastT;
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = `toast on${err ? ' err' : ''}`;
  clearTimeout(toastT); toastT = setTimeout(() => { t.className = 'toast'; }, err ? 5000 : 2200);
}
async function act(fn, ok) {
  try { const r = await fn(); if (ok) toast(ok); return r; } catch (e) { toast(e.message, true); throw e; }
}
// Panels are redrawn while staff work (new messages, status every 25 s). Replacing HTML resets
// the scroll of a box, so keep every scrolling box where the boss left it. Same key = same content.
const SCROLL_SEL = '.pb, .wkl, .okbody';
function keepScroll(el, html, key) {
  if (!el) return;
  const k = key == null ? null : String(key);
  const same = k == null || el.dataset.scrollKey === k;
  const boxes = [...(el.matches(SCROLL_SEL) ? [el] : []), ...el.querySelectorAll(SCROLL_SEL)];
  const tops = same ? boxes.map((x) => x.scrollTop) : [];
  el.innerHTML = html;
  if (k != null) el.dataset.scrollKey = k;
  if (!same) return;
  const now = [...(el.matches(SCROLL_SEL) ? [el] : []), ...el.querySelectorAll(SCROLL_SEL)];
  now.forEach((x, i) => { if (tops[i]) x.scrollTop = tops[i]; });
}
function modal(html, wire) {
  $('#mbox').innerHTML = html; $('#modal').classList.add('on');
  const close = () => $('#modal').classList.remove('on');
  $$('[data-close]', $('#mbox')).forEach((b) => { b.onclick = close; });
  wire && wire(close);
  const first = $('input,textarea', $('#mbox')); first && first.focus();
}
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') $('#modal').classList.remove('on'); });

// Resizable split panes; the fixed pane's width is remembered.
function wireSplits(root) {
  $$('.gutter', root).forEach((g) => {
    const pane = g.dataset.side === 'prev' ? g.previousElementSibling : g.nextElementSibling;
    const key = `aio.pane.${g.dataset.key}`;
    const saved = Number(localStorage.getItem(key)); if (saved) pane.style.flexBasis = `${saved}px`;
    g.onpointerdown = (e) => {
      const x0 = e.clientX, w0 = pane.getBoundingClientRect().width, dir = g.dataset.side === 'prev' ? 1 : -1;
      g.setPointerCapture(e.pointerId); g.classList.add('drag'); document.body.classList.add('dragging');
      g.onpointermove = (ev) => { const w = Math.max(220, Math.min(760, w0 + dir * (ev.clientX - x0))); pane.style.flexBasis = `${w}px`; };
      g.onpointerup = () => { g.onpointermove = null; g.classList.remove('drag'); document.body.classList.remove('dragging'); localStorage.setItem(key, parseInt(pane.style.flexBasis, 10)); };
    };
  });
}

// The person behind a chat id: the manager ("pa") or a staff
const personOf = (id) => (id === 'pa' ? { id: 'pa', name: pa().name, colour: pa().colour, look: pa().look || { scarf: true, skin: '#F2C9A0' } } : S.staff.find((s) => s.id === id));

// The render function lives in main.js; refresh() calls it after loading new data.
let renderFn = () => {};
const setRender = (fn) => { renderFn = fn; };
async function refresh(areas) {
  await load((areas || []).filter((a) => a !== 'events'));
  renderFn();
}

export { KEY, $, $$, esc, SWATCH, SKINS, HAIRS, api, S, views, load, VKEY, V, saveView, pa, staffById, av, paAv, MGR, nameOf, when, toast, act, SCROLL_SEL, keepScroll, modal, wireSplits, personOf, setRender, refresh };
