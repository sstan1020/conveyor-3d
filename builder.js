// The line editor: the list of parts of a built line, its settings panel, undo, and keeping it in
// this browser. No 3D and no machine here; the page shows each new list through `onChange`.
// Visitors do not see it: a test line from a link is read here and only run.
// The line is a chain of parts. At any angle, a branch comes into one of its straight parts, or a
// divert leaves it.
import { pieceOf, poseOnPath, pathLength, shortestBranch, boxCutsBeam, JOIN_RADIUS } from 'app/sim';

const KEY = 'sim3d-layout';
const STARTER = { parts: [{ type: 'straight', length: 3, speed: 0.5 }], eyes: [], branches: [], diverts: [], end: 'stop', supply: { every: 3, perBatch: Infinity, pause: 0 } };
const MOST_PARTS = 30;
const MOST_EYES = 12;             // on the line and on the branches together
const MOST_BRANCHES = 6;
const MOST_DIVERTS = 4;
const FIRST_PARTING = 1;          // metres: a divert on the first part parts after the supply and its switch eye
const MOST_READERS = 6;           // box readers, on the line and on the branches together
const COLOUR_CHOICES = [['plain', '原色'], ['red', '红'], ['blue', '蓝'], ['green', '绿'], ['yellow', '黄'],
  ['purple', '紫'], ['cyan', '青'], ['cycle', '轮流 红蓝绿黄'], ['random', '随机']];
// a new branch gets boxes in the colour of its rails, so each box shows where it came from
const BRANCH_BOXES = ['red', 'blue', 'green', 'yellow', 'purple', 'cyan'];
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
// the free room a supply leaves behind the box before (metres); not kept while it is 0
const gapOf = (raw) => {
  const gap = number(raw?.gap, 0, 0, 1);
  return gap > 0 ? { gap } : {};
};
// what a supply puts on its boxes: a colour, or a list of colours, and lists of destinations and
// texts, the lists used in turn
const MOST_IN_TURN = 16;
export function markingOf(raw) {
  const split = (value, between) => (Array.isArray(value) ? value : String(value ?? '').split(between));
  const known = (colour) => COLOUR_CHOICES.some(([key]) => key === colour);
  const list = Array.isArray(raw?.colour) ? raw.colour.filter(known).slice(0, MOST_IN_TURN) : [];
  return {
    colour: list.length ? list : known(raw?.colour) ? raw.colour : 'plain',
    dest: split(raw?.dest, /[^0-9]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 999).slice(0, MOST_IN_TURN),
    text: split(raw?.text, /[,，、;；]/).map((one) => String(one).trim().slice(0, 8)).filter(Boolean).slice(0, MOST_IN_TURN),
  };
}
export const readerCount = (layout) => layout.readers.length + bothSides(layout).reduce((sum, b) => sum + b.readers.length, 0);
// where the eye of a new divert goes, in metres from the parting place: far enough on that its
// beam does not reach the line
export function divertEyePlace(length, angle) {
  const a = (angle * Math.PI) / 180;
  const bend = JOIN_RADIUS * a;
  const clear = bend + Math.max(0, (1.0 - JOIN_RADIUS * (1 - Math.cos(a))) / Math.sin(a));
  return Math.floor(Math.min(bend + length, Math.ceil(clear * 100) / 100) * 100) / 100;
}
const bothSides = (layout) => [...layout.branches, ...layout.diverts];
export const eyeCount = (layout) => layout.eyes.length + bothSides(layout).reduce((sum, b) => sum + b.eyes.length, 0);

