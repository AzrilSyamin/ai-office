// Chat dock and chat windows: open, send, live streaming, full screen.
import { icon } from '../icons.js';
import { markdown } from '../markdown.js';
import { $, $$, esc, api, S, V, saveView, pa, av, MGR, toast, keepScroll, personOf } from './core.js';
import { pendingOks } from './approvals.js';
import { fitOffice } from './office.js';
import { workLine, renderWork } from './work.js';

// ------------------------------------------------------------------ chats (dock + windows)
// Each message runs Claude Code on the user's own account (in the office folder for the PA,
// in staff/<id>/ for a staff). Replies stream in over the live connection.
const C = {}; // id -> { messages, running, loaded, unread }
const chatOf = (id) => (C[id] = C[id] || { messages: [], running: false, loaded: false, unread: 0 });
const resetChats = () => { for (const k of Object.keys(C)) delete C[k]; };
const RING = { working: 'var(--green)', sleeping: 'var(--grey)', waiting: 'var(--amber)' };
const SLAB = { working: 'Working', sleeping: 'Sleeping', waiting: 'Waiting for OK' };

async function openChat(id, draft) {
  if (!personOf(id)) return;
  V.min = V.min.filter((x) => x !== id);
  V.open = [id, ...V.open.filter((x) => x !== id)];
  const c = chatOf(id); c.unread = 0;
  saveView(); renderChats();
  if (!c.loaded) { const h = await api(`chat/${id}`).catch(() => null); if (h) { c.messages = h.messages; c.running = h.running; c.loaded = true; renderChats(); } }
  const ta = $(`.win[data-win="${id}"] textarea`);
  if (ta) { if (draft) { ta.value = draft; ta.setSelectionRange(draft.length, draft.length); } ta.focus(); }
}
function closeChat(id) { V.open = V.open.filter((x) => x !== id); V.min = V.min.filter((x) => x !== id); if (V.full === id) V.full = ''; saveView(); renderChats(); }
function toggleMin(id) { V.min = V.min.includes(id) ? V.min.filter((x) => x !== id) : [...V.min, id]; if (!V.min.includes(id)) chatOf(id).unread = 0; saveView(); renderChats(); }

async function sendChat(id, text) {
  const t = String(text || '').trim(); if (!t) return;
  await openChat(id);
  try { const r = await api(`chat/${id}`, 'POST', { text: t }); chatOf(id).running = true; if (r.queued) toast(`${personOf(id).name} will read it right after this reply`); renderChats(); return true; } catch (e) { toast(e.message, true); return false; }
}

function msgHtml(id, m) {
  const time = m.at ? new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  if (m.from === 'boss') return `<div class="bm me">${esc(m.text)}<span class="t">${time}</span></div>`;
  if (m.from === 'system') {
    if (m.kind === 'error') return `<div class="wact err">${icon('circle-alert')}${esc(m.text)}</div>`;
    if (m.kind === 'new') return `<div class="wnew">${esc(m.text)}${time ? `, ${time}` : ''}</div>`;
    return `<div class="wact">${icon(m.done ? 'check' : 'chevron-right')}${esc(m.text)}</div>`;
  }
  return `<div class="bm">${linkPaths(markdown(m.text))}<span class="t">${time}</span></div>`;
}

// File paths in a reply (in backticks) become links: a click opens the file on this computer, like a
// double-click. The server only opens files inside the office or a linked folder.
const unesc = (h) => h.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function isPath(t) {
  if (/^[A-Za-z]:[\\/]/.test(t) || /^\\\\[^\\]/.test(t)) return true; // C:\... or \\server\...
  const roots = [S.office.folder, ...(S.linked || []).map((l) => l.path)].filter(Boolean);
  if (t.startsWith('/')) return roots.some((r) => t === r || t.startsWith(`${r}/`));
  return /^(projects|inbox|staff|tasks|approvals)[\\/][^\s]/.test(t); // relative to the office folder
}
function linkPaths(html) {
  return html.replace(/<code>([^<]{3,400})<\/code>/g, (all, inner) => (isPath(unesc(inner).trim()) ? `<a class="fpath" data-open="${inner}" title="Open this file">${icon('file-text')}${inner}</a>` : all));
}

