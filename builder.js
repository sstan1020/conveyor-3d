// "自己搭": the list of parts the user builds, its settings panel, undo, and keeping it in this
// browser. No 3D and no machine here; the page shows each new list through `onChange`.
// The line is a chain of parts. A branch comes into one of its straight parts at any angle.
import { U_LINE, pieceOf, poseOnPath, pathLength, shortestBranch, boxCutsBeam, JOIN_RADIUS } from 'app/sim';

const KEY = 'sim3d-layout';
const STARTER = { parts: [{ type: 'straight', length: 3, speed: 0.5 }], eyes: [], branches: [], end: 'stop', supply: { every: 3, perBatch: Infinity, pause: 0 } };
const MOST_PARTS = 30;
const MOST_EYES = 12;             // on the line and on the branches together
const MOST_BRANCHES = 6;
const MOST_READERS = 6;           // box readers, on the line and on the branches together
const COLOUR_CHOICES = [['plain', '原色'], ['red', '红'], ['blue', '蓝'], ['green', '绿'], ['yellow', '黄'],
  ['cycle', '轮流：红蓝绿黄'], ['random', '随机']];
const SHORTEST_PART = 0.8;    // metres, for a curve measured along its middle line

// ----- the list of parts -----

const number = (value, fallback, low, high) => {
  const n = Number(value);
  return Math.round(Math.min(high, Math.max(low, Number.isFinite(n) && value !== '' && value !== null ? n : fallback)) * 100) / 100;
};

export const partLength = (part) => pathLength({ pieces: [pieceOf(part)] });
const floorTo = (metres) => Math.floor(metres * 100) / 100;
// where the eye of a new branch goes: far enough back that its beam does not reach the line
export function eyePlace(length, angle) {
  const a = (angle * Math.PI) / 180;
  return Math.max(0, Math.floor((length - (1.0 - JOIN_RADIUS * (1 - Math.cos(a))) / Math.sin(a)) * 100) / 100);
}
// what a supply puts on its boxes: a colour, and lists of destinations and texts used in turn
export function markingOf(raw) {
  const split = (value, between) => (Array.isArray(value) ? value : String(value ?? '').split(between));
  return {
    colour: COLOUR_CHOICES.some(([key]) => key === raw?.colour) ? raw.colour : 'plain',
    dest: split(raw?.dest, /[^0-9]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 999).slice(0, 8),
    text: split(raw?.text, /[,，、;；]/).map((one) => String(one).trim().slice(0, 8)).filter(Boolean).slice(0, 8),
  };
}
export const readerCount = (layout) => layout.readers.length + layout.branches.reduce((sum, b) => sum + b.readers.length, 0);
export const eyeCount = (layout) => layout.eyes.length + layout.branches.reduce((sum, b) => sum + b.eyes.length, 0);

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
  const onPart = (index) => Number.isInteger(index) && index >= 0 && index < parts.length;
  const eyes = (Array.isArray(raw?.eyes) ? raw.eyes : [])
    .filter((eye) => onPart(eye.part))
    .slice(0, MOST_EYES)
    .map((eye) => ({ part: eye.part, at: number(eye.at, 0.5, 0, floorTo(partLength(parts[eye.part]))) }));
  let room = MOST_EYES - eyes.length;
  const readers = (Array.isArray(raw?.readers) ? raw.readers : [])
    .filter((reader) => onPart(reader?.part))
    .slice(0, MOST_READERS)
    .map((reader) => ({ part: reader.part, at: number(reader.at, 0.5, 0, floorTo(partLength(parts[reader.part]))) }));
  let readerRoom = MOST_READERS - readers.length;
  const branches = (Array.isArray(raw?.branches) ? raw.branches : [])
    .filter((branch) => onPart(branch?.part) && parts[branch.part].type === 'straight')
    .slice(0, MOST_BRANCHES)
    .map((branch) => {
      const angle = number(branch.angle, 45, 15, 90);
      const length = number(branch.length, 3, shortestBranch(angle), 20);
      const own = (Array.isArray(branch.eyes) ? branch.eyes : []).slice(0, room)
        .map((eye) => ({ at: number(eye.at, eyePlace(length, angle), 0, length) }));
      room -= own.length;
      const ownReaders = (Array.isArray(branch.readers) ? branch.readers : []).slice(0, readerRoom)
        .map((reader) => ({ at: number(reader.at, eyePlace(length, angle), 0, length) }));
      readerRoom -= ownReaders.length;
      const half = floorTo(parts[branch.part].length / 2);
      return {
        part: branch.part,
        at: number(branch.at, half, 0.5, floorTo(parts[branch.part].length)),    // where it joins
        angle,
        side: branch.side === 'right' ? 'right' : 'left',    // the side it comes from, seen along the line
        length,
        speed: number(branch.speed, 0.5, 0.05, 2),
        every: number(branch.every, 5, 1, 60),
        eyes: own,
        readers: ownReaders,
        ...markingOf(branch),
      };
    });
  const end = ['exit', 'stop', 'pick'].includes(raw?.end) ? raw.end : 'stop';
  const every = number(raw?.supply?.every, 3, 1, 60);
  return { parts, eyes, readers, branches, end, supply: { every, perBatch: Infinity, pause: 0, ...markingOf(raw?.supply) } };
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

