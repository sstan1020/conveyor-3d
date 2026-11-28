// Joins the parts. Every scan: program reads inputs and writes outputs, then the world moves.
// Every screen frame: run the scans that are due, then draw.
import { SCAN, createWorld, stepWorld } from 'app/sim';
import { createLogic } from 'app/logic';
import { createView } from 'app/view';
import { stoppedScan } from 'app/wiring';
import { createSclPanel } from 'app/panel';

const world = createWorld();
const buttonTime = { Start: 0, Stop: 0 };    // how long each push button input stays on
let programScan = createLogic();             // the demo logic, or the user's SCL block
let programName = '演示逻辑';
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
  stepWorld(world, SCAN);                  // the machine: obeys the outputs, writes the sensors
}

// run the first 45 s before showing anything, so a visitor does not meet an empty line
for (let i = 0; i < 45 / SCAN; i++) plcScan();

const view = createView(document.getElementById('scene'), world);
window.simWorld = world;    // lets a test look at the numbers
window.simView = view;

for (const [id, name] of [['start', 'Start'], ['stop', 'Stop']]) {
  document.getElementById(id).addEventListener('click', () => { buttonTime[name] = 0.1; });
}

// ----- variable table -----

const NAMES = {
  Start: '开始按钮', Stop: '停止按钮', B1: '进料段出口光电', B2: '出料段入口光电', B3: '取货位光电',
  Enc1: '进料段编码器脉冲', Enc2: '弯道段编码器脉冲', Enc3: '出料段编码器脉冲',
  M1_Run: '进料段电机', M1_Speed: '进料段速度', M2_Run: '弯道段电机', M2_Speed: '弯道段速度',
  M3_Run: '出料段电机', M3_Speed: '出料段速度', Pick: '取走箱子', Lamp_Run: '运行灯',
};

const table = document.getElementById('table');
const cells = [];    // one entry per variable: where it comes from and its cell on screen

for (const [title, group] of [['输入（传感器、按钮 → 程序）', 'inputs'], ['输出（程序 → 电机）', 'outputs']]) {
  const heading = document.createElement('h2');
  heading.textContent = title;
  table.append(heading);
  for (const key of Object.keys(world.io[group])) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `<code>${key}</code><span>${NAMES[key]}</span><b></b>`;
    table.append(row);
    cells.push({ group, key, cell: row.querySelector('b') });
  }
}

// ----- SCL panel -----

const scl = document.getElementById('scl');
sclPanel = createSclPanel({
  panel: scl,
  table: world.io,
  makeDemoScan: createLogic,
  useDemo: () => { programScan = createLogic(); programName = '演示逻辑'; },
  useBlock: (scan, name) => { programScan = scan; programName = name; },
});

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
  KeyS: () => click('toggleScl'),
  KeyO: () => { if (scl.hidden) click('toggleScl'); sclPanel.chooseFile(); },
  KeyR: () => view.resetView(),
  Escape: () => { for (const [id, own] of panels) if (!own.hidden) click(id); },
};

window.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
  if (event.target.closest?.('input, select, textarea')) return;    // the user is typing or choosing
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
  setText(readout, `${state} · 线上 ${world.boxes.length} 个 · 已取走 ${world.picker.taken} 个`);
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
  view.draw(world, due / SCAN);
  showNumbers();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
