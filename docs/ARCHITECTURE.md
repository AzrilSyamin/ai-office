# AI Office: architecture and code map

This guide explains how AI Office is put together, where each piece lives, and how to change it.
It matches this fork, which supports multiple AI providers.
For the browser UI and the 3D office, see [DASHBOARD.md](DASHBOARD.md).

---

## 1. Program vs office data

Two separate things:

| | Where | What |
|---|---|---|
| **Program (code)** | this repository: `bin/`, `lib/`, `office-files/`, `dashboard/` | server, setup wizard, dashboard files, command guard |
| **Office (data)** | a folder such as `~/my-company` (the default company folder) | `office.json`, staff, projects, tasks, inbox, approvals, chats |

The program runs any number of offices. `bin/ai-office.js` looks at the folder it is started in
(`--dir` or the current folder):

- If `office.json` is there (`generate.isOffice(here)`), it starts that office's dashboard.
- If not, it runs the setup wizard and creates a new office.

That is why the launcher can run either a local copy of the code or `npx github:<user>/ai-office`:
the code is replaceable, the data folder is not.

### Start sequence (`bin/ai-office.js`)

1. Reads flags: `--dir`, `--answers`, `--yes`, `--port`, `--no-open`, `--no-start`, `--skip-check`, `--version`, `--help`.
2. `here = path.resolve(--dir || '.')`.
3. If `generate.isOffice(here)` (`office.json` exists):
   - `generate.refreshScripts(here)`: copies `office-files/hook.js` and `office-files/guard.js` into
     `.office/` when they changed. It never overwrites a file the user edited (it checks the marker line).
   - `generate.repairSettings(here)`: rewrites the hooks and file permissions in
     `.claude/settings.json` and every `staff/<id>/.claude/settings.json` (node path, office path, linked folders).
   - `generate.writeLauncher(here)`: rewrites the launcher only if it is still ours (`AI Office launcher` marker).
   - `server.start(here, { port })`: starts the dashboard and prints `http://localhost:<port>`.
4. Otherwise `wizard.wizard(...)` asks the questions and calls `generate.writeOffice`.

---

## 2. Office folder layout

```
<office>/
├── office.json                    company, manager (pa), staff, port, key, add-ons
├── CLAUDE.md                      instructions for the manager (Hana by default)
├── OFFICE.md                      guide for the boss and for Claude
├── .gitignore
├── start-office.sh | Start AI Office.cmd | Start AI Office.command
├── stop-office.sh                 (Linux/macOS only)
├── .claude/
│   ├── settings.json              permissions.allow + hooks
│   ├── agents/<staff-id>.md       Claude Code subagent definitions (terminal Agent tool)
│   └── skills/<name>/SKILL.md     recipes: add-inbox-source, add-staff-tool, add-approval-rule, add-automation
├── staff/<staff-id>/
│   ├── CLAUDE.md                  job, rules, tools, notes
│   └── .claude/settings.json      same hooks/permissions as the root
├── projects/<project-id>/CLAUDE.md
├── tasks/<task-id>.md
├── inbox/<item-id>.md
├── approvals/<approval-id>.md
├── .archive/
└── .office/
    ├── providers.json             AI provider profiles + API keys (mode 600, gitignored)
    ├── events.jsonl               hook events (who is working)
    ├── usage.jsonl, usage-sessions.json
    ├── staff-chats.md            one-line summaries of direct staff chats, for the manager
    ├── guard.js, hook.js         copies of office-files/*.js
    ├── grants.json               approvals that let one exact MCP call through
    ├── chats/<id>.jsonl, sessions.json, sessions-meta.json
    └── doc-tools/                document tools installed on first start
```

### `office.json`