// Does a branch lie over the line or over another branch, away from its own join? From the machine.
export function branchOverlaps(world) {
  const near = (a, b, apart) => Math.hypot(a.x - b.x, a.z - b.z) < apart;
  const line = [];
  for (let s = 0; s <= world.end; s += 0.2) line.push(poseOnPath(world.path, s));
  const ways = world.branches.map((branch) => {
    const join = poseOnPath(world.path, branch.joinS);
    const own = [];      // up to where its middle reaches the side of the line belt
    const apart = [];    // the part that is clear of the straight it joins
    for (let s = 0; s <= branch.handOver; s += 0.2) {
      const pose = poseOnPath(branch.path, s);
      own.push(pose);
      const beside = Math.abs((pose.z - join.z) * Math.cos(join.angle) - (pose.x - join.x) * Math.sin(join.angle));
      if (beside >= 1.06) apart.push(pose);
    }
    return { own, apart };
  });
  return ways.some((way, k) => way.apart.some((a) => line.some((b) => near(a, b, 1.04)))
    || ways.slice(k + 1).some((other) => way.own.some((a) => other.own.some((b) => near(a, b, 0.98)))));
}

// The photo eyes of branches whose beam a box on the line can cut: the numbers of those eyes.
// Judged by the machine's own beam check, with a box at every place of the line.
export function eyesSeeingLine(world) {
  return [...world.sensors, ...(world.readers ?? [])].filter((sensor) => {
    if (sensor.branch === undefined) return false;
    for (let s = 0.3; s <= world.end; s += 0.05) {
      if (boxCutsBeam(sensor.path, { s, size: 0.6 }, sensor.at, world.path)) return true;
    }
    return false;
  }).map((sensor) => sensor.id);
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

function textField(value, hint, onChange) {
  const input = element('input');
  input.type = 'text';
  input.value = value;
  input.placeholder = hint;
  input.maxLength = 60;
  input.addEventListener('change', () => onChange(input.value));
  return input;
}

// the settings of what a supply puts on its boxes
function markingRows(spec, set) {
  return [
    row('箱子颜色', choice(COLOUR_CHOICES, spec.colour, set('colour'))),
    row('目的地号（轮流用）', textField(spec.dest.join(','), '例如 1,2,3', set('dest'))),
    row('箱子文字（轮流用）', textField(spec.text.join(','), '例如 螺丝,轴承', set('text'))),
  ];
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

// panel: where the settings go. onChange(layout, motorIndex) rebuilds the picture with that motor
// marked and returns the machine built from the list (used for the numbers of the photo eyes).
export function createBuilder({ panel, onChange }) {
  let layout = load();
  let selected = { part: layout.parts.length - 1, branch: null };    // a branch is chosen when branch is a number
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

  // keeps the choice on something that exists
  function chosen(wanted) {
    const branch = wanted.branch !== null && wanted.branch < layout.branches.length ? Math.max(0, wanted.branch) : null;
    return { part: Math.min(Math.max(0, wanted.part), layout.parts.length - 1), branch };
  }

  function change(next, nextSelected = selected) {
    earlier.push(JSON.stringify(layout));
    if (earlier.length > 80) earlier.shift();
    layout = tidy(next);
    selected = chosen(nextSelected);
    keep();
    show();
  }

  const copy = () => ({
    parts: layout.parts.map((p) => ({ ...p })),
    eyes: layout.eyes.map((e) => ({ ...e })),
    readers: layout.readers.map((e) => ({ ...e })),
    branches: layout.branches.map((b) => ({ ...b, eyes: b.eyes.map((e) => ({ ...e })), readers: b.readers.map((e) => ({ ...e })) })),
    end: layout.end,
    supply: { ...layout.supply },
  });

  function add(part) {
    if (layout.parts.length >= MOST_PARTS) return false;
    const next = copy();
    next.parts.push(part);
    change(next, { part: next.parts.length - 1, branch: null });
    return true;
  }

  // a new photo eye goes on what is chosen: a part of the line, or a branch
  function addEye() {
    if (eyeCount(layout) >= MOST_EYES) return false;
    const next = copy();
    if (selected.branch === null) {
      next.eyes.push({ part: selected.part, at: Math.round((partLength(layout.parts[selected.part]) / 2) * 100) / 100 });
    } else {
      const branch = next.branches[selected.branch];
      branch.eyes.push({ at: Math.round((branch.length / 2) * 100) / 100 });
    }
    change(next);
    return true;
  }

  // a box reader goes on what is chosen, like a photo eye
  function addReader() {
    if (readerCount(layout) >= MOST_READERS) return false;
    const next = copy();
    if (selected.branch === null) {
      next.readers.push({ part: selected.part, at: Math.round((partLength(layout.parts[selected.part]) / 2) * 100) / 100 });
    } else {
      const branch = next.branches[selected.branch];
      branch.readers.push({ at: eyePlace(branch.length, branch.angle) });
    }
    change(next);
    return true;
  }

  function addBranch() {
    if (layout.branches.length >= MOST_BRANCHES) return false;
    const next = copy();
    const length = Math.max(3, shortestBranch(45) + 1.5);
    next.branches.push({
      part: selected.part,
      at: Math.round((partLength(layout.parts[selected.part]) / 2) * 100) / 100,
      angle: 45,
      side: next.branches.at(-1)?.side === 'right' ? 'left' : 'right',    // the other side than the last one
      length,
      speed: 0.5,
      every: 5,
      eyes: eyeCount(layout) < MOST_EYES ? [{ at: eyePlace(length, 45) }] : [],
      readers: [],
    });
    change(next, { part: selected.part, branch: next.branches.length - 1 });
    return true;
  }

  function removePart() {
    if (layout.parts.length < 2) return;
    const gone = selected.part;
    const moved = (item) => ({ ...item, part: item.part > gone ? item.part - 1 : item.part });
    const next = copy();
    next.parts.splice(gone, 1);
    next.eyes = next.eyes.filter((eye) => eye.part !== gone).map(moved);
    next.readers = next.readers.filter((reader) => reader.part !== gone).map(moved);
    next.branches = next.branches.filter((branch) => branch.part !== gone).map(moved);
    change(next, { part: gone - 1, branch: null });
  }

  function removeBranch() {
    const next = copy();
    const [gone] = next.branches.splice(selected.branch, 1);
    change(next, { part: gone.part, branch: null });
  }

  function undo() {
    if (!earlier.length) return false;
    layout = tidy(JSON.parse(earlier.pop()));
    selected = chosen(selected);
    keep();
    show();
    return true;
  }

  const motorOfBranch = (k) => `M${layout.parts.length + k + 1}`;

  // one line per photo eye, with the number it has in the variable table
  function eyeRow(name, from, at, onValue, onRemove) {
    const field = numberField(at, 0.1, onValue);
    const line = row(`${name} 离${from}起点（米）`, field);
    line.append(button('删', onRemove));
    return line;
  }

  function partSettings(world) {
    const index = selected.part;
    const part = layout.parts[index];
    const set = (field) => (value) => { const next = copy(); next.parts[index][field] = value; change(next); };
    const out = [element('h2', `选中：第 ${index + 1} 段（${partName(part)}，电机 M${index + 1}）`)];
    if (part.type === 'curve') {
      out.push(
        row('角度（度）', numberField(part.angle, 5, set('angle'))),
        row('半径（米）', numberField(part.radius, 0.1, set('radius'))),
        row('往哪边转', choice([['left', '左转'], ['right', '右转']], part.side, set('side'))),
      );
    } else {
      out.push(row('长度（米）', numberField(part.length, 0.1, set('length'))));
    }
    out.push(row('速度（米/秒）', numberField(part.speed, 0.05, set('speed'))));

    layout.eyes.map((eye, i) => ({ eye, i })).filter(({ eye }) => eye.part === index).forEach(({ eye, i }) => {
      const at = world.parts[eye.part].from + eye.at;
      const name = world.sensors.find((sensor) => !sensor.path && Math.abs(sensor.at - at) < 1e-9)?.id ?? '光电';
      out.push(eyeRow(name, '这段', eye.at,
        (value) => { const next = copy(); next.eyes[i].at = value; change(next); },
        () => { const next = copy(); next.eyes.splice(i, 1); change(next); }));
    });
    layout.readers.map((reader, i) => ({ reader, i })).filter(({ reader }) => reader.part === index).forEach(({ reader, i }) => {
      const at = world.parts[reader.part].from + reader.at;
      const name = world.readers.find((one) => !one.path && Math.abs(one.at - at) < 1e-9)?.id ?? '读箱器';
      out.push(eyeRow(name, '这段', reader.at,
        (value) => { const next = copy(); next.readers[i].at = value; change(next); },
        () => { const next = copy(); next.readers.splice(i, 1); change(next); }));
    });
    const actions = element('div', undefined, 'templates');
    const reading = button('＋读箱器', () => addReader());
    reading.disabled = readerCount(layout) >= MOST_READERS;
    actions.append(reading);
    if (part.type === 'straight') {
      const join = button('＋汇入支线', () => addBranch());
      join.disabled = layout.branches.length >= MOST_BRANCHES;
      actions.append(join);
    }
    const remove = button('删除这一段', removePart);
    remove.disabled = layout.parts.length < 2;
    actions.append(remove);
    out.push(actions);
    return out;
  }

  function branchSettings(world) {
    const k = selected.branch;
    const branch = layout.branches[k];
    const set = (field) => (value) => { const next = copy(); next.branches[k][field] = value; change(next); };
    const out = [
      element('h2', `选中：支线 ${k + 1}（电机 ${motorOfBranch(k)}），汇到第 ${branch.part + 1} 段`),
      row('汇入角度（15 到 90 度）', numberField(branch.angle, 5, set('angle'))),
      row('从哪边来（顺着主线看）', choice([['left', '左边'], ['right', '右边']], branch.side, set('side'))),
      row('汇入点离这段起点（米）', numberField(branch.at, 0.1, set('at'))),
      row(`支线长度（米，最短 ${shortestBranch(branch.angle)}）`, numberField(branch.length, 0.1, set('length'))),
      row('速度（米/秒）', numberField(branch.speed, 0.05, set('speed'))),
      row('几秒来一个箱子', numberField(branch.every, 0.5, set('every'))),
      ...markingRows(branch, set),
    ];
    // photo eyes of a branch are numbered after those of the line, in the order they are listed
    const names = world.sensors.filter((sensor) => sensor.branch === k).map((sensor) => sensor.id);
    branch.eyes.forEach((eye, i) => {
      out.push(eyeRow(names[i] ?? '光电', '支线', eye.at,
        (value) => { const next = copy(); next.branches[k].eyes[i].at = value; change(next); },
        () => { const next = copy(); next.branches[k].eyes.splice(i, 1); change(next); }));
    });
    const readerNames = world.readers.filter((reader) => reader.branch === k).map((reader) => reader.id);
    branch.readers.forEach((reader, i) => {
      out.push(eyeRow(readerNames[i] ?? '读箱器', '支线', reader.at,
        (value) => { const next = copy(); next.branches[k].readers[i].at = value; change(next); },
        () => { const next = copy(); next.branches[k].readers.splice(i, 1); change(next); }));
    });
    const actions = element('div', undefined, 'templates');
    const reading = button('＋读箱器', () => addReader());
    reading.disabled = readerCount(layout) >= MOST_READERS;
    actions.append(reading, button('删除这条支线', removeBranch));
    out.push(actions);
    return out;
  }

  function draw(world) {
    const scroll = panel.scrollTop;
    panel.textContent = '';
    const head = element('div', undefined, 'builderHead');
    const total = layout.parts.reduce((sum, part) => sum + partLength(part), 0);
    const branchNote = layout.branches.length ? ` · 支线 ${layout.branches.length}` : '';
    head.append(element('b', `${layout.parts.length} 段 · ${total.toFixed(1)} 米${branchNote}`),
      button(folded ? '展开设置' : '收起', () => { folded = !folded; show(); }));    // the picture makes room again
    panel.append(head);
    panel.classList.toggle('folded', folded);
    if (overlaps(layout)) panel.append(element('div', '注意：有两段输送机叠在一起了。', 'warn'));
    if (branchOverlaps(world)) panel.append(element('div', '注意：有支线和别的输送机叠在一起了。', 'warn'));
    const wide = eyesSeeingLine(world);
    if (wide.length) panel.append(element('div', `注意：${wide.join('、')} 的光束照到主线上，主线的箱子也会挡住它。把它往支线起点挪。`, 'warn'));
    if (folded) return;

    const chips = element('div', undefined, 'chips');
    const chip = (text, isChosen, pick) => {
      const out = button(text, () => { pick(); show(); });
      if (isChosen) out.className = 'open';
      chips.append(out);
    };
    layout.parts.forEach((part, i) => {
      chip(`${i + 1} ${partName(part)}`, selected.branch === null && i === selected.part, () => { selected = { part: i, branch: null }; });
    });
    layout.branches.forEach((branch, k) => {
      chip(`支线 ${k + 1}`, k === selected.branch, () => { selected = { part: branch.part, branch: k }; });
    });
    panel.append(chips, ...(selected.branch === null ? partSettings(world) : branchSettings(world)));

    panel.append(element('h2', '整条线'));
    panel.append(
      row('末端', choice([['stop', '挡板（箱子排队）'], ['exit', '出口（箱子离开）'], ['pick', '取货位']], layout.end,
        (value) => { const next = copy(); next.end = value; change(next); })),
      row('主线几秒来一个箱子', numberField(layout.supply.every, 0.5, (value) => { const next = copy(); next.supply.every = value; change(next); })),
      ...markingRows(layout.supply, (field) => (value) => { const next = copy(); next.supply[field] = value; change(next); }),
    );
    const templates = element('div', undefined, 'templates');
    templates.append(
      button('换成 U 形线', () => change(fromULine(), { part: 2, branch: null })),
      button('清空重搭', () => change(STARTER, { part: 0, branch: null })),
    );
    panel.append(templates, element('div', '选中一段直线，可以加汇入支线。现在支线不会让路，撞到的箱子变红。分流还在做。搭好的线保存在这个浏览器里，改错了点“撤销”。', 'note'));
    panel.scrollTop = scroll;
  }

  function show() {
    const world = onChange(layout, selected.branch === null ? selected.part : layout.parts.length + selected.branch);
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
