// "自己搭": the list of parts the user builds, its settings panel, undo, and keeping it in this
// browser. No 3D and no machine here; the page shows each new list through `onChange`.
import { U_LINE, pieceOf, poseOnPath, pathLength } from 'app/sim';

const KEY = 'sim3d-layout';
const STARTER = { parts: [{ type: 'straight', length: 3, speed: 0.5 }], eyes: [], end: 'stop', supply: { every: 3, perBatch: Infinity, pause: 0 } };
const MOST_PARTS = 30;
const MOST_EYES = 12;
const SHORTEST_PART = 0.8;    // metres, for a curve measured along its middle line

// ----- the list of parts -----

const number = (value, fallback, low, high) => {
  const n = Number(value);
  return Math.round(Math.min(high, Math.max(low, Number.isFinite(n) && value !== '' && value !== null ? n : fallback)) * 100) / 100;
};

export const partLength = (part) => pathLength({ pieces: [pieceOf(part)] });

// Turns anything (a typed value, something kept from before) into a list that can be built.
// What had to be changed shows at once in the fields.
export function tidy(raw) {
  const parts = (Array.isArray(raw?.parts) ? raw.parts : []).slice(0, MOST_PARTS).map((part) => {
    const speed = number(part.speed, 0.5, 0.05, 2);
    if (part.type !== 'curve') return { type: 'straight', length: number(part.length, 2, SHORTEST_PART, 20), speed };
    const radius = number(part.radius, 1.6, 0.8, 10);
    const smallest = Math.ceil((SHORTEST_PART / radius) * (180 / Math.PI));    // degrees for the shortest part
    return { type: 'curve', radius, angle: number(part.angle, 90, Math.max(10, smallest), 180), side: part.side === 'right' ? 'right' : 'left', speed };
  });
  if (!parts.length) parts.push({ ...STARTER.parts[0] });
  const eyes = (Array.isArray(raw?.eyes) ? raw.eyes : [])
    .filter((eye) => Number.isInteger(eye.part) && eye.part >= 0 && eye.part < parts.length)
    .slice(0, MOST_EYES)
    .map((eye) => ({ part: eye.part, at: number(eye.at, 0.5, 0, Math.floor(partLength(parts[eye.part]) * 100) / 100) }));
  const end = ['exit', 'stop', 'pick'].includes(raw?.end) ? raw.end : 'stop';
  const every = number(raw?.supply?.every, 3, 1, 60);
  return { parts, eyes, end, supply: { every, perBatch: Infinity, pause: 0 } };
}

// the starting list made from the U line sample
function fromULine() {
  return tidy({ parts: U_LINE.parts.map((part) => ({ ...part, speed: 0.5 })), eyes: U_LINE.eyes, end: U_LINE.end, supply: { every: U_LINE.supply.every } });
}

// Do parts lie over each other? Two places far apart along the line but close on the floor.
export function overlaps(layout) {
  const path = { start: { x: 0, z: 0, angle: 0 }, pieces: layout.parts.map(pieceOf) };
  const total = pathLength(path);
  const places = [];
  for (let s = 0; s <= total; s += 0.2) places.push([s, poseOnPath(path, s)]);
  for (let i = 0; i < places.length; i++) {
    for (let j = i + 1; j < places.length; j++) {
      if (places[j][0] - places[i][0] < 1.9) continue;
      if (Math.hypot(places[i][1].x - places[j][1].x, places[i][1].z - places[j][1].z) < 1.06) return true;
    }
  }
  return false;
}

export const partName = (part) => (part.type === 'curve' ? (part.side === 'left' ? '左弯' : '右弯') : '直线');

// ----- the panel -----

function element(tag, text, className) {
  const out = document.createElement(tag);
  if (text !== undefined) out.textContent = text;
  if (className) out.className = className;
  return out;
}

function row(label, control) {
  const out = element('label', undefined, 'field');
  out.append(element('span', label), control);
  return out;
}

function numberField(value, step, onChange) {
  const input = element('input');
  input.type = 'number';
  input.inputMode = 'decimal';
  input.step = step;
  input.value = value;
  input.addEventListener('change', () => onChange(input.value));
  return input;
}

function choice(options, value, onChange) {
  const select = element('select');
  for (const [key, text] of options) {
    const option = element('option', text);
    option.value = key;
    select.append(option);
  }
  select.value = value;
  select.addEventListener('change', () => onChange(select.value));
  return select;
}

function button(text, onClick) {
  const out = element('button', text);
  out.type = 'button';
  out.addEventListener('click', onClick);
  return out;
}