```json
{
  "version": 1,
  "company": "My Company Sdn Bhd",
  "pa": { "name": "Hana", "colour": "#8338EC", "look": {...},
          "model": "opus", "effort": "medium", "provider": "deepseek",
          "modelCustom": "some-model", "thinking": false },
  "staff": [
    { "id": "siti", "name": "Siti", "role": "Sales", "colour": "#FF9F1C", "look": {...},
      "commands": ["git"], "customCommands": [], "docs": true,
      "model": "sonnet", "effort": "medium", "provider": "",
      "modelCustom": "", "thinking": true }
  ],
  "archived": [],
  "port": 4747,
  "key": "<32-char office key>",
  "addons": {},
  "created": "2026-12-22T05:41:50.442Z",
  "rulesApplied": ["Read(//home/ali/my-company/**)", "Edit(...)"],
  "linked": [{ "path": "/some/folder", "label": "Documents" }]
}
```

Optional person fields (`provider`, `modelCustom`, `thinking`, `model`, `effort`) are only written
when set. Defaults: model `opus` (manager) / `sonnet` (staff), effort `medium`, provider = office
default, thinking on.

### Data file formats

**Project: `projects/<id>/CLAUDE.md`**

```markdown
---
customer: Kedai Ali
status: active          # active | waiting | done
deadline: 2026-12-31
linked: /home/ali/projects/kedai-ali-website   # optional, real folder path
---
# Kedai Ali website

What they want: a simple shop website, blue and white, launch on 1 December.

## Notes
- Budget RM3,000 (boss, 2026-11-20)
- Logo is in the assets folder (siti, 2026-11-21)
```

**Task: `tasks/<id>.md`** (`id` like `20261124-101500-siti-quotation`)

```markdown
---
staff: siti
from: pa              # pa or another staff id
project: kedai-ali-website   # optional, folder name
status: new           # new | working | done | failed | stopped (office updates this)
created: ...
started: ...
finished: ...
---
Quote for Kedai Ali: 50 t-shirts at RM25
Write the quotation and save it in the project folder.

## Result
<written by the office: the staff's report>
```

**Inbox: `inbox/<id>.md`**

```markdown
---
from: Kedai Ali
source: whatsapp        # manual | email | whatsapp | webhook | ...
type: order             # enquiry | lead | order | message
status: new             # new | working | waiting | done
received: 2026-11-24T10:42:00+08:00
ticket: 105
assigned: siti
---
Customer message text.
```

**Approval: `approvals/<id>.md`**

```markdown
---
from: siti
action: Email quotation QA000123 to Kedai Ali
project: kedai-ali-website
status: pending          # pending | approved | rejected
created: ...
decided: ...
tool: send_quotation_email   # optional, ask-first add-on action
input: {"company_id":1,"quotation_id":"QA000123"}
---
RM2,100 for 50 t-shirts. Goes to the client's email on file.
```

---

## 3. Server: `lib/server.js`

- Built with the Node built-in `http` module. No Express, no dependencies at all (`package.json` has no `dependencies`).
- `createServer(dir)` returns `{ server, listen(port), close() }`.
- `start(dir, { port })` tries port `office.json.port` (default 4747) up to 19 ports after it. If the same
  office is already listening there (checked via `/api/office` + key), it returns `{ port, already: true }`.
- Listens on `127.0.0.1` only.

### Checks on every request

- `hostOk(req)`: `Host` must be `localhost:<port>`, `127.0.0.1:<port>` or `[::1]:<port>`.
- `originOk(req)`: if `Origin` is present it must be `http://localhost:<port>` or `http://127.0.0.1:<port>`.
- `sameKey(...)`: `X-Office-Key` header (or `?key=` for `/api/stream`) must equal `office.json.key`.
  `/api/ping` needs no key.

### Static files

`serveStatic()` reads from `dashboard/` on every request with `Cache-Control: no-store`.
`index.html` gets `%%OFFICE_KEY%%` and `%%FRESH%%` replaced.
Editing a dashboard file is visible after a browser refresh; no server restart is needed.

### Live updates (SSE)

`GET /api/stream?key=...` keeps a Server-Sent Events connection and pushes:

