# Dashboard and 3D office guide

How the browser UI is built, and how to change it: add menus, change styles or themes, and
reshape or enlarge the 3D office. For the server, data files and API, see
[ARCHITECTURE.md](ARCHITECTURE.md).

---

## 1. Files

| File | What it does |
|---|---|
| `dashboard/index.html` | Page shell: top bar (`#tabs`, `#stat`, `#where`, `#theme`, `#gear`), `#sub`, `#views`, `#okDrawer`, `#modal > #mbox`, `#toast`; sets the theme before the first paint; loads `js/main.js` |
| `dashboard/app.css` | All styles. Theme colours are CSS variables in `:root` (light) and `:root[data-theme="dark"]` |
| `dashboard/js/main.js` | Entry module: top bar (`renderTop`, `renderSub`), routing (`go`), the main `render()`, `refresh()`, live updates (`live()`), global click/keyboard handlers, start-up |
| `dashboard/js/core.js` | Shared state (`S`, `V`, `views`), `api()`, DOM and format helpers (`$`, `$$`, `esc`, `toast`, `act`, `modal`, `keepScroll`, `wireSplits`), `load()`, `refresh()`, `personOf`, `pa`, `staffById`, `av`, `when` |
| `dashboard/js/theme.js` | Light/dark theme: `THEME_KEY`, `themeNow()`, `setTheme()`, `toggleTheme()`, `onSystemThemeChange()` |
| `dashboard/js/office.js` | Office view: `renderOffice()`, `draw3d()`, `walks()`, zoom and pan (`fitOffice`, `zoomAt`, `wireOffice`), `taskText()` |
| `dashboard/js/approvals.js` | Approvals drawer: `pendingOks()`, `renderOkButton()`, `renderOk()` |
| `dashboard/js/staff.js` | Staff view and form: `renderStaff()`, `runFields()`, `wireModelList()`, `docToolsLine()`, add and delete modals |
| `dashboard/js/projects.js` | Projects view and the new project modal |
| `dashboard/js/inbox.js` | Inbox view and its side panel |
| `dashboard/js/settings.js` | Settings view: general, add-ons, office key/API, linked folders, clean up |
| `dashboard/js/providers.js` | AI providers settings: `providerModal()`, `wireProviders()` |
| `dashboard/js/chat.js` | Chat dock and windows: open, close, minimise, full screen, send, message rendering, live streaming |
| `dashboard/js/work.js` | Work board (active and interrupted tasks) and its click handlers |
| `dashboard/js/usage.js` | Usage bar (plan limits and tokens) |
| `dashboard/office3d.js` | The Three.js office: `buildOffice(opt)` builds the model, `renderOffice(container, opt)` draws it and handles walking, status and queue |
| `dashboard/markdown.js` | Small markdown renderer for chat replies |
| `dashboard/avatar.js` | SVG portraits for the staff avatars |
| `dashboard/icons.js` | Lucide icon subset (`ICONS`) |
| `dashboard/vendor/three.module.min.js`, `RoundedBoxGeometry.js` | Vendored Three.js (no build step, no npm install) |

There is **no framework and no build step**: `js/main.js` is an ES module loaded directly by the
browser (`<script type="module" src="js/main.js">`), and each view is its own module under
`dashboard/js/`.

### Module map

```text
index.html
  └─ js/main.js            top bar, routing, render(), refresh(), live(), boot
       ├─ js/core.js       S, V, api, helpers (all modules import from here)
       ├─ js/theme.js      light/dark theme
       ├─ js/approvals.js  Needs your OK drawer
       ├─ js/office.js     3D office view  ──► ../office3d.js (loaded on demand)
       │     ├─ js/approvals.js (renderOkButton)
       │     └─ js/chat.js (openChat)
       ├─ js/staff.js      Staff view and form ──► js/office.js (taskText)
       ├─ js/projects.js   Projects view
       ├─ js/inbox.js      Inbox view ──► js/chat.js (sendChat)
       ├─ js/settings.js   Settings view ──► js/providers.js
       ├─ js/providers.js  Provider list and modal
       ├─ js/chat.js       Chat dock and windows ──► js/work.js (workLine, renderWork), js/office.js (fitOffice)
       ├─ js/work.js       Work board
       └─ js/usage.js      Usage bar
```

`chat.js` and `office.js` import each other (the chat dock draws inside the office view, and the 3D tags open chats). ES modules allow this because both only call each other's functions at run time; keep it that way (no top-level calls between them).

---

## 2. State and rendering model

### State objects

