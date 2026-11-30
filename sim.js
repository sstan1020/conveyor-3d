// Simulation only: no Three.js and no screen code in this file.
// Units: metres and seconds. x and z are the two directions on the floor.
// The conveyors obey ONLY the outputs in the variable table. The sensors write the inputs.

export const SCAN = 0.01;    // one step of time, like a PLC scan cycle
const BOX_SIZE = 0.6;
const PICK_TIME = 0.6;             // seconds the pick command must stay on until the box is lifted
export const BEAM_REACH = 0.62;    // the light beam of a photo eye goes this far to each side
export const PULSE_LENGTH = 0.05;  // one encoder pulse for every 5 cm the belt travels

// A layout is a list of parts. Each part is one conveyor with its own motor, one after the other.
//   { type: 'straight', length }                        metres
//   { type: 'curve', radius, angle, side }              any angle in degrees, side 'left' or 'right'
//   eyes: [{ part, at }]                                photo eye on part number `part` (0..), `at` metres from its start
//   end: 'exit' (boxes leave), 'stop' (stop plate), 'pick' (stop plate, pick station with its eye)
//   supply: { every, perBatch, pause }                  seconds between boxes, boxes per batch, rest after a batch
//   branches: [{ part, at, angle, side, length, every, eyes: [{ at }] }]   a branch that joins a STRAIGHT part
//       at `at` metres from its start, at any angle (degrees) from 'left' or 'right'; `length` is its
//       straight belt before the bend into the line, `every` its seconds between boxes, eyes from its start
export const U_LINE = {
  start: { x: -3.3, z: -1.6, angle: 0 },
  parts: [
    { type: 'straight', length: 5 },                              // infeed
    { type: 'curve', radius: 1.6, angle: 180, side: 'right' },    // curve
    { type: 'straight', length: 5 },                              // outfeed, straight back
  ],
  // B1 at the exit of M1. B2 sits far enough inside M3 that a box in its beam is always carried
  // by M3, so stopping M2 cannot leave a box stuck in the beam.
  eyes: [{ part: 0, at: 4.95 }, { part: 2, at: 0.35 }],
  end: 'pick',    // adds the pick station eye B3 at the end stop
  supply: { every: 2.4, perBatch: 8, pause: 20 },
};

export function pieceOf(part) {
  if (part.type === 'curve') return { radius: part.radius, turn: part.side === 'left' ? -part.angle : part.angle };
  return { length: part.length };
}

// the colours a box can have; the number is what a box reader tells (0 = plain cardboard)
export const BOX_COLOURS = { plain: 0, red: 1, blue: 2, green: 3, yellow: 4, purple: 5, cyan: 6 };
// The side belts (branches, then diverts) get rails of these colour numbers in turn. A branch with
// one fixed box colour has rails of that colour, so each box shows where it came from.
const RAIL_TURN = [1, 2, 3, 4, 5, 6];
// rail: 'plain' (grey like the line) or a colour of its own choosing
const railOf = (spec, index) => (spec.rail === 'plain' ? undefined
  : BOX_COLOURS[spec.rail] || BOX_COLOURS[spec.colour] || RAIL_TURN[index % RAIL_TURN.length]);

// What one supply puts on its boxes. colour: one of BOX_COLOURS, 'cycle' (red, blue, green,
// yellow in turn), 'random', or a list of colours used in turn. dest and text: lists used in turn.
const marking = (spec) => ({ colour: spec?.colour ?? 'plain', dest: spec?.dest ?? [], text: spec?.text ?? [], made: 0 });

function mark(world, box, supply) {
  const turn = supply.made++;
  const name = Array.isArray(supply.colour) ? supply.colour[turn % supply.colour.length] : supply.colour;
  const colour = name === 'cycle' ? (turn % 4) + 1
    : name === 'random' ? 1 + Math.floor(world.random() * 4) : BOX_COLOURS[name] ?? 0;
  if (colour) box.colour = colour;
  if (supply.dest.length) box.dest = supply.dest[turn % supply.dest.length];
  if (supply.text.length) box.text = supply.text[turn % supply.text.length];
}

export const JOIN_RADIUS = 0.4;    // the small bend where a branch turns into the line
const BELT_HALF = 0.5;             // half the width of a belt

// How long a branch must be at least, so that it starts clear of the line it joins.
export function shortestBranch(angle) {
  const a = (angle * Math.PI) / 180;
  return Math.max(0.8, Math.ceil(((1.05 - JOIN_RADIUS * (1 - Math.cos(a))) / Math.sin(a)) * 10) / 10);
}