// Turns anything (a typed value, something kept from before) into a list that can be built.
// What had to be changed shows at once in the fields.
export function tidy(raw) {
  const parts = (Array.isArray(raw?.parts) ? raw.parts : []).filter((part) => part && typeof part === 'object')
    .slice(0, MOST_PARTS).map((part) => {
    const speed = number(part.speed, 0.5, 0.05, 2);
    if (part.type !== 'curve') return { type: 'straight', length: number(part.length, 2, SHORTEST_PART, 20), speed };
    const radius = number(part.radius, 1.6, 0.8, 10);
    const smallest = Math.ceil((SHORTEST_PART / radius) * (180 / Math.PI));    // degrees for the shortest part
    return { type: 'curve', radius, angle: number(part.angle, 90, Math.max(10, smallest), 180), side: part.side === 'right' ? 'right' : 'left', speed };
  });
  if (!parts.length) parts.push({ ...STARTER.parts[0] });
  const onPart = (index) => Number.isInteger(index) && index >= 0 && index < parts.length;
  const eyes = (Array.isArray(raw?.eyes) ? raw.eyes : [])
    .filter((eye) => onPart(eye?.part))
    .slice(0, MOST_EYES)
    .map((eye) => ({ part: eye.part, at: number(eye.at, 0.5, 0, floorTo(partLength(parts[eye.part]))), nc: eye.nc === true }));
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
        .map((eye) => ({ at: number(eye?.at, eyePlace(length, angle), 0, length), nc: eye?.nc === true }));
      room -= own.length;
      const ownReaders = (Array.isArray(branch.readers) ? branch.readers : []).slice(0, readerRoom)
        .map((reader) => ({ at: number(reader?.at, eyePlace(length, angle), 0, length) }));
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
        ...gapOf(branch),
        eyes: own,
        readers: ownReaders,
        ...markingOf(branch),
      };
    });
  let eyeRoom = MOST_EYES - eyes.length - branches.reduce((sum, b) => sum + b.eyes.length, 0);
  const diverts = (Array.isArray(raw?.diverts) ? raw.diverts : [])
    .filter((divert) => onPart(divert?.part) && parts[divert.part].type === 'straight')
    .slice(0, MOST_DIVERTS)
    .map((divert) => {
      const angle = number(divert.angle, 45, 15, 90);
      const length = number(divert.length, 3, shortestBranch(angle), 20);
      const farthest = floorTo(length + JOIN_RADIUS * ((angle * Math.PI) / 180));    // from the parting place
      const places = (list, most) => (Array.isArray(list) ? list : []).slice(0, most)
        .map((one) => ({ at: number(one?.at, divertEyePlace(length, angle), 0, farthest), nc: one?.nc === true }));
      const own = places(divert.eyes, Math.max(0, eyeRoom));
      eyeRoom -= own.length;
      const ownReaders = places(divert.readers, Math.max(0, readerRoom)).map(({ at }) => ({ at }));
      readerRoom -= ownReaders.length;
      const earliest = divert.part === 0 ? FIRST_PARTING : 0.5;
      return {
        part: divert.part,
        at: number(divert.at, floorTo(parts[divert.part].length / 2), earliest, Math.max(earliest, floorTo(parts[divert.part].length))),
        angle,
        side: divert.side === 'right' ? 'right' : 'left',    // the side it leaves to, seen along the line
        length,
        speed: number(divert.speed, 0.5, 0.05, 2),
        end: divert.end === 'stop' ? 'stop' : 'exit',
        eyes: own,
        readers: ownReaders,
      };
    });
  const end = ['exit', 'stop', 'pick'].includes(raw?.end) ? raw.end : 'stop';
  const every = number(raw?.supply?.every, 3, 1, 60);
  return { parts, eyes, readers, branches, diverts, end, supply: { every, perBatch: Infinity, pause: 0, ...gapOf(raw?.supply), ...markingOf(raw?.supply) } };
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

