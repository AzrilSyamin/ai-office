// AI Office dashboard: top bar, routing, the main render loop, live updates and start-up.
// Every view lives in its own module next to this file.
import { icon } from '../icons.js';
import { KEY, $, $$, esc, api, S, V, views, load, saveView, pa, personOf, toast, act, setRender, refresh } from './core.js';
import { THEME_KEY, themeNow, setTheme, toggleTheme, onSystemThemeChange } from './theme.js';
import { renderOk } from './approvals.js';
import { renderOffice, draw3d, resetWalks, fitOffice, zoomAt } from './office.js';
import { renderStaff, docToolsLine } from './staff.js';
import { renderProjects } from './projects.js';
import { renderInbox } from './inbox.js';
import { renderSettings } from './settings.js';
import { chatOf, resetChats, openChat, closeChat, renderLive, renderChats } from './chat.js';
import { renderWork } from './work.js';
import { renderUsage } from './usage.js';

// ------------------------------------------------------------------ top bar + routing
function renderTop() {
  $('#company').textContent = S.office.company;
  document.title = `${S.office.company}: AI Office`;
  const newIn = S.inbox.filter((x) => x.status === 'new').length;
  const activeP = S.projects.filter((p) => p.status !== 'done').length;
  const tabs = [['office', 'layout-grid', 'Office', ''], ['staff', 'users', 'Staff', S.staff.length],
    ['projects', 'folder', 'Projects', activeP || ''], ['inbox', 'inbox', 'Inbox', newIn || '']];
  $('#tabs').innerHTML = tabs.map(([v, ic, label, n]) => `<button class="tab ${S.view === v ? 'on' : ''}" data-go="${v}">${icon(ic)}${label}${n !== '' ? ` <span class="n ${v === 'inbox' ? 'warn' : ''}">${n}</span>` : ''}</button>`).join('');
  const st = Object.values(S.status.people);
  const cnt = (k) => st.filter((x) => x.status === k).length;
  $('#stat').innerHTML = `<span class="d working" style="background:#4ADE80"></span><b>${cnt('working')}</b> working <span class="d" style="background:rgba(255,255,255,.55);margin-left:8px"></span><b>${cnt('sleeping')}</b> sleeping${cnt('waiting') ? ` <span class="d" style="background:#FFB020;margin-left:8px"></span><b>${cnt('waiting')}</b> waiting` : ''}`;
  $('#where').textContent = location.host;
  $('#theme').innerHTML = icon(themeNow() === 'dark' ? 'sun' : 'moon');
  $('#theme').title = themeNow() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  $('#theme').onclick = () => { toggleTheme(); renderTop(); };
  $('#gear').innerHTML = icon('settings');
}

function renderSub() {
  const t = {
    office: `<span class="livebadge"><i class="d working"></i>Live</span><span class="legend2"><span><i class="d working"></i>Working</span><span><i class="d sleeping"></i>Sleeping</span><span><i class="d waiting"></i>Waiting for OK</span></span>
      <span class="faint" style="margin-left:10px">Click anyone to chat. Drag to move, scroll to zoom.</span>
      <div class="zoom"><button class="ibtn" id="zOut" title="Zoom out">${icon('minus')}</button><span id="zPct">${Math.round(V.zoom * 100)}%</span><button class="ibtn" id="zIn" title="Zoom in">${icon('plus')}</button><button class="ibtn" id="zFit" title="Fit to screen">${icon('maximize')}</button></div>`,
    staff: `<b>Team</b><span class="muted">${esc(pa().name)} + ${S.staff.length} staff. Changes save to each staff's CLAUDE.md.</span>`,
    projects: `<b>Projects</b><span class="muted">One folder per project, each with its own notes that staff read before working.</span>`,
    inbox: `<b>Inbox</b><span class="muted">Customer requests waiting for your team. One file each in inbox/.</span>`,
    settings: `<b>Settings</b><span class="muted">Saved in office.json in your office folder.</span>`,
  };
  $('#sub').innerHTML = t[S.view];
  if (S.view === 'office') {
    $('#zIn').onclick = () => zoomAt(V.zoom * 1.25);
    $('#zOut').onclick = () => zoomAt(V.zoom / 1.25);
    $('#zFit').onclick = () => { V.zoom = 1; V.panX = 0; V.panY = 0; fitOffice(true); };
  }
}

function go(view) {
  if (!views.includes(view)) view = 'office';
  S.view = view;
  if (location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
  render();
}

function render() {
  renderTop(); renderSub();
  const main = $('#views');
  if (!$('.view', main)) main.innerHTML = views.map((v) => `<section class="view" id="v-${v}"></section>`).join('');
  $$('.view', main).forEach((el) => el.classList.toggle('on', el.id === `v-${S.view}`));
  ({ office: renderOffice, staff: renderStaff, projects: renderProjects, inbox: renderInbox, settings: renderSettings })[S.view]();
  renderOk();
  renderChats();
  renderUsage();
}

window.addEventListener('resize', () => renderChats());

// ------------------------------------------------------------------ events
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-go],[data-oktoggle],#okStat,[data-ok]');
  if (!t) return;
  if (t.dataset.go) go(t.dataset.go);
  else if (t.id === 'okStat' || t.hasAttribute('data-oktoggle')) { S.okOpen = !S.okOpen; renderOk(); renderChats(); }
  else if (t.dataset.ok) {
    t.disabled = true;
    act(() => api(`approvals/${encodeURIComponent(t.dataset.ok)}/decide`, 'POST', { decision: t.dataset.d }), t.dataset.d === 'approved' ? 'Approved. The staff will see it.' : 'Rejected.')
      .then(() => refresh(['approvals']), () => { t.disabled = false; });
  }
});
window.addEventListener('hashchange', () => go(location.hash.slice(1)));
window.addEventListener('beforeunload', (e) => { if (S.dirty.size) { e.preventDefault(); e.returnValue = ''; } });