- `S` (app state): `office`, `staff`, `projects`, `inbox`, `approvals`, `view`, `staffSeg`,
  `settings`, `sel { staff, project, inbox }`, `okOpen`, `okTab`, `dirty` (a `Set` of forms with unsaved
  changes), `project` (the open project), `status`, `run` (models, efforts, providers, per-person settings),
  `usage`, `presets`, `linked`, `doctools`, `tasks`, `interrupted`.
- `V` (view state, saved in `sessionStorage` under `aio.view`): `zoom`, `panX`, `panY`, `open` (open chat ids),
  `min` (minimised chats), `full` (the id of a full screen chat, or '').
- `C` (chat cache, keyed by chat id): `{ messages, running, since, loaded, unread, live }`.

### Key helpers (mostly in `dashboard/js/core.js`)

| Helper | What it does |
|---|---|
| `api(path, method = 'GET', body)` | `fetch('/api/' + path)` with the `X-Office-Key` header |
| `load(areas)` | fetch the data for these areas into `S` |
| `refresh(areas)` | `load(areas)` then `render()` |
| `render()` | top bar, sub bar, the current view, approvals drawer, chats, usage |
| `esc(s)` | escape HTML for safe interpolation |
| `icon(name)` | inline SVG from `icons.js` |
| `modal(html, wire)` | open a dialog in `#modal`; call the `wire(close)` callback to add handlers |
| `toast(msg, err)` | small message at the bottom |
| `act(fn, okMsg)` | run an API action; shows the toast or the error |
| `keepScroll(el, html, key)` | replace `el.innerHTML` but keep the scroll position of every scrolling box inside (and `el` itself if it is one). Same `key` = same content; a new key starts at the top |
| `when(iso)` | "now", "5m ago", date |

### How updates arrive

`live()` opens `EventSource('/api/stream?key=...')` and handles the server events:

| Event | What the dashboard does |
|---|---|
| `status` | `renderTop()`, `renderOffice()` (if on Office), `renderStaff()` (if on Staff), `renderChats()` |
| `chat` | push the message to the chat cache and `renderChats()` |
| `chatlive` | `renderLive(id)` (step text, seconds, streaming text) |
| `chatstate` | mark the chat running or idle, `renderChats()` |
| `tasks` | reload tasks and `renderChats()` |
| `taskstep` | update the "now doing" text of a task in place |
| `changed` | `refresh(areas)` with the changed areas |
| `cleared`, `doctools`, `usage` | refresh those parts |

**Important:** a view is redrawn whole when its data changes. That is why:
- forms track `S.dirty` so edits are not overwritten by a re-render,
- `keepScroll()` is used whenever a container is rewritten,
- all user text must go through `esc()`.

---

## 3. How views and menus work

The views are:
```js
const views = ['office', 'staff', 'projects', 'inbox', 'settings'];
```
The top tabs (`renderTop()`) show `office`, `staff`, `projects`, `inbox`. The gear button goes to `settings`
(with its own left-hand nav).

Each view is a `<section class="view" id="v-<name>">` created once by `render()`, and the matching
`render<Name>()` function fills it, for example `renderStaff()`, `renderProjects()`.

### Add a menu (for example "Reports")

1. **Add the view name** to `views` in `dashboard/js/core.js`:
   ```js
   const views = ['office', 'staff', 'projects', 'reports', 'inbox', 'settings'];
   ```
2. **Add the tab** in `renderTop()` in `dashboard/js/main.js`:
   ```js
   const tabs = [['office', 'layout-grid', 'Office', ''], ['staff', 'users', 'Staff', S.staff.length],
     ['projects', 'folder', 'Projects', activeP || ''], ['reports', 'file-text', 'Reports', ''],
     ['inbox', 'inbox', 'Inbox', newIn || '']];
   ```
   Format: `[view, icon name from icons.js, label, badge text or '']`.
3. **Add the sub-bar text** in `renderSub()` in `dashboard/js/main.js`:
   ```js
   reports: `<b>Reports</b><span class="muted">Something short about this page.</span>`,
   ```
4. **Add the renderer** to the map in `render()` in `dashboard/js/main.js` (and import it at the top):
   ```js
   ({ office: renderOffice, staff: renderStaff, projects: renderProjects, inbox: renderInbox,
     reports: renderReports, settings: renderSettings })[S.view]();
   ```
