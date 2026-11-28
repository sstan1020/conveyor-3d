// Joins the parts. Every scan: program reads inputs and writes outputs, then the world moves.
// Every screen frame: run the scans that are due, then draw.
import { SCAN, createWorld, stepWorld } from 'app/sim';
import { createLogic } from 'app/logic';
import { createMergeWorld, stepMergeWorld, bookedFrames, filterFrames, branchColour, MAIN_COLOUR, FILTER_COLOUR,
  DISTANCES } from 'app/merge-sim';
import { createMergeLogic } from 'app/merge-logic';
import { createView } from 'app/view';
import { stoppedScan } from 'app/wiring';
import { createSclPanel } from 'app/panel';
import { createBuilder } from 'app/builder';
import { createBuildLogic } from 'app/build-logic';
import { createOperator } from 'app/operator';

// The samples. Each has its own machine, its own demo logic and its own variable names.
// The address says which one is shown: ...?sample=merge
const SAMPLES = {
  line: {
    makeWorld: createWorld,
    step: stepWorld,
    makeLogic: createLogic,
    programName: '演示逻辑',
    about: '',
    scl: true,    // the user's own SCL block can be loaded here
    example: true,    // the example block fits this machine
    counts: (w) => `线上 ${w.boxes.length} 个 · 已取走 ${w.picker.taken} 个`,
    names: {
      Start: '开始按钮', Stop: '停止按钮', B1: '进料段出口光电', B2: '出料段入口光电', B3: '取货位光电',
      Enc1: '进料段编码器脉冲', Enc2: '弯道段编码器脉冲', Enc3: '出料段编码器脉冲',
      M1_Run: '进料段电机', M1_Speed: '进料段速度', M2_Run: '弯道段电机', M2_Speed: '弯道段速度',
      M3_Run: '出料段电机', M3_Speed: '出料段速度', Pick: '取走箱子', Lamp_Run: '运行灯',
    },
  },
  merge: {
    makeWorld: createMergeWorld,
    step: stepMergeWorld,
    makeLogic: () => createMergeLogic(DISTANCES),
    programName: '汇流演示逻辑',
    about: '箱子一碰光电就订位，轮到它的时间才放行',
    legend: [[MAIN_COLOUR, '主线订位'], [branchColour(0), '支线 1'], [branchColour(1), '支线 2'], [FILTER_COLOUR, '滤波']],
    scl: false,
    buttons: ['Calib'],    // more push button inputs besides Start and Stop
    // flat frames on the belt: the places the control has booked, and its sensor filters
    frames: (w, scan, between) => {
      if (!scan.booked) return [];
      const booked = scan.booked();
      return [...bookedFrames(w, booked, between), ...filterFrames(w, booked.filter, between)];
    },
    counts: (w) => `已出线 ${w.delivered} 个 · 撞车 ${w.collisions} 次`,
    names: {
      Start: '开始按钮', Stop: '停止按钮', Calib: '校准按钮', B0: '主线进料等待光电', B1: '支线 1 等待光电',
      B2: '支线 2 等待光电', B3: '汇流后光电（校准用）', Enc: '合流段编码器脉冲', M0_Run: '主线进料电机', M0_Speed: '主线进料速度', M1_Run: '支线 1 电机',
      M1_Speed: '支线 1 速度', M2_Run: '支线 2 电机', M2_Speed: '支线 2 速度', M3_Run: '合流段电机',
      M3_Speed: '合流段速度', Lamp_Run: '运行灯',
    },
  },
  // the line the user builds (builder.js); its machine is made from the list of parts
  build: {
    step: stepWorld,
    programName: '演示逻辑：电机全开，分流轮流分',
    about: '',
    scl: true,
    example: false,
    counts: (w) => `线上 ${w.boxes.length} 个 · 出线 ${w.delivered + w.picker.taken} 个`
      + (w.branches.length || w.diverts.length ? ` · 撞车 ${w.collisions} 次` : ''),
    // motor n is a part of the line, after the last part a branch, after the last branch a divert
    nameOf: (key, w) => {
      const [, reader, what] = /^Rd(\d+)(?:_(Color|Id|Dest|Text))?$/.exec(key) ?? [];
      if (reader) {
        return `读箱器 ${reader} ${{ Color: '读到的颜色（1红 2蓝 3绿 4黄 0原色）', Id: '读到的编号', Dest: '读到的目的地号', Text: '读到的文字' }[what] ?? '前面有箱子'}`;
      }
      const [, divert, signal] = /^D(\d+)(?:_(At|Count))?$/.exec(key) ?? [];
      if (divert) return `分流 ${divert} ${{ At: '开关光电：分流点前有箱子', Count: '分流点已经过的箱子数' }[signal] ?? '开关（开 = 分走）'}`;
      const [, kind, n, field] = /^(B|Enc|M)(\d+)(?:_(Run|Speed))?$/.exec(key) ?? [];
      if (kind === 'B') return `光电 ${n}`;
      const sideBelts = n - w.parts.length;
      const where = sideBelts > w.branches.length ? `分流 ${sideBelts - w.branches.length} ` : sideBelts > 0 ? `支线 ${sideBelts} ` : `第 ${n} 段`;
      if (kind === 'Enc') return `${where}编码器脉冲`;
      if (kind === 'M') return `${where}${field === 'Run' ? '电机' : '速度'}`;
      return { Start: '开始按钮', Stop: '停止按钮', Pick: '取走箱子', Lamp_Run: '运行灯' }[key] ?? key;
    },
  },
};
const asked = new URLSearchParams(location.search).get('sample');
const sampleName = asked === 'merge' || asked === 'build' ? asked : 'line';
const sample = SAMPLES[sampleName];