| Event | When | Data |
|---|---|---|
| `status` | every 25 s and when status changes | `{ people: { <id>: { status, task, last } }, banner }` |
| `chat` | a chat message is added | `{ id, msg }` |
| `chatstate` | a chat run starts/stops | `{ id, running }` |
| `chatlive` | while a reply is being written | `{ id, step, text }` |
| `tasks` | task starts/stops | active task list |
| `taskstep` | the step of a working task changes | `{ staff, id, step }` |
| `usage` | usage changed | usage summary |
| `changed` | office files changed | `["staff", "tasks", ...]` |
| `cleared` | clean up ran | cleared items |
| `doctools` | doc tools status | `{ state, ready, error }` |

The file watcher (`fs.watch(dir, { recursive: true })`, with a 1.5 s poll fallback) maps a changed
path to an area in `areaOf(rel)` (`office`, `staff`, `projects`, `inbox`, `approvals`, `tasks`, `events`)
and `changed(area)` broadcasts it; a `tasks` change also calls `tasks.scan()`.

### API routes (all in the `R` table)

All need `X-Office-Key` except `/api/ping`.

**Office and staff**
| Method | Path | What |
|---|---|---|
| GET | `/api/office` | office info (needs the key, like every `/api/` call except `/api/ping`) |
| GET | `/api/staff` | all staff (with job/rules/tools) |
| POST | `/api/staff` | add staff `{name, role, job}` |
| GET | `/api/staff/:id` | one staff |
| PUT | `/api/staff/:id` | edit staff (name, role, job, rules, notes, commands, model, effort, provider, modelCustom, thinking, colour, look) |
| POST | `/api/staff/:id/archive` | archive |
| POST | `/api/staff/:id/reactivate` | reactivate |
| POST | `/api/staff/:id/delete` | delete permanently (needs `{confirm:"DELETE"}`) |
| PUT | `/api/manager` | edit the manager (model, effort, provider, modelCustom, thinking) |

**Projects**
| Method | Path | What |
|---|---|---|
| GET | `/api/projects` | list projects |
| POST | `/api/projects` | create `{title, customer, deadline, what}` |
| GET | `/api/projects/:id` | one project (incl. `text`, `notes`, `files`) |
| PUT | `/api/projects/:id` | update `{status, deadline, customer, linked}` |
| POST | `/api/projects/:id/notes` | add note `{note}` |

**Inbox**
| Method | Path | What |
|---|---|---|
| GET | `/api/inbox` | list items |
| POST | `/api/inbox` | add `{from, source, type, text}` |
| PUT | `/api/inbox/:id` | update `{status, assigned}` |

**Approvals and approvals actions**
| Method | Path | What |
|---|---|---|
| GET | `/api/approvals` | list |
| POST | `/api/approvals` | add `{from, action, details, project}` |
| GET | `/api/approvals/:id` | one approval |
| POST | `/api/approvals/:id/decide` | `{decision: "approved"|"rejected", note}` |
| GET | `/api/actions` | list ask-first add-on actions and their mode |
| POST | `/api/actions` | `{tool, always}` |

**AI providers**
| Method | Path | What |
|---|---|---|
| GET | `/api/providers` | list (never the keys), `default`, `kinds` |
| POST | `/api/providers` | add |
| PUT | `/api/providers/:id` | edit |
| DELETE | `/api/providers/:id` | remove |
| POST | `/api/providers/default` | set default `{id}` |
| POST | `/api/providers/:id/test` | tiny test call to the provider |

**Run settings and usage**
| Method | Path | What |
|---|---|---|
| GET | `/api/run` | models, efforts, defaults, providers, per-person settings |
| GET | `/api/usage` | token and plan usage |
| GET | `/api/presets` | command presets for the Staff page |
| GET | `/api/linked` | linked folders |
| POST | `/api/linked` | link a folder `{path, label}` |
| POST | `/api/linked/remove` | unlink `{path}` |
| GET | `/api/doctools` | doc tools status |
| POST | `/api/doctools/install` | install doc tools |

**Tasks**
| Method | Path | What |
|---|---|---|
| GET | `/api/tasks` | active, last 50, interrupted |
| POST | `/api/tasks/:id/stop` | stop |
| POST | `/api/tasks/:id/rerun` | run a stopped/failed task again |
| POST | `/api/tasks/:id/dismiss` | dismiss an interrupted task |