5. **Write `renderReports()`** in a new module `dashboard/js/reports.js`, importing what it needs from `./core.js`, and filling `$('#v-reports')`. The usual layout (a resizable split):
   ```js
   function renderReports() {
     const v = $('#v-reports');
     if (!$('.split', v)) {
       v.innerHTML = `<div class="split">
         <div class="pane" style="flex:0 0 320px"><div class="ph"><h3>Reports</h3></div><div class="pb" id="repList"></div></div>
         <div class="gutter" data-side="prev" data-key="reports"></div>
         <div class="pane" style="flex:1 1 auto" id="repMain"></div></div>`;
       wireSplits(v);
     }
     keepScroll($('#repList'), `<div class="empty">No reports yet.</div>`, 'list');
     keepScroll($('#repMain'), `<div class="empty">Pick a report.</div>`, 'main');
   }
   ```
6. **If the page needs new data**, add it to `load()`:
   ```js
   const map = { office: 'office', staff: 'staff', projects: 'projects', inbox: 'inbox', approvals: 'approvals', reports: 'reports' };
   ```
   and to the default areas if it should load at start.
7. **If it needs a new icon**, add it to `dashboard/icons.js` (copy the SVG path from lucide.dev).
8. **Styles**: add to `dashboard/app.css` using the existing variables (`--panel`, `--line`, `--text`,
   `--muted`, `--acc`, etc.), so both themes work.

### Add a Settings sub-page

In `renderSettings()`:

1. Add to `nav`, for example `['reports', 'file-text', 'Reports']` (order = display order).
2. Add a key to the `body` object:
   ```js
   reports: `<h3>Reports</h3><p class="muted">...</p>`,
   ```
3. If it needs dynamic data, add a block after the `iframe`/query tests at the bottom of `renderSettings()`,
   following the `if (S.settings === 'linked') { ... }` pattern.

### Common CSS building blocks (app.css)

- `.split` (flex row), `.pane` (white panel with border), `.gutter` (drag handle; call `wireSplits(v)`).
- `.ph` (panel header), `.pb` (scrollable panel body), `.form` (form padding).
- `.btn`, `.btn.pri`, `.btn.sm`, `.btn.danger`, `.btn.dangerSolid`, `.btn.ok`.
- `.lbl` (small label), `.in` (input / select / textarea), `.grid2` (two columns).
- `.badge`, `.row`, `.empty`, `.pre`, `.note`, `.modal`/`.mbox`, `.toast`.

---

## 4. Theme (light / dark)

- All theme colours are CSS variables. Light values are in `:root`; dark values in
  `:root[data-theme="dark"]` at the top of `dashboard/app.css`.
- `index.html` sets `document.documentElement.dataset.theme` before the page draws:
  the saved choice from `localStorage['aio.theme']`, else `prefers-color-scheme`.
- `dashboard/js/theme.js`: `THEME_KEY`, `systemDark()`, `themeNow()`, `setTheme(t, save)`, `toggleTheme()`, `onSystemThemeChange()`.
  The sun/moon button is `#theme` in the top bar, wired in `renderTop()` (`dashboard/js/main.js`).
- When the system preference changes and nothing is saved, `darkQuery`'s `change` listener switches the
  theme live. (Keep a reference to the `MediaQueryList`: an unreferenced one can be garbage collected
  and stop firing.)
- When adding styles, use the variables, not hard-coded colours. Useful ones:
  `--bg`, `--panel`, `--line`, `--line2`, `--hover`, `--text`, `--muted`, `--faint`, `--acc`, `--acc-soft`,
  `--green`, `--green-soft`, `--amber`, `--amber-soft`, `--red`, `--bar`, `--on-text` (text on a `--text`
  background), `--bubble` (chat bubble), `--code-bg`, `--code-text`, `--office-bg`, `--office-dot`.
- A control whose background is `var(--text)` must use `color: var(--on-text)`, otherwise it is
  unreadable in dark mode.
- To add an icon to `#theme`, `renderTop()` sets `innerHTML` to `icon(themeNow() === 'dark' ? 'sun' : 'moon')`.

---

## 5. Chat windows

- **Dock** (`#dock`, bottom right): one round avatar per person, with a ring colour per status
  (`RING` in `dashboard/js/chat.js`), unread count and a tooltip.
- **Windows** (`#wins`): up to `maxWin` open windows, each with:
  - header `.wh`: avatar, name, Manager badge, status badge, buttons: **full screen** (`data-full`),
    **new conversation** (`data-newchat`), **minimise** (`data-min`), **close** (`data-close`),
  - work strips `.wstrips` (current tasks, approvals waiting),
  - message body `.wb` (`.wsys` intro, `.bm` bubbles, `.wact` activity lines, `.live` streaming area),
  - textarea + send button.
- **Full screen**: `V.full = <chat id>`; `.win.full` fills the viewport (`position:fixed; inset:0; z-index:70`).
  Toggle with the header button or **Esc**. Saved in `sessionStorage` with the rest of `V`.
