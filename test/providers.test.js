// Provider tests: provider profiles, env for a run, model mapping, and the local
// Anthropic -> OpenAI translation server.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const P = require('../lib/providers');
const { OpenAIProxy, buildRequest } = require('../lib/openai-proxy');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-office-providers-'));
fs.mkdirSync(path.join(dir, '.office'), { recursive: true });
fs.writeFileSync(path.join(dir, 'office.json'), JSON.stringify({ pa: { name: 'Elisa' }, staff: [{ id: 'aina', name: 'Aina' }] }));

// 1. built-in Claude only at the start
let pub = P.publicList(dir);
assert.deepStrictEqual(pub.list.map((p) => p.id), ['claude']);
assert.strictEqual(pub.default, 'claude');
assert.strictEqual(pub.list[0].builtin, true);
assert.strictEqual(P.isBuiltin(pub.list[0]), true);

// 2. add an Anthropic-compatible provider; the key is saved, never sent back
pub = P.add(dir, { name: 'DeepSeek', kind: 'anthropic', baseUrl: 'https://api.deepseek.com/anthropic/', apiKey: 'sk-secret',
  models: { default: 'deepseek-chat', haiku: 'deepseek-chat' } });
assert.deepStrictEqual(pub.list.map((p) => p.id), ['claude', 'deepseek']);
assert.strictEqual(pub.list[1].baseUrl, 'https://api.deepseek.com/anthropic');
assert.strictEqual(pub.list[1].hasKey, true);
assert.ok(!JSON.stringify(pub).includes('sk-secret'));
assert.strictEqual(fs.statSync(P.FILE(dir)).mode & 0o777, 0o600);
assert.strictEqual(P.load(dir).providers[1].apiKey, 'sk-secret');

// 3. env for a run: built-in Claude -> null; another provider -> base URL, token and model
const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'office.json'), 'utf8'));
assert.strictEqual(P.runEnv(dir, cfg, 'pa', 'opus'), null);
assert.deepStrictEqual(P.runFlags(dir, cfg, 'pa', () => ['--model', 'opus']), ['--model', 'opus']);
cfg.staff[0].provider = 'deepseek';
assert.deepStrictEqual(P.runEnv(dir, cfg, 'aina', 'sonnet'), {
  ANTHROPIC_BASE_URL: 'https://api.deepseek.com/anthropic',
  ANTHROPIC_AUTH_TOKEN: 'sk-secret',
  ANTHROPIC_MODEL: 'deepseek-chat',
  ANTHROPIC_SMALL_FAST_MODEL: 'deepseek-chat',
});
assert.deepStrictEqual(P.runFlags(dir, cfg, 'aina', () => ['--model', 'opus', '--effort', 'high']), []);
assert.strictEqual(P.modelFor(P.providerFor(dir, cfg, 'aina'), 'haiku'), 'deepseek-chat');
// a model name typed on the Staff page wins over the provider's model map
cfg.staff[0].modelCustom = 'my-custom-model';
assert.strictEqual(P.modelOf(P.providerFor(dir, cfg, 'aina'), cfg, 'aina', 'sonnet'), 'my-custom-model');
assert.strictEqual(P.runEnv(dir, cfg, 'aina', 'sonnet').ANTHROPIC_MODEL, 'my-custom-model');
delete cfg.staff[0].modelCustom;
// thinking turned off: the env Claude Code reads to skip extended thinking
cfg.staff[0].thinking = false;
assert.strictEqual(P.runEnv(dir, cfg, 'aina', 'sonnet').MAX_THINKING_TOKENS, '0');
assert.strictEqual(P.runEnv(dir, cfg, 'aina', 'sonnet').CLAUDE_CODE_DISABLE_THINKING, '1');
cfg.pa.thinking = false;
assert.deepStrictEqual(P.runEnv(dir, cfg, 'pa', 'opus'), { MAX_THINKING_TOKENS: '0', CLAUDE_CODE_DISABLE_THINKING: '1' });
delete cfg.pa.thinking; delete cfg.staff[0].thinking;

// 4. update keeps the saved key when the field is empty; clearKey removes it
pub = P.update(dir, 'deepseek', { name: 'DeepSeek V3', apiKey: '' });
assert.strictEqual(pub.list[1].name, 'DeepSeek V3');
assert.strictEqual(P.load(dir).providers[1].apiKey, 'sk-secret');
pub = P.update(dir, 'deepseek', { clearKey: true });
assert.strictEqual(P.load(dir).providers[1].apiKey, '');
assert.strictEqual(pub.list[1].hasKey, false);

// 5. the built-in cannot be changed or removed
assert.throws(() => P.update(dir, 'claude', { name: 'x' }), /cannot be changed/);
assert.throws(() => P.remove(dir, 'claude'), /cannot be removed/);