const builderPanel = document.getElementById('builder');
let editing = sampleName === 'build';    // building: the picture stands still
let afterEdit = () => {};                // set below, once there is a picture
const builder = sampleName === 'build'
  ? createBuilder({ panel: builderPanel, onChange: (layout, selected) => afterEdit(layout, selected) })
  : null;
let world = builder ? createWorld(builder.layout()) : sample.makeWorld();
// the program that runs without an SCL block; the one for a built line goes with its list of parts
function makeDemo() {
  if (!builder) return sample.makeLogic();
  const layout = builder.layout();
  // one speed per motor: the parts of the line first, then the branches, then the diverts
  return createBuildLogic([...layout.parts, ...layout.branches, ...layout.diverts].map((item) => item.speed),
    world.picker.sensorId, world.diverts.map((divert) => divert.name));
}
// how long each push button input stays on
const buttonTime = Object.fromEntries(['Start', 'Stop', ...(sample.buttons ?? [])].map((name) => [name, 0]));
let due = 0;    // time that has passed but is not yet scanned
let programScan = makeDemo();    // the demo logic, or the user's SCL block
let programName = sample.programName;
let sclPanel = null;

function plcScan() {
  const { inputs, outputs } = world.io;
  for (const name in buttonTime) {
    inputs[name] = buttonTime[name] > 0;
    buttonTime[name] = Math.max(0, buttonTime[name] - SCAN);
  }
  operator.before(world, SCAN);            // the devices of the operator panel
  try {
    programScan(inputs, outputs, SCAN);    // the program: only the variable table
  } catch (error) {
    programScan = stoppedScan;             // like a PLC going to STOP
    programName = '程序出错，线已停';
    programScan(inputs, outputs, SCAN);
    sclPanel?.programFailed(error);
  }
  operator.cut(world);                     // the directly working ones act past the program
  sample.step(world, SCAN);                // the machine: obeys the outputs, writes the sensors
  operator.after(world);                   // which lamps are lit
}

// ----- operator panel -----
// made before the first scan, so its variables are in the table from the start

const operatorPanel = document.getElementById('operator');
const nameOfSignal = (key) => operator.describe(key) ?? sample.nameOf?.(key, world) ?? sample.names[key] ?? key;
let onVariables = () => {};    // set below, once the table and the SCL panel exist
let onOperatorSize = () => {};
const operator = createOperator({
  panel: operatorPanel,
  key: `sim3d-panel-${sampleName}`,
  world: () => world,
  nameOf: (key) => nameOfSignal(key),
  changed: () => onVariables(),
  resized: () => onOperatorSize(),
  close: () => document.getElementById('openOperator').click(),
});
operator.attach(world);

// ----- which sample -----
// set up before the 3D picture, which needs the final height of the card