document.addEventListener('click', (e) => {
  const f = e.target.closest('a.fpath[data-open]');
  if (f) { e.preventDefault(); api('open', 'POST', { path: f.dataset.open }).then((r) => toast(r.how === 'reveal' ? 'Shown in its folder (it is a program, so it was not run)' : 'Opening on your computer'), (er) => toast(er.message, true)); }
});

setInterval(() => { if ($('#work') && !$('#work').hidden) renderWork(); renderUsage(); }, 30000);

function live() {
  let fails = 0, bar = null;
  const es = new EventSource(`/api/stream?key=${encodeURIComponent(KEY)}`);
  es.addEventListener('status', (e) => {
    S.status = JSON.parse(e.data);
    renderTop();
    if (S.view === 'office') renderOffice();
    if (S.view === 'staff' && $('#staffList')) renderStaff();
    renderChats();
  });
  es.addEventListener('chat', (e) => {
    const { id, msg } = JSON.parse(e.data);
    const c = chatOf(id);
    if (c.loaded) c.messages.push(msg);
    if (msg.from === id) c.live = { ...(c.live || {}), text: '' };
    const visible = V.open.slice(0, 8).includes(id) && !V.min.includes(id);
    if (!visible && msg.from !== 'boss') c.unread++;
    renderChats();
  });
  es.addEventListener('cleared', () => {
    resetChats();
    resetWalks();
    load().then(async () => {
      S.status = await api('status');
      await Promise.all(V.open.map(async (id) => { if (!personOf(id)) return; const h = await api(`chat/${id}`).catch(() => null); if (h) Object.assign(chatOf(id), { messages: h.messages, running: h.running, loaded: true }); }));
      render();
    });
  });
  es.addEventListener('doctools', (e) => { S.doctools = JSON.parse(e.data); const l = $('.dtline'); if (l) l.outerHTML = docToolsLine(); }); // in place: keeps unsaved edits
  es.addEventListener('usage', (e) => { S.usage = JSON.parse(e.data); renderUsage(); });
  es.addEventListener('tasks', (e) => { const act = JSON.parse(e.data); api('tasks').then((r) => { S.tasks = r.active.map((a) => ({ ...a, ...(r.list.find((t) => t.id === a.id) || {}) })); S.interrupted = r.interrupted || []; renderChats(); }).catch(() => {}); S.tasks = act; renderChats(); });
  es.addEventListener('chatlive', (e) => { const { id, step, text } = JSON.parse(e.data); const c = chatOf(id); c.live = { step, text }; if (c.running && !c.since) c.since = Date.now(); renderLive(id); });
  es.addEventListener('taskstep', (e) => {
    const x = JSON.parse(e.data);
    const t = (S.tasks || []).find((y) => y.id === x.id); if (t) t.step = x.step;
    for (const n of $$(`[data-task="${CSS.escape(x.id)}"] .now`)) n.textContent = x.step;
    if (S.view === 'office') draw3d();
  });
  es.addEventListener('chatstate', (e) => { const { id, running } = JSON.parse(e.data); const c = chatOf(id); c.running = running; c.since = running ? (c.since || Date.now()) : null; if (!running) c.live = null; renderChats(); });
  es.addEventListener('changed', (e) => {
    const areas = JSON.parse(e.data).map((a) => (a === 'office' ? ['office', 'staff'] : a === 'staff' ? ['staff', 'office'] : [a])).flat();
    refresh([...new Set(areas)].filter((a) => a !== 'events')).catch(() => {});
  });
  es.onopen = () => { fails = 0; if (bar) { bar.remove(); bar = null; load().then(render); } };
  es.onerror = () => {
    if (++fails >= 2 && !bar) { bar = document.createElement('div'); bar.className = 'offline'; bar.textContent = 'The office server stopped. Start it again from the office folder, then this page reconnects.'; document.body.append(bar); }
  };
}

// Escape leaves the full screen chat (unless a dialog is open on top).
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && V.full && !$('#modal').classList.contains('on')) { V.full = ''; saveView(); renderChats(); } });

// Follow the system setting, unless the boss picked a theme himself.
onSystemThemeChange((e) => {
  let saved = null; try { saved = localStorage.getItem(THEME_KEY); } catch { /* private mode */ }
  if (saved) return;
  setTheme(e.matches ? 'dark' : 'light', false);
  if (S.office) renderTop();
});

setRender(render);

(async () => {
  try { await load(); S.status = await api('status'); S.presets = await api('presets'); S.usage = await api('usage').catch(() => null); S.linked = await api('linked').catch(() => []); S.run = await api('run').catch(() => null); S.doctools = await api('doctools').catch(() => null); } catch (e) { document.body.innerHTML = `<div class="empty"><b>Cannot load the office</b>${esc(e.message)}</div>`; return; }
  const run = await api('chats').catch(() => ({ running: [] }));
  const tk = await api('tasks').catch(() => ({ active: [], list: [] }));
  S.tasks = tk.active.map((a) => ({ ...a, ...(tk.list.find((t) => t.id === a.id) || {}) }));
  S.interrupted = tk.interrupted || [];
  run.running.forEach((id) => { chatOf(id).running = true; });
  go(location.hash.slice(1) || 'office');
  await Promise.all(V.open.map(async (id) => { if (!personOf(id)) return; const h = await api(`chat/${id}`).catch(() => null); if (h) Object.assign(chatOf(id), { messages: h.messages, running: h.running, loaded: true }); }));
  renderChats();
  live();
})();