// 6. add an OpenAI-compatible provider and check the request translation
pub = P.add(dir, { name: 'OpenAI', kind: 'openai', baseUrl: 'http://127.0.0.1:1/v1', apiKey: 'sk-openai', models: { default: 'gpt-x' } });
assert.strictEqual(pub.list[2].id, 'openai');
const prov = pub.list[2];
const out = buildRequest(prov, {
  model: 'gpt-x', max_tokens: 50, stream: true,
  system: [{ type: 'text', text: 'You are Elisa.' }],
  tools: [{ name: 'Read', description: 'read a file', input_schema: { type: 'object', properties: { file_path: { type: 'string' } } } }],
  tool_choice: { type: 'auto' },
  messages: [
    { role: 'user', content: [{ type: 'text', text: 'hi' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'ok' }, { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/x' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'file text' }] }] },
    { role: 'user', content: 'next' },
  ],
});
assert.strictEqual(out.model, 'gpt-x');
assert.deepStrictEqual(out.messages[0], { role: 'system', content: 'You are Elisa.' });
assert.deepStrictEqual(out.messages[1], { role: 'user', content: 'hi' });
assert.strictEqual(out.messages[2].role, 'assistant');
assert.deepStrictEqual(out.messages[2].tool_calls[0].function, { name: 'Read', arguments: '{"file_path":"/x"}' });
assert.deepStrictEqual(out.messages[3], { role: 'tool', tool_call_id: 't1', content: 'file text' });
assert.deepStrictEqual(out.messages[4], { role: 'user', content: 'next' });
assert.strictEqual(out.tools[0].function.name, 'Read');
assert.strictEqual(out.tool_choice, 'auto');

// 7. translation server end to end against a small OpenAI-compatible mock
const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    const body = JSON.parse(raw);
    assert.strictEqual(req.headers.authorization, 'Bearer sk-openai');
    if (!body.stream) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ id: 'c1', model: body.model, choices: [{ message: { role: 'assistant', content: 'Hello back' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2 } }));
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const chunk = (delta, fin = null) => res.write(`data: ${JSON.stringify({ id: 'c1', model: body.model, choices: [{ index: 0, delta, finish_reason: fin }] })}\n\n`);
    chunk({ role: 'assistant', content: '' });
    chunk({ content: 'Hello ' });
    chunk({ content: 'back' });
    chunk({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'Read', arguments: '' } }] });
    chunk({ tool_calls: [{ index: 0, function: { arguments: '{"file_path":"/x"}' } }] });
    chunk({}, 'tool_calls');
    res.write('data: [DONE]\n\n');
    res.end();
  });
});