// panel: where the settings go. onChange(layout, selected, world) rebuilds the picture and
// returns the machine built from the list (used for the numbers of the photo eyes).
export function createBuilder({ panel, onChange }) {
  let layout = load();
  let selected = layout.parts.length - 1;
  const earlier = [];    // for undo
  let folded = window.innerHeight < 640;    // a low screen starts with the settings folded away

  function load() {
    try {
      const kept = localStorage.getItem(KEY);
      if (kept) return tidy(JSON.parse(kept));
    } catch { /* nothing usable kept */ }
    return tidy(STARTER);
  }

  function keep() {
    try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch { /* private window: not kept */ }
  }

  function change(next, nextSelected = selected) {
    earlier.push(JSON.stringify(layout));
    if (earlier.length > 80) earlier.shift();
    layout = tidy(next);
    selected = Math.min(Math.max(0, nextSelected), layout.parts.length - 1);
    keep();
    show();
  }

  const copy = () => ({ parts: layout.parts.map((p) => ({ ...p })), eyes: layout.eyes.map((e) => ({ ...e })), end: layout.end, supply: { ...layout.supply } });

  function add(part) {
    if (layout.parts.length >= MOST_PARTS) return false;
    const next = copy();
    next.parts.push(part);
    change(next, next.parts.length - 1);
    return true;
  }

  function addEye() {
    if (layout.eyes.length >= MOST_EYES) return false;
    const next = copy();
    next.eyes.push({ part: selected, at: Math.round((partLength(layout.parts[selected]) / 2) * 100) / 100 });
    change(next);
    return true;
  }

  function removePart() {
    if (layout.parts.length < 2) return;
    const next = copy();
    next.parts.splice(selected, 1);
    next.eyes = next.eyes.filter((eye) => eye.part !== selected).map((eye) => ({ ...eye, part: eye.part > selected ? eye.part - 1 : eye.part }));
    change(next, selected - 1);
  }

  function undo() {
    if (!earlier.length) return false;
    layout = tidy(JSON.parse(earlier.pop()));
    selected = Math.min(selected, layout.parts.length - 1);
    keep();
    show();
    return true;
  }

  function draw(world) {
    const scroll = panel.scrollTop;
    panel.textContent = '';
    const head = element('div', undefined, 'builderHead');
    const total = layout.parts.reduce((sum, part) => sum + partLength(part), 0);
    head.append(element('b', `共 ${layout.parts.length} 段 · 全长 ${total.toFixed(1)} 米`),
      button(folded ? '展开设置' : '收起', () => { folded = !folded; show(); }));    // the picture makes room again
    panel.append(head);
    panel.classList.toggle('folded', folded);
    if (overlaps(layout)) panel.append(element('div', '注意：有两段输送机叠在一起了。', 'warn'));
    if (folded) return;

    const chips = element('div', undefined, 'chips');
    layout.parts.forEach((part, i) => {
      const chip = button(`${i + 1} ${partName(part)}`, () => { selected = i; show(); });
      if (i === selected) chip.className = 'open';
      chips.append(chip);
    });
    panel.append(chips);

    const part = layout.parts[selected];
    const set = (field) => (value) => { const next = copy(); next.parts[selected][field] = value; change(next); };
    panel.append(element('h2', `选中：第 ${selected + 1} 段（${partName(part)}，电机 M${selected + 1}）`));
    if (part.type === 'curve') {
      panel.append(
        row('角度（度）', numberField(part.angle, 5, set('angle'))),
        row('半径（米）', numberField(part.radius, 0.1, set('radius'))),
        row('往哪边转', choice([['left', '左转'], ['right', '右转']], part.side, set('side'))),
      );
    } else {
      panel.append(row('长度（米）', numberField(part.length, 0.1, set('length'))));
    }
    panel.append(row('速度（米/秒）', numberField(part.speed, 0.05, set('speed'))));

    // photo eyes on this part, with the numbers they have in the variable table
    const here = layout.eyes.map((eye, i) => ({ eye, i })).filter(({ eye }) => eye.part === selected);
    for (const { eye, i } of here) {
      const at = world.conveyors[eye.part].from + eye.at;
      const name = world.sensors.find((sensor) => Math.abs(sensor.at - at) < 1e-9)?.id ?? '光电';
      const field = numberField(eye.at, 0.1, (value) => { const next = copy(); next.eyes[i].at = value; change(next); });
      const remove = button('删', () => { const next = copy(); next.eyes.splice(i, 1); change(next); });
      const line = row(`${name} 离这段起点（米）`, field);
      line.append(remove);
      panel.append(line);
    }
    const removeButton = button('删除这一段', removePart);
    removeButton.disabled = layout.parts.length < 2;
    panel.append(removeButton);

    panel.append(element('h2', '整条线'));
    panel.append(
      row('末端', choice([['stop', '挡板（箱子排队）'], ['exit', '出口（箱子离开）'], ['pick', '取货位']], layout.end,
        (value) => { const next = copy(); next.end = value; change(next); })),
      row('几秒来一个箱子', numberField(layout.supply.every, 0.5, (value) => { const next = copy(); next.supply.every = value; change(next); })),
    );
    const templates = element('div', undefined, 'templates');
    templates.append(
      button('换成 U 形线', () => change(fromULine(), 2)),
      button('清空重搭', () => change(STARTER, 0)),
    );
    panel.append(templates, element('div', '搭好的线保存在这个浏览器里。换错了点“撤销”。汇入和分流还在做。', 'note'));
    panel.scrollTop = scroll;
  }

  function show() {
    const world = onChange(layout, selected);
    draw(world);
  }

  return {
    show,
    layout: () => layout,
    addStraight: () => add({ type: 'straight', length: 2, speed: 0.5 }),
    addCurve: () => add({ type: 'curve', radius: 1.6, angle: 90, side: 'left', speed: 0.5 }),
    addEye,
    undo,
  };
}