// Does a branch or a divert lie over the line, or over another one, away from where it joins or
// parts? Judged from the machine.
export function branchOverlaps(world) {
  const near = (a, b, apart) => Math.hypot(a.x - b.x, a.z - b.z) < apart;
  const line = [];
  for (let s = 0; s <= world.end; s += 0.1) line.push(poseOnPath(world.path, s));
  // each side belt where its middle is off the line belt, with the place on the line it goes with
  const side = (way, from, to, onLine) => {
    const at = poseOnPath(world.path, onLine);
    const own = [];
    for (let s = from; s <= to + 1e-9; s += 0.1) own.push(poseOnPath(way, s));
    return { at, own };
  };
  const sides = [
    ...world.branches.map((branch) => side(branch.path, 0, branch.handOver, branch.joinS)),
    ...(world.diverts ?? []).map((d) => side(d.way, d.leaveS + d.handOver, d.leaveS + d.length, d.leaveS)),
  ];
  // how far a place is beside the straight line through the join or the parting
  const beside = (from, place) => Math.abs((place.z - from.z) * Math.cos(from.angle) - (place.x - from.x) * Math.sin(from.angle));
  const crossesLine = ({ at, own }) => own.some((a) => line.some((b) => near(a, b, 1.02)
    // the straight it joins or parts from is near by nature: any other piece of the line is not
    && (beside(at, b) > 0.02 || Math.abs(Math.sin((b.angle - at.angle) / 2)) > 0.01)));
  return sides.some((one, k) => crossesLine(one)
    || sides.slice(k + 1).some((other) => one.own.some((a) => other.own.some((b) => near(a, b, 0.98)))));
}

