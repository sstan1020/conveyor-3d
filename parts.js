// The parts catalogue (组件库): every part the simulator has, each with a picture.
// A picture is a small scene built and drawn by the same code as the simulation, then photographed,
// so it always looks like the real thing. The pictures are made when the list is first opened.
import { createWorld } from 'app/sim';
import { createView } from 'app/view';

// ----- small scenes for the pictures -----

const BOX = 0.6;
const straight = (length) => ({ start: { x: -length / 2, z: 0, angle: 0 }, pieces: [{ length }] });

function scene({ path, conveyors, sensors = [], boxes = [], stopPlate = false, blocked = [] }) {
  return {
    path,
    conveyors,
    sensors,
    stopPlate,
    bottomStrip: 0,    // no buttons cover a picture
    boxes: boxes.map((box, i) => ({ id: i + 1, size: BOX, prevS: box.s, ...box })),
    io: {
      inputs: Object.fromEntries(sensors.map((sensor) => [sensor.id, blocked.includes(sensor.id)])),
      outputs: Object.fromEntries(conveyors.map((c) => [`${c.motor ?? c.id}_Run`, true])),
    },
  };
}

const line = (length, more = {}) => scene({ path: straight(length), conveyors: [{ id: 'M1', from: 0, to: length }], ...more });

function curveScene() {
  const path = { start: { x: -1.3, z: -0.8, angle: 0 }, pieces: [{ radius: 1.6, turn: 90 }] };
  return scene({ path, conveyors: [{ id: 'M2', from: 0, to: (1.6 * Math.PI) / 2, plateSide: 1 }], boxes: [{ s: 1.25 }] });
}

// built by the machine itself, like a branch in 自己搭
function joinScene() {
  const world = createWorld({
    start: { x: -1.8, z: 0, angle: 0 },
    parts: [{ type: 'straight', length: 3.6 }],
    eyes: [],
    end: 'exit',
    branches: [{ part: 0, at: 2.1, angle: 45, side: 'left', length: 1.9, every: 5, eyes: [{ at: 1.5 }] }],
  });
  const way = world.branches[0].path;
  world.boxes = [{ id: 1, s: 1.5, prevS: 1.5, size: BOX, path: way, branch: 0 }, { id: 2, s: 0.45, prevS: 0.45, size: BOX }];
  world.io.inputs.B1 = true;
  for (const id of world.motors) world.io.outputs[`${id}_Run`] = true;
  return Object.assign(world, { bottomStrip: 0, stopPlate: false });
}

// a divert sending a box off, built by the machine itself
function divertScene() {
  const world = createWorld({ start: { x: -1.8, z: 0, angle: 0 }, parts: [{ type: 'straight', length: 3.6 }], eyes: [], end: 'exit',
    diverts: [{ part: 0, at: 1.5, angle: 45, side: 'right', length: 1.9 }] });
  const way = world.diverts[0].way;
  world.boxes = [{ id: 1, s: 2.2, prevS: 2.2, size: BOX, path: way, divert: 0, leftAt: 1.5 }, { id: 2, s: 0.5, prevS: 0.5, size: BOX }];
  world.io.outputs.D1 = true;
  for (const id of world.motors) world.io.outputs[`${id}_Run`] = true;
  return Object.assign(world, { bottomStrip: 0, stopPlate: false, wideTurn: -40 });
}

// a box reader reading a marked box, built by the machine itself
function readerScene() {
  const world = createWorld({ start: { x: -1.6, z: 0, angle: 0 }, parts: [{ type: 'straight', length: 3.2 }], eyes: [], readers: [{ part: 0, at: 1.9 }], end: 'exit' });
  world.boxes = [{ id: 7, s: 1.75, prevS: 1.75, size: BOX, colour: 2, dest: 3, text: '螺丝' }];
  world.io.inputs.Rd1 = true;
  for (const id of world.motors) world.io.outputs[`${id}_Run`] = true;
  return Object.assign(world, { bottomStrip: 0, stopPlate: false });
}

// ----- the list -----

const U = 'U 形线';
const M = '支线汇流';
const B = '自己搭';