// What is happening right now in a chat: the step in plain words, seconds so far, and the
// answer as it is being written. Updated on its own, many times a second, without redrawing the chat.
function renderLive(id, keepScroll) {
  const w = $(`.win[data-win="${id}"]`); if (!w) return;
  const el = $('.live', w), body = $('.wb', w), c = chatOf(id), p = personOf(id);
  if (!el || !p) return;
  const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 60;
  if (!c.running) { el.innerHTML = ''; return; }
  const live = c.live || {};
  const secs = c.since ? Math.max(0, Math.round((Date.now() - c.since) / 1000)) : 0;
  el.innerHTML = `${live.text ? `<div class="bm streaming">${markdown(live.text)}<span class="caret"></span></div>` : ''}
    <div class="typing"><span class="dots"><i></i><i></i><i></i></span><span class="step">${esc(live.step || `${p.name} is starting`)}</span><span class="secs">${secs}s</span><button class="btn sm" data-stop="${esc(id)}">Stop</button></div>`;
  if (atEnd || keepScroll) body.scrollTop = body.scrollHeight;
}
setInterval(() => { for (const [id, c] of Object.entries(C)) if (c.running && c.since) { const el = $(`.win[data-win="${id}"] .live .secs`); if (el) el.textContent = `${Math.round((Date.now() - c.since) / 1000)}s`; } }, 1000);