// The way of a box from a branch: straight, the bend into the line, then on along the line.
// It is worked out backwards from the place where it joins, so any angle fits exactly.
function branchPath(mainPath, mainParts, joinS, spec) {
  const join = poseOnPath(mainPath, joinS);
  const turn = (spec.side === 'right' ? 1 : -1) * spec.angle;
  const bend = { radius: JOIN_RADIUS, turn };
  const joinAt = spec.length + pieceLength(bend);
  const back = poseOnPath({
    start: { x: join.x, z: join.z, angle: join.angle + Math.PI },
    pieces: [{ radius: JOIN_RADIUS, turn: -turn }, { length: spec.length }],
  }, joinAt);
  const rest = [{ length: mainParts[spec.part].to - joinS }, ...mainPath.pieces.slice(spec.part + 1)];
  return {
    path: { start: { x: back.x, z: back.z, angle: back.angle - Math.PI }, pieces: [{ length: spec.length }, bend, ...rest] },
    joinAt,
  };
}

// Where along a branch a point `across` metres beside its middle first comes within `near`
// metres of the middle of the line, and how far along the line that is (from the join).
function reaches(route, join, side, across, near) {
  const toward = side === 'right' ? 1 : -1;
  for (let s = 0; s <= route.joinAt + 1e-9; s += 0.01) {
    const pose = poseOnPath(route.path, s);
    const x = pose.x - Math.sin(pose.angle) * across - join.x;
    const z = pose.z + Math.cos(pose.angle) * across - join.z;
    if (toward * (z * Math.cos(join.angle) - x * Math.sin(join.angle)) <= near) {
      return { s, along: x * Math.cos(join.angle) + z * Math.sin(join.angle) };
    }
  }
  return { s: route.joinAt, along: 0 };
}

// ----- diverts: a belt that leaves the line at any angle -----

// a switch eye stands this far before the place where the ways part
export const SWITCH_EYE_BEFORE = 0.35;

// the first s metres of a way, as pieces
function firstPieces(pieces, s) {
  const out = [];
  let left = s;
  for (const piece of pieces) {
    const length = pieceLength(piece);
    if (left <= length + 1e-9) {
      out.push(piece.turn ? { radius: piece.radius, turn: (piece.turn * left) / length } : { length: left });
      return out;
    }
    out.push(piece);
    left -= length;
  }
  return out;
}

// The way of a box that turns off: its own way up to the parting place, the bend, then straight on.
// Up to the parting place it is exactly the old way, so a box can change over without a jump.
function turnOffWay(way, partAt, spec) {
  const bend = { radius: JOIN_RADIUS, turn: (spec.side === 'right' ? 1 : -1) * spec.angle };
  return { start: way.start, pieces: [...firstPieces(way.pieces, partAt), bend, { length: spec.length }] };
}

// Where after the parting place a point `across` metres beside the middle of the new belt first is
// `away` metres from the middle of the line, and how far along the line that is (from the parting).
function leaves(way, partAt, parting, side, across, away) {
  const toward = side === 'right' ? 1 : -1;
  const total = pathLength(way);
  for (let s = partAt; s <= total + 1e-9; s += 0.01) {
    const pose = poseOnPath(way, s);
    const x = pose.x - Math.sin(pose.angle) * across - parting.x;
    const z = pose.z + Math.cos(pose.angle) * across - parting.z;
    if (toward * (z * Math.cos(parting.angle) - x * Math.sin(parting.angle)) >= away) {
      return { s, along: x * Math.cos(parting.angle) + z * Math.sin(parting.angle) };
    }
  }
  return { s: total, along: 0 };
}

