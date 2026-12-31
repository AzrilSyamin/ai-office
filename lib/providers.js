// AI provider profiles: let each person in the office run on a different AI provider.
// Claude (Claude Code's own login) is always there. You can add any Anthropic-compatible
// endpoint (DeepSeek, a custom gateway) or any OpenAI-compatible endpoint (OpenAI,
// OpenRouter, Gemini, Ollama, a custom gateway). Keys live in .office/providers.json,
// which stays on this computer and is listed in .gitignore.

const fs = require('fs');
const path = require('path');

const FILE = (dir) => path.join(dir, '.office', 'providers.json');

const BUILTIN = { id: 'claude', name: 'Claude (built-in)', kind: 'anthropic', baseUrl: '', apiKey: '', models: {}, fixSystem: false, builtin: true };
const KINDS = [
  ['anthropic', 'Anthropic-compatible (Claude, DeepSeek, custom)'],
  ['openai', 'OpenAI-compatible (OpenAI, OpenRouter, Gemini, custom)'],
];
const MODEL_KEYS = ['default', 'opus', 'sonnet', 'haiku', 'fable'];

function slug(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}
const line = (s, max = 200) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max);
const cleanModels = (m) => {
  const out = {};
  for (const k of MODEL_KEYS) {
    const v = line((m || {})[k]);
    if (v) out[k] = v;
  }
  return out;
};
const clean = (p) => ({
  id: p.id, name: line(p.name, 60) || 'Provider',
  kind: KINDS.some(([k]) => k === p.kind) ? p.kind : 'anthropic',
  baseUrl: line(p.baseUrl, 500).replace(/\/+$/, ''),
  apiKey: line(p.apiKey, 500),
  models: cleanModels(p.models),
  fixSystem: !!p.fixSystem,
});

function load(dir) {
  let data = null;
  try { data = JSON.parse(fs.readFileSync(FILE(dir), 'utf8')); } catch { /* not set up yet */ }
  const list = Array.isArray(data && data.providers) ? data.providers.filter((p) => p && typeof p.id === 'string' && p.id !== 'claude').map(clean) : [];
  const providers = [{ ...BUILTIN }, ...list];
  const def = String((data && data.default) || 'claude');
  return { default: providers.some((p) => p.id === def) ? def : 'claude', providers };
}

function save(dir, data) {
  const f = FILE(dir);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, f);
  try { fs.chmodSync(f, 0o600); } catch { /* Windows */ }
}

// What the dashboard may see: never the key itself, only whether one is saved.
function publicList(dir) {
  const d = load(dir);
  return {
    default: d.default, kinds: KINDS,
    list: d.providers.map((p) => ({ ...p, apiKey: undefined, hasKey: !!p.apiKey })),
  };
}

function add(dir, body = {}) {
  const d = load(dir);
  const name = line(body.name, 60);
  if (!name) throw new HttpErr('Provider needs a name');
  if (name.toLowerCase() === BUILTIN.name.toLowerCase()) throw new HttpErr('That name is taken');
  let id = slug(name) || `provider-${d.providers.length}`;
  if (d.providers.some((p) => p.id === id)) {
    let n = 2;
    while (d.providers.some((p) => p.id === `${id}-${n}`)) n++;
    id = `${id}-${n}`;
  }
  const p = clean({ id, name, kind: body.kind, baseUrl: body.baseUrl, apiKey: body.apiKey, models: body.models, fixSystem: body.fixSystem });
  if (!p.baseUrl) throw new HttpErr('Base URL is required');
  d.providers.push(p);
  save(dir, d);
  return publicList(dir);
}

function update(dir, id, body = {}) {
  if (id === BUILTIN.id) throw new HttpErr('The built-in Claude provider cannot be changed. Add a new one instead.');
  const d = load(dir);
  const i = d.providers.findIndex((p) => p.id === id);
  if (i < 0) throw new HttpErr('No such provider', 404);
  const cur = d.providers[i];
  const next = clean({
    id,
    name: body.name != null ? body.name : cur.name,
    kind: body.kind != null ? body.kind : cur.kind,
    baseUrl: body.baseUrl != null ? body.baseUrl : cur.baseUrl,
    // An empty key field keeps the saved key; clearKey removes it.
    apiKey: body.clearKey ? '' : (body.apiKey != null && String(body.apiKey).trim() ? body.apiKey : cur.apiKey),
    models: body.models != null ? body.models : cur.models,
    fixSystem: body.fixSystem != null ? body.fixSystem : cur.fixSystem,
  });
  if (!next.baseUrl) throw new HttpErr('Base URL is required');
  d.providers[i] = next;
  save(dir, d);
  return publicList(dir);
}

