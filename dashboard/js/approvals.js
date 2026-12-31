// Approvals drawer: "Needs your OK".
import { icon } from '../icons.js';
import { $, $$, esc, S, av, staffById, when, keepScroll } from './core.js';

// ------------------------------------------------------------------ approvals drawer
const pendingOks = () => S.approvals.filter((a) => a.status === 'pending');
function renderOkButton() {
  const b = $('#okStat'); if (!b) return;
  const n = pendingOks().length;
  b.className = `okbtn${S.okOpen ? ' on' : ''}${n ? '' : ' clear'}`;
  b.innerHTML = n ? `${icon('hand')}<b>${n}</b> need your OK${icon(S.okOpen ? 'chevron-right' : 'chevron-left')}`
    : `${icon('check')}All clear${icon(S.okOpen ? 'chevron-right' : 'chevron-left')}`;
}
function okItem(a) {
  const who = staffById(a.from);
  const done = a.status !== 'pending';
  return `<div class="oki ${done ? 'done' : ''}">
    <div class="okh2">${who ? av(who) : ''}<b>${esc(who ? who.name : a.from)}</b><span class="faint">${when(a.created)}</span>${a.project ? `<span class="proj">${esc(a.project)}</span>` : ''}</div>
    <div class="okq">${esc(a.action)}</div>${a.details ? `<div class="okc">${esc(a.details)}</div>` : ''}
    ${a.tool ? `<div class="okc faint">${done ? '' : `If you approve, ${esc(who ? who.name : a.from)} does it right away. `}Exact action: <span class="mono">${esc(a.tool)} ${esc(a.input || '')}</span></div>` : ''}
    ${done ? `<div class="okdone ${a.status}">${icon(a.status === 'approved' ? 'check' : 'x')}${a.status === 'approved' ? 'Approved' : 'Rejected'} ${when(a.decided)}${a.used ? `, done ${when(a.used)}` : ''}</div>`
    : `<div class="okb"><button class="btn ok" data-ok="${esc(a.id)}" data-d="approved">${icon('check')}Approve</button><button class="btn" data-ok="${esc(a.id)}" data-d="rejected">${icon('x')}Reject</button>${who ? `<button class="btn ghost" style="margin-left:auto" data-ask="${esc(a.id)}">${icon('message-circle')}Ask</button>` : ''}</div>`}
  </div>`;
}
function renderOk() {
  document.body.classList.toggle('ok-open', S.okOpen);
  const n = pendingOks().length;
  // newest decision first; only what still needs the boss stays on the first tab
  const decided = S.approvals.filter((a) => a.status !== 'pending').sort((a, b) => String(b.decided || '').localeCompare(String(a.decided || '')));
  const tab = S.okTab || 'waiting';
  const body = tab === 'waiting'
    ? (n ? pendingOks().map(okItem).join('') : `<div class="okempty">${icon('party-popper')}All clear. Nothing waiting for you.</div>`)
    : (decided.length ? decided.slice(0, 100).map(okItem).join('') + (decided.length > 100 ? `<div class="okempty">Showing the latest 100. All decisions are kept in approvals/.</div>` : '') : `<div class="okempty">${icon('clock')}No decisions yet.</div>`);
  keepScroll($('#okDrawer'), `<div class="okhead"><span class="okicon">${icon('hand')}</span>Needs your OK<span class="okn ${n ? '' : 'zero'}">${n}</span><button class="ibtn" data-oktoggle title="Close">${icon('x')}</button></div>
    <div class="oktabs"><div class="seg"><button class="${tab === 'waiting' ? 'on' : ''}" data-oktab="waiting">Waiting <span>${n}</span></button><button class="${tab === 'history' ? 'on' : ''}" data-oktab="history">History <span>${decided.length}</span></button></div></div>
    <div class="okbody">${body}</div>`, tab);
  $$('[data-oktab]', $('#okDrawer')).forEach((b) => { b.onclick = () => { S.okTab = b.dataset.oktab; renderOk(); }; });
  renderOkButton();
}


export { pendingOks, renderOkButton, renderOk };