export function createWorld(layout = U_LINE) {
  // The path reads like driving directions: each piece goes on from where the one before ended.
  const pieces = layout.parts.map(pieceOf);
  const path = { start: layout.start ?? { x: 0, z: 0, angle: 0 }, pieces };

  let done = 0;
  const parts = pieces.map((piece, i) => {
    const from = done;
    done += pathLength({ pieces: [piece] });
    return { id: `M${i + 1}`, from, to: done };    // the stretch of the path this motor carries
  });
  const end = parts.at(-1).to;
  const conveyors = [...parts];

  // photo eyes on the line, numbered along it: B1, B2, ...
  // nc: a photo eye wired "normally closed": its signal is TRUE while nothing is in the beam
  const sensors = layout.eyes.map((eye) => ({ at: parts[eye.part].from + eye.at, nc: eye.nc === true }));
  const pickEye = layout.end === 'pick' ? { at: end - 0.05 } : null;
  if (pickEye) sensors.push(pickEye);
  sensors.sort((a, b) => a.at - b.at);

  // box readers on the line, numbered along it: Rd1, Rd2, ...
  const readers = (layout.readers ?? []).map((reader) => ({ at: parts[reader.part].from + reader.at })).sort((a, b) => a.at - b.at);

  // branches: their motors, eyes and readers get the numbers after those of the line
  const openings = [];
  const branches = (layout.branches ?? []).map((spec, k) => {
    const joinS = parts[spec.part].from + spec.at;
    const route = branchPath(path, parts, joinS, spec);
    const join = poseOnPath(path, joinS);
    const side = spec.side === 'right' ? 1 : -1;
    const id = `M${parts.length + k + 1}`;
    // the rail of the line is left open where the two edges of the branch belt cross it
    const edges = [-BELT_HALF, BELT_HALF].map((across) => reaches(route, join, spec.side, across, BELT_HALF + 0.03).along);
    openings.push({ side, from: joinS + Math.min(...edges) - 0.03, to: joinS + Math.max(...edges) + 0.03 });
    const drawTo = Math.max(...[-BELT_HALF, BELT_HALF].map((across) => reaches(route, join, spec.side, across, BELT_HALF).s));
    const railTo = Object.fromEntries([-1, 1].map((r) => [r, reaches(route, join, spec.side, r * (BELT_HALF + 0.03), BELT_HALF + 0.06).s]));
    conveyors.push({ id, path: route.path, from: 0, to: drawTo, plateAtStart: true, lower: 0.002, railTo, rail: railOf(spec, k) });
    const under = parts.find((part) => joinS <= part.to) ?? parts.at(-1);
    conveyors.push({ id: `${id}-bend`, motor: under.id, path: route.path, from: drawTo, to: route.joinAt, lineOnly: true });
    for (const eye of spec.eyes ?? []) sensors.push({ at: eye.at, path: route.path, branch: k, nc: eye.nc === true });
    for (const reader of spec.readers ?? []) readers.push({ at: reader.at, path: route.path, branch: k });
    return {
      id, path: route.path, joinAt: route.joinAt, joinS,
      offset: joinS - route.joinAt,    // place on its own way + offset = place on the line
      handOver: reaches(route, join, spec.side, 0, BELT_HALF).s,    // its middle is over the line belt from here
      feeder: { every: spec.every ?? 5, gap: spec.gap ?? 0, timeLeft: 0.7 * (k + 1), marking: marking(spec) },
    };
  });
  // diverts: their motors, eyes and readers get the numbers after those of the branches
  const diverts = (layout.diverts ?? []).map((spec, k) => {
    const leaveS = parts[spec.part].from + spec.at;
    const way = turnOffWay(path, leaveS, spec);
    const parting = poseOnPath(path, leaveS);
    const side = spec.side === 'right' ? 1 : -1;
    const id = `M${parts.length + branches.length + k + 1}`;
    const edges = [-BELT_HALF, BELT_HALF].map((across) => leaves(way, leaveS, parting, spec.side, across, BELT_HALF + 0.03).along);
    openings.push({ side, from: leaveS + Math.min(...edges) - 0.03, to: leaveS + Math.max(...edges) + 0.03 });
    const drawFrom = Math.min(...[-BELT_HALF, BELT_HALF].map((across) => leaves(way, leaveS, parting, spec.side, across, BELT_HALF).s));
    const railFrom = Object.fromEntries([-1, 1].map((r) => [r, leaves(way, leaveS, parting, spec.side, r * (BELT_HALF + 0.03), BELT_HALF + 0.06).s]));
    const total = pathLength(way);
    conveyors.push({ id, path: way, from: drawFrom, to: total, lower: 0.002, railFrom, plateAtEnd: true,
      rail: railOf({ rail: spec.rail }, (layout.branches?.length ?? 0) + k) });
    const under = parts.find((part) => leaveS <= part.to) ?? parts.at(-1);
    conveyors.push({ id: `${id}-bend`, motor: under.id, path: way, from: leaveS, to: drawFrom, lineOnly: true });
    // eyes and readers on a divert are placed by their distance from the parting place
    for (const eye of spec.eyes ?? []) sensors.push({ at: leaveS + eye.at, path: way, divert: k, nc: eye.nc === true });
    for (const reader of spec.readers ?? []) readers.push({ at: leaveS + reader.at, path: way, divert: k });
    return {
      id, name: `D${k + 1}`, leaveS, spec, way, side: spec.side,
      under: under.id,                                              // the line belt that carries a box into the turn
      length: total - leaveS,                                       // from the parting place to the end
      handOver: leaves(way, leaveS, parting, spec.side, 0, BELT_HALF).s - leaveS,    // then its own motor carries
      stopPlate: spec.end === 'stop',
      ways: new Map(),                                              // for boxes that came from a branch
    };
  });
  for (const part of parts) part.openings = openings;
  sensors.forEach((sensor, i) => { sensor.id = `B${i + 1}`; });
  readers.forEach((reader, i) => { reader.id = `Rd${i + 1}`; });

  const supply = layout.supply ?? { every: 3, perBatch: Infinity, pause: 0 };
  const motors = [...parts.map((part) => part.id), ...branches.map((branch) => branch.id), ...diverts.map((divert) => divert.id)];
  const inputs = { Start: false, Stop: false };
  for (const sensor of sensors) inputs[sensor.id] = sensor.nc === true;
  // each divert: a box at its switch, and how many boxes have passed the parting place
  for (const { name } of diverts) Object.assign(inputs, { [`${name}_At`]: false, [`${name}_Count`]: 0 });
  for (const { id } of readers) {
    Object.assign(inputs, { [id]: false, [`${id}_Color`]: 0, [`${id}_Id`]: 0, [`${id}_Dest`]: 0, [`${id}_Text`]: '' });
  }
  motors.forEach((_, i) => { inputs[`Enc${i + 1}`] = false; });
  const outputs = {};
  for (const id of motors) { outputs[`${id}_Run`] = false; outputs[`${id}_Speed`] = 0; }
  if (pickEye) outputs.Pick = false;
  for (const { name } of diverts) outputs[name] = false;    // TRUE: the next box at the parting place turns off
  outputs.Lamp_Run = false;

  return {
    path,
    parts,      // the stretches of the line itself
    end,
    motors,
    branches,
    diverts,
    conveyors,
    sensors,
    blocked: {},    // sensor name -> something is in its beam (the signal itself depends on the wiring)
    readers,
    collisions: 0,    // boxes that came together from different belts and cut into each other
    hitPairs: new Set(),
    switchFaults: 0,    // boxes a divert switch moved under
    switchWas: diverts.map(() => false),    // each switch as it stood in the scan before
    stopPlate: layout.end !== 'exit',
    // lifts the box off at the pick eye
    picker: { sensorId: pickEye?.id ?? null, gripTime: 0, done: false, taken: 0 },
    // supplies the line: a batch of boxes, then a rest
    // gap: free room a new box needs to the one ahead (0: it may be put down touching it)
    feeder: { every: supply.every, perBatch: supply.perBatch, pause: supply.pause, gap: supply.gap ?? 0, timeLeft: 0, inBatch: 0, marking: marking(supply) },
    random: randomNumbers(),    // for a random box colour; the same line gives the same boxes
    beltTravel: motors.map(() => 0),    // micrometres each belt has run, for the encoders (whole numbers: no drift)
    delivered: 0,    // boxes that left at an open end
    // the variable table: all the program may see and all it may command
    io: { inputs, outputs },
    boxes: [],    // s = how far the centre of the box has travelled along the line
    nextBoxId: 1,
  };
}

