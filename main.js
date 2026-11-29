// Joins the parts. Every scan: program reads inputs and writes outputs, then the world moves.
// Every screen frame: run the scans that are due, then draw.
import { SCAN, createWorld, stepWorld } from 'app/sim';
import { createMergeWorld, stepMergeWorld, bookedFrames, filterFrames, DISTANCES } from 'app/merge-sim';
import { createMergeLogic } from 'app/merge-logic';
import { createView } from 'app/view';
import { stoppedScan, blockPlaces, autoWiring, createSclScan } from 'app/wiring';
import { FbProgram } from 'app/scl';
import { createSclPanel } from 'app/panel';
import { createBuilder, tidy } from 'app/builder';
import { createBuildLogic } from 'app/build-logic';
import { SAMPLE_FILES } from 'app/samples';
import { makeFile, fileText, readLineFile } from 'app/line-file';
import { createOperator } from 'app/operator';
import { planPanel, KINDS } from 'app/operator-core';
import { unpackLine } from 'app/link';

// The pages. Each has its own machine, its own demo logic and its own variable names.
// Visitors get the samples in the menu (the merge sample first). A line from outside comes as a
// link, ...#json={...} or ...?sample=build#line=... (compressed), or as a layout file opened on the
// device (?layout=file), and is only run. ...?layout=sort is the same as ...?sample=sort.
// ...?sample=build alone is the line editor: inside use only, no button or menu leads to it.
const SAMPLES = {
  // made from line files (samples.js): the line as JSON and its program in SCL, which runs here
  sort: {
    makeWorld: () => builtWorld(tidy(sampleLine('sort').layout)),
    makeLogic: () => programScanFor(compile(sampleLine('sort').program)),
    programName: '分拣演示：读目的地，红左蓝右黄直走',
    scl: false,
    counts: (w) => `线上 ${w.boxes.length} · 分好 ${w.delivered}${w.collisions ? ` · 撞车 ${w.collisions} 次` : ''}`,
  },
  accumulate: {
    makeWorld: () => builtWorld(tidy(sampleLine('accumulate').layout)),
    makeLogic: () => programScanFor(compile(sampleLine('accumulate').program)),
    programName: '积累演示：下一段空了才放行',
    scl: false,
    counts: (w) => `线上 ${w.boxes.length} · 取走 ${w.picker.taken}`,
  },
  merge: {
    makeWorld: createMergeWorld,
    step: stepMergeWorld,
    makeLogic: () => createMergeLogic(DISTANCES),
    programName: '汇流演示：碰光电订位，到时间放行',
    scl: false,
    buttons: ['Calib'],    // more push button inputs besides Start and Stop
    // flat frames on the belt: the places the control has booked, and its sensor filters
    frames: (w, scan, between) => {
      if (!scan.booked) return [];
      const booked = scan.booked();
      return [...bookedFrames(w, booked, between), ...filterFrames(w, booked.filter, between)];
    },
    counts: (w) => `出线 ${w.delivered} · 撞车 ${w.collisions} 次`,
    names: {
      Start: '开始按钮', Stop: '停止按钮', Calib: '校准按钮', B0: '主线进料等待光电', B1: '支线 1 等待光电',
      B2: '支线 2 等待光电', B3: '汇流后光电（校准用）', Enc: '合流段编码器脉冲', M0_Run: '主线进料电机', M0_Speed: '主线进料速度', M1_Run: '支线 1 电机',
      M1_Speed: '支线 1 速度', M2_Run: '支线 2 电机', M2_Speed: '支线 2 速度', M3_Run: '合流段电机',
      M3_Speed: '合流段速度', Lamp_Run: '运行灯',
    },
  },
  // a line made from a list of parts (builder.js): a test line from a link, or one being edited
  build: {
    step: stepWorld,
    programName: '演示：电机全开，分流轮流分',
    scl: true,
    counts: (w) => `线上 ${w.boxes.length} · 出线 ${w.delivered + w.picker.taken}`
      + (w.collisions ? ` · 撞车 ${w.collisions} 次` : ''),
    // motor n is a part of the line, after the last part a branch, after the last branch a divert
    nameOf: (key, w) => {
      const [, reader, what] = /^Rd(\d+)(?:_(Color|Id|Dest|Text))?$/.exec(key) ?? [];
      if (reader) {
        return `读箱器 ${reader} ${{ Color: '读到的颜色（1红 2蓝 3绿 4黄 0原色）', Id: '读到的编号', Dest: '读到的目的地号', Text: '读到的文字' }[what] ?? '前面有箱子'}`;
      }
      const [, divert, signal] = /^D(\d+)(?:_(At|Count))?$/.exec(key) ?? [];
      if (divert) return `分流 ${divert} ${{ At: '开关光电：分流点前有箱子', Count: '分流点已经过的箱子数' }[signal] ?? '开关（开 = 分走）'}`;
      const [, kind, n, field] = /^(B|Enc|M)(\d+)(?:_(Run|Speed))?$/.exec(key) ?? [];
      if (kind === 'B') return `光电 ${n}${w.sensors.find((sensor) => sensor.id === key)?.nc ? '（常闭）' : ''}`;
      const sideBelts = n - w.parts.length;
      const where = sideBelts > w.branches.length ? `分流 ${sideBelts - w.branches.length} ` : sideBelts > 0 ? `支线 ${sideBelts} ` : `第 ${n} 段`;
      if (kind === 'Enc') return `${where}编码器脉冲`;
      if (kind === 'M') return `${where}${field === 'Run' ? '电机' : '速度'}`;
      return { Start: '开始按钮', Stop: '停止按钮', Pick: '取走箱子', Lamp_Run: '运行灯' }[key] ?? key;
    },
  },
};
// A sample is read exactly like a user's JSON (readLineFile, tidy, compile); only its text comes
// from the page itself (samples.js)
function sampleLine(name) {
  return readLineFile(JSON.stringify(SAMPLE_FILES[name]));
}

