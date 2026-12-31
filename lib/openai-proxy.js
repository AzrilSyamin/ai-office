// A small local translation server so Claude Code can talk to OpenAI-compatible providers
// (OpenAI, OpenRouter, Gemini's OpenAI endpoint, Ollama, a custom gateway).
// Claude Code speaks the Anthropic Messages API. This server takes those calls at
//   POST http://127.0.0.1:<port>/p/<provider id>/v1/messages
// and forwards them to <baseUrl>/chat/completions in the OpenAI format, then turns the
// OpenAI stream back into Anthropic events. It only listens on 127.0.0.1.

const http = require('http');
const crypto = require('crypto');
const P = require('./providers');

const newId = (p) => p + crypto.randomBytes(12).toString('hex');

// Anthropic content blocks -> plain pieces
function blocks(content) {
  if (content == null) return [];
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  if (!Array.isArray(content)) return [];
  return content;
}

function systemText(system) {
  return blocks(system).map((c) => (c && c.type === 'text' ? c.text : '')).filter((t) => t).join('\n\n');
}

function imageUrl(block) {
  const src = (block && block.source) || {};
  if (src.type === 'base64' && src.data) return `data:${src.media_type || 'image/png'};base64,${src.data}`;
  if (src.type === 'url' && src.url) return src.url;
  return '';
}

function toolResultText(c) {
  const parts = [];
  for (const b of blocks(c.content)) {
    if (b && b.type === 'text') parts.push(b.text);
    else if (b && b.type === 'image') parts.push('[image]');
    else if (typeof b === 'string') parts.push(b);
  }
  let t = parts.join('\n');
  if (c.is_error) t = `[error] ${t}`;
  return t || '(no output)';
}

function mapToolChoice(tc) {
  if (!tc) return undefined;
  if (tc.type === 'auto') return 'auto';
  if (tc.type === 'any') return 'required';
  if (tc.type === 'none') return 'none';
  if (tc.type === 'tool' && tc.name) return { type: 'function', function: { name: tc.name } };
  return undefined;
}

function modelName(provider, m) {
  const models = provider.models || {};
  if (m && Object.prototype.hasOwnProperty.call(models, m)) return models[m];
  if (m && !/^(default|opus|sonnet|haiku|fable)$/i.test(m)) return m;
  return models[m] || models.default || m || '';
}

function estimateTokens(x) {
  const s = typeof x === 'string' ? x : JSON.stringify(x || '');
  return Math.max(1, Math.ceil(s.length / 4));
}

function buildRequest(provider, body) {
  const messages = [];
  const sys = systemText(body.system);
  if (sys) messages.push({ role: 'system', content: sys });
  for (const m of body.messages || []) {
    if (m.role === 'assistant') {
      const texts = [];
      const toolCalls = [];
      for (const c of blocks(m.content)) {
        if (!c) continue;
        if (c.type === 'text') texts.push(c.text);
        else if (c.type === 'tool_use') toolCalls.push({ id: c.id || newId('call_'), type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input || {}) } });
      }
      const msg = { role: 'assistant', content: texts.length ? texts.join('') : null };
      if (toolCalls.length) msg.tool_calls = toolCalls;
      if (msg.content !== null || msg.tool_calls) messages.push(msg);
    } else {
      const parts = [];
      for (const c of blocks(m.content)) {
        if (!c) continue;
        if (c.type === 'tool_result') {
          messages.push({ role: 'tool', tool_call_id: c.tool_use_id || '', content: toolResultText(c) });
        } else if (c.type === 'text') {
          parts.push({ type: 'text', text: c.text });
        } else if (c.type === 'image') {
          const url = imageUrl(c);
          if (url) parts.push({ type: 'image_url', image_url: { url } });
        }
      }
      if (parts.length) {
        const onlyText = parts.every((p) => p.type === 'text');
        messages.push({ role: 'user', content: onlyText ? parts.map((p) => p.text).join('\n') : parts });
      }
    }
  }
  const out = {
    model: modelName(provider, body.model),
    messages,
    stream: body.stream !== false,
  };
  if (body.max_tokens) out.max_tokens = body.max_tokens;
  if (body.temperature != null) out.temperature = body.temperature;
  if (body.top_p != null) out.top_p = body.top_p;
  if (Array.isArray(body.stop_sequences) && body.stop_sequences.length) out.stop = body.stop_sequences;
  const tools = (body.tools || []).map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description || '', parameters: t.input_schema || { type: 'object', properties: {} } },
  }));
  if (tools.length) {
    out.tools = tools;
    const tc = mapToolChoice(body.tool_choice);
    if (tc !== undefined) out.tool_choice = tc;
  }
  return out;
}

const STOP = { stop: 'end_turn', length: 'max_tokens', tool_calls: 'tool_use', function_call: 'tool_use', content_filter: 'end_turn' };