for (const link of document.querySelectorAll('.samples a')) {
  if (link.dataset.sample === sampleName) link.setAttribute('aria-current', 'page');
}
const about = document.getElementById('about');
about.textContent = sample.about;
about.hidden = !sample.about;
document.getElementById('toggleScl').hidden = !sample.scl;
for (const part of document.querySelectorAll('.sclKey')) part.hidden = !sample.scl;
const cellsButton = document.getElementById('toggleCells');    // shows or hides the frames
cellsButton.hidden = !sample.frames;
let showFrames = true;
const legend = document.getElementById('legend');    // what the colours of the frames mean
for (const [colour, text] of sample.legend ?? []) {
  const item = document.createElement('span');
  const mark = document.createElement('i');
  mark.style.borderColor = `#${colour.toString(16).padStart(6, '0')}`;
  item.append(mark, text);
  legend.append(item);
}
legend.hidden = !sample.legend;
cellsButton.addEventListener('click', () => {
  showFrames = !showFrames;
  cellsButton.classList.toggle('open', showFrames);
  legend.hidden = !(sample.legend && showFrames);
});

// ----- calibration (the sample whose logic measures its distances) -----

const calibLine = document.getElementById('calib');
const calibText = document.getElementById('calibText');
const calibButton = document.getElementById('calibrate');
const INFEED_NAMES = ['主线', '支线 1', '支线 2'];
const distanceText = (distance) => INFEED_NAMES.map((name, k) => `${name} ${distance[`B${k}`]}`).join(' · ');
let lastReport = 0;    // number of the last calibration that has been told

function showCalibration() {
  const now = programScan.calibration?.();
  calibLine.hidden = !now;
  if (!now) return;
  const { running, report } = now;
  // short names here: the card must stay small on a small phone
  let lines = [`${now.measured ? '已校准' : '图纸'}距离（脉冲）`,
    ['主', '支1', '支2'].map((name, k) => `${name} ${now.distance[`B${k}`]}`).join(' · ')];
  if (running) {
    const who = running.infeed === 0 ? '主线的' : `${INFEED_NAMES[running.infeed]} 的`;
    if (!world.io.outputs.Lamp_Run) lines = ['校准暂停', '点“开始”继续'];
    else if (running.counted !== null) lines = [`校准中：${who}箱子已放行`, `已数 ${running.counted} 脉冲`];
    else if (running.clearing) lines = ['校准中', '等 B3 前面的箱子走完'];
    else lines = ['校准中', `等${who}箱子到光电`];
  }
  setText(calibText, lines.join('\n'));
  setText(calibButton, running ? '取消' : '校准');
  if (report && report.number !== lastReport) {
    lastReport = report.number;
    const said = report.done ? `校准完成（脉冲）：${distanceText(now.distance)}` : '校准没有完成，距离保持原来的数';
    dispatchEvent(new CustomEvent('sim3d-say', { detail: { text: said, seconds: 6 } }));
  }
}

// run the first 45 s before showing anything, so a visitor does not meet an empty line
if (!builder) for (let i = 0; i < 45 / SCAN; i++) plcScan();
showCalibration();    // its line is part of the card, whose height the picture needs

const card = document.querySelector('.card');
const view = createView(document.getElementById('scene'), world, () => card.getBoundingClientRect().bottom);
window.simWorld = world;    // lets a test look at the numbers
window.simView = view;

for (const [id, name] of [['start', 'Start'], ['stop', 'Stop'], ['calibrate', 'Calib']]) {
  if (name in buttonTime) document.getElementById(id).addEventListener('click', () => { buttonTime[name] = 0.1; });
}

// ----- variable table -----

const table = document.getElementById('table');
const cells = [];    // one entry per variable: where it comes from and its cell on screen

function buildTable() {
  table.textContent = '';
  cells.length = 0;
  for (const [title, group] of [['输入（传感器、按钮 → 程序）', 'inputs'], ['输出（程序 → 电机）', 'outputs']]) {
    const heading = document.createElement('h2');
    heading.textContent = title;
    table.append(heading);
    for (const key of Object.keys(world.io[group])) {
      const row = document.createElement('div');
      row.className = 'row';
      const parts = ['code', 'span', 'b'].map((tag) => document.createElement(tag));
      parts[0].textContent = key;
      parts[1].textContent = nameOfSignal(key);    // the names of panel devices are typed by the user
      row.append(...parts);
      table.append(row);
      cells.push({ group, key, cell: row.querySelector('b') });
    }
  }
}
buildTable();

// ----- SCL panel -----