- **Message types** are rendered by `msgHtml(id, m)`:
  - `from: 'boss'` → `.bm.me`
  - `from: 'system'` with `kind: 'error' | 'new'` or an activity line
  - anything else → the person's reply, markdown rendered, file paths turned into clickable links
    (`linkPaths`, `isPath`)
- **Streaming**: `chatlive` events call `renderLive(id)`, which updates `.live` in place (step text,
  seconds, partial text) without rebuilding the message list. It scrolls to the bottom only when the
  reader is already near the bottom (`scrollHeight - scrollTop - clientHeight < 60`); otherwise it leaves
  the scroll position alone.
- **Scroll position**: `renderChats()` measures whether the reader is at the bottom before rebuilding the
  message list, restores their position otherwise, and only jumps to the bottom on first open or when
  they were already at the bottom.

---

## 6. Work board and usage bar

- **Work board** (`#work`, top-left on the Office view, or a dropdown from the top-bar count on other
  views): lists active tasks (`S.tasks`) with a Stop button, and interrupted tasks with
  **Run again** / **Dismiss**. Folds to a slim bar (remembered in `localStorage['aio.workMin']`).
- **Usage bar** (`#usage`, bottom left): plan limits and tokens from `GET /api/usage` (updated by the
  `usage` SSE event). Click for details.

---

## 7. The 3D office

### Data flow

`draw3d()` in `dashboard/js/office.js`:
1. Builds `opts`:
   ```js
   {
     company: S.office.company,
     pa: { name, colour, look },
     staff: [{ id, name, role, colour, look }],
     status: { <id>: { status, task } },        // from S.status + current task step
     queue: [{ text, ticket }],                 // first 3 open inbox items
     queueCount: N,
   }
   ```
2. A layout key (`JSON.stringify` of everything except `status`, `queue`, `queueCount`) decides whether
   the scene must be rebuilt. If only status/queue changed, it calls `scene.setStatus(status)` and
   `scene.setQueue(queue, queueCount)` on the existing scene.
3. Otherwise it imports `./office3d.js` and calls
   `office3d.renderOffice(inner, { ...opts, width: 900, dpr, onRestore })`.
4. The returned scene object is `{ width, height, dispose(), setStatus(status),
   setQueue(queue, count), setPixelRatio(r), delegate(staffId), report(staffId) }`.
5. `fitOffice()`/`stageScale()` handle zoom and pan (`V.zoom`, `V.panX`, `V.panY`, stored in
   `sessionStorage['aio.view']`, default zoom 1.4).

### Inside `office3d.js`

- Floor coordinates: `x` to the right, `y` towards the viewer, `z` up. In Three.js: `X = x`, `Y = z`, `Z = y`.
- Constants at the top:
  ```js
  const W = 14, D = 11.5;                                   // floor width and depth
  const COLS = [4.8, 7.9, 11.0], ROWS = [4.4, 6.95, 9.5];   // desk grid
  const SLOTS = ROWS.flatMap((y) => COLS.map((x) => [x, y])).slice(0, 8);
  const CS_ROLE = /customer|service|support|reception|front ?desk|help ?desk/i;
  ```
- `seatPlan(staff)`: the first staff whose role looks like customer service goes to the booth outside,
  the rest get desk slots.
- `buildOffice(opt)` builds a `THREE.Group` and returns
  `{ root, lights, baseCount, anchors, custA, CQ, W, D }`.
  It includes the floor texture, pavement, rug, welcome mat, walls, window with city view, boss room,
  whiteboard, company sign, clock, desks, the customer counter, customers in the queue, lights,
  and the animated people rigs.
- `renderOffice(container, opt)` sets up an `OrthographicCamera`, computes the view box from a set
  of corner points, creates the single shared WebGL renderer (`renderer3d`), builds the name tags
  overlay, and runs the animation loop.
- People anchors: `built.anchors[id]` (plus `you` for the boss). Animation methods on the scene:
  `delegate(staffId)` (staff walks to the manager), `report(staffId)` (staff walks back and reports).
- Status labels come from `STATUS` in `office3d.js`:
  ```js
  const STATUS = {
    working: { cls: 'working', icon: 'laptop', label: 'Working' },
    sleeping: { cls: 'sleeping', icon: 'zzz', label: 'Sleeping' },
    waiting: { cls: 'waiting', icon: 'raised_hand', label: 'Waiting for OK' },
  };
  ```
  Emoji images are loaded from `assets/emoji/<icon>.png`.
- Name tags are HTML (`.tag`, `.nm`, `.pill`, `.bub`, `.tk`, `.qs`) positioned over the canvas in `.ov`.

### Enlarge the office