const PARTS = [
  { group: '看得见的设备', name: '直线输送机', used: [U, M, B], vars: 'M1_Run 开停 · M1_Speed 速度',
    text: '皮带带着箱子直走。长度可以不同。', scene: () => line(3.2, { boxes: [{ s: 1.2 }] }) },
  { group: '看得见的设备', name: '弯道输送机', used: [U, B], vars: 'M2_Run 开停 · M2_Speed 速度',
    text: '箱子沿中间的黄线转弯。U 形线里是半径 1.6 米、转 180 度；“自己搭”里半径、角度、左右都能改。', scene: curveScene },
  { group: '看得见的设备', name: '汇入支线', used: [M, B], vars: '支线有自己的电机、光电和编码器',
    text: '支线从左边或右边并进主线。“自己搭”里角度 15 到 90 度、长度、汇入位置都能改。控制不对时箱子会相撞，机器按真实外形计数。', scene: joinScene },
  { group: '看得见的设备', name: '分流支线', used: [B], vars: 'D1 开关 · D1_At 开关光电 · D1_Count 已过箱数',
    text: '从主线任意直线段分出去，角度 15 到 90 度，左右都可以。箱子车头到分流点时 D1 开着就分走。演示逻辑轮流分，载入 SCL 后由 SCL 决定。',
    scene: divertScene },
  { group: '看得见的设备', name: '光电开关', used: [U, M, B], vars: 'B1：挡住时为开',
    text: '没挡住时光束是红色（如图），被箱子挡住时变绿色。',
    scene: () => line(2.6, { sensors: [{ id: 'B1', at: 1.65 }], boxes: [{ s: 0.6 }] }) },
  { group: '看得见的设备', name: '读箱器', used: [B], vars: 'Rd1 有箱子 · Rd1_Color · Rd1_Id · Rd1_Dest · Rd1_Text',
    text: '装在线上或支线上任意位置。读出箱子的颜色（1红 2蓝 3绿 4黄）、编号、目的地号和文字，读数保持到下一个箱子。程序或 SCL 靠它做判断。',
    scene: readerScene },
  { group: '看得见的设备', name: '末端挡板', used: [U, B], vars: '没有变量',
    text: '箱子停在挡板前，后面的箱子贴着排队。',
    scene: () => ({ ...line(3.2, { stopPlate: true, boxes: [{ s: 2.9 }, { s: 2.3 }, { s: 1.7 }] }), wideTurn: 42 }) },
  { group: '看得见的设备', name: '取货位', used: [U, B], vars: 'Pick 取走 · B3 到位光电',
    text: 'Pick 打开 0.6 秒后，光电处的箱子被取走。要再取下一个，先关掉 Pick。',
    scene: () => ({ ...line(2.6, { stopPlate: true, sensors: [{ id: 'B3', at: 2.55 }], blocked: ['B3'], boxes: [{ s: 2.3 }] }), wideTurn: 42 }) },
  { group: '看得见的设备', name: '箱子', used: [U, M, B], vars: '没有变量',
    text: 'U 形线是 60 厘米的方箱；汇流样品是 60×40 厘米。“自己搭”里每个供箱口能选颜色，箱顶写编号、目的地号和文字。相撞的箱子加黑框，原色箱子还会变红。',
    scene: () => line(3.4, { boxes: [{ s: 0.55, colour: 2, dest: 2, text: '轴承' }, { s: 1.7, colour: 3 }, { s: 2.85, hit: true }] }) },
  { group: '看不见但有作用的', name: '供箱口', used: [U, M, B], vars: '没有变量，皮带开着才供箱',
    text: '在皮带起点放新箱子。U 形线每批 8 个、间隔 2.4 秒，然后停 20 秒；汇流样品隔 5 到 12 秒不定。',
    scene: () => line(3.2, { boxes: [{ s: 0.3 }] }) },
  { group: '看不见但有作用的', name: '出线口', used: [M, B], vars: '没有变量',
    text: '皮带末端没有挡板，箱子走到头就离开。', scene: () => line(3.2, { boxes: [{ s: 2.9 }] }) },
  { group: '看不见但有作用的', name: '编码器', used: [U, M, B], vars: 'U 形线 Enc1~Enc3 · 汇流 Enc',
    text: '皮带每走 5 厘米给一个脉冲，皮带停了脉冲也停。用它算距离。',
    drawing: '<svg viewBox="0 0 360 220" aria-hidden="true"><path d="M30 150 H70 V80 H110 V150 H150 V80 H190 V150 H230 V80 H270 V150 H330" fill="none" stroke="#2f6fb5" stroke-width="7" stroke-linejoin="round"/><path d="M70 178 H150" stroke="#1d2733" stroke-width="3"/><path d="M70 168 V188 M150 168 V188" stroke="#1d2733" stroke-width="3"/><text x="110" y="210" text-anchor="middle" font-size="20" fill="#1d2733">5 cm</text></svg>' },
  { group: '操作台上的（数量不限，点右上角“操作台”添加）', name: '按钮', used: [U, M, B], vars: 'S1、S2…，按住是 TRUE',
    text: '名字和颜色自己定。可以接到程序，也可以直接起作用：每按一下，让一台电机或供箱口停下或恢复。',
    drawing: '<svg viewBox="0 0 360 220" aria-hidden="true"><circle cx="110" cy="100" r="46" fill="#2c7a4f" stroke="#b4bcc8" stroke-width="12"/><circle cx="250" cy="100" r="46" fill="#a8362e" stroke="#b4bcc8" stroke-width="12"/><g font-size="20" fill="#1d2733" text-anchor="middle"><text x="110" y="190">S1 启动</text><text x="250" y="190">S2 停止</text></g></svg>' },
  { group: '操作台上的（数量不限，点右上角“操作台”添加）', name: '开关', used: [U, M, B], vars: 'SA1、SA2…，开是 TRUE',
    text: '拨一下换一次，停在那里。直接起作用时：开着照常运行，关掉就停。',
    drawing: '<svg viewBox="0 0 360 220" aria-hidden="true"><circle cx="180" cy="100" r="52" fill="#2c2c2a" stroke="#b4bcc8" stroke-width="12"/><rect x="172" y="52" width="16" height="64" rx="8" fill="#f1efe8" transform="rotate(38 180 100)"/><text x="180" y="196" font-size="20" fill="#1d2733" text-anchor="middle">SA1 自动</text></svg>' },
  { group: '操作台上的（数量不限，点右上角“操作台”添加）', name: '急停', used: [U, M, B], vars: 'ES1…，按下是 TRUE',
    text: '按下后保持，再点一下转开复位。直接起作用时选“全部动作”，电机和取货装置都停。',
    drawing: '<svg viewBox="0 0 360 220" aria-hidden="true"><circle cx="180" cy="100" r="58" fill="#a8362e" stroke="#ffc51f" stroke-width="18"/><text x="180" y="200" font-size="20" fill="#1d2733" text-anchor="middle">ES1 急停</text></svg>' },
  { group: '操作台上的（数量不限，点右上角“操作台”添加）', name: '指示灯', used: [U, M, B], vars: 'H1…（输出，程序决定亮灭）',
    text: '灯的颜色自己选。可以由程序或 SCL 决定亮灭，也可以直接跟着任一光电、电机或按钮。',
    drawing: '<svg viewBox="0 0 360 220" aria-hidden="true"><circle cx="90" cy="100" r="34" fill="#2ee06f" stroke="#5d6b7d" stroke-width="6"/><circle cx="180" cy="100" r="34" fill="#ffd21f" stroke="#5d6b7d" stroke-width="6"/><circle cx="270" cy="100" r="34" fill="#ff4a3d" stroke="#b4bcc8" stroke-width="6" opacity=".42"/><g font-size="20" fill="#1d2733" text-anchor="middle"><text x="90" y="180">H1</text><text x="180" y="180">H2</text><text x="270" y="180">H3（灭）</text></g></svg>' },
  { group: '看不见但有作用的', name: '开始、停止和运行灯', used: [U, M, B], vars: 'Start · Stop · Lamp_Run',
    text: '底部的开始、停止是两个固定的按钮输入；运行灯是程序给出的输出。要加别的按钮和灯，用操作台。',
    drawing: '<svg viewBox="0 0 360 220" aria-hidden="true"><rect x="36" y="82" width="104" height="56" rx="12" fill="#1e8f55"/><rect x="156" y="82" width="104" height="56" rx="12" fill="#c63d33"/><circle cx="308" cy="110" r="24" fill="#19d267" stroke="#06331b" stroke-width="3"/><g font-size="22" font-weight="600" fill="#fff" text-anchor="middle"><text x="88" y="118">▶ 开始</text><text x="208" y="118">■ 停止</text></g><text x="308" y="164" text-anchor="middle" font-size="18" fill="#1d2733">运行灯</text></svg>' },
];