const scl = document.getElementById('scl');
if (sample.scl) {
  sclPanel = createSclPanel({
    panel: scl,
    table: () => world.io,
    example: sample.example,
    makeDemoScan: makeDemo,
    // data-own-program tells update.js not to reload by itself while a loaded block is running
    useDemo: () => { programScan = makeDemo(); programName = sample.programName; delete document.body.dataset.ownProgram; },
    useBlock: (scan, name) => { programScan = scan; programName = name; document.body.dataset.ownProgram = 'yes'; },
  });
}

// one panel at a time; on a wide screen the operator panel has its own corner and stays
const panels = [['toggleTable', table], ['toggleScl', scl], ['openMusic', document.getElementById('musicPanel')],
  ['openOperator', operatorPanel]];
// beside the picture on a wide screen, and on a phone held sideways (as the page's styles say)
const operatorBeside = () => window.innerWidth >= 900 || (window.innerWidth >= 700 && window.innerHeight < 500);
const OPEN_KEY = `sim3d-panel-open-${sampleName}`;
function showPanel(own, open) {
  own.hidden = !open;
  for (const [id, other] of panels) document.getElementById(id).classList.toggle('open', !other.hidden);
}
for (const [id, own] of panels) {
  document.getElementById(id).addEventListener('click', () => {
    const open = own.hidden;
    const operatorWasOpen = !operatorPanel.hidden;
    for (const [, other] of panels) {
      if (other === own) continue;
      if (operatorBeside() && (other === operatorPanel || own === operatorPanel)) continue;
      other.hidden = true;
    }
    showPanel(own, open);
    if (own === operatorPanel) {
      try { localStorage.setItem(OPEN_KEY, open ? '1' : ''); } catch { /* not kept */ }
    }
    if (operatorWasOpen !== !operatorPanel.hidden) onOperatorSize();
  });
}
onVariables = () => { buildTable(); sclPanel?.refresh(false); };

// ----- keyboard shortcuts (computer) -----

const click = (id) => document.getElementById(id).click();

// ----- building a line -----

// the bar shows the building buttons or the running buttons
function showBar() {
  const only = (ids, shown) => { for (const id of ids) document.getElementById(id).hidden = !shown; };
  if (!builder) return only(['addStraight', 'addCurve', 'addEye', 'undo', 'runBuild', 'editBuild'], false);
  only(['addStraight', 'addCurve', 'addEye', 'undo', 'runBuild'], editing);
  only(['start', 'stop', 'toggleTable', 'editBuild'], !editing);
  only(['share', 'toggleCells'], false);    // sharing a built line comes in a later step
  only(['toggleScl', 'openOperator'], !editing);
  builderPanel.hidden = !editing;
  if (editing) {    // while building, the settings have the screen
    for (const own of [table, scl, operatorPanel]) showPanel(own, false);
  } else if (operatorWanted()) {
    showPanel(operatorPanel, true);
  }
  return undefined;
}

// was the operator panel left open last time? (only if there is something on it)
function operatorWanted() {
  try { return localStorage.getItem(`sim3d-panel-open-${sampleName}`) === '1' && operator.devices().length > 0; } catch { return false; }
}

// keeps the line clear of the panels: below them on a phone, beside the settings on a wide screen
function makeRoom() {
  const shown = !builderPanel.hidden;
  const wide = window.innerWidth >= 700;
  const operatorBelow = !operatorPanel.hidden && !operatorBeside() ? operatorPanel.offsetHeight + 8 : 0;
  world.bottomStrip = 80 + (shown && !wide ? builderPanel.offsetHeight + 8 : 0) + operatorBelow;
  world.rightStrip = shown && wide && !builderPanel.classList.contains('folded') ? builderPanel.offsetWidth + 16 : 0;
  world.topStrip = shown && !wide ? card.getBoundingClientRect().bottom : undefined;    // below the card
}

function use(next) {
  world = next;
  window.simWorld = world;
  operator.attach(world);
  operator.draw();
  showBar();
  makeRoom();
  view.setWorld(world);
  buildTable();
}

