// Settings view: general, AI providers, add-ons, office key/API, linked folders, clean up.
import { icon } from '../icons.js';
import { KEY, $, $$, esc, api, S, pa, nameOf, act, toast, keepScroll, wireSplits } from './core.js';
import { providerModal, wireProviders } from './providers.js';

// ------------------------------------------------------------------ settings
function renderSettings() {
  const nav = [['general', 'info', 'General'], ['providers', 'bot', 'AI providers'], ['addons', 'plug', 'Add-ons'], ['api', 'file-text', 'Office key and API'], ['linked', 'folder-open', 'Linked folders'], ['cleanup', 'trash-2', 'Clean up']];
  const CLEAN = [
    ['activity', true, 'Live activity log', 'Who worked on what (.office/events.jsonl). The office starts quiet again.'],
    ['chats', true, 'Dashboard chats', 'All chat windows and their Claude conversations (.office/chats/). Everyone starts fresh.'],
    ['summaries', true, `Staff chat summaries for ${pa().name}`, '.office/staff-chats.md is reset to empty.'],
    ['inbox', false, 'Inbox items', 'Every customer request in inbox/.'],
    ['approvals', false, 'Approvals', 'Waiting and decided approvals in approvals/.'],
    ['tasks', false, 'Task history', 'Finished and stopped tasks in tasks/ (running ones are stopped first by you).'],
    ['projects', false, 'Projects', 'Every project folder in projects/, with its files and notes.'],
    ['staffFiles', false, 'Staff work files', "Files staff made in their folders (quotes, drafts, price lists). Their job description and rules stay."],
  ];
  const inv = (S.office.addons || {})['invois-online'];
  const body = {
    providers: `<h3 style="margin-bottom:6px">AI providers</h3>
      <p class="muted" style="line-height:1.6;margin-bottom:14px">Each person can run on Claude (your Claude Code login) or on any provider you add here. Keys are saved in <span class="mono">.office/providers.json</span> on this computer only. Pick a provider for each person on the Staff page.</p>
      <div id="provList" class="muted">Loading...</div>
      <div style="display:flex;gap:8px;margin-top:14px;align-items:center"><button class="btn pri" id="provAdd">${icon('plus')}Add provider</button></div>
      <div class="faint" style="font-size:11.5px;margin-top:10px;line-height:1.6">Anthropic-compatible: Claude, DeepSeek, any gateway that speaks the Anthropic Messages API. OpenAI-compatible: OpenAI, OpenRouter, Gemini, Ollama, any gateway that speaks OpenAI Chat Completions. OpenAI-compatible providers go through a small translation server that runs inside AI Office on this computer.</div>`,
    general: `<h3 style="margin-bottom:12px">General</h3><div class="kv">
      <span class="muted">Company</span><span>${esc(S.office.company)}</span>
      <span class="muted">Manager</span><span>${esc(pa().name)}</span>
      <span class="muted">Office folder</span><span class="mono">${esc(S.office.folder)}</span>
      <span class="muted">Dashboard</span><span class="mono">http://${esc(location.host)}</span></div>
      <p class="muted" style="margin-top:16px;line-height:1.6">To change the company or manager's name, ask Claude in the office folder, for example <i>"rename the company to Kedai Ali Sdn Bhd"</i>. Everything is plain files: OFFICE.md explains each one.</p>`,
    addons: `<div class="featured"><div class="fhead"><img src="assets/invois-icon.png" alt=""><div><h2>invois.online</h2><div class="muted">Real quotations, invoices and payments for your sales and finance staff. Made by the team behind AI Office.</div></div></div>
      <div class="fbody">${inv && inv.enabled ? `Turned on for: <b>${(inv.staff || []).map((id) => esc(nameOf(id))).join(', ') || 'no staff yet'}</b>.<br>Not logged in yet? Ask ${esc(pa().name)} in chat: <i>"log in to invois.online"</i>, and sign in in your browser.
        <h3 style="margin:18px 0 6px">Actions that leave your office</h3>
        <p class="muted" style="line-height:1.6;margin-bottom:10px">Ask me first: the staff asks in Needs your OK, and does it right after you approve. Always allow: the staff does it without asking.</p>
        <div id="actList" class="muted">Loading...</div>`
      : `Not connected. Free plan: 60 documents a month. To connect, ask Claude in the office folder: <i>"connect the invois.online MCP for my sales and finance staff"</i>.`}</div>
      <div class="ffoot"><a class="btn inv" href="https://invois.online/?ref=ai-office" target="_blank" rel="noopener">Create free account</a></div></div>
      <p class="muted" style="margin-top:20px;line-height:1.6">More: email, WhatsApp, your shop, any API. Ask Claude in the office folder, for example <i>"connect my Gmail enquiries to the inbox"</i> or <i>"let Siti send WhatsApp messages"</i>.</p>`,
    api: `<h3 style="margin-bottom:8px">Office key and local API</h3>
      <p class="muted" style="line-height:1.6;margin-bottom:12px">Scripts and connectors you set up can add inbox items, ask for approvals and log activity while the dashboard runs. Every call needs the office key. It only works on this computer.</p>
      <div class="kv"><span class="muted">Office key</span><span><span class="mono" id="keyV">••••••••••••••••</span> <button class="btn sm" id="keyShow">Show</button></span></div>
      <div class="pre mono" style="background:var(--line2);border-radius:var(--r);margin-top:14px">curl -X POST http://${esc(location.host)}/api/inbox \\
  -H "X-Office-Key: &lt;office key&gt;" -H "Content-Type: application/json" \\
  -d '{"from":"Kedai Ali","source":"webhook","type":"order","text":"50 t-shirts, size L"}'</div>
      <p class="muted" style="margin-top:12px">All calls are listed in OFFICE.md. Keep the key secret.</p>`,
    linked: `<h3 style="margin-bottom:6px">Linked folders</h3>
      <p class="muted" style="line-height:1.6;margin-bottom:14px;max-width:720px">${esc(pa().name)} and the staff can only touch files in the office folder, plus the folders you link here. Everything else on this computer stays off limits. Link only what they need, for example your shop's website folder or a documents folder.</p>
      <div id="lkList" class="muted">Loading...</div>
      <div style="display:grid;grid-template-columns:200px 1fr auto;gap:8px;max-width:820px;margin-top:14px;align-items:end">
        <div><label class="lbl">Name</label><input class="in" id="lkLabel" placeholder="Company documents" maxlength="60"></div>
        <div><label class="lbl">Full folder path</label><input class="in mono" id="lkPath" placeholder="D:\\Kedai Ali\\documents"></div>
        <button class="btn pri" id="lkAdd" style="height:32px">${icon('plus')}Link</button></div>
      <p class="faint" style="font-size:11.5px;margin-top:8px">Windows: in File Explorer, click the address bar and copy. Mac: right-click the folder while holding Option, then "Copy as Pathname". A project can also have its own linked folder (Projects, then the project).</p>`,
    cleanup: `<h3 style="margin-bottom:6px">Clean up</h3>
      <p class="muted" style="line-height:1.6;margin-bottom:14px">Clear test or old data. Your team stays as it is: ${esc(pa().name)}'s instructions, every staff's job, rules and settings, and office.json are never touched.</p>
      <div style="display:flex;flex-direction:column;gap:10px;max-width:640px">${CLEAN.map(([k, on, l, d]) => `<label style="display:flex;gap:10px;align-items:flex-start;line-height:1.45"><input type="checkbox" name="cl" value="${k}" ${on ? 'checked' : ''} style="margin-top:3px"><span><b style="font-weight:600">${esc(l)}</b><br><span class="muted">${esc(d)}</span></span></label>`).join('')}</div>
      <div class="arcnote" style="margin:16px 0 0;max-width:640px">${icon('circle-alert')}<div>Cleared files cannot be brought back. Tip: copy the office folder first if you might need them.</div></div>
      <label class="lbl">Type <b>CLEAR</b> to confirm</label>
      <div style="display:flex;gap:8px;max-width:640px"><input class="in" id="clConf" autocomplete="off" style="max-width:200px"><button class="btn dangerSolid" id="clGo" disabled>${icon('trash-2')}Clear selected</button></div>`,
  };
  keepScroll($('#v-settings'), `<div class="split"><div class="pane" style="flex:0 0 220px"><div class="pb" style="padding:8px">${nav.map(([k, ic, l]) => `<button class="snav ${S.settings === k ? 'on' : ''}" data-s="${k}">${icon(ic)}${l}</button>`).join('')}</div></div>
    <div class="gutter" data-side="prev" data-key="settings"></div><div class="pane" style="flex:1 1 auto"><div class="pb" style="padding:20px 24px;max-width:900px">${body[S.settings]}</div></div></div>`, S.settings);
  wireSplits($('#v-settings'));
  $$('[data-s]').forEach((b) => { b.onclick = () => { S.settings = b.dataset.s; renderSettings(); }; });
  const ks = $('#keyShow'); if (ks) ks.onclick = () => { $('#keyV').textContent = KEY; ks.remove(); };
  if (S.settings === 'linked') {
    const show = (list) => {
      $('#lkList').innerHTML = list.length ? `<table style="max-width:820px"><thead><tr><th>Name</th><th>Folder</th><th></th></tr></thead><tbody>${list.map((l) => `<tr style="cursor:default"><td>${esc(l.project ? `Project: ${l.label}` : l.label)}</td><td class="mono" style="max-width:460px">${esc(l.path)}${l.ok ? '' : ' <span class="badge waiting">not found</span>'}</td>
        <td style="text-align:right">${l.project ? `<button class="btn sm" data-go="projects">Change in project</button>` : `<button class="btn sm danger" data-unlink="${esc(l.path)}">Unlink</button>`}</td></tr>`).join('')}</tbody></table>` : '<div class="empty" style="text-align:left;padding:4px 0">No linked folders. Staff work only inside the office folder.</div>';
      $$('[data-unlink]').forEach((b) => { b.onclick = () => act(() => api('linked/remove', 'POST', { path: b.dataset.unlink }), 'Unlinked').then(show); });
    };
    api('linked').then(show).catch((e) => { $('#lkList').textContent = e.message; });
    $('#lkAdd').onclick = () => act(() => api('linked', 'POST', { path: $('#lkPath').value, label: $('#lkLabel').value }), 'Linked').then((list) => { $('#lkPath').value = ''; $('#lkLabel').value = ''; show(list); });
  }
  if (S.settings === 'providers') wireProviders();
  if ($('#actList')) {
    const showActs = (list) => {
      $('#actList').innerHTML = `<table style="max-width:640px"><tbody>${list.map((x) => `<tr style="cursor:default"><td>${esc(x.label)}</td><td style="text-align:right">
        <select class="in" data-act="${esc(x.tool)}" style="width:auto"><option value="ask" ${x.always ? '' : 'selected'}>Ask me first</option><option value="always" ${x.always ? 'selected' : ''}>Always allow</option></select></td></tr>`).join('')}</tbody></table>`;
      $$('[data-act]').forEach((sel) => { sel.onchange = () => act(() => api('actions', 'POST', { tool: sel.dataset.act, always: sel.value === 'always' }), sel.value === 'always' ? 'Set to Always allow' : 'Set to Ask me first').then(showActs); });
    };
    api('actions').then(showActs).catch((e) => { $('#actList').textContent = e.message; });
  }
  const cg = $('#clGo');
  if (cg) {
    $('#clConf').oninput = (e) => { cg.disabled = e.target.value !== 'CLEAR'; };
    cg.onclick = () => {
      const items = $$('[name=cl]:checked').map((x) => x.value);
      act(() => api('cleanup', 'POST', { items, confirm: $('#clConf').value }), 'Cleared').then(() => { $('#clConf').value = ''; cg.disabled = true; });
    };
  }
}


export { renderSettings };