// ----- path -----

function pieceLength(piece) {
  return piece.turn ? piece.radius * Math.abs(piece.turn) * (Math.PI / 180) : piece.length;
}

export function pathLength(path) {
  return path.pieces.reduce((sum, piece) => sum + pieceLength(piece), 0);
}

function goStraight(from, distance) {
  return {
    x: from.x + Math.cos(from.angle) * distance,
    z: from.z + Math.sin(from.angle) * distance,
    angle: from.angle,
  };
}

function goAlong(piece, from, distance) {
  if (!piece.turn) return goStraight(from, distance);
  const side = Math.sign(piece.turn);
  const radius = piece.radius;
  // the centre of the circle lies square to the direction of travel
  const centreX = from.x - Math.sin(from.angle) * radius * side;
  const centreZ = from.z + Math.cos(from.angle) * radius * side;
  const angle = from.angle + (side * distance) / radius;
  return {
    x: centreX + Math.sin(angle) * radius * side,
    z: centreZ - Math.cos(angle) * radius * side,
    angle,
  };
}

// Place and direction s metres along the path. Before the start and past the end it goes on straight.
export function poseOnPath(path, s) {
  let pose = path.start;
  if (s < 0) return goStraight(pose, s);
  let left = s;
  for (const piece of path.pieces) {
    const length = pieceLength(piece);
    if (left <= length) return goAlong(piece, pose, left);
    pose = goAlong(piece, pose, length);
    left -= length;
  }
  return goStraight(pose, left);
}