if (builder) {
  // the list of parts changed (or editing starts again): show the new machine, standing still
  afterEdit = (layout, selected) => {
    editing = true;
    const next = createWorld(layout);
    next.selected = `M${selected + 1}`;
    use(next);
    // the panel gets its new size after this returns
    requestAnimationFrame(() => { makeRoom(); view.refit(); });
    return next;
  };
  const refuse = (ok, why) => {
    if (ok) return;
    dispatchEvent(new CustomEvent('sim3d-say', { detail: { text: why, seconds: 3 } }));
    dispatchEvent(new Event('sim3d-warn'));
  };
  document.getElementById('addStraight').addEventListener('click', () => refuse(builder.addStraight(), '最多 30 段'));
  document.getElementById('addCurve').addEventListener('click', () => refuse(builder.addCurve(), '最多 30 段'));
  document.getElementById('addEye').addEventListener('click', () => refuse(builder.addEye(), '最多 12 个光电'));
  document.getElementById('undo').addEventListener('click', () => refuse(builder.undo(), '没有可以撤销的修改'));
  document.getElementById('editBuild').addEventListener('click', () => builder.show());
  document.getElementById('runBuild').addEventListener('click', () => {
    editing = false;
    const next = createWorld(builder.layout());
    due = 0;
    use(next);
    // a loaded SCL block starts again on the new line; without one the demo logic runs it
    if (!sclPanel.refresh(true)) {
      programScan = makeDemo();
      programName = sample.programName;
    }
  });
  builder.show();
} else {
  showBar();
  if (operatorWanted()) showPanel(operatorPanel, true);
}
onOperatorSize = () => { makeRoom(); view.refit(); };
if (!operatorPanel.hidden) onOperatorSize();
window.addEventListener('resize', () => { makeRoom(); view.refit(); });

const keys = {
  Space: () => { if (!editing) buttonTime[world.io.outputs.Lamp_Run ? 'Stop' : 'Start'] = 0.1; },
  KeyV: () => click('toggleTable'),
  KeyS: () => { if (sclPanel && !editing) click('toggleScl'); },
  KeyP: () => { if (!editing) click('openOperator'); },
  KeyO: () => { if (!sclPanel || editing) return; if (scl.hidden) click('toggleScl'); sclPanel.chooseFile(); },
  KeyR: () => view.resetView(),
  Escape: () => { for (const [id, own] of panels) if (!own.hidden) click(id); },
};

window.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
  if (event.target.closest?.('input, select, textarea')) return;    // the user is typing or choosing
  if (!document.getElementById('parts').hidden) return;    // the parts catalogue is in front
  const action = keys[event.code];
  if (!action) return;
  event.preventDefault();    // so a button that still has the focus is not pressed as well
  document.activeElement?.blur?.();
  action();
});

// ----- screen -----

const readout = document.getElementById('readout');
const programLine = document.getElementById('programName');

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function showNumbers() {
  if (editing) {
    const branchNote = (world.branches.length ? ` · 支线 ${world.branches.length} 条` : '')
      + (world.diverts.length ? ` · 分流 ${world.diverts.length} 条` : '');
    const readerNote = world.readers.length ? ` · 读箱器 ${world.readers.length} 个` : '';
    setText(readout, `✎ 编辑中 · 输送机 ${world.parts.length} 段${branchNote} · 光电 ${world.sensors.length} 个${readerNote}`);
    setText(programLine, '新零件接在最后。改好后点“运行”。');
    return;
  }
  const state = world.io.outputs.Lamp_Run ? '● 运行中' : '■ 已停止';
  setText(readout, `${state} · ${sample.counts(world)}`);
  setText(programLine, `程序：${programName}`);
  if (table.hidden) return;
  for (const { group, key, cell } of cells) {
    const value = world.io[group][key];
    const shown = typeof value === 'boolean' ? (value ? '开' : '关') : typeof value === 'string' ? value || '—'
      : Number.isInteger(value) ? String(value) : value.toFixed(2);
    setText(cell, shown);
    cell.classList.toggle('on', value === true);
  }
}

let lastTime = null;

function frame(now) {
  // at most 0.25 s at once, so a hidden tab causes no long catch-up
  due += lastTime === null ? 0 : Math.min((now - lastTime) / 1000, 0.25);
  lastTime = now;
  if (editing) due = 0;    // while building nothing runs

  while (due >= SCAN) {
    plcScan();
    due -= SCAN;
  }
  world.marks = sample.frames && showFrames ? sample.frames(world, programScan, due / SCAN) : [];
  view.draw(world, editing ? 1 : due / SCAN);
  operator.show();
  showNumbers();
  showCalibration();
  // sound.js listens and makes the effects of the line
  dispatchEvent(new CustomEvent('sim3d-frame', { detail: { world, booked: programScan.booked?.().places } }));
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
