// Work board: what the staff are doing now (top-left on the Office view, dropdown elsewhere).
import { icon } from '../icons.js';
import { $, $$, esc, api, S, toast, keepScroll, personOf, av, when } from './core.js';

// ------------------------------------------------------------------ work board: what staff are doing now
// Office view: a panel in the top-left corner that folds to a slim bar. Other pages: a dropdown under
// the "working" count in the top bar. Chat windows only get one thin line, so the chat stays visible.
const WKEY = 'aio.workMin';
let workMin = false, workPop = false;
try { workMin = localStorage.getItem(WKEY) === '1'; } catch { /* private window: start open */ }
const nameOfStaff = (id) => (personOf(id) || { name: id }).name;
const since = (iso) => { const m = Math.floor((Date.now() - Date.parse(iso)) / 60000); return Number.isNaN(m) ? '' : m < 1 ? 'just now' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
function workLine(work) {
  if (!work.length) return '';
  if (work.length === 1) {
    const t = work[0];
    return `<div class="wstrip work one" data-task="${esc(t.id)}">${icon('clock')}<div class="sq"><b>${esc(nameOfStaff(t.staff))}:</b> ${esc(t.title || t.id)}<span class="now">${esc(t.step || 'Starting')}</span></div><button class="btn sm" data-stoptask="${esc(t.id)}">Stop</button></div>`;
  }
  return `<div class="wstrip work one link" data-work="open">${icon('clock')}<div class="sq"><b>${work.length} staff working:</b> ${esc(work.map((t) => nameOfStaff(t.staff)).join(', '))}</div><span class="more">Show</span></div>`;
}
function renderWork() {
  let el = $('#work');
  if (!el) { el = document.createElement('div'); el.id = 'work'; document.body.append(el); }
  const work = S.tasks || [], cut = S.interrupted || [], office = S.view === 'office';
  if (!work.length && !cut.length) workPop = false;
  el.hidden = !((work.length || cut.length) && (office || workPop));
  if (el.hidden) return;
  el.className = office ? `board${workMin ? ' min' : ''}` : 'pop';
  if (office) el.style.left = '';
  else { const r = $('#stat').getBoundingClientRect(); el.style.left = `${Math.max(8, Math.min(r.left - 10, innerWidth - 338))}px`; }
  const heads = [...new Set(work.map((t) => t.staff))].map(personOf).filter(Boolean).slice(0, 5).map((p) => av(p)).join('');
  const open = !office || !workMin;
  const label = [work.length ? `${work.length} working` : '', cut.length ? `${cut.length} interrupted` : ''].filter(Boolean).join(', ');
  keepScroll(el, `<div class="wkh" data-work="${office ? 'fold' : 'close'}" title="${office ? (open ? 'Fold' : 'Show the list') : 'Close'}"><i class="d ${work.length ? 'working' : 'waiting'}"></i><b>${label}</b><span class="heads">${heads}</span>${icon(office ? 'chevron-down' : 'x')}</div>`
    + (open ? `<div class="wkl">${work.map((t) => {
      const p = personOf(t.staff) || { name: t.staff }, asked = t.from && t.from !== 'pa' && t.from !== t.staff ? personOf(t.from) : null;
      return `<div class="wk" data-task="${esc(t.id)}">${p.colour ? av(p) : ''}<div class="sq"><div class="l1"><b>${esc(p.name)}</b><span class="faint">${since(t.created)}</span></div><div class="ti">${esc(t.title || t.id)}${asked ? ` <span class="faint">(asked by ${esc(asked.name)})</span>` : ''}</div><span class="now">${esc(t.step || 'Starting')}</span></div><button class="btn sm" data-stoptask="${esc(t.id)}">Stop</button></div>`;
    }).join('')}${cut.length ? `<div class="wkcut">Stopped by a restart</div>${cut.map((t) => {
      const p = personOf(t.staff) || { name: t.staff };
      return `<div class="wk cut">${p.colour ? av(p, 'grey') : ''}<div class="sq"><div class="l1"><b>${esc(p.name)}</b><span class="faint">${t.finished ? when(t.finished) : ''}</span></div><div class="ti">${esc(t.title || t.id)}</div></div><div class="wkb"><button class="btn sm ok" data-rerun="${esc(t.id)}">Run again</button><button class="btn sm" data-dismiss="${esc(t.id)}">Dismiss</button></div></div>`;
    }).join('')}` : ''}</div>` : ''), office ? 'board' : 'pop');
}
document.addEventListener('click', (e) => {
  const r = e.target.closest('[data-rerun],[data-dismiss]'); if (!r) return;
  r.disabled = true;
  const id = r.dataset.rerun || r.dataset.dismiss;
  api(`tasks/${encodeURIComponent(id)}/${r.dataset.rerun ? 'rerun' : 'dismiss'}`, 'POST')
    .then(() => { S.interrupted = (S.interrupted || []).filter((t) => t.id !== id); renderWork(); toast(r.dataset.rerun ? 'Started again' : 'Dismissed'); }, (er) => { r.disabled = false; toast(er.message, true); });
});

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-work],#stat');
  if (!t) { if (workPop && !e.target.closest('#work')) { workPop = false; renderWork(); } return; }
  if (!(S.tasks || []).length && !(S.interrupted || []).length) { toast('Nobody is working on a task right now'); return; }
  const want = t.id === 'stat' ? 'toggle' : t.dataset.work;
  if (S.view === 'office') workMin = want === 'open' ? false : !workMin;
  else workPop = want === 'open' ? true : want === 'close' ? false : !workPop;
  try { localStorage.setItem(WKEY, workMin ? '1' : '0'); } catch { /* not saved, fine */ }
  renderWork();
});


export { WKEY, workMin, workPop, nameOfStaff, since, workLine, renderWork };