// The centre of a box stays on the middle line of the belt. Its direction runs from the place of
// its rear to the place of its front, so it turns gently where a curve begins and ends.
export function boxPose(path, s, size) {
  const centre = poseOnPath(path, s);
  const rear = poseOnPath(path, s - size / 2);
  const front = poseOnPath(path, s + size / 2);
  return {
    x: centre.x,
    z: centre.z,
    angle: Math.atan2(front.z - rear.z, front.x - rear.x),
  };
}

// ----- contact between boxes -----

// Do two square box footprints cut into each other? Touching does not count.
export function footprintsOverlap(a, sizeA, b, sizeB) {
  for (const axis of [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2]) {
    const apart = Math.abs((b.x - a.x) * Math.cos(axis) + (b.z - a.z) * Math.sin(axis));
    const reach = (pose, size) =>
      (size / 2) * (Math.abs(Math.cos(axis - pose.angle)) + Math.abs(Math.sin(axis - pose.angle)));
    if (apart >= reach(a, sizeA) + reach(b, sizeB) - 1e-9) return false;    // free space on this axis
  }
  return true;
}

// The furthest place for a box behind another one: touching it, as real boxes do.
// aheadPath and aheadAt: for a box ahead that came another way, its own way, and where it is
// measured along the way of the box behind.
export function touchingPlace(path, box, ahead, aheadPath = path, aheadAt = ahead.s) {
  const aheadPose = boxPose(aheadPath, ahead.s, ahead.size);
  const cutsIn = (s) => footprintsOverlap(boxPose(path, s, box.size), box.size, aheadPose, ahead.size);

  const faceToFace = aheadAt - (ahead.size + box.size) / 2;    // exact on a straight belt
  if (!cutsIn(faceToFace)) return faceToFace;

  // in a curve the inner corners meet first: search back for the place where they just touch
  let free = faceToFace - box.size;
  let tooFar = faceToFace;
  for (let i = 0; i < 30; i++) {
    const middle = (free + tooFar) / 2;
    if (cutsIn(middle)) tooFar = middle;
    else free = middle;
  }
  return free;
}

// ----- one scan of time -----

// The conveyor under a place of the line.
export function conveyorAt(world, s) {
  return world.parts.find((part) => s < part.to) ?? world.parts.at(-1);
}

// A box from the line has no `branch`. A branch box keeps its own way all along, so it turns in
// smoothly; its place on the line is that plus the branch's offset.
const wayOf = (world, box) => box.path ?? world.path;
const offsetOf = (world, box) => (box.branch === undefined ? 0 : world.branches[box.branch].offset);
const lineS = (world, box) => box.s + offsetOf(world, box);
const onLine = (world, box) => box.divert === undefined
  && (box.branch === undefined || box.s >= world.branches[box.branch].joinAt);
// how far a box has got, to handle the front box first: on a divert, counted on from the parting
const progress = (world, box) => (box.divert === undefined ? lineS(world, box)
  : world.diverts[box.divert].leaveS + (box.s - box.leftAt));
// boxes of different belts do not keep clear by themselves
const manyBelts = (world) => world.branches.length > 0 || (world.diverts?.length ?? 0) > 0;

export function stepWorld(world, dt = SCAN) {
  for (const box of world.boxes) box.prevS = box.s;    // the picture glides from prevS to s
  checkSwitches(world);    // before the boxes move: the switches as the program has just set them
  moveBoxes(world, dt);
  if (manyBelts(world)) countHits(world);
  stepPicker(world, dt);
  stepFeeder(world, dt);
  for (const branch of world.branches) stepBranchFeeder(world, branch, dt);
  readSensors(world);
  readSwitches(world);
  readBoxes(world);
  stepEncoders(world, dt);
}

const randomNumbers = (seed = 7) => {
  let state = seed * 7907 + 13;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
};

// A box reader tells what is on the box in its beam, and keeps it until the next box comes (like a
// barcode reader). With two boxes in the beam it reads the one whose middle is nearer.
function readBoxes(world) {
  const { inputs } = world.io;
  for (const reader of world.readers) {
    const way = reader.path ?? world.path;
    const eye = poseOnPath(way, reader.at);
    let found = null;
    let nearest = Infinity;
    for (const box of world.boxes) {
      if (!boxCutsBeam(way, box, reader.at, wayOf(world, box))) continue;
      const pose = boxPose(wayOf(world, box), box.s, box.size);
      const away = Math.hypot(pose.x - eye.x, pose.z - eye.z);
      if (away < nearest) { found = box; nearest = away; }
    }
    inputs[reader.id] = found !== null;
    if (!found) continue;
    inputs[`${reader.id}_Color`] = found.colour ?? 0;
    inputs[`${reader.id}_Id`] = found.id;
    inputs[`${reader.id}_Dest`] = found.dest ?? 0;
    inputs[`${reader.id}_Text`] = found.text ?? '';
  }
}