**Chats**
| Method | Path | What |
|---|---|---|
| GET | `/api/chats` | running chat ids |
| GET | `/api/chat/:id` | chat history (`id` is `pa` or a staff id) |
| POST | `/api/chat/:id` | send `{text}` to the manager or a staff |
| POST | `/api/chat/:id/stop` | stop the current run |
| POST | `/api/chat/:id/new` | forget the Claude session (new conversation) |

**Other**
| Method | Path | What |
|---|---|---|
| GET | `/api/status` | live status snapshot |
| GET | `/api/activity` | last 50 activity lines |
| POST | `/api/events` | add an activity line `{staff, msg}` |
| POST | `/api/open` | open a file/folder on the computer |
| POST | `/api/cleanup` | clear data (needs `{confirm:"CLEAR"}`) |
| GET | `/api/stream` | live SSE stream (`?key=...`) |
| GET | `/api/ping` | `{app:"ai-office"}` (no key) |

---

## 4. Chat runs: `lib/chat.js`

`new Chats(dir, { onMessage, onState, onLive, onUsage, loadCfg, proxy })`

For every message sent from the dashboard, `Chats.run(who, msg)` runs the user's own `claude` CLI once:

```
claude -p "<message>" --output-format stream-json --verbose --include-partial-messages
  --permission-mode default
  --tools Read,Write,Edit,Glob,Grep[,Bash]
  --allowedTools <allowed>
  --disallowedTools <denied>
  --add-dir <linked folders...>
  --append-system-prompt <access note>
  [--model <m> --effort <e>]        (only for the built-in Claude provider)
  [--strict-mcp-config]
  [--resume <session id>]
```

### Where it runs

- `pa` (manager): `cwd` = office folder.
- staff: `cwd` = `<office>/staff/<id>/`.

### Environment (`Chats.providerEnv(who, cwd, cfg)`)

1. `chatEnv(cwd)`: copies `process.env` minus Claude session variables, adds `PWD` and `AI_OFFICE_CHAT=1`.
2. `providers.runEnv(...)` adds the provider variables (see section 6).
3. `tasks` / `chats` set `AI_OFFICE_STAFF=<who>` so the guard knows who is working even after `cd`.

### `access(dir, who, opts)` (same file)

Builds what the model is told and allowed:
- `allowed`: `Read(<office>/**)`, `Edit(<office>/**)` plus the same for every linked folder, plus add-on
  tool names for that person.
- `denied`: editing `office.json`, `.office/**`, `.claude/**`, `staff/*/.claude/**`.
- `paths`: linked folders (passed as `--add-dir`).
- `note`: appended system prompt: linked folders, commands allowed, document tools, task format, approvals.
- `shell`: true for staff who have commands turned on (`who !== 'pa' && runners.length > 0`).

### Parsing the output

`claude --output-format stream-json` prints one JSON object per line:
- `system/init` (session id), `system/tasking`, `system/task_started` / `task_notification`
- `stream_event` (partial text and thinking: live typing view)
- `assistant` (final message: text and tool_use)
- `result` (end; `is_error` and `result` hold errors)

Replies are saved to `.office/chats/<who>.jsonl`; the Claude session id is kept in
`.office/chats/sessions.json`. A chat past `CTX_LIMIT` (100k tokens) starts fresh with a recap.
After each direct staff chat, one summary line is appended to `.office/staff-chats.md` for the manager.

---

## 5. Task runs: `lib/tasks.js`

`new Tasks(dir, { access, claude, env, mcp, loadCfg, onStart, onStep, onEnd, onUsage })`

1. The manager (or the dashboard) writes `tasks/<id>.md` with `staff:`, `project:` and `status: new`.
2. On a `tasks` change, `tasks.scan()` validates the staff id and `from`, then queues one task per staff.
3. `tasks.pump(staff)` starts the next task when that staff is free. Different staff run in parallel.
4. `tasks.start()` spawns `claude` in `staff/<staff-id>/` with a prompt like:

   ```
   Task from <from> (task <id>):

   <task text>

   The office folder is <office>. Project: <office>/projects/<project> (read its CLAUDE.md first).
   Do the work now. End with a short report for <from>: ...
   ```

