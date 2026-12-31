// Usage bar (bottom left): plan limits and tokens.
import { icon } from '../icons.js';
import { $, $$, esc, S, pa, nameOf, when } from './core.js';

// ------------------------------------------------------------------ usage: plan limits and tokens (bottom left)
// Every dashboard run reports the account's 5-hour and weekly limits and its own tokens; the server keeps the latest.
let usageOpen = false;
const fmtN = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));
const fmtUsd = (n) => `$${n < 10 ? n.toFixed(2) : Math.round(n)}`;
const until = (iso) => { const m = Math.round((Date.parse(iso) - Date.now()) / 60000); if (!(m > 0)) return 'now'; const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`; };
const level = (pct) => (pct >= 95 ? 'red' : pct >= 80 ? 'amber' : 'ok');
function renderUsage() {
  let el = $('#usage');
  if (!el) { el = document.createElement('div'); el.id = 'usage'; document.body.append(el); el.addEventListener('click', (e) => { if (e.target.closest('.ubar')) { usageOpen = !usageOpen; renderUsage(); } }); }
  const u = S.usage || {}, L = u.limits || {}, five = L.five_hour, week = L.seven_day, today = (u.today || { tokens: 0, cost: 0, people: {} });
  const meter = (label, w) => (w ? `<span class="um ${level(w.used)}"><b>${label}</b><i><s style="width:${Math.min(100, w.used)}%"></s></i>${w.used}%</span>` : '');
  const worst = Math.max(five ? five.used : 0, week ? week.used : 0);
  const bar = `<div class="ubar ${level(worst)}${usageOpen ? ' open' : ''}" title="Claude plan use. Click for details.">${five || week ? meter('5h', five) + meter('Week', week) : '<span class="faint">Plan use shows after the first chat or task</span>'}${five && five.resets ? `<span class="faint">resets ${until(five.resets)}</span>` : ''}<span class="sep2"></span><span>Today <b>${fmtN(today.tokens)}</b> tokens</span>${icon('chevron-down')}</div>`;
  let panel = '';
  if (usageOpen) {
    const lim = (label, w) => (w ? `<div class="ul"><div class="ulh"><b>${label}</b><span>${w.used}% used</span><span class="faint">${w.resets ? `resets in ${until(w.resets)}` : ''}</span></div><i class="${level(w.used)}"><s style="width:${Math.min(100, w.used)}%"></s></i></div>` : '');
    const rows = (t) => Object.entries(t.people || {}).sort((a, b) => b[1].tokens - a[1].tokens).map(([id, p]) => `<tr><td>${esc(nameOf(id === 'pa' ? '' : id) || pa().name)}</td><td>${p.runs}</td><td>${fmtN(p.tokens)}</td><td>${fmtUsd(p.cost)}</td></tr>`).join('') || '<tr><td colspan="4" class="faint">Nothing yet</td></tr>';
    const table = (title, t) => `<div class="ut"><div class="uth"><b>${title}</b><span>${fmtN(t.tokens || 0)} tokens, ${fmtUsd(t.cost || 0)}</span></div><table><tr><th>Who</th><th>Runs</th><th>Tokens</th><th>Cost</th></tr>${rows(t)}</table></div>`;
    panel = `<div class="upanel">
      ${five || week ? `${lim('5-hour limit', five)}${lim('Weekly limit', week)}<div class="faint unote">For your whole Claude account. Last updated ${L.at ? when(L.at) : 'never'} (updates when someone works).</div>` : '<div class="faint unote">Plan limits show after the first chat or staff task.</div>'}
      ${table('Today', today)}${table('Last 7 days', u.week || {})}
      <div class="faint unote">Counts chats and staff tasks run from this dashboard. Cost is the API price; on a Claude subscription you are not billed this.</div></div>`;
  }
  el.innerHTML = panel + bar;
}

export { renderUsage };
