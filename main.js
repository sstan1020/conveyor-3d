// Joins the parts. Every scan: program reads inputs and writes outputs, then the world moves.
// Every screen frame: run the scans that are due, then draw.
import { SCAN, createWorld, stepWorld } from 'app/sim';
import { createLogic } from 'app/logic';
import { createMergeWorld, stepMergeWorld, bookedFrames, DISTANCES } from 'app/merge-sim';
import { createMergeLogic } from 'app/merge-logic';
import { createView } from 'app/view';
import { stoppedScan } from 'app/wiring';
import { createSclPanel } from 'app/panel';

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
    about: '支线箱子等到空位才放行，两条支线轮流 · 红框是订好的位置',
    scl: false,
    // flat frames on the belt: the places the control has booked
    frames: (w, scan, between) => (scan.booked ? bookedFrames(w, scan.booked(), between) : []),
    counts: (w) => `已出线 ${w.delivered} 个 · 撞车 ${w.collisions} 次`,
    names: {
      Start: '开始按钮', Stop: '停止按钮', B0: '主线光电（合流前）', B1: '支线 1 等待光电', B2: '支线 2 等待光电',
      Enc: '主线编码器脉冲', M0_Run: '主线电机', M0_Speed: '主线速度', M1_Run: '支线 1 电机', M1_Speed: '支线 1 速度',
      M2_Run: '支线 2 电机', M2_Speed: '支线 2 速度', Lamp_Run: '运行灯',
    },
  },
};
const sampleName = new URLSearchParams(location.search).get('sample') === 'merge' ? 'merge' : 'line';
const sample = SAMPLES[sampleName];

const world = sample.makeWorld();
const buttonTime = { Start: 0, Stop: 0 };    // how long each push button input stays on
let programScan = sample.makeLogic();        // the demo logic, or the user's SCL block
let programName = sample.programName;
let sclPanel = null;

function plcScan() {
  const { inputs, outputs } = world.io;
  for (const name in buttonTime) {
    inputs[name] = buttonTime[name] > 0;
    buttonTime[name] = Math.max(0, buttonTime[name] - SCAN);
  }
  try {
    programScan(inputs, outputs, SCAN);    // the program: only the variable table
  } catch (error) {
    programScan = stoppedScan;             // like a PLC going to STOP
    programName = '程序出错，线已停';
    programScan(inputs, outputs, SCAN);
    sclPanel?.programFailed(error);
  }
  sample.step(world, SCAN);                // the machine: obeys the outputs, writes the sensors
}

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
cellsButton.addEventListener('click', () => {
  showFrames = !showFrames;
  cellsButton.classList.toggle('open', showFrames);
});

// run the first 45 s before showing anything, so a visitor does not meet an empty line
for (let i = 0; i < 45 / SCAN; i++) plcScan();

const card = document.querySelector('.card');
const view = createView(document.getElementById('scene'), world, () => card.getBoundingClientRect().bottom);
window.simWorld = world;    // lets a test look at the numbers
window.simView = view;

for (const [id, name] of [['start', 'Start'], ['stop', 'Stop']]) {
  document.getElementById(id).addEventListener('click', () => { buttonTime[name] = 0.1; });
}

// ----- variable table -----

const table = document.getElementById('table');
const cells = [];    // one entry per variable: where it comes from and its cell on screen

for (const [title, group] of [['输入（传感器、按钮 → 程序）', 'inputs'], ['输出（程序 → 电机）', 'outputs']]) {
  const heading = document.createElement('h2');
  heading.textContent = title;
  table.append(heading);
  for (const key of Object.keys(world.io[group])) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `<code>${key}</code><span>${sample.names[key]}</span><b></b>`;
    table.append(row);
    cells.push({ group, key, cell: row.querySelector('b') });
  }
}

// ----- SCL panel -----

const scl = document.getElementById('scl');
if (sample.scl) {
  sclPanel = createSclPanel({
    panel: scl,
    table: world.io,
    makeDemoScan: sample.makeLogic,
    // data-own-program tells update.js not to reload by itself while a loaded block is running
    useDemo: () => { programScan = sample.makeLogic(); programName = sample.programName; delete document.body.dataset.ownProgram; },
    useBlock: (scan, name) => { programScan = scan; programName = name; document.body.dataset.ownProgram = 'yes'; },
  });
}

// one panel at a time
const panels = [['toggleTable', table], ['toggleScl', scl]];
for (const [id, own] of panels) {
  document.getElementById(id).addEventListener('click', () => {
    const open = own.hidden;
    for (const [otherId, other] of panels) {
      other.hidden = !(open && other === own);
      document.getElementById(otherId).classList.toggle('open', !other.hidden);
    }
  });
}

// ----- keyboard shortcuts (computer) -----

const click = (id) => document.getElementById(id).click();

const keys = {
  Space: () => { buttonTime[world.io.outputs.Lamp_Run ? 'Stop' : 'Start'] = 0.1; },
  KeyV: () => click('toggleTable'),
  KeyS: () => { if (sclPanel) click('toggleScl'); },
  KeyO: () => { if (!sclPanel) return; if (scl.hidden) click('toggleScl'); sclPanel.chooseFile(); },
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
  const state = world.io.outputs.Lamp_Run ? '● 运行中' : '■ 已停止';
  setText(readout, `${state} · ${sample.counts(world)}`);
  setText(programLine, `程序：${programName}`);
  if (table.hidden) return;
  for (const { group, key, cell } of cells) {
    const value = world.io[group][key];
    setText(cell, typeof value === 'boolean' ? (value ? '开' : '关') : value.toFixed(2));
    cell.classList.toggle('on', value === true);
  }
}

let lastTime = null;
let due = 0;    // time that has passed but is not yet scanned

function frame(now) {
  // at most 0.25 s at once, so a hidden tab causes no long catch-up
  due += lastTime === null ? 0 : Math.min((now - lastTime) / 1000, 0.25);
  lastTime = now;

  while (due >= SCAN) {
    plcScan();
    due -= SCAN;
  }
  world.marks = sample.frames && showFrames ? sample.frames(world, programScan, due / SCAN) : [];
  view.draw(world, due / SCAN);
  showNumbers();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