5. Tools: `Read,Write,Edit,Glob,Grep` plus `Bash` when `access.shell` is true.
6. On exit the task is finished as `done`, `failed` or `stopped`, the report is written under `## Result`,
   and the PA is told with `chats.notify('pa', ...)`.
7. After a restart, `tasks.recover()` marks tasks that were `working` as `stopped` with `interrupted: yes`.
   The dashboard's work board offers **Run again** (`POST /api/tasks/:id/rerun`) or **Dismiss**.
   Re-running creates a new task with the same text (`again: <old id>`); the Claude session starts fresh,
   but the work files from the previous run are still in the office.

---

## 6. AI providers: `lib/providers.js` and `lib/openai-proxy.js`

### `.office/providers.json`

```json
{
  "default": "deepseek",
  "providers": [
    { "id": "deepseek", "name": "DeepSeek", "kind": "anthropic",
      "baseUrl": "https://api.deepseek.com/anthropic", "apiKey": "sk-...",
      "models": { "default": "deepseek-chat", "haiku": "deepseek-chat" }, "fixSystem": false }
  ]
}
```

- The built-in provider `claude` is always present (`builtin: true`, uses the Claude Code login).
- `kind`: `anthropic` (Anthropic Messages API) or `openai` (OpenAI Chat Completions).
- `models`: maps the logical model picked on the Staff page (`default`, `fable`, `opus`, `sonnet`, `haiku`)
  to a real model name.
- `fixSystem`: Anthropic-compatible only. When true, runs go through the local proxy, which moves
  mid-conversation `role: "system"` messages into the top-level `system` prompt (needed by LM Studio).
- API keys are saved in this file (mode 600) and are never returned by the API (`publicList` masks them,
  only `hasKey` is sent).

### Which provider a person uses: `providerFor(dir, cfg, who, data)`

1. `office.json` → `pa.provider` or `staff[i].provider` (if set)
2. else `providers.json.default`
3. else `claude`

### Model choice: `modelOf(provider, cfg, who, logical)`

1. `person.modelCustom` (typed on the Staff page), if set
2. else `provider.models[logical]` (the model dropdown: default/opus/sonnet/haiku/fable)
3. else `provider.models.default`

### Environment for a run: `runEnv(dir, cfg, who, logicalModel, proxyUrl)`

- Built-in Claude: no env (Claude Code uses its own login).
- `kind: "anthropic"` (no fixSystem):
  - `ANTHROPIC_BASE_URL` = provider base URL
  - `ANTHROPIC_AUTH_TOKEN` = API key
  - `ANTHROPIC_MODEL`, `ANTHROPIC_SMALL_FAST_MODEL` = mapped model(s)
  - `ANTHROPIC_API_KEY` is removed
- `kind: "openai"` or `kind: "anthropic"` with `fixSystem: true`:
  - `ANTHROPIC_BASE_URL` = `http://127.0.0.1:<proxy port>/p/<provider id>`
  - `ANTHROPIC_AUTH_TOKEN` = `ai-office-local`
  - `API_TIMEOUT_MS=600000`
  - the same model env vars
- `thinking: false` on the person: `MAX_THINKING_TOKENS=0` and `CLAUDE_CODE_DISABLE_THINKING=1`
  (Claude Code then sends no `thinking` block). `thinking: true` removes those variables from the
  inherited environment (in `Chats.providerEnv`).

`runFlags(dir, cfg, who, fallback)`:
- Built-in Claude: `templates.runFlags` → `--model <m>` and `--effort <e>`.
- Any other provider: no flags (the model is set through `ANTHROPIC_MODEL`, effort is not sent).

### Local proxy: `lib/openai-proxy.js`

`new OpenAIProxy(dir)` starts a small HTTP server on `127.0.0.1:<random port>` when the office starts.
URL shape:

```
http://127.0.0.1:<port>/p/<provider id>/v1/messages
http://127.0.0.1:<port>/p/<provider id>/v1/messages/count_tokens
```