// Boxes from different belts do not keep clear by themselves: judged from their real shapes.
function countHits(world) {
  const poses = world.boxes.map((box) => boxPose(wayOf(world, box), box.s, box.size));
  for (let i = 0; i < poses.length; i++) {
    for (let j = i + 1; j < poses.length; j++) {
      if (Math.hypot(poses[i].x - poses[j].x, poses[i].z - poses[j].z) > 1) continue;
      const a = world.boxes[i];
      const b = world.boxes[j];
      if (!footprintsOverlap(poses[i], a.size - 0.001, poses[j], b.size - 0.001)) continue;    // 1 mm is no hit
      const pair = `${a.id}-${b.id}`;
      if (!world.hitPairs.has(pair)) {
        world.hitPairs.add(pair);
        world.collisions++;
      }
      a.hit = true;    // the picture shows it in red
      b.hit = true;
    }
  }
}

// A real diverter that moves while a box lies on its parting place hits the box or pushes it the
// wrong way. Such a box is marked and counted. A box whose front has not got there yet is not on
// it: it is the one the new setting is for.
function checkSwitches(world) {
  world.diverts.forEach((divert, k) => {
    const on = Boolean(world.io.outputs[divert.name]);
    if (on === world.switchWas[k]) return;
    world.switchWas[k] = on;
    for (const box of world.boxes) {
      if (box.switched || !liesOnParting(world, box, k)) continue;
      box.switched = true;    // the picture marks it like a hit one
      world.switchFaults++;
    }
  });
}

// is the front of the box at or past parting place k, and its rear not past it yet?
function liesOnParting(world, box, k) {
  const divert = world.diverts[k];
  let front;    // metres the front is past the parting place
  if (box.divert === k) front = box.s - box.leftAt + box.size / 2;    // it turned off here
  else if (box.divert !== undefined) return false;
  else {
    // a box from a branch that joins behind the parting place never gets there
    if (box.branch !== undefined && world.branches[box.branch].joinS >= divert.leaveS) return false;
    front = lineS(world, box) + box.size / 2 - divert.leaveS;
  }
  return front >= 0 && front < box.size;
}

// each belt turns an encoder: the signal changes every half pulse of travel
function stepEncoders(world, dt) {
  const { inputs, outputs } = world.io;
  world.motors.forEach((id, i) => {
    if (outputs[`${id}_Run`]) world.beltTravel[i] += Math.max(0, Math.round(outputs[`${id}_Speed`] * dt * 1e6));
    inputs[`Enc${i + 1}`] = Math.floor(world.beltTravel[i] / (PULSE_LENGTH * 5e5)) % 2 === 1;
  });
}

function moveBoxes(world, dt) {
  const { outputs } = world.io;
  const { end } = world;    // a fixed stop plate closes the line here
  // front box first, so each box sees the new place of the one ahead
  const queue = [...world.boxes].sort((a, b) => progress(world, b) - progress(world, a));

  let aheadOnLine = null;          // the last box already handled that is on the line
  const aheadFrom = new Map();     // and for each branch, its own box ahead
  const aheadOff = new Map();      // and for each divert, the box ahead on it
  const handled = [];
  for (const box of queue) {
    const divert = box.divert === undefined ? null : world.diverts[box.divert];
    const branch = divert || box.branch === undefined ? null : world.branches[box.branch];
    const inLine = onLine(world, box);
    // the belt under the centre carries the box: a branch until the box is over the line belt, and
    // the line belt until a box that turns off is over its divert belt
    const motor = divert ? (box.s - box.leftAt < divert.handOver ? divert.under : divert.id)
      : branch && box.s < branch.handOver ? branch.id : conveyorAt(world, lineS(world, box)).id;
    let furthest = box.s + (outputs[`${motor}_Run`] ? outputs[`${motor}_Speed`] * dt : 0);
    // the belt slips under a box at a stop plate
    if (world.stopPlate && inLine) furthest = Math.min(furthest, end - box.size / 2 - offsetOf(world, box));
    if (divert?.stopPlate) furthest = Math.min(furthest, box.leftAt + divert.length - box.size / 2);

    // no further than touching the box ahead (worked out only when they are close)
    const ahead = divert ? aheadOff.get(box.divert) : inLine ? aheadOnLine : aheadFrom.get(box.branch);
    if (ahead && furthest > box.s) {
      const aheadAt = divert ? box.leftAt + (ahead.s - ahead.leftAt) : lineS(world, ahead) - offsetOf(world, box);
      // (in a tight bend the inner corners meet while the middles are still well apart along the way)
      if (furthest > aheadAt - (ahead.size + box.size) / 2 - box.size) {
        furthest = Math.min(furthest, touchingPlace(wayOf(world, box), box, ahead, wayOf(world, ahead), aheadAt));
      }
    }
    if (world.diverts?.length && furthest > box.s) furthest = stopAtTurning(world, box, furthest, handled);

    const before = box.s;
    box.s = Math.max(box.s, furthest);    // never backwards
    if (world.diverts?.length && !divert) partWays(world, box, before);
    handled.push(box);
    if (box.divert !== undefined) aheadOff.set(box.divert, box);
    else {
      if (inLine) aheadOnLine = box;
      if (branch) aheadFrom.set(box.branch, box);
    }
  }
  // an open end: a box leaves when its middle passes the end
  const before = world.boxes.length;
  world.boxes = world.boxes.filter((box) => {
    if (box.divert === undefined) return world.stopPlate || lineS(world, box) < end;
    const divert = world.diverts[box.divert];
    return divert.stopPlate || box.s - box.leftAt < divert.length;
  });
  world.delivered += before - world.boxes.length;
}

