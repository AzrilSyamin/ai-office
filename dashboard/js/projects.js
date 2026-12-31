// Projects view: one folder per project, its notes and linked folder.
import { icon } from '../icons.js';
import { $, $$, esc, api, S, pa, when, act, keepScroll, modal, wireSplits, refresh } from './core.js';

// ------------------------------------------------------------------ projects
const PSTAT = { active: 'In progress', waiting: 'Waiting', done: 'Done' };
function renderProjects() {
  const v = $('#v-projects');
  if (!$('.split', v)) {
    v.innerHTML = `<div class="split">
      <div class="pane" style="flex:0 0 300px"><div class="ph"><h3>Projects</h3><span class="cnt" id="pCnt"></span><div class="acts"><button class="btn sm pri" id="newProj">${icon('plus')}New</button></div></div><div class="pb" id="projList"></div></div>
      <div class="gutter" data-side="prev" data-key="projects"></div>
      <div class="pane" style="flex:1 1 auto" id="projMain"></div>
      <div class="gutter" data-side="next" data-key="projmem"></div>
      <div class="pane" style="flex:0 0 360px" id="projMem"></div></div>`;
    wireSplits(v);
    $('#newProj').onclick = newProjectModal;
  }
  $('#pCnt').textContent = S.projects.length;
  keepScroll($('#projList'), S.projects.length ? S.projects.map((p) => `<div class="row ${S.sel.project === p.id ? 'sel' : ''}" data-p="${esc(p.id)}">${icon(p.status === 'done' ? 'check' : 'folder', 'faint')}<span class="txt"><b style="font-weight:600">${esc(p.title)}</b>${p.customer ? ` <span class="muted">${esc(p.customer)}</span>` : ''}</span><span class="badge ${esc(p.status)}">${esc(PSTAT[p.status] || p.status)}</span></div>`).join('')
    : `<div class="empty"><b>No projects yet</b>${esc(pa().name)} creates one when you start work for a customer, or press New.</div>`, 'list');
  $$('#projList [data-p]').forEach((r) => { r.onclick = async () => { S.sel.project = r.dataset.p; S.project = await api(`projects/${encodeURIComponent(r.dataset.p)}`); renderProjects(); }; });
  const p = S.project && S.project.id === S.sel.project ? S.project : null;
  if (!p) {
    keepScroll($('#projMain'), `<div class="empty"><b>Pick a project</b>Each project is a folder in projects/ with a CLAUDE.md that staff read before working.</div>`, 'none');
    keepScroll($('#projMem'), '', 'none'); return;
  }
  if (!S.dirty.has('project')) {
    keepScroll($('#projMain'), `<div class="ph">${icon('folder-open', 'faint')}<h3>${esc(p.title)}</h3><span class="badge ${esc(p.status)}">${esc(PSTAT[p.status] || p.status)}</span></div>
      <div class="pb form" id="pf">
        <div class="grid2"><div><label class="lbl">Status</label><select class="in" name="status">${Object.entries(PSTAT).map(([k, l]) => `<option value="${k}" ${p.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div><label class="lbl">Deadline</label><input class="in" name="deadline" type="date" value="${esc(/^\d{4}-\d{2}-\d{2}$/.test(p.deadline) ? p.deadline : '')}"></div></div>
        <label class="lbl">Customer</label><input class="in" name="customer" value="${esc(p.customer)}">
        <label class="lbl">Linked folder (optional)</label><input class="in mono" name="linked" value="${esc(p.linked)}" placeholder="D:\\Kedai Ali\\website">
        <div class="faint" style="font-size:11.5px;margin-top:4px;line-height:1.5">A folder outside the office where this project's files live. Staff may work there. Paste its full path (in File Explorer, click the address bar and copy).</div>
        <label class="lbl">Files</label>${p.files.length ? `<div class="mono muted" style="line-height:1.7">${p.files.map(esc).join('<br>')}</div>` : '<div class="muted">No files yet.</div>'}
        <label class="lbl">Folder</label><div class="mono muted">${esc(p.folder)}</div>
      </div>
      <div class="formfoot"><button class="btn pri" id="pSave">${icon('save')}Save</button></div>`, p.id);
    $('#pf').oninput = () => S.dirty.add('project');
    $('#pSave').onclick = () => {
      const val = (n) => $(`#pf [name=${n}]`).value;
      act(() => api(`projects/${p.id}`, 'PUT', { status: val('status'), deadline: val('deadline'), customer: val('customer'), linked: val('linked') }), 'Saved')
        .then((np) => { S.dirty.delete('project'); S.project = np; return refresh(['projects']); });
    };
  }
  keepScroll($('#projMem'), `<div class="ph">${icon('brain', 'faint')}<h3>Notes</h3><span class="cnt">${p.notes.length}</span></div>
    <div class="pb">${p.notes.map((n) => `<div class="note">${icon(/\((?:boss|you),/i.test(n) ? 'pin' : 'bot')}<div>${esc(n)}</div></div>`).join('')}
      <div class="muted" style="padding:10px 12px;font-size:12px">Staff read these before working on the project and add new ones. Saved in <span class="mono">${esc(p.folder)}CLAUDE.md</span>.</div></div>
    <div class="formfoot"><input class="in" id="noteIn" placeholder="Add a note for the team" maxlength="400"><button class="btn" id="noteAdd">${icon('plus')}Add</button></div>`, `${p.id}:notes`);
  const addNote = () => { const t = $('#noteIn').value.trim(); if (!t) return; act(() => api(`projects/${p.id}/notes`, 'POST', { note: t })).then((np) => { S.project = np; renderProjects(); }); };
  $('#noteAdd').onclick = addNote;
  $('#noteIn').onkeydown = (e) => { if (e.key === 'Enter') addNote(); };
}

function newProjectModal() {
  modal(`<div class="mh">${icon('folder')}<b>New project</b></div>
    <label class="lbl">Project name</label><input class="in" id="nT" placeholder="Kedai Ali website" maxlength="80">
    <div class="grid2"><div><label class="lbl">Customer</label><input class="in" id="nC" maxlength="80"></div><div><label class="lbl">Deadline</label><input class="in" id="nD" type="date"></div></div>
    <label class="lbl">What do they want?</label><textarea class="in" id="nW" rows="3"></textarea>
    <div class="mfoot"><button class="btn" data-close>Cancel</button><button class="btn pri" id="mGo">${icon('plus')}Create</button></div>`,
  (close) => {
    $('#mGo').onclick = () => act(() => api('projects', 'POST', { title: $('#nT').value, customer: $('#nC').value, deadline: $('#nD').value, what: $('#nW').value }), 'Project created')
      .then(async (p) => { close(); S.sel.project = p.id; S.project = p; await refresh(['projects']); });
  });
}


export { renderProjects };