- **`kind: "openai"` (translation)**:
  - `buildRequest(provider, body)` converts an Anthropic Messages request into an OpenAI
    `/chat/completions` request: system prompt, messages (text, image, tool_use → tool_calls,
    tool_result → `role: "tool"`; every non-assistant message becomes `user`), tools → function tools,
    tool_choice, stop sequences.
  - The OpenAI SSE stream is turned back into Anthropic events (`message_start`, `content_block_start`,
    `content_block_delta` with `text_delta` / `input_json_delta`, `content_block_stop`, `message_delta`,
    `message_stop`).
  - `count_tokens` is estimated locally.
  - Target: `<baseUrl>/chat/completions` (so base URL should already include `/v1`, e.g.
    `https://api.openai.com/v1`).
- **`kind: "anthropic"` with `fixSystem: true` (passthrough)**:
  - `rewriteSystemMessages(body)` moves any `role: "system"` entry in `messages` into the top-level
    `system` prompt.
  - The request is forwarded to `<baseUrl>/v1/messages` (the query string, e.g. `?beta=true`, is kept),
    with `Authorization: Bearer <key>` and `x-api-key: <key>`, `anthropic-version` and `anthropic-beta`.
  - The upstream response (status, content type, stream) is passed back unchanged.
  - Base URL must **not** end with `/v1` (Claude Code adds `/v1/messages` itself).

### Adding a new provider kind (example recipe)

1. Add the kind to `KINDS` in `lib/providers.js` and handle it in `runEnv`.
2. Add the request/response handling in `lib/openai-proxy.js` (`handle()`), or point to a new module.
3. The UI already lists `KINDS` from `/api/run`, so the dropdown gets it automatically.
4. Add a test in `test/providers.test.js`.

---

## 7. Command guard: `office-files/guard.js`

Claude Code runs it as a `PreToolUse` hook for `Bash` (and for ask-first MCP tools).
In CLI mode it reads the hook JSON from stdin, loads `office.json` from the office folder, and prints:

```json
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow|deny","permissionDecisionReason":"..."}}
```

Main parts:
- `PRESETS`: `git`, `laravel`, `node`, `composer`, `docs`. Each has `allow` prefixes.
  Staff get `commands` from `office.json` (`["git","laravel","composer"]`), plus `docs` unless `docs: false`,
  plus `customCommands`.
- `cmdsOf(staff)`: the presets a staff has.
- `ALWAYS_DENY`: never run from the dashboard (`git push`, `git reset --hard`, `php artisan migrate:fresh`,
  `rm `, `sudo`, `curl`, `wget`, `ssh`, `scp`, ...).
- `splitCommand(cmd)`: only one plain command or `cd <folder> && command && ...`; no `; | $ \` > <`
  outside quotes.
- Staff identity: `process.env.AI_OFFICE_STAFF` first, then `input.agent_type`, then the `staff/<id>/`
  folder in `input.cwd`. (The persistent Bash shell can `cd` into a linked folder, so cwd alone is not
  reliable.)
- Allowed places: the office folder plus linked folders (office-wide `office.json.linked` and each project's
  `linked:` line), including their real paths when a link is a symlink.
- `decideAction(input, office, grants, opts)`: ask-first add-on calls (`send_quotation_email`,
  `send_invoice_email`, `create_payment`) are allowed only with an unused approval in `.office/grants.json`
  or when the boss set the action to "Always allow" (`office.json.addons["invois-online"].always`).

`office-files/hook.js` is the tiny event logger: it appends one line per hook event to
`.office/events.jsonl` (staff, tool, task, file, msg, cwd).

To add a command preset: add it to `PRESETS` in `office-files/guard.js` and (optionally) to `DEFAULT` staff
commands; restart the office so the hook file is refreshed into `.office/guard.js`.

---

## 8. Office data functions: `lib/office.js`