// Some Anthropic-compatible servers (LM Studio) only allow a system message at the very start,
// but Claude Code puts the environment note in a message with role "system" after the first user
// message. Merge those into the top-level system prompt.
function rewriteSystemMessages(body) {
  if (!body || !Array.isArray(body.messages)) return body;
  const extra = [];
  const messages = [];
  for (const m of body.messages) {
    if (m && m.role === 'system') {
      const t = blocks(m.content).map((c) => (c && c.type === 'text' ? c.text : typeof c === 'string' ? c : '')).filter(Boolean).join('\n');
      if (t) extra.push(t);
    } else messages.push(m);
  }
  if (!extra.length) return body;
  const system = appendSystem(body.system, extra.join('\n\n'));
  return { ...body, system, messages };
}
function appendSystem(system, text) {
  if (system == null || system === '') return text;
  if (typeof system === 'string') return system ? `${system}\n\n${text}` : text;
  if (Array.isArray(system)) return [...system, { type: 'text', text }];
  return text;
}

class OpenAIProxy {
  constructor(dir) { this.dir = dir; this.server = null; this.port = 0; }

  // Base URL Claude Code calls for a provider (the server is started when the office starts).
  urlFor(providerId) {
    if (!this.port) throw new Error('Translation server is not running');
    return `http://127.0.0.1:${this.port}/p/${encodeURIComponent(providerId)}`;
  }