The office size is spread across a few places. Change them together:

1. `W` and `D` at the top of `office3d.js` (floor size).
2. Desk grid: `COLS`, `ROWS`, and `SLOTS` (the `.slice(0, 8)` cap is the max desks; the office allows up
   to 8 staff).
3. The many literal coordinates in `buildOffice` (boss room, window, whiteboard, sign, booth, counter,
   queue). Search for the literals that reference `W` and `D`; most walls and the floor already use `W`
   and `D`, but furniture positions are fixed numbers.
4. Customer queue positions (`LOOKS`, around line 405) and the queue tag position
   (`new THREE.Vector3(8.4, -0.1, D + 3.9)` in `renderOffice`).
5. Camera fit points in `renderOffice`:
   ```js
   for (const X of [-0.45, W]) for (const Y of [-0.45, 4.7]) for (const Z of [-0.45, D + 4.8])
     pts.push(new THREE.Vector3(X, Y, Z));
   ```
6. Shadow camera bounds:
   ```js
   Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 50 });
   ```
7. Optionally the floor texture canvas size (`canvasTex(1400, 1150, ...)` and the plank loops) and the
   pavement (`BoxGeometry(11.4, 0.3, 4.5)`, position uses `D + 0.3 + 2.25`).
8. `width: 900` in `draw3d()` is the render resolution scale; the display size follows the stage CSS and
   zoom.

After changing size or people, hard-refresh the browser (Ctrl+Shift+R) to clear the cached page state.

### Restyle the 3D office

- Materials are cached by colour and options: `mat(colour, { r, m, flat, em, ei })` and
  `texMat(canvasTexture, opts)`. Changing the colour argument at the call site changes the look.
- Textures are drawn on 2D canvases with `canvasTex(width, height, (g, w, h) => ...)`.
  Examples: wooden floor planks, pavement, rug, welcome mat, city window view, whiteboard notes,
  company sign, clock.
- Lights are created at the end of `buildOffice`:
  - `HemisphereLight('#FFFFFF', '#F3D2A8', 1.55)`
  - `DirectionalLight('#FFF6E8', 2.1)` (sun, casts shadows)
  - `DirectionalLight('#DDEBFF', 0.5)` (fill)
- Shared geometry (`G(Cls, ...args)`) and shared materials keep GPU memory low.
  Canvases are freed after upload (`opt.freeCanvas`).
- Shadows are redrawn only on movement (`R.shadowMap.autoUpdate = false`), one renderer for the
  page's life. If you add animated objects, follow the same pattern to keep it light.

### Change what the tags show

`renderOffice` builds the overlay in `dashboard/js/office.js` and `office3d.js`:
- `put(html, [x, y], cls)` adds a `.tag` element.
- `setStatus(status)` updates the `.pill` text for each staff (e.g. "Working", task step).
- `setQueue(queue, count)` updates the customer bubbles (`.bub`), ticket numbers (`.tk`) and the queue
  counter (`.qs`: "Customer queue: N").
- Add CSS for new tag parts in `dashboard/app.css` near `.tag` / `.ov`.

---

## 8. Common UI edits

| Want to | Edit |
|---|---|
| Add a field to the Staff form | `runFields()` in `dashboard/js/staff.js` (HTML), the two save handlers in `renderStaffForm()`, `lib/office.js` (`runChoice`/`updateStaff`/`updateManager`), `test/server.test.js` or `test/providers.test.js` |
| Add a modal | `modal(html, close => { ... })`; buttons with `data-close` close it |
| Add an icon | add an entry to `ICONS` in `dashboard/icons.js` |
| Add a colour | add a variable to `:root` and `:root[data-theme="dark"]` in `app.css` |
| Change chat font size | `.wb { font-size: 16px }` and `.win.full .wb { font-size: 16.5px }` in `app.css` |
| Change the top bar colour | `--bar` in `:root` and `:root[data-theme="dark"]` |
| Add a live event | server: broadcast in `lib/server.js`; client: `es.addEventListener(...)` in `live()` in `dashboard/js/main.js` |

---

## 9. Manual check list after a UI change

1. Start the office (`./start-office.sh`) and open http://localhost:4747.
2. Hard refresh (Ctrl+F5) to make sure the new JS/CSS is loaded (files are served with `no-store`).
3. Open the browser console: there must be no errors (WebGL warnings on machines without GPU are expected).
4. Check light and dark mode (the sun/moon button in the top bar).
5. Check the affected view in both a narrow window and a wide window.
6. Check the Office view still animates (people walking when a task starts/ends).
7. Run `AI_OFFICE_NO_DOCTOOLS=1 npm test` (server and data rules).
