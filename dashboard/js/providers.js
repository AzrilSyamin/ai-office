// AI providers settings: list, add/edit/test providers and pick the office default.
import { icon } from '../icons.js';
import { $, $$, esc, api, S, load, toast, act, modal } from './core.js';

// ------------------------------------------------------------------ AI providers
function providerModal(p, done) {
  const isNew = !p;
  const m = (p && p.models) || {};
  const kinds = (S.run && S.run.kinds) || [['anthropic', 'Anthropic-compatible'], ['openai', 'OpenAI-compatible']];
  modal(`<div class="mh">${icon('bot')}<b>${isNew ? 'Add provider' : `Edit ${esc(p.name)}`}</b></div>
    <div class="grid2"><div><label class="lbl">Name</label><input class="in" id="pvName" maxlength="60" placeholder="DeepSeek" value="${esc(p ? p.name : '')}"></div>
    <div><label class="lbl">API type</label><select class="in" id="pvKind">${kinds.map(([k, l]) => `<option value="${esc(k)}" ${p && p.kind === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div></div>
    <label class="lbl">Base URL</label><input class="in mono" id="pvUrl" placeholder="https://api.deepseek.com/anthropic" value="${esc(p ? p.baseUrl : '')}">
    <div class="faint" style="font-size:11.5px;margin-top:4px;line-height:1.6">Anthropic-compatible: <span class="mono">https://api.deepseek.com/anthropic</span>, <span class="mono">https://api.anthropic.com</span>.<br>OpenAI-compatible: <span class="mono">https://api.openai.com/v1</span>, <span class="mono">https://openrouter.ai/api/v1</span>, <span class="mono">https://generativelanguage.googleapis.com/v1beta/openai</span>, <span class="mono">http://localhost:11434/v1</span>.</div>
    <label class="lbl">API key ${p && p.hasKey ? '(saved: leave empty to keep it)' : ''}</label><input class="in mono" id="pvKey" type="password" autocomplete="off" placeholder="${p && p.hasKey ? 'saved' : 'sk-...'}">
    <label class="lbl">Models (map the Staff page choices to this provider's models)</label>
    <div class="grid2">
      <div><label class="lbl">Default</label><input class="in mono" id="pvMDefault" placeholder="deepseek-chat" value="${esc(m.default || '')}"></div>
      <div><label class="lbl">Opus (strongest)</label><input class="in mono" id="pvMOpus" value="${esc(m.opus || '')}"></div>
      <div><label class="lbl">Sonnet (balanced)</label><input class="in mono" id="pvMSonnet" value="${esc(m.sonnet || '')}"></div>
      <div><label class="lbl">Haiku (fast)</label><input class="in mono" id="pvMHaiku" value="${esc(m.haiku || '')}"></div>
    </div>
    <div class="faint" style="font-size:11.5px;margin-top:4px;line-height:1.6">The model picked on the Staff page (default, opus, sonnet, haiku) is mapped to the name you type here. An empty one falls back to "Default".</div>
    <label id="pvFixRow" style="display:flex;align-items:flex-start;gap:8px;margin-top:10px"><input type="checkbox" id="pvFixSystem" style="margin-top:2px" ${p && p.fixSystem ? 'checked' : ''}> <span><b style="font-weight:600">Merge mid-chat system messages</b> <span class="faint">(for Anthropic-compatible servers that only allow a system message at the start, like LM Studio)</span></span></label>
    <div class="mfoot"><button class="btn" data-close>Cancel</button>${!isNew ? `<button class="btn" id="pvTest">${icon('refresh-cw')}Test</button>` : ''}<button class="btn pri" id="pvSave">${icon('save')}Save</button></div>`,
  (close) => {
    const payload = () => ({ name: $('#pvName').value, kind: $('#pvKind').value, baseUrl: $('#pvUrl').value, apiKey: $('#pvKey').value, fixSystem: $('#pvKind').value === 'anthropic' && $('#pvFixSystem').checked,
      models: { default: $('#pvMDefault').value, opus: $('#pvMOpus').value, sonnet: $('#pvMSonnet').value, haiku: $('#pvMHaiku').value } });
    // The merge option only matters for Anthropic-compatible servers (OpenAI-compatible already translates messages).
    const syncFixRow = () => { $('#pvFixRow').style.display = $('#pvKind').value === 'anthropic' ? '' : 'none'; };
    syncFixRow(); $('#pvKind').addEventListener('change', syncFixRow);
    $('#pvSave').onclick = () => act(() => (isNew ? api('providers', 'POST', payload()) : api(`providers/${encodeURIComponent(p.id)}`, 'PUT', payload())), 'Saved')
      .then(async (d) => { close(); S.run = await api('run'); await load(['office', 'staff']); done && done(d); });
    if (!isNew && $('#pvTest')) $('#pvTest').onclick = () => act(() => api(`providers/${encodeURIComponent(p.id)}/test`, 'POST'), null)
      .then((r) => toast(r.ok ? (r.message || 'Connected') : (r.message || 'Failed'), !r.ok));
  });
}

function wireProviders() {
  const show = (d) => {
    const list = d.list || [];
    $('#provList').innerHTML = `<table style="max-width:860px"><thead><tr><th>Name</th><th>Type</th><th>Base URL</th><th>Default model</th><th></th></tr></thead><tbody>
      ${list.map((p) => `<tr style="cursor:default">
        <td><b>${esc(p.name)}</b>${p.id === d.default ? ' <span class="badge done">default</span>' : ''}${p.builtin ? ' <span class="faint">built-in</span>' : ''}</td>
        <td class="muted">${p.kind === 'openai' ? 'OpenAI-compatible' : 'Anthropic-compatible'}${p.kind === 'anthropic' && p.fixSystem ? ' <span class="badge done">system fix</span>' : ''}</td>
        <td class="mono muted" style="max-width:250px;overflow-wrap:anywhere">${p.builtin ? 'Claude Code login' : esc(p.baseUrl)}</td>
        <td class="mono muted">${esc((p.models && p.models.default) || '') || '-'}</td>
        <td style="text-align:right;white-space:nowrap">
          ${p.id !== d.default ? `<button class="btn sm" data-pvdef="${esc(p.id)}">Make default</button>` : ''}
          ${!p.builtin ? `<button class="btn sm" data-pvtest="${esc(p.id)}">Test</button><button class="btn sm" data-pvedit="${esc(p.id)}">${icon('pencil')}Edit</button><button class="btn sm danger" data-pvdel="${esc(p.id)}">${icon('trash-2')}</button>` : ''}
        </td></tr>`).join('')}
      </tbody></table>
      <div class="faint" style="font-size:11.5px;margin-top:8px">Default provider now: <b>${esc((list.find((p) => p.id === d.default) || {}).name || 'Claude')}</b>. Anyone with no provider picked on the Staff page uses it.</div>`;
    const after = async (res) => { S.run = await api('run'); await load(['office', 'staff']); show(res); };
    $$('[data-pvdef]').forEach((b) => { b.onclick = () => act(() => api('providers/default', 'POST', { id: b.dataset.pvdef }), 'Default changed').then(after); });
    $$('[data-pvedit]').forEach((b) => { b.onclick = () => providerModal(list.find((p) => p.id === b.dataset.pvedit), after); });
    $$('[data-pvdel]').forEach((b) => { b.onclick = () => {
      const p = list.find((x) => x.id === b.dataset.pvdel);
      modal(`<div class="mh">${icon('trash-2')}<b>Remove ${esc(p.name)}?</b></div>
        <p>Anyone using it goes back to the office default. The API key saved for it is deleted too.</p>
        <div class="mfoot"><button class="btn" data-close>Cancel</button><button class="btn dangerSolid" id="pvDelGo">${icon('trash-2')}Remove</button></div>`,
      (close) => { $('#pvDelGo').onclick = () => act(() => api(`providers/${encodeURIComponent(p.id)}`, 'DELETE'), 'Removed').then(async (res) => { close(); await after(res); }); });
    }; });
    $$('[data-pvtest]').forEach((b) => { b.onclick = () => act(() => api(`providers/${encodeURIComponent(b.dataset.pvtest)}/test`, 'POST'), null)
      .then((r) => toast(r.ok ? (r.message || 'Connected') : (r.message || 'Failed'), !r.ok)); });
  };
  api('providers').then(show).catch((e) => { $('#provList').textContent = e.message; });
  $('#provAdd').onclick = () => providerModal(null, show);
}


export { providerModal, wireProviders };
