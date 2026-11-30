// Checks a line made from a list of parts (from a link, the samples or the connector) and puts its
// values in order. No screen code, no 3D and no machine here.
// The line is a chain of parts. At any angle, a branch comes into one of its straight parts, or a
// divert leaves it.
import { pieceOf, poseOnPath, pathLength, shortestBranch, boxCutsBeam, JOIN_RADIUS } from 'app/sim';

// what is used when a line has no part at all
const FIRST_PART = { type: 'straight', length: 3, speed: 0.5 };
const MOST_PARTS = 30;
const MOST_EYES = 12;             // on the line and on the branches together
const MOST_BRANCHES = 6;
const MOST_DIVERTS = 4;
const FIRST_PARTING = 1;          // metres: a divert on the first part parts after the supply and its switch eye
const MOST_READERS = 6;           // box readers, on the line and on the branches together
// box colours a supply may use: one of these, or a list of them used in turn
const COLOURS = ['plain', 'red', 'blue', 'green', 'yellow', 'purple', 'cyan', 'cycle', 'random'];
const SHORTEST_PART = 0.8;    // metres, for a curve measured along its middle line

// ----- the list of parts -----

const number = (value, fallback, low, high) => {
  const n = Number(value);
  return Math.round(Math.min(high, Math.max(low, Number.isFinite(n) && value !== '' && value !== null ? n : fallback)) * 100) / 100;
};

export const partLength = (part) => pathLength({ pieces: [pieceOf(part)] });
// the colour of a side belt's rails when the line asks for one (picture only)
const railsOf = (raw) => (raw?.rail === 'plain' || (COLOURS.includes(raw?.rail) && !['cycle', 'random'].includes(raw.rail))
  ? { rail: raw.rail } : {});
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
  const known = (colour) => COLOURS.includes(colour);
  const list = Array.isArray(raw?.colour) ? raw.colour.filter(known).slice(0, MOST_IN_TURN) : [];
  return {
    colour: list.length ? list : known(raw?.colour) ? raw.colour : 'plain',
    dest: split(raw?.dest, /[^0-9]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 999).slice(0, MOST_IN_TURN),
    text: split(raw?.text, /[,，、;；]/).map((one) => String(one).trim().slice(0, 8)).filter(Boolean).slice(0, MOST_IN_TURN),
  };
}
// where the eye of a new divert goes, in metres from the parting place: far enough on that its
// beam does not reach the line
export function divertEyePlace(length, angle) {
  const a = (angle * Math.PI) / 180;
  const bend = JOIN_RADIUS * a;
  const clear = bend + Math.max(0, (1.0 - JOIN_RADIUS * (1 - Math.cos(a))) / Math.sin(a));
  return Math.floor(Math.min(bend + length, Math.ceil(clear * 100) / 100) * 100) / 100;
}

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
  if (!parts.length) parts.push({ ...FIRST_PART });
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
        ...railsOf(branch),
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
        ...railsOf(divert),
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
