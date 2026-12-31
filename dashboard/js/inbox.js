// Inbox view: customer requests waiting for the team.
import { icon } from '../icons.js';
import { $, $$, esc, api, S, pa, staffById, av, when, act, keepScroll, wireSplits, refresh } from './core.js';
import { sendChat } from './chat.js';

// ------------------------------------------------------------------ inbox
const TYPE_COL = { lead: '#7C3AED', order: '#0F766E', enquiry: '#2563EB', message: '#6B7082' };
function renderInbox() {
  const v = $('#v-inbox');
  if (!$('.split', v)) {
    v.innerHTML = `<div class="split">
      <div class="pane" style="flex:1 1 auto"><div class="ph"><h3>Customer queue</h3><span class="cnt" id="iCnt"></span><div class="acts"><button class="btn sm pri" id="iAdd">${icon('plus')}Add a request</button></div></div><div class="pb" id="inList"></div></div>
      <div class="gutter" data-side="next" data-key="inbox"></div>
      <div class="pane" style="flex:0 0 380px" id="inSide"></div></div>`;
    wireSplits(v);
    $('#iAdd').onclick = () => { S.sel.inbox = 'new'; renderInbox(); };
  }
  $('#iCnt').textContent = `${S.inbox.length} request${S.inbox.length === 1 ? '' : 's'}`;
  keepScroll($('#inList'), S.inbox.length ? `<table><thead><tr><th>Ticket</th><th>Type</th><th>From</th><th>Source</th><th>Request</th><th>Who</th><th>Status</th><th>Received</th></tr></thead><tbody>
    ${S.inbox.map((x) => { const w = staffById(x.assigned); return `<tr data-i="${esc(x.id)}" class="${S.sel.inbox === x.id ? 'sel' : ''}"><td class="mono">#${esc(x.ticket)}</td>
      <td><span style="color:${TYPE_COL[x.type] || 'var(--muted)'};font-weight:600">${esc(x.type || 'message')}</span></td><td>${esc(x.from)}</td><td class="muted">${esc(x.source)}</td>
      <td style="max-width:280px">${esc((x.text || '').split('\n')[0])}</td><td>${w ? `<span class="who">${av(w)}${esc(w.name)}</span>` : '<span class="faint">-</span>'}</td>
      <td><span class="badge ${esc(x.status)}">${esc(x.status || 'new')}</span></td><td class="muted">${when(x.received)}</td></tr>`; }).join('')}</tbody></table>`
    : `<div class="empty"><b>The inbox is empty</b>Add a request by hand, or ask Claude to connect email, WhatsApp or your shop so requests arrive here by themselves.</div>`, 'list');
  $$('#inList tr[data-i]').forEach((tr) => { tr.onclick = () => { S.sel.inbox = tr.dataset.i; renderInbox(); }; });
  if (!S.dirty.has('inbox')) renderInboxSide();
}

function renderInboxSide() {
  const f = $('#inSide');
  const x = S.inbox.find((i) => i.id === S.sel.inbox);
  if (!x) {
    keepScroll(f, `<div class="ph"><h3>Add a request</h3></div>
      <div class="pb form" id="nf">
        <div class="grid2"><div><label class="lbl">Type</label><select class="in" name="type">${['enquiry', 'order', 'lead', 'message'].map((t) => `<option>${t}</option>`).join('')}</select></div>
        <div><label class="lbl">Source</label><select class="in" name="source">${['whatsapp', 'email', 'phone', 'walk-in', 'manual'].map((t) => `<option>${t}</option>`).join('')}</select></div></div>
        <label class="lbl">From</label><input class="in" name="from" maxlength="80" placeholder="Customer name">
        <label class="lbl">Request</label><textarea class="in" name="text" rows="6" placeholder="Paste the customer's message"></textarea>
        <div class="arcnote" style="margin:16px 0 0">${icon('plug')}<div>Want email, WhatsApp, your shop or a webhook to add requests here by themselves? Ask Claude in the office folder: <i>"connect my Gmail enquiries to the inbox"</i>.</div></div>
      </div>
      <div class="formfoot"><button class="btn pri" id="nAdd">${icon('plus')}Add to queue</button></div>`, 'new');
    $('#nf').oninput = () => S.dirty.add('inbox');
    $('#nAdd').onclick = () => {
      const val = (n) => $(`#nf [name=${n}]`).value;
      act(() => api('inbox', 'POST', { type: val('type'), source: val('source'), from: val('from'), text: val('text') }), `Added. Ask ${pa().name} to check the inbox.`)
        .then((it) => { S.dirty.delete('inbox'); S.sel.inbox = it.id; return refresh(['inbox']); });
    };
    return;
  }
  keepScroll(f, `<div class="ph"><span class="mono">#${esc(x.ticket)}</span><h3>${esc(x.from)}</h3><span class="badge ${esc(x.status)}">${esc(x.status)}</span><div class="acts"><button class="ibtn" data-x title="Close">${icon('x')}</button></div></div>
    <div class="pb form">
      <div class="grid2"><div><label class="lbl">Who handles it</label><select class="in" id="iWho"><option value="">Not assigned</option>${S.staff.map((s) => `<option value="${esc(s.id)}" ${x.assigned === s.id ? 'selected' : ''}>${esc(s.name)} (${esc(s.role)})</option>`).join('')}</select></div>
      <div><label class="lbl">Status</label><select class="in" id="iSt">${['new', 'working', 'waiting', 'done'].map((t) => `<option ${x.status === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
      <label class="lbl">${esc(x.type)} from ${esc(x.source)}, ${when(x.received)}</label>
      <div class="pre" style="border:1px solid var(--line2);border-radius:var(--r)">${esc(x.text)}</div>
      <label class="lbl">File</label><div class="mono muted">inbox/${esc(x.id)}.md</div>
    </div>
    <div class="formfoot"><button class="btn pri" id="iAsk">${icon('message-circle')}Ask ${esc(pa().name)} to handle it</button></div>`, x.id);
  $('#iAsk').onclick = () => sendChat('pa', `Please handle inbox item #${x.ticket} from ${x.from} (inbox/${x.id}.md).`);
  const save = () => act(() => api(`inbox/${encodeURIComponent(x.id)}`, 'PUT', { assigned: $('#iWho').value, status: $('#iSt').value }), 'Saved').then(() => refresh(['inbox']));
  $('#iWho').onchange = save; $('#iSt').onchange = save;
  $('[data-x]', f).onclick = () => { S.sel.inbox = null; renderInbox(); };
}


export { renderInbox };