// Where ways part, a box that turns off and a box that goes straight on can be in each other's way
// for a while: the one behind stops where they would touch, judged from their real shapes.
function stopAtTurning(world, box, furthest, handled) {
  let allowed = furthest;
  let here = null;
  for (const other of handled) {
    // only a box that turned off and one that did not, or two of different diverts; the one going
    // straight must be on the line (a box still on a branch is on another belt: they can hit)
    if (box.divert === other.divert) continue;
    if ((box.divert === undefined && !onLine(world, box)) || (other.divert === undefined && !onLine(world, other))) continue;
    here ??= boxPose(wayOf(world, box), box.s, box.size);
    const them = boxPose(wayOf(world, other), other.s, other.size);
    if (Math.hypot(them.x - here.x, them.z - here.z) > box.size + other.size + 0.2) continue;
    const cuts = (s) => footprintsOverlap(boxPose(wayOf(world, box), s, box.size), box.size, them, other.size);
    if (!cuts(allowed) || cuts(box.s)) continue;
    let free = box.s;
    let tooFar = allowed;
    for (let i = 0; i < 20; i++) {
      const middle = (free + tooFar) / 2;
      if (cuts(middle)) tooFar = middle;
      else free = middle;
    }
    allowed = free;
  }
  return allowed;
}

// When the front of a box reaches a parting place, the switch decides: with its output on, the box
// takes the way of the divert. Either way the box is counted.
function partWays(world, box, before) {
  for (let k = 0; k < world.diverts.length; k++) {
    const divert = world.diverts[k];
    // a box from a branch that joins behind the parting place never gets there
    if (box.branch !== undefined && world.branches[box.branch].joinS >= divert.leaveS) continue;
    const at = divert.leaveS - offsetOf(world, box);
    if (!(before + box.size / 2 < at && box.s + box.size / 2 >= at)) continue;
    world.io.inputs[`${divert.name}_Count`]++;
    if (!world.io.outputs[divert.name]) continue;
    const from = box.branch ?? 'line';
    if (from !== 'line' && !divert.ways.has(from)) divert.ways.set(from, turnOffWay(world.branches[from].path, at, divert.spec));
    box.path = from === 'line' ? divert.way : divert.ways.get(from);
    box.divert = k;
    box.leftAt = at;
    return;
  }
}

// a box in the beam of the eye just before a parting place
function readSwitches(world) {
  for (const divert of world.diverts ?? []) {
    world.io.inputs[`${divert.name}_At`] = world.boxes.some((box) =>
      boxCutsBeam(world.path, box, divert.leaveS - SWITCH_EYE_BEFORE, wayOf(world, box)));
  }
}