// ----- screen -----

const sheet = document.getElementById('parts');
const list = document.getElementById('partsList');
let made = false;

function element(tag, text, className) {
  const out = document.createElement(tag);
  if (text !== undefined) out.textContent = text;
  if (className) out.className = className;
  return out;
}

function photograph(world) {
  const stage = element('div', undefined, 'partsStage');
  document.body.append(stage);
  const view = createView(stage, world);
  view.draw(world, 1);
  const picture = view.picture();
  view.dispose();
  stage.remove();
  return picture;
}

async function build() {
  made = true;
  document.getElementById('partsCount').textContent = PARTS.length;
  let group = null;
  let grid = null;
  const waiting = [];
  for (const part of PARTS) {
    if (part.group !== group) {
      group = part.group;
      grid = element('div', undefined, 'partsGrid');
      list.append(element('h3', group), grid);
    }
    const card = element('article', undefined, 'part');
    const frame = element('div', undefined, 'partPicture');
    if (part.drawing) frame.innerHTML = part.drawing;    // fixed text from this file only
    else waiting.push([frame, part]);
    card.append(frame, element('h4', part.name), element('p', part.text),
      element('p', `变量：${part.vars}`, 'partVars'), element('p', `在哪里：${part.used.join('、')}`, 'partUsed'));
    grid.append(card);
  }
  for (const [frame, part] of waiting) {
    await new Promise((resolve) => setTimeout(resolve, 0));    // lets the screen breathe between pictures
    try {
      const image = element('img');
      image.alt = part.name;
      image.src = photograph(part.scene());
      frame.append(image);
    } catch {
      frame.textContent = '这张图没画出来';
    }
  }
}

function show(open) {
  sheet.hidden = !open;
  if (open && !made) build();
}

document.getElementById('openParts').addEventListener('click', () => show(true));
document.getElementById('partsClose').addEventListener('click', () => show(false));
window.addEventListener('keydown', (event) => {
  if (event.code === 'Escape' && !sheet.hidden) show(false);
});
