// Office view: the live 3D office, zoom/pan and the walking staff.
import { icon } from '../icons.js';
import { $, $$, esc, S, V, saveView, pa, staffById, nameOf } from './core.js';
import { renderOkButton } from './approvals.js';
import { openChat } from './chat.js';

let office3d = null, scene = null, sceneKey = '', building = false, again = false;

function renderOffice() {
  const v = $('#v-office');
  if (!$('#officeWrap', v)) {
    v.innerHTML = `<div class="officeWrap live" id="officeWrap"><button class="okbtn" id="okStat"></button><div id="termBar"></div>
      <div class="officeStage" id="officeStage"></div><div class="loading" id="oLoad">Opening the office...</div></div>`;
    wireOffice();
  }
  const b = S.status.banner;
  document.body.classList.toggle('term', !!b);
  $('#termBar').innerHTML = b ? `<div class="termbar">${icon('circle-alert')}${esc(nameOf(b.who === 'pa' ? '' : b.who) || pa().name)} needs you in the terminal: ${esc(b.msg)}</div>` : '';
  renderOkButton();
  draw3d();
}

// "Siti: quote for Kedai Ali" -> "Quote for Kedai Ali" (the tag already shows the name)
function taskText(id, t) {
  const n = id === 'pa' ? pa().name : (staffById(id) || {}).name;
  const out = n && t ? t.replace(new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:,-]\\s*`, 'i'), '') : t || '';
  return out.charAt(0).toUpperCase() + out.slice(1);
}

// Rebuild the 3D office only when something it shows has changed.
async function draw3d() {
  const open = S.inbox.filter((x) => x.status !== 'done').sort((a, b) => Number(a.ticket) - Number(b.ticket));
  const opts = {
    company: S.office.company,
    pa: { name: pa().name, colour: pa().colour, look: pa().look || { scarf: true, skin: '#F2C9A0' } },
    staff: S.staff.map(({ id, name, role, colour, look }) => ({ id, name, role, colour, look })),
    status: Object.fromEntries(Object.entries(S.status.people).map(([k, x]) => [k, { status: x.status, task: (x.status === 'working' && ((S.tasks || []).find((t) => t.staff === k) || {}).step) || taskText(k, x.task) }])),
    queue: open.slice(0, 3).map((x) => ({ text: (x.text || '').split('\n')[0], ticket: x.ticket })),
    queueCount: open.length,
  };
  const { status, queue, queueCount, ...layout } = opts;
  const key = JSON.stringify(layout); // people or company: a rebuild. Status and the queue: the live scene updates.
  if (key === sceneKey) { if (scene && !building) { scene.setStatus(status); scene.setQueue(queue, queueCount); walks(); } return; }
  if (building) { again = true; return; }
  building = true; sceneKey = key;
  try {
    office3d = office3d || await import('../office3d.js');
    const inner = document.createElement('div');
    const r = await office3d.renderOffice(inner, { ...opts, width: 900, dpr: pixelRatio(scene ? stageScale() : 1.6), onRestore: () => { sceneKey = ''; draw3d(); } });
    const stage = $('#officeStage'); if (!stage) return;
    if (scene) scene.dispose();
    stage.replaceChildren(inner); scene = r;
    prevPeople = null; walks();
    stage.style.width = `${r.width}px`; stage.style.height = `${r.height}px`;
    $$('.tag[data-id]', inner).forEach((t) => { t.onclick = () => openChat(t.dataset.id); });
    const l = $('#oLoad'); if (l) l.remove();
    fitOffice();
  } catch (e) {
    console.error(e);
    const l = $('#oLoad'); if (l) l.textContent = 'This browser cannot show the 3D office. Everything else works.';
  } finally {
    building = false;
    if (again) { again = false; draw3d(); }
  }
}

// Someone starts a task Hana handed out: she walks over. Someone finishes: they walk to her and report.
let prevPeople = null;
function resetWalks() { prevPeople = null; }
function walks() {
  const now = S.status.people;
  const handed = (x) => x && x.status === 'working' && x.task !== 'Talking with you';
  if (prevPeople && scene && S.view === 'office') {
    for (const s of S.staff) {
      const a = prevPeople[s.id], b = now[s.id];
      if (!handed(a) && handed(b) && now.pa && now.pa.status === 'working') scene.delegate(s.id);
      if (handed(a) && (!b || b.status !== 'working')) scene.report(s.id);
    }
  }
  prevPeople = JSON.parse(JSON.stringify(now));
}

// The office is drawn at the size it is shown (zoom x screen sharpness), capped: no bigger buffer than needed.
const pixelRatio = (k) => Math.max(1, Math.min(2.5, Math.round(k * (window.devicePixelRatio || 1) * 4) / 4));
function stageScale() {
  const wrap = $('#officeWrap'); if (!scene || !wrap || !wrap.offsetWidth) return 1.6;
  return Math.min(wrap.clientWidth / scene.width, wrap.clientHeight / scene.height) * 0.94 * V.zoom;
}
let prTimer = null;
function fitOffice(animate) {
  const stage = $('#officeStage'), wrap = $('#officeWrap');
  if (!stage || !scene || !wrap.offsetWidth) return;
  const k = stageScale(), occ = ($('#wins') || {}).offsetWidth || 0;
  const shift = occ ? -Math.min(occ / 3, Math.max(0, (wrap.clientWidth - scene.width * k) / 2)) : 0; // never off the left edge
  stage.style.transition = animate ? 'transform .25s ease' : 'none';
  stage.style.transform = `translate(calc(-50% + ${(V.panX + shift).toFixed(1)}px), calc(-50% + ${V.panY.toFixed(1)}px)) scale(${k.toFixed(4)})`;
  const pct = $('#zPct'); if (pct) pct.textContent = `${Math.round(V.zoom * 100)}%`;
  clearTimeout(prTimer); prTimer = setTimeout(() => { if (scene) scene.setPixelRatio(pixelRatio(stageScale())); }, 300);
  saveView();
}
function zoomAt(z, cx, cy) { // keep the point under the cursor still
  const r = $('#officeWrap').getBoundingClientRect();
  const nz = Math.max(0.5, Math.min(4, z)); if (nz === V.zoom) return;
  const ox = (cx ?? r.left + r.width / 2) - (r.left + r.width / 2) - V.panX, oy = (cy ?? r.top + r.height / 2) - (r.top + r.height / 2) - V.panY;
  V.panX -= ox * (nz / V.zoom - 1); V.panY -= oy * (nz / V.zoom - 1); V.zoom = nz; fitOffice();
}
function wireOffice() {
  const wrap = $('#officeWrap');
  wrap.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(V.zoom * Math.pow(1.0015, -e.deltaY), e.clientX, e.clientY); }, { passive: false });
  wrap.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.tag[data-id],.okbtn,.termbar')) return;
    const sx = e.clientX - V.panX, sy = e.clientY - V.panY;
    wrap.setPointerCapture(e.pointerId); wrap.classList.add('panning');
    const mv = (ev) => { V.panX = ev.clientX - sx; V.panY = ev.clientY - sy; fitOffice(); };
    const up = () => { wrap.classList.remove('panning'); wrap.removeEventListener('pointermove', mv); wrap.removeEventListener('pointerup', up); };
    wrap.addEventListener('pointermove', mv); wrap.addEventListener('pointerup', up);
  });
  new ResizeObserver(() => fitOffice()).observe(wrap);
}


export { renderOffice, taskText, draw3d, walks, fitOffice, zoomAt, wireOffice, resetWalks };