// Does the box cut the light beam of a photo eye? Worked out from the real shapes, also in a curve.
// boxPath: the way the box is on, if the eye stands on another one.
export function boxCutsBeam(path, box, at, boxPath = path) {
  if (boxPath === path && Math.abs(box.s - at) > box.size) return false;    // far away
  const pose = boxPose(boxPath, box.s, box.size);
  const eye = poseOnPath(path, at);
  if (boxPath !== path && Math.hypot(pose.x - eye.x, pose.z - eye.z) > BEAM_REACH + box.size) return false;

  // one end of the beam, seen from the box: [along the box, across the box]
  const seenFromBox = (side) => {
    const x = eye.x - Math.sin(eye.angle) * side - pose.x;
    const z = eye.z + Math.cos(eye.angle) * side - pose.z;
    return [x * Math.cos(pose.angle) + z * Math.sin(pose.angle), z * Math.cos(pose.angle) - x * Math.sin(pose.angle)];
  };
  const one = seenFromBox(-BEAM_REACH);
  const other = seenFromBox(BEAM_REACH);

  // cut the beam down to the part inside the square of the box; is anything left?
  let first = 0;
  let last = 1;
  for (const i of [0, 1]) {
    const step = other[i] - one[i];
    if (Math.abs(step) < 1e-12) {
      if (Math.abs(one[i]) > box.size / 2) return false;
      continue;
    }
    const a = (-box.size / 2 - one[i]) / step;
    const b = (box.size / 2 - one[i]) / step;
    first = Math.max(first, Math.min(a, b));
    last = Math.min(last, Math.max(a, b));
  }
  return first <= last;
}

// Gripping takes a moment. One box per command: the command must go off before the next one.
function stepPicker(world, dt) {
  const { picker } = world;
  if (!picker.sensorId) return;    // this line has no pick station
  const command = world.io.outputs.Pick;
  picker.gripTime = command ? picker.gripTime + dt : 0;
  if (!command) picker.done = false;
  if (picker.done || picker.gripTime < PICK_TIME) return;

  const sensor = world.sensors.find((one) => one.id === picker.sensorId);
  const index = world.boxes.findIndex((box) => boxCutsBeam(world.path, box, sensor.at, wayOf(world, box)));
  if (index < 0) return;
  world.boxes.splice(index, 1);
  picker.taken++;
  picker.done = true;
}

// With branches, a box of another belt can be where a new box would appear, so the supply waits
// for it too: judged from the real shapes.
function spaceTaken(world, way, box) {
  if (!manyBelts(world)) return false;
  const pose = boxPose(way, box.s, box.size);
  return world.boxes.some((other) => footprintsOverlap(pose, box.size,
    boxPose(wayOf(world, other), other.s, other.size), other.size));
}

function stepFeeder(world, dt) {
  const { feeder } = world;
  feeder.timeLeft = Math.max(0, feeder.timeLeft - dt);
  // (supplyOff: a device of the operator panel holds the supply)
  if (feeder.timeLeft > 0 || world.supplyOff || !world.io.outputs[`${world.parts[0].id}_Run`]) return;
  if (world.end < BOX_SIZE) return;    // a line shorter than a box takes none

  const s = BOX_SIZE / 2;
  const box = { id: world.nextBoxId, s, prevS: s, size: BOX_SIZE };
  const noRoom = world.boxes.some((other) => onLine(world, other) && lineS(world, other) < 2
    && touchingPlace(world.path, box, other, wayOf(world, other), lineS(world, other)) < s + feeder.gap - 1e-9);
  if (noRoom || spaceTaken(world, world.path, box)) return;    // wait until the last box has moved on

  mark(world, box, feeder.marking);
  world.boxes.push(box);
  world.nextBoxId++;
  feeder.inBatch++;
  if (feeder.inBatch < feeder.perBatch) {
    feeder.timeLeft = feeder.every;
  } else {
    feeder.inBatch = 0;
    feeder.timeLeft = feeder.pause;
  }
}

// the supply of one branch: a box at its start when its belt runs and there is room
function stepBranchFeeder(world, branch, dt) {
  const { feeder } = branch;
  feeder.timeLeft = Math.max(0, feeder.timeLeft - dt);
  if (feeder.timeLeft > 0 || world.supplyOff || !world.io.outputs[`${branch.id}_Run`]) return;
  const index = world.branches.indexOf(branch);
  const s = BOX_SIZE / 2;
  const box = { id: world.nextBoxId, s, prevS: s, size: BOX_SIZE, path: branch.path, branch: index };
  if (world.boxes.some((other) => other.branch === index && other.s < 2 + feeder.gap && touchingPlace(branch.path, box, other) < s + feeder.gap - 1e-9)) return;
  if (spaceTaken(world, branch.path, box)) return;
  mark(world, box, feeder.marking);
  world.boxes.push(box);
  world.nextBoxId++;
  feeder.timeLeft = feeder.every;
}

function readSensors(world) {
  for (const sensor of world.sensors) {
    const eyeWay = sensor.path ?? world.path;
    const blocked = world.boxes.some((box) => boxCutsBeam(eyeWay, box, sensor.at, wayOf(world, box)));
    world.blocked[sensor.id] = blocked;
    world.io.inputs[sensor.id] = sensor.nc ? !blocked : blocked;
  }
}