  start() {
    if (this._starting) return this._starting;
    this._starting = new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this.handle(req, res).catch((e) => {
        try { sendError(res, e.message || 'Translation server error', 500); } catch { /* closed */ }
      }));
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        this.server = server;
        this.port = server.address().port;
        resolve();
      });
    });
    return this._starting;
  }

  providerOf(providerId) {
    const d = P.load(this.dir);
    return d.providers.find((p) => p.id === providerId) || null;
  }

  async handle(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (process.env.AI_OFFICE_PROXY_DEBUG) console.error(`[proxy] ${req.method} ${url.pathname}`);
    const m = /^\/p\/([^/]+)(\/v1\/messages(?:\/count_tokens)?)$/.exec(url.pathname);
    if (!m) return sendError(res, 'Not found', 404);
    if (req.method !== 'POST') return sendError(res, 'Method not allowed', 405);
    const provider = this.providerOf(decodeURIComponent(m[1]));
    if (!provider) return sendError(res, 'No such provider', 404);
    const body = await readJson(req);
    if (provider.kind === 'anthropic') return this.passthrough(req, res, provider, body, url, m[2] === '/v1/messages/count_tokens');
    if (m[2] === '/v1/messages/count_tokens') {
      const out = buildRequest(provider, body);
      return sendJson(res, 200, { input_tokens: estimateTokens(out.messages) });
    }
    const out = buildRequest(provider, body);
    const base = provider.baseUrl.replace(/\/+$/, '');
    const endpoint = /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`;
    const headers = { 'Content-Type': 'application/json' };
    if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;

    let up;
    try {
      up = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(out) });
    } catch (e) {
      return sendError(res, `Cannot reach ${provider.name} at ${endpoint}: ${e.message}`, 502);
    }
    if (!up.ok) {
      const text = await up.text().catch(() => '');
      let msg = text.slice(0, 1000);
      try { const j = JSON.parse(text); msg = (j.error && (j.error.message || j.error)) || j.message || msg; } catch { /* plain text */ }
      return sendError(res, `${provider.name} error ${up.status}: ${msg}`, up.status, res);
    }
    if (out.stream) return this.streamToAnthropic(res, up, provider, out, body);
    try {
      const j = await up.json();
      return sendJson(res, 200, toAnthropicMessage(j, provider, body));
    } catch (e) {
      return sendError(res, `Bad answer from ${provider.name}: ${e.message}`, 502);
    }
  }

  // Anthropic-compatible servers: only rewrite mid-chat system messages, then forward the answer as it is.
  async passthrough(req, res, provider, body, url, countTokens) {
    const base = provider.baseUrl.replace(/\/+$/, '');
    const endpoint = `${base}/v1/messages${countTokens ? '/count_tokens' : ''}${url.search}`;
    const out = rewriteSystemMessages(body);
    const headers = { 'Content-Type': 'application/json', 'anthropic-version': req.headers['anthropic-version'] || '2023-06-01' };
    if (provider.apiKey) { headers.Authorization = `Bearer ${provider.apiKey}`; headers['x-api-key'] = provider.apiKey; }
    if (req.headers['anthropic-beta']) headers['anthropic-beta'] = req.headers['anthropic-beta'];
    let up;
    try {
      up = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(out) });
    } catch (e) {
      return sendError(res, `Cannot reach ${provider.name} at ${endpoint}: ${e.message}`, 502);
    }
    const ct = up.headers.get('content-type') || 'application/json';
    if (!up.ok) {
      const text = await up.text().catch(() => '');
      res.writeHead(up.status, { 'Content-Type': ct, 'Cache-Control': 'no-store' });
      return res.end(text);
    }
    res.writeHead(up.status, { 'Content-Type': ct, 'Cache-Control': 'no-store' });
    if (!up.body) return res.end();
    try {
      for await (const chunk of up.body) res.write(chunk);
    } catch { /* client closed */ }
    res.end();
  }

  async streamToAnthropic(res, up, provider, out, body) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
    });
    const write = (ev, data) => res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
    const msgId = newId('msg_');
    const model = out.model || 'unknown';
    const inputTokens = estimateTokens(out.messages);
    write('message_start', { type: 'message_start', message: { id: msgId, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: inputTokens, output_tokens: 0 } } });

    let nextIndex = 0;
    let textIndex = -1;
    let textStarted = false;
    let textLen = 0;
    const toolBlocks = new Map(); // openai tool index -> { blockIndex, id, name, args }
    let finishReason = null;
    let usage = null;
    let open = []; // block indexes that are open

    const startBlock = (contentBlock) => {
      const i = nextIndex++;
      open.push(i);
      write('content_block_start', { type: 'content_block_start', index: i, content_block: contentBlock });
      return i;
    };
    const stopBlock = (i) => write('content_block_stop', { type: 'content_block_stop', index: i });

    let buf = '';
    try {
      const decoder = new TextDecoder();
      for await (const chunk of up.body) {
        buf += decoder.decode(chunk, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          let j;
          try { j = JSON.parse(data); } catch { continue; }
          if (j.usage) usage = j.usage;
          const choice = (j.choices || [])[0];
          if (!choice) continue;
          const delta = choice.delta || {};
          if (typeof delta.content === 'string' && delta.content.length) {
            if (!textStarted) { textIndex = startBlock({ type: 'text', text: '' }); textStarted = true; }
            textLen += delta.content.length;
            write('content_block_delta', { type: 'content_block_delta', index: textIndex, delta: { type: 'text_delta', text: delta.content } });
          }
          if (Array.isArray(delta.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const k = tc.index == null ? 0 : tc.index;
              let tb = toolBlocks.get(k);
              if (!tb) {
                const name = (tc.function && tc.function.name) || 'tool';
                tb = { blockIndex: startBlock({ type: 'tool_use', id: tc.id || newId('toolu_'), name, input: {} }), id: tc.id, name, args: '' };
                toolBlocks.set(k, tb);
              }
              if (tc.function && typeof tc.function.arguments === 'string' && tc.function.arguments.length) {
                tb.args += tc.function.arguments;
                write('content_block_delta', { type: 'content_block_delta', index: tb.blockIndex, delta: { type: 'input_json_delta', partial_json: tc.function.arguments } });
              }
            }
          }
          if (choice.finish_reason) finishReason = choice.finish_reason;
        }
      }
    } catch (e) {
      write('error', { type: 'error', error: { type: 'api_error', message: `Stream from ${provider.name} broke: ${e.message}` } });
      return res.end();
    }

    // close blocks in order
    for (const i of open.sort((a, b) => a - b)) stopBlock(i);
    if (!textStarted && toolBlocks.size === 0) {
      // OpenAI returned empty; give Claude Code an empty text block so the message is valid.
      const i = startBlock({ type: 'text', text: '' }); stopBlock(i);
    }
    const inTok = usage ? (usage.prompt_tokens || inputTokens) : inputTokens;
    const oTok = usage ? (usage.completion_tokens || 0) : Math.max(1, Math.ceil((textLen + [...toolBlocks.values()].reduce((n, t) => n + t.args.length, 0)) / 4));
    write('message_delta', { type: 'message_delta', delta: { stop_reason: STOP[finishReason] || 'end_turn', stop_sequence: null }, usage: { input_tokens: inTok, output_tokens: oTok } });
    write('message_stop', { type: 'message_stop' });
    res.end();
  }
}

function toAnthropicMessage(j, provider, body) {
  const choice = (j.choices || [])[0] || {};
  const msg = choice.message || {};
  const content = [];
  if (typeof msg.content === 'string' && msg.content.length) content.push({ type: 'text', text: msg.content });
  for (const tc of msg.tool_calls || []) {
    let input = {};
    try { input = JSON.parse(tc.function.arguments || '{}'); } catch { input = {}; }
    content.push({ type: 'tool_use', id: tc.id || newId('toolu_'), name: tc.function.name, input });
  }
  if (!content.length) content.push({ type: 'text', text: '' });
  return {
    id: j.id || newId('msg_'), type: 'message', role: 'assistant', model: j.model || (body && body.model) || 'unknown',
    content, stop_reason: STOP[choice.finish_reason] || 'end_turn', stop_sequence: null,
    usage: { input_tokens: (j.usage && j.usage.prompt_tokens) || 0, output_tokens: (j.usage && j.usage.completion_tokens) || 0 },
  };
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (d) => { s += d; if (s.length > 50 * 1024 * 1024) req.destroy(); });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(new Error('Request was not JSON')); } });
    req.on('error', reject);
  });
}
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function sendError(res, message, status = 400, existing) {
  if (existing && existing.headersSent) { existing.end(); return; }
  const code = status === 401 || status === 403 ? 'authentication_error' : status === 429 ? 'rate_limit_error' : status >= 500 ? 'api_error' : 'invalid_request_error';
  sendJson(res, status, { type: 'error', error: { type: code, message: String(message) } });
}

module.exports = { OpenAIProxy, buildRequest, toAnthropicMessage, modelName, rewriteSystemMessages };