// an SCL program as text -> the compiled blocks
function compile(text) {
  return FbProgram.compileFiles([{ name: 'layout program', text }]);
}
// a scan of that program on the machine now on screen, joined by the signal names
function programScanFor(program) {
  return createSclScan(program, autoWiring(blockPlaces(program), world.io), () => {});
}

const OPENED_KEY = 'sim3d-opened';    // a layout file opened on this device, kept for this tab
function openedFile() {
  try {
    const text = sessionStorage.getItem(OPENED_KEY);
    return text ? readLineFile(text) : null;
  } catch {
    return null;
  }
}

const query = new URLSearchParams(location.search);
const layoutAsked = query.get('layout');    // a sample by its name, or "file"
// ...#json={...}: the JSON of a line written right behind the address, as in a layout file. What an
// AI or a person can write by hand; a program in it is not taken: a link carries no program
const typed = layoutAsked === null && location.hash.startsWith('#json=') ? location.hash.slice(6) : null;
let typedProblem = null;
let typedProgram = false;
function typedLine(text) {
  const decoded = () => { try { return decodeURIComponent(text); } catch { return text; } };
  try {
    const read = readLineFile(decoded());
    typedProgram = Boolean(read.program);
    return { ...read, program: null };
  } catch (error) {
    typedProblem = error.message;
    return null;
  }
}
const asked = layoutAsked === 'file' || typed !== null ? 'build'
  : Object.hasOwn(SAMPLE_FILES, layoutAsked ?? '') ? layoutAsked : query.get('sample');
const linked = layoutAsked === null && asked === 'build' && location.hash.startsWith('#line=') ? location.hash.slice(6) : null;
const opened = layoutAsked === 'file' ? openedFile() : null;
const shared = opened ?? (typed !== null ? typedLine(typed) : linked === null ? null : await unpackLine(linked));
// a link or a layout name that cannot be read opens the start page
const unknownLayout = layoutAsked !== null && !opened && !Object.hasOwn(SAMPLE_FILES, layoutAsked);
const broken = ((linked !== null || typed !== null) && !shared) || unknownLayout;
if (broken) history.replaceState(null, '', './');
const sampleName = asked === 'build' && !broken ? 'build' : asked === 'sort' || asked === 'accumulate' ? asked : 'merge';
const sample = SAMPLES[sampleName];
for (const name of ['sort', 'accumulate']) Object.assign(SAMPLES[name], { step: stepWorld, nameOf: SAMPLES.build.nameOf });