function remove(dir, id) {
  if (id === BUILTIN.id) throw new HttpErr('The built-in Claude provider cannot be removed.');
  const d = load(dir);
  if (!d.providers.some((p) => p.id === id)) throw new HttpErr('No such provider', 404);
  d.providers = d.providers.filter((p) => p.id !== id);
  if (d.default === id) d.default = BUILTIN.id;
  save(dir, d);
  // Anyone who was on this provider goes back to the office default.
  try {
    const cfgFile = path.join(dir, 'office.json');
    const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
    let changed = false;
    const strip = (x) => { if (x && x.provider === id) { delete x.provider; changed = true; } };
    strip(cfg.pa); (cfg.staff || []).forEach(strip);
    if (changed) {
      const tmp = `${cfgFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n');
      fs.renameSync(tmp, cfgFile);
    }
  } catch { /* no office.json */ }
  return publicList(dir);
}

function setDefault(dir, id) {
  const d = load(dir);
  if (!d.providers.some((p) => p.id === id)) throw new HttpErr('No such provider', 404);
  d.default = id;
  save(dir, d);
  return publicList(dir);
}

class HttpErr extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

// The provider one person runs on: their own pick, else the office default, else Claude.
function providerFor(dir, cfg, who, data) {
  data = data || load(dir);
  const person = who === 'pa' ? (cfg.pa || {}) : ((cfg.staff || []).find((s) => s.id === who) || {});
  const want = person.provider || data.default || BUILTIN.id;
  return data.providers.find((p) => p.id === want) || data.providers[0];
}

function isBuiltin(provider) {
  return !!provider && provider.builtin && !provider.baseUrl;
}

// Model name a provider should use for Claude Code's logical model ("default", "opus", "sonnet", "haiku", "fable").
function modelFor(provider, logical) {
  const m = (provider && provider.models) || {};
  return String(m[logical] || m.default || '').trim();
}

function personOf(cfg, who) {
  return who === 'pa' ? (cfg.pa || {}) : ((cfg.staff || []).find((s) => s.id === who) || {});
}

// The model a person runs on for a provider: their own typed model name wins, else the provider's map.
function modelOf(provider, cfg, who, logical) {
  const custom = String(personOf(cfg, who).modelCustom || '').trim();
  return custom || modelFor(provider, logical);
}

// Env for one run. Returns null when the person is on plain Claude (Claude Code's own login),
// otherwise the environment the claude process needs to talk to their provider instead.
// `proxyUrl(providerId)` returns the local translation server URL for OpenAI-compatible providers.
function runEnv(dir, cfg, who, logicalModel, proxyUrl) {
  const provider = providerFor(dir, cfg, who);
  const env = {};
  if (!isBuiltin(provider)) {
    const model = modelOf(provider, cfg, who, logicalModel);
    const small = modelFor(provider, 'haiku') || model;
    if (provider.kind === 'openai' || provider.fixSystem) {
      // OpenAI-compatible servers (translated), and Anthropic-compatible servers that reject
      // system messages in the middle of a conversation (LM Studio): go through the local proxy.
      if (!proxyUrl) throw new HttpErr(`No translation server for provider ${provider.name}`);
      env.ANTHROPIC_BASE_URL = proxyUrl(provider.id);
      env.ANTHROPIC_AUTH_TOKEN = 'ai-office-local';
      env.API_TIMEOUT_MS = env.API_TIMEOUT_MS || '600000';
    } else {
      env.ANTHROPIC_BASE_URL = provider.baseUrl;
      if (provider.apiKey) env.ANTHROPIC_AUTH_TOKEN = provider.apiKey;
      delete env.ANTHROPIC_API_KEY;
    }
    if (model) env.ANTHROPIC_MODEL = model;
    if (small) env.ANTHROPIC_SMALL_FAST_MODEL = small;
  }
  // Extended thinking: off when the boss turns it off on the Staff page (Claude Code reads both vars).
  if (personOf(cfg, who).thinking === false) {
    env.MAX_THINKING_TOKENS = '0';
    env.CLAUDE_CODE_DISABLE_THINKING = '1';
  }
  return Object.keys(env).length ? env : null;
}

// Flags for a run: Claude's own model/effort flags, or none when the provider sets the model by env.
function runFlags(dir, cfg, who, fallback) {
  const provider = providerFor(dir, cfg, who);
  if (isBuiltin(provider)) return fallback();
  return [];
}

// Try the provider with a tiny request so the boss knows the key and URL work.
async function test(dir, id) {
  const d = load(dir);
  const provider = d.providers.find((p) => p.id === id);
  if (!provider) throw new HttpErr('No such provider', 404);
  const model = modelFor(provider, 'default') || modelFor(provider, 'haiku') || '';
  if (isBuiltin(provider)) return { ok: false, message: 'Claude uses your Claude Code login. Test it by running "claude" in a terminal.' };
  if (!model) return { ok: false, message: 'Set at least the "default" model for this provider first.' };
  const base = provider.baseUrl.replace(/\/+$/, '');
  const headers = { 'Content-Type': 'application/json' };
  let url, body;
  if (provider.kind === 'openai') {
    url = /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`;
    body = { model, max_tokens: 8, messages: [{ role: 'user', content: 'ping' }] };
  } else {
    url = /\/v1\/messages$/.test(base) ? base : `${base}/v1/messages`;
    body = { model, max_tokens: 8, messages: [{ role: 'user', content: 'ping' }] };
    headers['anthropic-version'] = '2023-06-01';
    if (provider.apiKey) headers['x-api-key'] = provider.apiKey;
  }
  if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;
  let up;
  try {
    up = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  } catch (e) {
    return { ok: false, message: `Cannot reach ${url}: ${e.message}` };
  }
  const text = await up.text().catch(() => '');
  if (!up.ok) {
    let msg = text.slice(0, 400);
    try { const j = JSON.parse(text); msg = (j.error && (j.error.message || j.error)) || j.message || msg; } catch { /* plain text */ }
    return { ok: false, status: up.status, message: `Error ${up.status}: ${msg}` };
  }
  let reply = text.slice(0, 200);
  try {
    const j = JSON.parse(text);
    reply = (j.content && j.content[0] && j.content[0].text) || (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || reply;
  } catch { /* not json */ }
  return { ok: true, model, message: `Connected (${model})`, reply: String(reply || '').slice(0, 200) };
}

module.exports = { BUILTIN, KINDS, MODEL_KEYS, FILE, load, save, publicList, add, update, remove, setDefault, providerFor, isBuiltin, modelFor, modelOf, personOf, runEnv, runFlags, test, HttpErr };