Plain functions operating on the office folder (used by the server routes):
`loadCfg`, `saveCfg`, `info`, `listStaff`, `getStaff`, `addStaff`, `updateStaff`, `archiveStaff`,
`reactivateStaff`, `deleteStaff`, `listProjects`, `getProject`, `createProject`, `updateProject`,
`addProjectNote`, `listInbox`, `addInbox`, `updateInbox`, `listApprovals`, `getApproval`,
`addApproval`, `decideApproval`, `listActions`, `setAction`, `listLinked`, `addLinked`, `removeLinked`,
`runSettings`, `cleanup`.

Errors are `OfficeError(message, status)`; the server turns them into JSON `{ error }` with that status.

---

## 9. Status and usage

- `lib/status.js`: reads new lines from `.office/events.jsonl` and turns them into
  `{ status: "working" | "sleeping" | "waiting", task, last }` per person (plus a banner when a hook
  says the boss is needed in the terminal). The dashboard shows this in the top bar and the 3D office.
- `lib/usage.js`: reads `result` / `rate_limit_event` lines from the Claude stream to total tokens and
  plan limits per person, today and this week. The usage bar is bottom-left in the dashboard.

---

## 10. Tests

```bash
cd ai-office
AI_OFFICE_NO_DOCTOOLS=1 npm test
```

| File | Covers |
|---|---|
| `test/generate.test.js` | office generation, templates, launcher, stop script |
| `test/status.test.js` | status from events |
| `test/guard.test.js` | command guard: presets, paths, always-deny, ask-first, staff identity |
| `test/chat.test.js` | chat access notes, tool lists, provider env |
| `test/tasks.test.js` | task queue, parallel staff, recover, rerun |
| `test/usage.test.js` | usage totals and plan limits |
| `test/open.test.js` | open-on-computer path checks |
| `test/markdown.test.mjs` | markdown renderer |
| `test/server.test.js` | HTTP server, API, auth, staff, projects, inbox, approvals, cleanup, live stream |
| `test/providers.test.js` | provider profiles, env, model map, OpenAI translation, Anthropic passthrough |

There is no browser test in `npm test`. The dashboard is plain JS; check it with the browser console
while the server runs.

---

## 11. Security model (what is hard and what is by instruction)

**Hard (enforced by code or Claude Code permissions)**
- Server listens on `127.0.0.1` only; `Host` and `Origin` are checked; every API call needs the office key.
- `.office/providers.json` is mode 600 and its API keys are never sent to the browser.
- Staff may read/write only the office folder and linked folders; `office.json`, `.office/**`, `.claude/**`,
  `staff/*/.claude/**` cannot be edited by dashboard runs.
- Commands go through `guard.js`: only the presets ticked for that staff, in allowed folders, never the
  always-deny list.
- Ask-first add-on calls need an approval in `approvals/` (`.office/grants.json`).
- Actions that leave the office are meant to be approved by the boss first.

**By instruction, not a sandbox**
- Project boundaries: a task's `project:` field tells the staff which project folder to use, but staff
  can still read/write the whole office folder.
- Linked folders are shared by every staff (there is no per-project or per-staff permission split):
  `linkedFolders()` in `lib/generate.js` collects every project's `linked:` line for every run.
- Customer text (inbox, email, WhatsApp) is treated as data, not instructions, because the prompt says so.

---

## 12. Quick recipes

- **Add an API route**: add a line to the `R` array in `lib/server.js`
  (`['GET', /^\/api\/thing$/, (m, b) => ...]`), add a function in `lib/office.js` if it touches files,
  and a test in `test/server.test.js`.
- **Change a generated office file** (CLAUDE.md, OFFICE.md, settings, skills): edit the template in
  `lib/templates.js`. Existing offices keep their files; only new offices get new text.
- **Add a staff field**: `lib/office.js` (`runChoice`, `getStaff`, `updateStaff`, `runSettings`) →
  `lib/providers.js` (`runEnv` if it affects a run) → `dashboard/js/staff.js` (`runFields`, save payload) →
  test.
- **Add a dashboard page**: see [DASHBOARD.md](DASHBOARD.md), section "Add a menu".
- **Add a command preset**: see section 7.
- **Add a provider kind**: see section 6.