// share.js shows the messages; while the page is still starting it may not be listening yet
const say = (text, seconds = 5) => {
  const show = () => dispatchEvent(new CustomEvent('sim3d-say', { detail: { text, seconds } }));
  if (document.readyState === 'complete') show();
  else addEventListener('load', show, { once: true });
};
window.addEventListener('hashchange', () => location.reload());    // another link opened in this tab
// the start view the user chose, the same on a phone and a computer (shown as X -46, Y 55, Z 0)
const START_VIEW = { wideTurn: 55, wideLift: 46, tallTurn: 55, tallLift: 46 };
const builtWorld = (layout) => Object.assign(createWorld(layout), START_VIEW);

const builderPanel = document.getElementById('builder');
let editing = sampleName === 'build';    // building: the picture stands still
let afterEdit = () => {};                // set below, once there is a picture
const builder = sampleName === 'build'
  ? createBuilder({
    panel: builderPanel,
    onChange: (layout, selected) => afterEdit(layout, selected),
    shared: shared?.layout,
  })
  : null;
let world = builder ? builtWorld(builder.layout()) : sample.makeWorld();
// the program that runs without an SCL block; the one for a built line goes with its list of parts
function makeDemo() {
  if (!builder) return sample.makeLogic();
  const layout = builder.layout();
  // one speed per motor: the parts of the line first, then the branches, then the diverts
  return createBuildLogic([...layout.parts, ...layout.branches, ...layout.diverts].map((item) => item.speed),
    world.picker.sensorId, world.diverts.map((divert) => divert.name));
}
// the program inside an opened layout file, if it has one
let fileProgram = null;
let fileProblem = null;
if (opened?.program) {
  try { fileProgram = compile(opened.program); } catch (error) { fileProblem = error.message; }
}
window.simFileProgram = Boolean(fileProgram);    // share.js: a link does not carry it
// what runs when no SCL block is loaded with the SCL button: the file's program, or the demo logic
const baseScan = () => (fileProgram ? programScanFor(fileProgram) : makeDemo());
const baseName = () => (fileProgram ? `布局文件里的程序：${fileProgram.name}` : sample.programName);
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
  shared: shared?.panel,
});
operator.attach(world);
// for the share button: the line and the panel on the screen
if (builder) window.simLine = () => ({ layout: builder.layout(), panel: operator.devices() });

// ----- which sample -----
// set up before the 3D picture, which needs the final height of the card

for (const link of document.querySelectorAll('.samples a')) {
  if (link.dataset.sample === sampleName) link.setAttribute('aria-current', 'page');
}
document.getElementById('toggleScl').hidden = !sample.scl;
const cellsButton = document.getElementById('toggleCells');    // shows or hides the frames
cellsButton.hidden = !sample.frames;
let showFrames = true;
cellsButton.addEventListener('click', () => {
  showFrames = !showFrames;
  cellsButton.classList.toggle('open', showFrames);
});

// ----- calibration (the sample whose logic measures its distances) -----

const calibButton = document.getElementById('calibrate');
const INFEED_NAMES = ['主线', '支线 1', '支线 2'];
const distanceText = (distance) => INFEED_NAMES.map((name, k) => `${name} ${distance[`B${k}`]}`).join(' · ');
let lastReport = 0;    // number of the last calibration that has been told
let calibState = '';   // what a running calibration is doing: shown in the status line

// the button is in the menu; how a calibration goes is in the status line, the result in a message
function showCalibration() {
  const now = programScan.calibration?.();
  calibButton.hidden = !now;
  calibState = '';
  if (!now) return;
  const { running, report } = now;
  if (running) {
    const who = INFEED_NAMES[running.infeed];
    calibState = !world.io.outputs.Lamp_Run ? '校准暂停，点“开始”继续'
      : running.counted !== null ? `校准中 · ${who}：数到 ${running.counted}`
        : running.clearing ? '校准中 · 等线走空' : `校准中 · 等${who}的箱子`;
  }
  setText(calibButton, running ? '取消校准' : '校准');
  if (report && report.number !== lastReport) {
    lastReport = report.number;
    const said = report.done ? `校准完成（脉冲）：${distanceText(now.distance)}` : '校准没有完成，距离保持原来的数';
    dispatchEvent(new CustomEvent('sim3d-say', { detail: { text: said, seconds: 6 } }));
  }
}

// run the first 45 s before showing anything, so a visitor does not meet an empty line
if (!builder) for (let i = 0; i < 45 / SCAN; i++) plcScan();
showCalibration();    // its line is part of the card, whose height the picture needs

