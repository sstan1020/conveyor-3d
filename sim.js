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
export const BOX_COLOURS = { plain: 0, red: 1, blue: 2, green: 3, yellow: 4 };

// What one supply puts on its boxes. colour: one of BOX_COLOURS, 'cycle' (red, blue, green,
// yellow in turn) or 'random'. dest and text: lists used in turn.
const marking = (spec) => ({ colour: spec?.colour ?? 'plain', dest: spec?.dest ?? [], text: spec?.text ?? [], made: 0 });

function mark(world, box, supply) {
  const turn = supply.made++;
  const colour = supply.colour === 'cycle' ? (turn % 4) + 1
    : supply.colour === 'random' ? 1 + Math.floor(world.random() * 4) : BOX_COLOURS[supply.colour] ?? 0;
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
  const sensors = layout.eyes.map((eye) => ({ at: parts[eye.part].from + eye.at }));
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
    conveyors.push({ id, path: route.path, from: 0, to: drawTo, plateAtStart: true, lower: 0.002, railTo });
    const under = parts.find((part) => joinS <= part.to) ?? parts.at(-1);
    conveyors.push({ id: `${id}-bend`, motor: under.id, path: route.path, from: drawTo, to: route.joinAt, lineOnly: true });
    for (const eye of spec.eyes ?? []) sensors.push({ at: eye.at, path: route.path, branch: k });
    for (const reader of spec.readers ?? []) readers.push({ at: reader.at, path: route.path, branch: k });
    return {
      id, path: route.path, joinAt: route.joinAt, joinS,
      offset: joinS - route.joinAt,    // place on its own way + offset = place on the line
      handOver: reaches(route, join, spec.side, 0, BELT_HALF).s,    // its middle is over the line belt from here
      feeder: { every: spec.every ?? 5, timeLeft: 0.7 * (k + 1), marking: marking(spec) },
    };
  });
  for (const part of parts) part.openings = openings;
  sensors.forEach((sensor, i) => { sensor.id = `B${i + 1}`; });
  readers.forEach((reader, i) => { reader.id = `Rd${i + 1}`; });

  const supply = layout.supply ?? { every: 3, perBatch: Infinity, pause: 0 };
  const motors = [...parts.map((part) => part.id), ...branches.map((branch) => branch.id)];
  const inputs = { Start: false, Stop: false };
  for (const sensor of sensors) inputs[sensor.id] = false;
  for (const { id } of readers) {
    Object.assign(inputs, { [id]: false, [`${id}_Color`]: 0, [`${id}_Id`]: 0, [`${id}_Dest`]: 0, [`${id}_Text`]: '' });
  }
  motors.forEach((_, i) => { inputs[`Enc${i + 1}`] = false; });
  const outputs = {};
  for (const id of motors) { outputs[`${id}_Run`] = false; outputs[`${id}_Speed`] = 0; }
  if (pickEye) outputs.Pick = false;
  outputs.Lamp_Run = false;

  return {
    path,
    parts,      // the stretches of the line itself
    end,
    motors,
    branches,
    conveyors,
    sensors,
    readers,
    collisions: 0,    // boxes that came together from different belts and cut into each other
    hitPairs: new Set(),
    stopPlate: layout.end !== 'exit',
    // lifts the box off at the pick eye
    picker: { sensorId: pickEye?.id ?? null, gripTime: 0, done: false, taken: 0 },
    // supplies the line: a batch of boxes, then a rest
    feeder: { every: supply.every, perBatch: supply.perBatch, pause: supply.pause, timeLeft: 0, inBatch: 0, marking: marking(supply) },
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
const onLine = (world, box) => box.branch === undefined || box.s >= world.branches[box.branch].joinAt;

export function stepWorld(world, dt = SCAN) {
  for (const box of world.boxes) box.prevS = box.s;    // the picture glides from prevS to s
  moveBoxes(world, dt);
  if (world.branches.length) countHits(world);
  stepPicker(world, dt);
  stepFeeder(world, dt);
  for (const branch of world.branches) stepBranchFeeder(world, branch, dt);
  readSensors(world);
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
  const queue = [...world.boxes].sort((a, b) => lineS(world, b) - lineS(world, a));

  let aheadOnLine = null;          // the last box already handled that is on the line
  const aheadFrom = new Map();     // and for each branch, its own box ahead
  for (const box of queue) {
    const branch = box.branch === undefined ? null : world.branches[box.branch];
    const inLine = onLine(world, box);
    // the belt under the centre carries the box: its branch until it is over the line belt
    const motor = branch && box.s < branch.handOver ? branch.id : conveyorAt(world, lineS(world, box)).id;
    let furthest = box.s + (outputs[`${motor}_Run`] ? outputs[`${motor}_Speed`] * dt : 0);
    if (world.stopPlate && inLine) furthest = Math.min(furthest, end - box.size / 2 - offsetOf(world, box));    // the belt slips under the box

    // no further than touching the box ahead (worked out only when they are close)
    const ahead = inLine ? aheadOnLine : aheadFrom.get(box.branch);
    if (ahead && furthest > box.s) {
      const aheadAt = lineS(world, ahead) - offsetOf(world, box);
      // (in a tight bend the inner corners meet while the middles are still well apart along the way)
      if (furthest > aheadAt - (ahead.size + box.size) / 2 - box.size) {
        furthest = Math.min(furthest, touchingPlace(wayOf(world, box), box, ahead, wayOf(world, ahead), aheadAt));
      }
    }

    box.s = Math.max(box.s, furthest);    // never backwards
    if (inLine) aheadOnLine = box;
    if (branch) aheadFrom.set(box.branch, box);
  }
  if (!world.stopPlate) {    // an open end: a box leaves when its middle passes the end
    const before = world.boxes.length;
    world.boxes = world.boxes.filter((box) => lineS(world, box) < end);
    world.delivered += before - world.boxes.length;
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
  if (!world.branches.length) return false;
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
    && touchingPlace(world.path, box, other, wayOf(world, other), lineS(world, other)) < s - 1e-9);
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
  if (world.boxes.some((other) => other.branch === index && other.s < 2 && touchingPlace(branch.path, box, other) < s - 1e-9)) return;
  if (spaceTaken(world, branch.path, box)) return;
  mark(world, box, feeder.marking);
  world.boxes.push(box);
  world.nextBoxId++;
  feeder.timeLeft = feeder.every;
}

function readSensors(world) {
  for (const sensor of world.sensors) {
    const eyeWay = sensor.path ?? world.path;
    world.io.inputs[sensor.id] = world.boxes.some((box) => boxCutsBeam(eyeWay, box, sensor.at, wayOf(world, box)));
  }
}