(async () => {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const port = mock.address().port;
  pub = P.update(dir, 'openai', { baseUrl: `http://127.0.0.1:${port}/v1` });
  const proxy = new OpenAIProxy(dir);
  await proxy.start();
  const url = `${proxy.urlFor('openai')}/v1/messages`;

  // streamed answer with text + tool call
  let r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'gpt-x', stream: true, max_tokens: 50, messages: [{ role: 'user', content: 'hi' }] }) });
  assert.strictEqual(r.status, 200);
  const sse = await r.text();
  const events = [...sse.matchAll(/event: (\w+)\ndata: (.*)\n/g)].map((m) => [m[1], JSON.parse(m[2])]);
  assert.strictEqual(events[0][0], 'message_start');
  assert.ok(events.some(([e, d]) => e === 'content_block_delta' && d.delta.type === 'text_delta' && d.delta.text === 'Hello '));
  assert.ok(events.some(([e, d]) => e === 'content_block_start' && d.content_block.type === 'tool_use' && d.content_block.name === 'Read'));
  assert.ok(events.some(([e, d]) => e === 'content_block_delta' && d.delta.type === 'input_json_delta' && d.delta.partial_json.includes('file_path')));
  assert.ok(events.some(([e, d]) => e === 'message_delta' && d.delta.stop_reason === 'tool_use'));
  assert.strictEqual(events[events.length - 1][0], 'message_stop');

  // non-streamed answer
  r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'gpt-x', stream: false, max_tokens: 50, messages: [{ role: 'user', content: 'hi' }] }) });
  const j = await r.json();
  assert.strictEqual(j.type, 'message');
  assert.deepStrictEqual(j.content, [{ type: 'text', text: 'Hello back' }]);
  assert.strictEqual(j.stop_reason, 'end_turn');

  // runEnv for an OpenAI-compatible provider points Claude Code at the translation server
  const env = P.runEnv(dir, { ...cfg, staff: [{ id: 'aina', provider: 'openai' }] }, 'aina', 'sonnet', (id) => proxy.urlFor(id));
  assert.strictEqual(env.ANTHROPIC_BASE_URL, proxy.urlFor('openai'));
  assert.strictEqual(env.ANTHROPIC_MODEL, 'gpt-x');

  // count_tokens is answered locally
  r = await fetch(`${proxy.urlFor('openai')}/v1/messages/count_tokens`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'gpt-x', messages: [{ role: 'user', content: 'hello' }] }) });
  assert.ok((await r.json()).input_tokens > 0);

  // 7b. Anthropic-compatible provider that needs mid-chat system messages merged (LM Studio style)
  let seenAnthropic = null;
  const ant = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      seenAnthropic = { url: req.url, auth: req.headers.authorization, key: req.headers['x-api-key'], body: JSON.parse(raw) };
      if (!seenAnthropic.body.stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: 'ok' }] }));
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('event: message_start\ndata: {"type":"message_start"}\n\n');
      res.write('event: message_stop\ndata: {"type":"message_stop"}\n\n');
      res.end();
    });
  });
  await new Promise((r) => ant.listen(0, '127.0.0.1', r));
  const antPort = ant.address().port;
  pub = P.add(dir, { name: 'LM Studio', kind: 'anthropic', baseUrl: `http://127.0.0.1:${antPort}`, apiKey: 'lm-key', fixSystem: true, models: { default: 'qwen-test' } });
  const lm = pub.list.find((p) => p.id === 'lm-studio');
  assert.strictEqual(lm.fixSystem, true);
  assert.strictEqual(lm.baseUrl, `http://127.0.0.1:${antPort}`, 'base URL stays without /v1');
  const lmEnv = P.runEnv(dir, { pa: cfg.pa, staff: [{ id: 'aina', provider: 'lm-studio' }] }, 'aina', 'sonnet', (id) => proxy.urlFor(id));
  assert.strictEqual(lmEnv.ANTHROPIC_BASE_URL, proxy.urlFor('lm-studio'));
  assert.strictEqual(lmEnv.ANTHROPIC_MODEL, 'qwen-test');

  // the proxy forwards to /v1/messages, merges mid-chat system messages, passes the answer back
  let r2 = await fetch(`${proxy.urlFor('lm-studio')}/v1/messages?beta=true`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' }, body: JSON.stringify({
    model: 'qwen-test', max_tokens: 20, stream: true,
    system: [{ type: 'text', text: 'You are Elisa.' }],
    messages: [{ role: 'user', content: 'hi' }, { role: 'system', content: [{ type: 'text', text: '# Environment' }] }, { role: 'user', content: 'next' }],
  }) });
  assert.strictEqual(r2.status, 200);
  const antBody = await r2.text();
  assert.ok(antBody.includes('message_stop'), 'answer passed back');
  assert.strictEqual(seenAnthropic.url, '/v1/messages?beta=true');
  assert.strictEqual(seenAnthropic.auth, 'Bearer lm-key');
  assert.strictEqual(seenAnthropic.key, 'lm-key');
  assert.deepStrictEqual(seenAnthropic.body.messages.map((m) => m.role), ['user', 'user']);
  assert.deepStrictEqual(seenAnthropic.body.system, [{ type: 'text', text: 'You are Elisa.' }, { type: 'text', text: '# Environment' }]);

  // count_tokens goes through the same way
  r2 = await fetch(`${proxy.urlFor('lm-studio')}/v1/messages/count_tokens`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'qwen-test', messages: [{ role: 'user', content: 'hello' }] }) });
  assert.strictEqual(r2.status, 200);
  assert.strictEqual(seenAnthropic.url, '/v1/messages/count_tokens');
  await new Promise((r) => ant.close(r));
  P.remove(dir, 'lm-studio');

  // 8. remove strips the provider from office.json
  fs.writeFileSync(path.join(dir, 'office.json'), JSON.stringify({ pa: { name: 'Elisa', provider: 'openai' }, staff: [{ id: 'aina', name: 'Aina', provider: 'openai' }, { id: 'bob', name: 'Bob' }] }));
  P.remove(dir, 'openai');
  const after = JSON.parse(fs.readFileSync(path.join(dir, 'office.json'), 'utf8'));
  assert.strictEqual(after.pa.provider, undefined);
  assert.strictEqual(after.staff[0].provider, undefined);
  assert.strictEqual(P.load(dir).providers.length, 2);

  await new Promise((r) => proxy.server.close(r));
  await new Promise((r) => mock.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('ok providers: profiles, env, model map, OpenAI translation\n\n1 providers test passed');
})().catch((e) => { console.error(e); process.exit(1); });