// The photo eyes and readers of branches and diverts whose beam a box on the line can cut: their names.
// Judged by the machine's own beam check, with a box at every place of the line.
export function eyesSeeingLine(world) {
  return [...world.sensors, ...(world.readers ?? [])].filter((sensor) => {
    if (sensor.branch === undefined && sensor.divert === undefined) return false;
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
    row('目的地号', textField(spec.dest.join(','), '1,2,3', set('dest'))),
    row('箱子文字', textField(spec.text.join(','), '螺丝,轴承', set('text'))),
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
// shared: a line that came with a link; it is only run, and the line kept here stays untouched.
export function createBuilder({ panel, onChange, shared }) {
  const borrowed = Boolean(shared);
  let layout = borrowed ? tidy(shared) : load();
  // a branch or a divert is chosen when its number is set, otherwise the part
  let selected = { part: layout.parts.length - 1, branch: null, divert: null };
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
    if (borrowed) return;
    try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch { /* private window: not kept */ }
  }

  // keeps the choice on something that exists
  function chosen(wanted) {
    const kept = (index, list) => (Number.isInteger(index) && index < list.length ? Math.max(0, index) : null);
    return {
      part: Math.min(Math.max(0, wanted.part), layout.parts.length - 1),
      branch: kept(wanted.branch, layout.branches),
      divert: kept(wanted.divert, layout.diverts),
    };
  }
  const onlyPart = (part) => ({ part, branch: null, divert: null });
  // the branch or divert that is chosen, in a copy of the list
  const sideOf = (list) => (selected.branch !== null ? list.branches[selected.branch]
    : selected.divert !== null ? list.diverts[selected.divert] : null);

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
    diverts: layout.diverts.map((d) => ({ ...d, eyes: d.eyes.map((e) => ({ ...e })), readers: d.readers.map((e) => ({ ...e })) })),
    end: layout.end,
    supply: { ...layout.supply },
  });

  function add(part) {
    if (layout.parts.length >= MOST_PARTS) return false;
    const next = copy();
    next.parts.push(part);
    change(next, onlyPart(next.parts.length - 1));
    return true;
  }

  // a new photo eye goes on what is chosen: a part of the line, or a branch
  function addEye() {
    if (eyeCount(layout) >= MOST_EYES) return false;
    const next = copy();
    const side = sideOf(next);
    if (!side) {
      next.eyes.push({ part: selected.part, at: Math.round((partLength(layout.parts[selected.part]) / 2) * 100) / 100 });
    } else {
      side.eyes.push({ at: selected.divert !== null ? divertEyePlace(side.length, side.angle) : Math.round((side.length / 2) * 100) / 100 });
    }
    change(next);
    return true;
  }

  // a box reader goes on what is chosen, like a photo eye
  function addReader() {
    if (readerCount(layout) >= MOST_READERS) return false;
    const next = copy();
    const side = sideOf(next);
    if (!side) {
      next.readers.push({ part: selected.part, at: Math.round((partLength(layout.parts[selected.part]) / 2) * 100) / 100 });
    } else {
      const place = selected.divert !== null ? divertEyePlace : eyePlace;
      side.readers.push({ at: place(side.length, side.angle) });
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
      colour: BRANCH_BOXES[next.branches.length % BRANCH_BOXES.length],
    });
    change(next, { part: selected.part, branch: next.branches.length - 1, divert: null });
    return true;
  }

  function addDivert() {
    if (layout.diverts.length >= MOST_DIVERTS) return false;
    const next = copy();
    const length = Math.max(3, shortestBranch(45) + 1.5);
    next.diverts.push({
      part: selected.part,
      at: Math.round((partLength(layout.parts[selected.part]) / 2) * 100) / 100,
      angle: 45,
      side: next.diverts.at(-1)?.side === 'left' ? 'right' : 'left',    // the other side than the last one
      length,
      speed: 0.5,
      end: 'exit',
      eyes: [],
      readers: [],
    });
    change(next, { part: selected.part, branch: null, divert: next.diverts.length - 1 });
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
    next.diverts = next.diverts.filter((divert) => divert.part !== gone).map(moved);
    change(next, onlyPart(gone - 1));
  }

  function removeBranch() {
    const next = copy();
    const [gone] = next.branches.splice(selected.branch, 1);
    change(next, onlyPart(gone.part));
  }

  function removeDivert() {
    const next = copy();
    const [gone] = next.diverts.splice(selected.divert, 1);
    change(next, onlyPart(gone.part));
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
  const motorOfDivert = (k) => `M${layout.parts.length + layout.branches.length + k + 1}`;

  // one line per photo eye or reader, with the name it has in the variable table. An eye can be
  // wired "normally open" or "normally closed": contact = { nc, change(nc) }
  function eyeRow(name, at, onValue, onRemove, contact) {
    const line = row(`${name} 位置（米）`, numberField(at, 0.1, onValue));
    if (contact) {
      const wiring = button(contact.nc ? '常闭' : '常开', () => contact.change(!contact.nc));
      wiring.title = contact.nc ? '常闭：光束没挡住时信号为开' : '常开：光束挡住时信号为开';
      if (contact.nc) wiring.className = 'open';
      line.append(wiring);
    }
    line.append(button('删', onRemove));
    return line;
  }
  // the wiring of eye i of a list in a copy of the layout
  const wired = (eye, pickList) => ({
    nc: eye.nc,
    change: (nc) => { const next = copy(); pickList(next).nc = nc; change(next); },
  });

  function partSettings(world) {
    const index = selected.part;
    const part = layout.parts[index];
    const set = (field) => (value) => { const next = copy(); next.parts[index][field] = value; change(next); };
    const out = [element('h2', `第 ${index + 1} 段 ${partName(part)} · M${index + 1}`)];
    if (part.type === 'curve') {
      out.push(
        row('角度', numberField(part.angle, 5, set('angle'))),
        row('半径（米）', numberField(part.radius, 0.1, set('radius'))),
        row('转向', choice([['left', '左转'], ['right', '右转']], part.side, set('side'))),
      );
    } else {
      out.push(row('长度（米）', numberField(part.length, 0.1, set('length'))));
    }
    out.push(row('速度（米/秒）', numberField(part.speed, 0.05, set('speed'))));

    layout.eyes.map((eye, i) => ({ eye, i })).filter(({ eye }) => eye.part === index).forEach(({ eye, i }) => {
      const at = world.parts[eye.part].from + eye.at;
      const name = world.sensors.find((sensor) => !sensor.path && Math.abs(sensor.at - at) < 1e-9)?.id ?? '光电';
      out.push(eyeRow(name, eye.at,
        (value) => { const next = copy(); next.eyes[i].at = value; change(next); },
        () => { const next = copy(); next.eyes.splice(i, 1); change(next); },
        wired(eye, (next) => next.eyes[i])));
    });
    layout.readers.map((reader, i) => ({ reader, i })).filter(({ reader }) => reader.part === index).forEach(({ reader, i }) => {
      const at = world.parts[reader.part].from + reader.at;
      const name = world.readers.find((one) => !one.path && Math.abs(one.at - at) < 1e-9)?.id ?? '读箱器';
      out.push(eyeRow(name, reader.at,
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
      const away = button('＋分流支线', () => addDivert());
      away.disabled = layout.diverts.length >= MOST_DIVERTS;
      actions.append(join, away);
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
      element('h2', `支线 ${k + 1} · ${motorOfBranch(k)} · 汇到第 ${branch.part + 1} 段`),
      row('角度（15–90）', numberField(branch.angle, 5, set('angle'))),
      row('从哪边来', choice([['left', '左边'], ['right', '右边']], branch.side, set('side'))),
      row('汇入位置（米）', numberField(branch.at, 0.1, set('at'))),
      row(`长度（米，≥${shortestBranch(branch.angle)}）`, numberField(branch.length, 0.1, set('length'))),
      row('速度（米/秒）', numberField(branch.speed, 0.05, set('speed'))),
      row('几秒一箱', numberField(branch.every, 0.5, set('every'))),
      ...markingRows(branch, set),
    ];
    // photo eyes of a branch are numbered after those of the line, in the order they are listed
    const names = world.sensors.filter((sensor) => sensor.branch === k).map((sensor) => sensor.id);
    branch.eyes.forEach((eye, i) => {
      out.push(eyeRow(names[i] ?? '光电', eye.at,
        (value) => { const next = copy(); next.branches[k].eyes[i].at = value; change(next); },
        () => { const next = copy(); next.branches[k].eyes.splice(i, 1); change(next); },
        wired(eye, (next) => next.branches[k].eyes[i])));
    });
    const readerNames = world.readers.filter((reader) => reader.branch === k).map((reader) => reader.id);
    branch.readers.forEach((reader, i) => {
      out.push(eyeRow(readerNames[i] ?? '读箱器', reader.at,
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

  function divertSettings(world) {
    const k = selected.divert;
    const divert = layout.diverts[k];
    const set = (field) => (value) => { const next = copy(); next.diverts[k][field] = value; change(next); };
    const name = `D${k + 1}`;
    const out = [
      element('h2', `分流 ${k + 1} · ${motorOfDivert(k)} · 开关 ${name} · 第 ${divert.part + 1} 段`),
      row('角度（15–90）', numberField(divert.angle, 5, set('angle'))),
      row('分到哪边', choice([['left', '左边'], ['right', '右边']], divert.side, set('side'))),
      row('分流位置（米）', numberField(divert.at, 0.1, set('at'))),
      row(`长度（米，≥${shortestBranch(divert.angle)}）`, numberField(divert.length, 0.1, set('length'))),
      row('速度（米/秒）', numberField(divert.speed, 0.05, set('speed'))),
      row('末端', choice([['exit', '出口'], ['stop', '挡板（排队）']], divert.end, set('end'))),
    ];
    const eyes = world.sensors.filter((sensor) => sensor.divert === k).map((sensor) => sensor.id);
    divert.eyes.forEach((eye, i) => {
      out.push(eyeRow(eyes[i] ?? '光电', eye.at,
        (value) => { const next = copy(); next.diverts[k].eyes[i].at = value; change(next); },
        () => { const next = copy(); next.diverts[k].eyes.splice(i, 1); change(next); },
        wired(eye, (next) => next.diverts[k].eyes[i])));
    });
    const readerNames = world.readers.filter((reader) => reader.divert === k).map((reader) => reader.id);
    divert.readers.forEach((reader, i) => {
      out.push(eyeRow(readerNames[i] ?? '读箱器', reader.at,
        (value) => { const next = copy(); next.diverts[k].readers[i].at = value; change(next); },
        () => { const next = copy(); next.diverts[k].readers.splice(i, 1); change(next); }));
    });
    out.push(element('div', `${name} 开着时，下一个到分流点的箱子分走`, 'note'));
    const actions = element('div', undefined, 'templates');
    const reading = button('＋读箱器', () => addReader());
    reading.disabled = readerCount(layout) >= MOST_READERS;
    actions.append(reading, button('删除这条分流', removeDivert));
    out.push(actions);
    return out;
  }

  function draw(world) {
    const scroll = panel.scrollTop;
    panel.textContent = '';
    const head = element('div', undefined, 'builderHead');
    const total = layout.parts.reduce((sum, part) => sum + partLength(part), 0);
    const branchNote = (layout.branches.length ? ` · 支线 ${layout.branches.length}` : '')
      + (layout.diverts.length ? ` · 分流 ${layout.diverts.length}` : '');
    head.append(element('b', `${layout.parts.length} 段 · ${total.toFixed(1)} 米${branchNote}`),
      button(folded ? '展开设置' : '收起', () => { folded = !folded; show(); }));    // the picture makes room again
    panel.append(head);
    panel.classList.toggle('folded', folded);
    if (overlaps(layout)) panel.append(element('div', '注意：两段输送机叠在一起了', 'warn'));
    if (branchOverlaps(world)) panel.append(element('div', '注意：支线或分流和别的输送机叠在一起了', 'warn'));
    const wide = eyesSeeingLine(world);
    if (wide.length) panel.append(element('div', `注意：${wide.join('、')} 照到主线了，离主线挪远一点`, 'warn'));
    if (folded) return;

    const chips = element('div', undefined, 'chips');
    const chip = (text, isChosen, pick) => {
      const out = button(text, () => { pick(); show(); });
      if (isChosen) out.className = 'open';
      chips.append(out);
    };
    layout.parts.forEach((part, i) => {
      chip(`${i + 1} ${partName(part)}`, !sideOf(layout) && i === selected.part, () => { selected = onlyPart(i); });
    });
    layout.branches.forEach((branch, k) => {
      chip(`支线 ${k + 1}`, k === selected.branch, () => { selected = { part: branch.part, branch: k, divert: null }; });
    });
    layout.diverts.forEach((divert, k) => {
      chip(`分流 ${k + 1}`, k === selected.divert, () => { selected = { part: divert.part, branch: null, divert: k }; });
    });
    panel.append(chips, ...(selected.branch !== null ? branchSettings(world)
      : selected.divert !== null ? divertSettings(world) : partSettings(world)));

    panel.append(element('h2', '整条线'));
    panel.append(
      row('末端', choice([['stop', '挡板（排队）'], ['exit', '出口'], ['pick', '取货位']], layout.end,
        (value) => { const next = copy(); next.end = value; change(next); })),
      row('主线几秒一箱', numberField(layout.supply.every, 0.5, (value) => { const next = copy(); next.supply.every = value; change(next); })),
      ...markingRows(layout.supply, (field) => (value) => { const next = copy(); next.supply[field] = value; change(next); }),
    );
    const templates = element('div', undefined, 'templates');
    templates.append(button('清空重搭', () => change(STARTER, onlyPart(0))));
    panel.append(templates);
    panel.scrollTop = scroll;
  }

  function show() {
    // the number of the chosen motor: parts first, then branches, then diverts
    const motor = selected.branch !== null ? layout.parts.length + selected.branch
      : selected.divert !== null ? layout.parts.length + layout.branches.length + selected.divert : selected.part;
    draw(onChange(layout, motor));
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