function renderChats() {
  let dock = $('#dock'), wins = $('#wins');
  if (!dock) { dock = document.createElement('div'); dock.id = 'dock'; document.body.append(dock); }
  if (!wins) { wins = document.createElement('div'); wins.id = 'wins'; document.body.append(wins); }
  const people = [personOf('pa'), ...S.staff];
  V.open = V.open.filter((id) => personOf(id));
  const maxWin = Math.max(1, Math.floor((innerWidth - 90 - (S.okOpen ? 380 : 0)) / 340));
  const shown = V.open.slice(0, maxWin);

  dock.innerHTML = people.map((p) => {
    const st = (S.status.people[p.id] || {}).status || 'sleeping', c = chatOf(p.id);
    return `<div class="head ${shown.includes(p.id) ? 'open' : ''} ${c.running ? 'busy' : ''}" data-chat="${esc(p.id)}" style="--ring:${RING[st]}">${av(p)}${c.unread ? `<span class="ub">${c.unread}</span>` : ''}${p.id === 'pa' ? '<span class="mstar"><img src="assets/emoji/star.png" alt=""></span>' : ''}<span class="nmtip">${esc(p.name)}${p.id === 'pa' ? ' (Manager)' : ''} . ${SLAB[st]}</span></div>`;
  }).join('');

  // keep windows (and what the boss is typing) between renders
  for (const w of $$('.win', wins)) if (!shown.includes(w.dataset.win)) w.remove();
  shown.forEach((id, i) => {
    let w = $(`.win[data-win="${id}"]`, wins);
    if (!w) {
      w = document.createElement('div'); w.className = 'win'; w.dataset.win = id;
      w.innerHTML = `<div class="wh" data-min="${esc(id)}"></div><div class="wstrips"></div><div class="wb"></div>
        <div class="wf"><div class="box"><textarea rows="1" placeholder="Message ${esc(personOf(id).name)}..."></textarea><button class="btn pri send" title="Send">${icon('arrow-up')}</button></div>
        ${id !== 'pa' ? `<div class="cc">${icon('eye')}${esc(pa().name)} gets a summary of this chat</div>` : ''}</div>`;
      const ta = $('textarea', w);
      const send = async () => { const t = ta.value; if (!t.trim()) return; ta.value = ''; ta.style.height = ''; if (!(await sendChat(id, t))) ta.value = t; };
      ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
      ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(120, ta.scrollHeight)}px`; };
      $('.send', w).onclick = send;
    }
    if (wins.children[i] !== w) wins.insertBefore(w, wins.children[i] || null);
    const p = personOf(id), c = chatOf(id);
    const st = c.running ? 'working' : ((S.status.people[id] || {}).status || 'sleeping');
    w.classList.toggle('min', V.min.includes(id));
    w.classList.toggle('full', V.full === id);
    $('.wh', w).innerHTML = `${av(p)}<b>${esc(p.name)}</b>${id === 'pa' ? MGR : ''}<span class="badge ${st}" style="height:18px;font-size:11px"><i class="d ${st}"></i>${SLAB[st]}</span><div class="acts"><button class="ibtn" data-full="${esc(id)}" title="${V.full === id ? 'Exit full screen (Esc)' : 'Full screen'}">${icon(V.full === id ? 'minimize-2' : 'maximize')}</button><button class="ibtn" data-newchat="${esc(id)}" title="New conversation (${esc(p.name)} starts fresh; this chat stays above)">${icon('refresh-cw')}</button><button class="ibtn" data-min="${esc(id)}" title="Minimise">${icon('minus')}</button><button class="ibtn" data-close="${esc(id)}" title="Close">${icon('x')}</button></div>`;
    const waits = id === 'pa' ? [] : pendingOks().filter((a) => a.from === id);
    const work = id === 'pa' ? (S.tasks || []) : (S.tasks || []).filter((t) => t.staff === id || t.from === id); // their own work, and what they asked a colleague
    $('.wstrips', w).innerHTML = workLine(work) + waits.map((a) => `<div class="wstrip">${icon('hand')}<div class="sq"><b>Waiting for your OK</b>${esc(a.action)}</div><button class="btn sm ok" data-ok="${esc(a.id)}" data-d="approved">Approve</button><button class="btn sm" data-ok="${esc(a.id)}" data-d="rejected">Reject</button></div>`).join('');
    const body = $('.wb', w);
    const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 60;
    const prevTop = body.scrollTop;
    const first = !body.dataset.seen;
    const intro = id === 'pa' ? `${esc(p.name)} is your manager. Tell them what you need; they hand it to the right staff.` : `Direct chat with ${esc(p.name)} (${esc(p.role)}).`;
    const last = c.messages[c.messages.length - 1] || {};
    const sig = `${c.messages.length}|${last.at || ''}|${(last.text || '').length}|${intro}`;
    if (body.dataset.sig !== sig) { body.dataset.sig = sig; body.innerHTML = `<div class="wsys">${intro}</div>${c.messages.map((m) => msgHtml(id, m)).join('')}<div class="live"></div>`; }
    renderLive(id, atEnd || first);
    if (atEnd || first) { body.scrollTop = body.scrollHeight; body.dataset.seen = '1'; } else body.scrollTop = prevTop;
    $('textarea', w).placeholder = c.running ? `Message ${p.name}... (goes next, after this reply)` : `Message ${p.name}...`;
  });
  if (S.view === 'office') fitOffice();
  renderWork();
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-chat],[data-close],[data-min],[data-full],[data-stop],[data-ask],[data-newchat],[data-copy],[data-stoptask]');
  if (!t) return;
  if (t.dataset.chat) { const id = t.dataset.chat; if (V.open[0] === id && !V.min.includes(id)) closeChat(id); else openChat(id); }
  else if (t.dataset.full) { e.stopPropagation(); const id = t.dataset.full; V.full = V.full === id ? '' : id; if (V.full && !V.open.includes(id)) V.open = [id, ...V.open]; saveView(); renderChats(); }
  else if (t.dataset.close) { e.stopPropagation(); closeChat(t.dataset.close); }
  else if (t.dataset.min) { e.stopPropagation(); toggleMin(t.dataset.min); }
  else if (t.dataset.stop) api(`chat/${t.dataset.stop}/stop`, 'POST').catch((er) => toast(er.message, true));
  else if (t.dataset.stoptask) api(`tasks/${encodeURIComponent(t.dataset.stoptask)}/stop`, 'POST').then(() => toast('Task stopped'), (er) => toast(er.message, true));
  else if (t.dataset.newchat) { e.stopPropagation(); api(`chat/${t.dataset.newchat}/new`, 'POST').then(() => toast('New conversation started'), (er) => toast(er.message, true)); }
  else if (t.hasAttribute('data-copy')) {
    const code = t.parentElement.querySelector('code').textContent;
    const done = () => { t.textContent = 'Copied'; setTimeout(() => { t.textContent = 'Copy'; }, 1500); };
    if (navigator.clipboard) navigator.clipboard.writeText(code).then(done, () => toast('Could not copy. Select the text instead.', true));
  }
  else if (t.dataset.ask) { const a = S.approvals.find((x) => x.id === t.dataset.ask); if (a) openChat(a.from, `About "${a.action}": `); }
});

export { C, chatOf, resetChats, openChat, closeChat, toggleMin, sendChat, msgHtml, renderLive, renderChats };