const cardHead = document.querySelector('.cardHead');    // the part of the card that is always there
const view = createView(document.getElementById('scene'), world, () => cardHead.getBoundingClientRect().bottom);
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
  for (const [title, group] of [['输入', 'inputs'], ['输出', 'outputs']]) {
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
    makeDemoScan: makeDemo,
    // the program's buttons and lamps are put on the operator panel by themselves
    fitPanel: (places, wiring) => {
      const plan = planPanel(places, wiring, operator.devices());
      if (plan.add.length) {
        operator.add(plan.add);
        buildTable();
        showPanel(operatorPanel, true);
        onOperatorSize();
        say(`按程序在操作台做好了：${plan.add.map((d) => `${KINDS[d.kind].label} ${d.name}`).join('、')}`, 8);
      }
      return plan;
    },
    // data-own-program tells update.js not to reload by itself while a loaded block is running
    useDemo: () => {
      if (fileProgram) emptyLine();    // the file's program starts like a PLC after a download
      programScan = baseScan();
      programName = baseName();
      delete document.body.dataset.ownProgram;
    },
    useBlock: (scan, name) => { emptyLine(); programScan = scan; programName = name; document.body.dataset.ownProgram = 'yes'; },
  });
}

// A program loaded, or its wiring changed: the line starts again from empty, like a PLC after a
// download. So a run is the same every time, and the same as the one the connector reports.
function emptyLine() {
  if (!builder || editing) return;
  world = builtWorld(builder.layout());
  window.simWorld = world;
  due = 0;
  operator.attach(world);
  makeRoom();
  view.setWorld(world);
  buildTable();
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

// ----- the menu at the top left -----

const menu = document.getElementById('menu');
const menuButton = document.getElementById('menuButton');
const musicPanel = document.getElementById('musicPanel');
function showMenu(open) {
  menu.hidden = !open;
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.classList.toggle('open', open);
}
menuButton.addEventListener('click', () => showMenu(menu.hidden));
for (const id of ['openParts', 'openMusic', 'openOperator', 'share', 'exportLine', 'openLine']) {
  document.getElementById(id).addEventListener('click', () => showMenu(false));
}
// A click or touch anywhere else closes what is open; the right mouse button closes everything.
// A drag that turns or moves the picture closes nothing. The block editor is not a pop-up and stays.
// keep: where a click does not close it (the pop-up itself, its button, the bottom buttons, and the
// panels used together while testing: variable table, SCL and operator panel)
const WORKING = '#table, #scl, #operator, .bar';
const POPUPS = [
  { own: menu, keep: '.card', close: () => showMenu(false) },
  { own: table, keep: WORKING, close: () => showPanel(table, false) },
  { own: scl, keep: WORKING, close: () => showPanel(scl, false) },
  { own: musicPanel, keep: '#musicPanel, #openMusic, .bar', close: () => showPanel(musicPanel, false) },
  { own: operatorPanel, keep: `${WORKING}, #openOperator`, close: () => click('openOperator') },
];
let pressed = null;    // where and on what the finger or mouse button went down
document.addEventListener('pointerdown', (event) => {
  pressed = { x: event.clientX, y: event.clientY, target: event.target, button: event.button };
}, true);
document.addEventListener('pointerup', (event) => {
  const from = pressed;
  pressed = null;
  if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 8) return;    // a drag
  const right = from.button === 2;
  if (right && !document.getElementById('parts').hidden) click('partsClose');
  for (const popup of POPUPS) {
    if (!popup.own.hidden && (right || !from.target.closest?.(popup.keep))) popup.close();
  }
}, true);
// the browser's own right-click menu would get in the way (typed fields keep it)
document.addEventListener('contextmenu', (event) => {
  if (!event.target.closest?.('input, textarea, #toast')) event.preventDefault();
});

// ----- keyboard shortcuts (computer) -----

const click = (id) => document.getElementById(id).click();

// ----- building a line -----

