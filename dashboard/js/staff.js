// Staff view: the team list and each person's form (job, rules, tools, AI settings).
import { icon } from '../icons.js';
import { $, $$, esc, SWATCH, SKINS, HAIRS, api, S, pa, staffById, av, paAv, MGR, when, toast, act, keepScroll, wireSplits, refresh, modal } from './core.js';
import { taskText } from './office.js';

// ------------------------------------------------------------------ staff
function renderStaff() {
  const v = $('#v-staff');
  if (!$('.split', v)) {
    v.innerHTML = `<div class="split">
      <div class="pane" style="flex:1 1 auto"><div class="ph"><div class="seg" id="staffSeg"></div><div class="acts"><button class="btn sm pri" id="addStaff">${icon('plus')}Add staff</button></div></div><div class="pb" id="staffList"></div></div>
      <div class="gutter" data-side="next" data-key="staff"></div>
      <div class="pane" style="flex:0 0 400px" id="staffForm"></div></div>`;
    wireSplits(v);
    $('#addStaff').onclick = addStaffModal;
  }
  const arch = S.office.archived || [];
  $('#staffSeg').innerHTML = `<button class="${S.staffSeg === 'active' ? 'on' : ''}" data-seg="active">Active <span>${S.staff.length + 1}</span></button><button class="${S.staffSeg === 'archived' ? 'on' : ''}" data-seg="archived">Archived <span>${arch.length}</span></button>`;
  $$('#staffSeg button').forEach((b) => { b.onclick = () => { S.staffSeg = b.dataset.seg; renderStaff(); }; });
  $('#addStaff').disabled = S.staff.length >= 8;
  $('#addStaff').title = S.staff.length >= 8 ? 'At most 8 staff. Archive one first.' : '';
  const inv = S.office.addons && S.office.addons['invois-online'];
  const invChip = (id) => (inv && inv.enabled && (inv.staff || []).includes(id) ? '<span class="ichip" title="Works with Invois Online"><img src="assets/invois-icon.png" alt="">Invois</span>' : '');

  if (S.staffSeg === 'active') {
    const LAB = { working: 'Working', sleeping: 'Sleeping', waiting: 'Waiting for OK' };
    const stCells = (id) => { const x = S.status.people[id] || { status: 'sleeping' };
      return `<td><span class="badge ${x.status}"><i class="d ${x.status}"></i>${LAB[x.status]}</span></td><td class="muted" style="max-width:260px">${esc(x.status === 'working' ? taskText(id, x.task) : '') || '-'}</td><td class="muted">${x.last ? when(x.last) : '-'}</td>`; };
    keepScroll($('#staffList'), `<table><thead><tr><th>Name</th><th>Role</th><th>Status</th><th>Now doing</th><th>Last active</th></tr></thead><tbody>
      <tr data-who="pa" class="${S.sel.staff === 'pa' ? 'sel' : ''}"><td><span class="who">${paAv()}${esc(pa().name)} ${MGR}</span></td><td>Manager</td>${stCells('pa')}</tr>
      ${S.staff.map((s) => `<tr data-who="${esc(s.id)}" class="${S.sel.staff === s.id ? 'sel' : ''}" title="${esc(s.job)}"><td><span class="who">${av(s)}${esc(s.name)}</span></td><td><span style="display:inline-flex;align-items:center;gap:6px"><i class="d" style="border-radius:2px;background:${esc(s.colour)}"></i>${esc(s.role)}</span>${invChip(s.id)}</td>${stCells(s.id)}</tr>`).join('')}
      </tbody></table>`, `active:${S.staff.map((s) => s.id).join(',')}`);
    $$('#staffList tr[data-who]').forEach((tr) => { tr.onclick = () => { if (S.dirty.has('staff') && !confirm('Discard your unsaved changes?')) return; S.dirty.delete('staff'); S.sel.staff = tr.dataset.who; renderStaff(); }; });
  } else {
    keepScroll($('#staffList'), `<div class="arcnote">${icon('archive')}<div>Archived staff keep their folder, notes and history. They don't get work and don't show in the office.</div></div>
      ${arch.length ? `<table><thead><tr><th>Name</th><th>Role</th><th>Archived</th><th>Folder</th><th></th></tr></thead><tbody>${arch.map((s) => `<tr style="cursor:default"><td><span class="who">${av(s, 'grey')}${esc(s.name)}</span></td><td class="muted">${esc(s.role)}</td><td class="muted">${esc(s.archivedAt || '')}</td><td class="mono muted">.archive/staff/${esc(s.id)}/</td>
        <td style="text-align:right"><button class="btn sm" data-react="${esc(s.id)}">${icon('rotate-ccw')}Reactivate</button> <button class="btn sm danger" data-del="${esc(s.id)}">${icon('trash-2')}Delete permanently</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">No archived staff.</div>'}`, 'archived');
    $$('[data-react]').forEach((b) => { b.onclick = () => act(() => api(`staff/${b.dataset.react}/reactivate`, 'POST'), 'Reactivated').then(() => refresh(['office', 'staff'])); });
    $$('[data-del]').forEach((b) => { b.onclick = () => deleteStaffModal(staffById(b.dataset.del)); });
  }
  if (!S.dirty.has('staff')) renderStaffForm();
}

// Provider, model and effort pickers (Staff page). Defaults come from the office until the boss changes them.
function runFields(who) {
  const r = S.run || { models: [], efforts: [], people: {}, providers: [], defaultProvider: 'claude' }, cur = r.people[who] || {};
  const opt = (list, v) => list.map(([k, l]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const provs = r.providers || [];
  const defName = (provs.find((p) => p.id === r.defaultProvider) || {}).name || 'Claude';
  const provOpts = `<option value="" ${!cur.provider ? 'selected' : ''}>Office default (${esc(defName)})</option>` +
    provs.map((p) => `<option value="${esc(p.id)}" ${p.id === cur.provider ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  return `<div><label class="lbl">AI provider</label><select class="in" name="provider">${provOpts}</select></div>
    <div class="grid2" style="margin-top:8px"><div><label class="lbl">Model</label><select class="in" name="model">${opt(r.models, cur.model)}</select></div>
    <div><label class="lbl">Effort</label><select class="in" name="effort">${opt(r.efforts, cur.effort)}</select></div></div>
    <div style="margin-top:8px"><label class="lbl">Or pick / type a model name</label><input class="in mono" name="modelCustom" list="modelCustomList" maxlength="120" placeholder="e.g. gemini-2.5-pro" value="${esc(cur.modelCustom || '')}"><datalist id="modelCustomList"></datalist></div>
    <label style="display:flex;align-items:center;gap:8px;margin-top:10px"><input type="checkbox" name="thinking" ${cur.thinking === false ? '' : 'checked'}> <span><b style="font-weight:600">Thinking</b> <span class="faint">(let the AI reason before it answers; turn off to use fewer tokens)</span></span></label>
    <div class="faint" style="font-size:11.5px;margin-top:4px;line-height:1.5">A stronger model or more effort thinks harder and uses more of your Claude plan. Other providers map these model choices to their own models in Settings, AI providers. If you pick or type a model name, it wins over the Model list.</div>`;
}

// Fill the model-name suggestions from the provider picked for this person.
function wireModelList(root) {
  const fill = () => {
    const dl = $('#modelCustomList', root); if (!dl) return;
    const r = S.run || {}, provs = r.providers || [], sel = $('[name=provider]', root);
    const id = sel ? (sel.value || r.defaultProvider || 'claude') : (r.defaultProvider || 'claude');
    const prov = provs.find((p) => p.id === id) || {};
    const models = [...new Set(Object.values(prov.models || {}).filter(Boolean))];
    dl.innerHTML = models.map((m) => `<option value="${esc(m)}"></option>`).join('');
  };
  fill();
  const sel = $('[name=provider]', root);
  if (sel) sel.addEventListener('change', fill);
}
// The office document tools install themselves on the first start; this says how that went.
function docToolsLine() {
  const d = S.doctools || {};
  const txt = d.ready ? `${icon('check')}Ready` : d.state === 'installing' ? 'Getting ready (first start only, about a minute)...'
    : d.state === 'failed' ? `Could not install: ${esc(d.error || 'unknown error')} <button class="btn sm" data-dtretry>Try again</button>` : `Not installed yet <button class="btn sm" data-dtretry>Install</button>`;
  return `<div class="dtline">Office documents tools: ${txt}</div>`;
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-dtretry]')) api('doctools/install', 'POST').then((d) => { S.doctools = d; const l = $('.dtline'); if (l) l.outerHTML = docToolsLine(); }, (er) => toast(er.message, true)); });

function renderStaffForm() {
  const f = $('#staffForm');
  const id = S.sel.staff;
  if (id === 'pa') {
    keepScroll(f, `<div class="ph">${paAv()}<h3>${esc(pa().name)}</h3>${MGR}<div class="acts"><button class="ibtn" data-x>${icon('x')}</button></div></div>
      <div class="pb pre">${esc(pa().name)} is your manager. Every task goes through ${esc(pa().name)}, who hands it to the right staff, checks the result and reports back to you.

${esc(pa().name)}'s instructions are in <span class="mono">CLAUDE.md</span> in the office folder. The team table in it updates by itself when you add, edit or archive staff.</div>
      <div class="pb form" id="pf">${runFields('pa')}</div>
      <div class="formfoot"><button class="btn pri" id="pSave">${icon('save')}Save</button></div>`, 'pa');
    wireModelList(f);
    $('#pSave').onclick = () => act(() => api('manager', 'PUT', { model: $('[name=model]', f).value, effort: $('[name=effort]', f).value, modelCustom: $('[name=modelCustom]', f).value, provider: $('[name=provider]', f).value, thinking: $('[name=thinking]', f).checked }), 'Saved')
      .then(async () => { S.run = await api('run'); renderStaffForm(); });
  } else {
    const s = S.staff.find((x) => x.id === id);
    if (!s) { f.innerHTML = `<div class="empty"><b>Pick a staff</b>Click a row to edit their job, rules and look.</div>`; S.sel.staff = null; return; }
    const look = s.look || {};
    keepScroll(f, `<div class="ph"><span id="fAv">${av(s)}</span><h3>${esc(s.name)}</h3><span class="cnt">Edit</span><div class="acts"><button class="ibtn" data-x title="Close">${icon('x')}</button></div></div>
      <div class="pb form" id="sf">
        <div class="grid2"><div><label class="lbl">Name</label><input class="in" name="name" value="${esc(s.name)}" maxlength="40"></div>
        <div><label class="lbl">Role</label><input class="in" name="role" value="${esc(s.role)}" maxlength="60"></div></div>
        <label class="lbl">What does ${esc(s.name)} do?</label><textarea class="in" name="job" rows="3">${esc(s.job)}</textarea>
        <label class="lbl">Rules (one per line)</label><textarea class="in" name="rules" rows="6">${esc(s.rules.join('\n'))}</textarea>
        <label class="lbl">Notes</label><textarea class="in" name="notes" rows="3" placeholder="Things worth remembering about this job">${esc(s.notes)}</textarea>
        <label class="lbl">Colour</label><div class="swatches" data-pick="colour">${SWATCH.map((c) => `<i style="background:${c}" data-v="${c}" class="${c.toLowerCase() === String(s.colour).toLowerCase() ? 'on' : ''}"></i>`).join('')}</div>
        <label class="lbl">Look</label>
        <label style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><input type="checkbox" name="scarf" ${look.scarf ? 'checked' : ''}> Headscarf</label>
        <div class="swatches" data-pick="skin" style="margin-bottom:6px">${SKINS.map((c) => `<i style="background:${c}" data-v="${c}" class="${c === look.skin ? 'on' : ''}"></i>`).join('')}</div>
        <div class="swatches" data-pick="hair">${HAIRS.map((c) => `<i style="background:${c}" data-v="${c}" class="${c === look.hair ? 'on' : ''}"></i>`).join('')}</div>
        ${runFields(id)}
        <label class="lbl">Commands ${esc(s.name)} may run</label>
        <div class="cmdgrid">${(S.presets || []).map((p) => `<label class="cmd"><input type="checkbox" name="cmd" value="${esc(p.id)}" ${(p.id === 'docs' ? s.docs !== false : (s.commands || []).includes(p.id)) ? 'checked' : ''}><span><b>${esc(p.label)}</b><br><span class="faint">${esc(p.about)}</span></span></label>`).join('')}</div>
        ${docToolsLine()}
        <textarea class="in mono" name="customCommands" rows="2" placeholder="Other commands, one per line, e.g. php vendor/bin/pint" style="margin-top:8px">${esc((s.customCommands || []).join('\n'))}</textarea>
        <div class="faint" style="font-size:11.5px;margin-top:4px;line-height:1.5">Only in the office folder and linked folders. Never from the dashboard: git push, reset --hard, migrate:fresh, db:wipe, deleting with rm. You run those yourself.</div>
        <label class="lbl">Tools</label><div class="pre" style="padding:0;color:var(--muted)">${esc(s.tools.replace(/<!--[\s\S]*?-->/g, '').replace(/^- Commands you may run.*$/m, '').trim())}</div>
        <div class="arcnote" style="margin:10px 0 0">${icon('plug')}<div>To give ${esc(s.name)} a new tool (email, WhatsApp, an API), ask Claude in the office folder, for example <i>"let ${esc(s.name)} send WhatsApp messages"</i>.</div></div>
        <label class="lbl">Saved to</label><div class="mono muted">${esc(s.file)}</div>
      </div>
      <div class="formfoot"><button class="btn pri" id="sSave">${icon('save')}Save</button><button class="btn" id="sCancel">Cancel</button><button class="btn danger" style="margin-left:auto" id="sArch">${icon('archive')}Archive</button></div>`, id);
    wireModelList(f);
    const pick = { colour: s.colour, skin: look.skin, hair: look.hair };
    const preview = () => { const sc = $('[name=scarf]', f).checked; $('#fAv').innerHTML = av({ colour: pick.colour, look: { scarf: sc, skin: pick.skin, hair: pick.hair } }); };
    $$('[data-pick]', f).forEach((g) => { g.onclick = (e) => { const v = e.target.dataset.v; if (!v) return; pick[g.dataset.pick] = v; $$('i', g).forEach((i) => i.classList.toggle('on', i === e.target)); S.dirty.add('staff'); preview(); }; });
    $('#sf').oninput = () => { S.dirty.add('staff'); preview(); };
    $('#sCancel').onclick = () => { S.dirty.delete('staff'); renderStaffForm(); };
    $('#sSave').onclick = () => {
      const val = (n) => $(`[name=${n}]`, f).value;
      act(() => api(`staff/${id}`, 'PUT', { name: val('name'), role: val('role'), job: val('job'), rules: val('rules').split('\n'), notes: val('notes'),
        commands: $$('[name=cmd]:checked', f).map((x) => x.value).filter((x) => x !== 'docs'), docs: $$('[name=cmd]:checked', f).some((x) => x.value === 'docs'),
        customCommands: val('customCommands').split('\n').map((x) => x.trim()).filter(Boolean), provider: val('provider'), model: val('model'), effort: val('effort'), modelCustom: val('modelCustom'), thinking: $('[name=thinking]', f).checked,
        colour: pick.colour, look: { scarf: $('[name=scarf]', f).checked, skin: pick.skin, hair: pick.hair } }), 'Saved')
        .then(async () => { S.dirty.delete('staff'); S.run = await api('run'); return refresh(['office', 'staff']); });
    };
    $('#sArch').onclick = () => modal(`<div class="mh">${icon('archive')}<b>Archive ${esc(s.name)}?</b></div>
      <p>${esc(s.name)} stops getting work and leaves the office. The folder, notes and history are kept, and you can reactivate any time.</p>
      <div class="mfoot"><button class="btn" data-close>Cancel</button><button class="btn pri" id="mGo">${icon('archive')}Archive</button></div>`,
    (close) => { $('#mGo').onclick = () => act(() => api(`staff/${id}/archive`, 'POST'), `${s.name} archived`).then(() => { close(); S.dirty.delete('staff'); S.sel.staff = null; return refresh(['office', 'staff']); }); });
  }
  const x = $('[data-x]', f); if (x) x.onclick = () => { S.dirty.delete('staff'); S.sel.staff = null; renderStaff(); };
}

function addStaffModal() {
  modal(`<div class="mh">${icon('user-plus')}<b>Add staff</b></div>
    <div class="grid2"><div><label class="lbl">Name</label><input class="in" id="nName" maxlength="40" placeholder="Farah"></div><div><label class="lbl">Role</label><input class="in" id="nRole" maxlength="60" placeholder="Marketing"></div></div>
    <label class="lbl">What do they do?</label><textarea class="in" id="nJob" rows="3" placeholder="Social media posts, promos, captions."></textarea>
    <p style="margin-top:10px;font-size:12px">${esc(pa().name)} can hand them work right away. You can change their rules and look after.</p>
    <div class="mfoot"><button class="btn" data-close>Cancel</button><button class="btn pri" id="mGo">${icon('plus')}Add</button></div>`,
  (close) => {
    $('#mGo').onclick = () => act(() => api('staff', 'POST', { name: $('#nName').value, role: $('#nRole').value, job: $('#nJob').value }), 'Added')
      .then((s) => { close(); S.sel.staff = s.id; S.staffSeg = 'active'; return refresh(['office', 'staff']); });
  });
}

function deleteStaffModal(s) {
  modal(`<div class="mh">${icon('trash-2')}<b>Delete ${esc(s.name)} permanently?</b></div>
    <p>This removes the folder, job description and notes:</p>
    <div class="mono" style="background:var(--line2);border-radius:var(--rs);padding:6px 8px;margin:8px 0">.archive/staff/${esc(s.id)}/</div>
    <p>This cannot be undone. Project notes they wrote stay in the projects.</p>
    <label class="lbl">Type <b>DELETE</b> to confirm</label><input class="in" id="mConf" autocomplete="off">
    <div class="mfoot"><button class="btn" data-close>Cancel</button><button class="btn dangerSolid" id="mGo" disabled>${icon('trash-2')}Delete permanently</button></div>`,
  (close) => {
    $('#mConf').oninput = (e) => { $('#mGo').disabled = e.target.value !== 'DELETE'; };
    $('#mGo').onclick = () => act(() => api(`staff/${s.id}/delete`, 'POST', { confirm: $('#mConf').value }), 'Deleted').then(() => { close(); return refresh(['office', 'staff']); });
  });
}


export { renderStaff, docToolsLine };