// the bar shows the building buttons or the running buttons
function showBar() {
  const only = (ids, shown) => { for (const id of ids) document.getElementById(id).hidden = !shown; };
  if (!builder) return only(['addStraight', 'addCurve', 'addEye', 'undo', 'runBuild', 'editBuild'], false);
  only(['addStraight', 'addCurve', 'addEye', 'undo', 'runBuild'], editing);
  only(['start', 'stop', 'toggleTable'], !editing);
  only(['editBuild'], !editing && !shared);    // a line from a link is only run
  only(['toggleCells'], false);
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
  world.topStrip = shown && !wide ? cardHead.getBoundingClientRect().bottom : undefined;    // below the card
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
    const next = builtWorld(layout);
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
    const next = builtWorld(builder.layout());
    due = 0;
    use(next);
    // a loaded SCL block starts again on the new line; without one the file's program or the demo
    // logic runs it
    if (!sclPanel.refresh(true)) {
      programScan = baseScan();
      programName = baseName();
    }
  });
  builder.show();
  if (shared) {    // someone opening a link or a file sees it run at once
    document.getElementById('runBuild').click();
    if (operator.devices().length) showPanel(operatorPanel, true);
    say(!opened ? `测试线已打开${typedProgram ? '。链接里的程序不读（链接不带程序）' : ''}`
      : fileProblem ? `布局已打开，但里面的程序读不了：${fileProblem}`
        : `布局文件已打开${fileProgram ? '，用文件里的程序运行' : ''}`, fileProblem ? 12 : typedProgram ? 8 : 4);
  }
} else {
  showBar();
  if (operatorWanted()) showPanel(operatorPanel, true);
  if (broken) {
    say(unknownLayout ? '没有找到这个布局，打开的是支线汇流'
      : typedProblem ? `链接里的 JSON 读不了：${typedProblem}。打开的是支线汇流` : '这个链接读不了，打开的是支线汇流', typedProblem ? 12 : 7);
  }
}

// ----- the line as a file -----

const exportButton = document.getElementById('exportLine');
const layoutInput = document.getElementById('layoutFile');
// only a line from outside (a link or a file) is exported; the samples stay in the page
exportButton.hidden = !builder;

// the line on the screen as a JSON file. A program goes into it only when it came with it in the
// opened file: a block loaded with the SCL button never does
function lineFile() {
  const own = Boolean(document.body.dataset.ownProgram);
  const program = !own && fileProgram ? opened.program : null;
  const variables = {};
  for (const group of ['inputs', 'outputs']) for (const key of Object.keys(world.io[group])) variables[key] = nameOfSignal(key);
  const name = shared?.name || 'line';
  return { name, own, program, text: fileText(makeFile({ name, layout: builder.layout(), panel: operator.devices(), program, variables })) };
}
window.simLineFile = () => (builder ? lineFile().text : null);    // lets a test look at it

exportButton.addEventListener('click', () => {
  const file = lineFile();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([file.text], { type: 'application/json' }));
  link.download = `${file.name.replace(/[\\/:*?"<>|]+/g, '_')}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  say(file.own ? `已导出 ${link.download}。你载入的 SCL 没有写进去`
    : `已导出 ${link.download}${file.program ? '（带文件里的程序）' : ''}`, 6);
});
document.getElementById('openLine').addEventListener('click', () => layoutInput.click());
layoutInput.addEventListener('change', async () => {
  const [file] = layoutInput.files;
  layoutInput.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const read = readLineFile(text);
    if (read.program) compile(read.program);    // a program that cannot be read: say so now
    sessionStorage.setItem(OPENED_KEY, text);
    location.assign('./?layout=file');
  } catch (error) {
    say(`打不开：${error.message}`, 12);
  }
});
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
  Escape: () => { showMenu(false); for (const [id, own] of panels) if (!own.hidden) click(id); },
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

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

const angleChip = document.getElementById('angle');

function showNumbers() {
  const angle = view.angles();
  // tilt and turn, as the user writes them (the third angle, the lean, is always 0: not shown)
  setText(angleChip, `视角 ${angle.x}/${angle.y} · 缩放 ${view.zoom()}%`);
  // one line at the top left; a loaded SCL block is named under it
  const state = world.io.outputs.Lamp_Run ? '● 运行中' : '■ 已停止';
  const own = document.body.dataset.ownProgram || fileProgram ? `\n${programName}` : '';
  setText(readout, editing ? '✎ 编辑中'
    : programScan === stoppedScan ? '■ 程序出错，线已停'
      : calibState ? calibState : `${state} · ${sample.counts(world)}${own}`);
  if (editing || table.hidden) return;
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
  showCalibration();
  showNumbers();
  // sound.js listens and makes the effects of the line
  dispatchEvent(new CustomEvent('sim3d-frame', { detail: { world, booked: programScan.booked?.().places } }));
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
