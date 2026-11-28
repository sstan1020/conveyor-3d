// Simulation only: no Three.js and no screen code in this file.
// Units: metres and seconds. x and z are the two directions on the floor.
// The conveyors obey ONLY the outputs in the variable table. The sensors write the inputs.

export const SCAN = 0.01;    // one step of time, like a PLC scan cycle
const BOX_SIZE = 0.6;
const PICK_TIME = 0.6;             // seconds the pick command must stay on until the box is lifted
export const BEAM_REACH = 0.62;    // the light beam of a photo eye goes this far to each side
export const PULSE_LENGTH = 0.05;  // one encoder pulse for every 5 cm the belt travels

export function createWorld() {
  // The path reads like driving directions: each piece goes on from where the one before ended.
  const parts = [
    { id: 'M1', pieces: [{ length: 5 }] },                 // infeed, straight
    { id: 'M2', pieces: [{ radius: 1.6, turn: 180 }] },    // curve, in degrees
    { id: 'M3', pieces: [{ length: 5 }] },                 // outfeed, straight back
  ];
  const path = { start: { x: -3.3, z: -1.6, angle: 0 }, pieces: parts.flatMap((part) => part.pieces) };

  let done = 0;
  const conveyors = parts.map((part) => {
    const from = done;
    done += pathLength(part);
    return { id: part.id, from, to: done };    // the stretch of the path this motor carries
  });

  return {
    path,
    conveyors,
    // Photo eyes. B2 sits far enough inside M3 that a box in its beam is always carried by M3,
    // so stopping M2 cannot leave a box stuck in the beam.
    sensors: [
      { id: 'B1', at: conveyors[0].to - 0.05 },      // exit of M1
      { id: 'B2', at: conveyors[2].from + 0.35 },    // entrance of M3
      { id: 'B3', at: conveyors[2].to - 0.05 },      // pick station at the end stop
    ],
    picker: { sensorId: 'B3', gripTime: 0, done: false, taken: 0 },    // lifts the box off at B3
    // supplies the line: a batch of boxes, then a rest
    feeder: { every: 2.4, perBatch: 8, pause: 20, timeLeft: 0, inBatch: 0 },
    beltTravel: [0, 0, 0],    // micrometres each belt has run, for the encoders (whole numbers: no drift)
    // the variable table: all the program may see and all it may command
    io: {
      inputs: { Start: false, Stop: false, B1: false, B2: false, B3: false, Enc1: false, Enc2: false, Enc3: false },
      outputs: {
        M1_Run: false, M1_Speed: 0,
        M2_Run: false, M2_Speed: 0,
        M3_Run: false, M3_Speed: 0,
        Pick: false, Lamp_Run: false,
      },
    },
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
export function touchingPlace(path, box, ahead) {
  const aheadPose = boxPose(path, ahead.s, ahead.size);
  const cutsIn = (s) => footprintsOverlap(boxPose(path, s, box.size), box.size, aheadPose, ahead.size);

  const faceToFace = ahead.s - (ahead.size + box.size) / 2;    // exact on a straight belt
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
  return world.conveyors.find((conveyor) => s < conveyor.to) ?? world.conveyors.at(-1);
}

export function stepWorld(world, dt = SCAN) {
  for (const box of world.boxes) box.prevS = box.s;    // the picture glides from prevS to s
  moveBoxes(world, dt);
  stepPicker(world, dt);
  stepFeeder(world, dt);
  readSensors(world);
  stepEncoders(world, dt);
}

// each belt turns an encoder: the signal changes every half pulse of travel
function stepEncoders(world, dt) {
  const { inputs, outputs } = world.io;
  world.conveyors.forEach(({ id }, i) => {
    if (outputs[`${id}_Run`]) world.beltTravel[i] += Math.max(0, Math.round(outputs[`${id}_Speed`] * dt * 1e6));
    inputs[`Enc${i + 1}`] = Math.floor(world.beltTravel[i] / (PULSE_LENGTH * 5e5)) % 2 === 1;
  });
}

function moveBoxes(world, dt) {
  const { outputs } = world.io;
  const end = world.conveyors.at(-1).to;    // a fixed stop plate closes the line here
  // front box first, so each box sees the new place of the one ahead
  const queue = [...world.boxes].sort((a, b) => b.s - a.s);

  let ahead = null;
  for (const box of queue) {
    // the conveyor under the centre carries the box; past its end the next one takes over
    const motor = conveyorAt(world, box.s).id;
    let furthest = box.s + (outputs[`${motor}_Run`] ? outputs[`${motor}_Speed`] * dt : 0);
    furthest = Math.min(furthest, end - box.size / 2);    // the stop plate (the belt slips under the box)

    // no further than touching the box ahead (worked out only when they are close)
    if (ahead && furthest > box.s && furthest > ahead.s - (ahead.size + box.size) / 2 - 0.3) {
      furthest = Math.min(furthest, touchingPlace(world.path, box, ahead));
    }

    box.s = Math.max(box.s, furthest);    // never backwards
    ahead = box;
  }
}

// Does the box cut the light beam of a photo eye? Worked out from the real shapes, also in a curve.
export function boxCutsBeam(path, box, at) {
  if (Math.abs(box.s - at) > box.size) return false;    // far away
  const pose = boxPose(path, box.s, box.size);
  const eye = poseOnPath(path, at);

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
  const command = world.io.outputs.Pick;
  picker.gripTime = command ? picker.gripTime + dt : 0;
  if (!command) picker.done = false;
  if (picker.done || picker.gripTime < PICK_TIME) return;

  const sensor = world.sensors.find((one) => one.id === picker.sensorId);
  const index = world.boxes.findIndex((box) => boxCutsBeam(world.path, box, sensor.at));
  if (index < 0) return;
  world.boxes.splice(index, 1);
  picker.taken++;
  picker.done = true;
}

function stepFeeder(world, dt) {
  const { feeder } = world;
  feeder.timeLeft = Math.max(0, feeder.timeLeft - dt);
  if (feeder.timeLeft > 0 || !world.io.outputs.M1_Run) return;

  const s = BOX_SIZE / 2;
  const box = { id: world.nextBoxId, s, prevS: s, size: BOX_SIZE };
  const noRoom = world.boxes.some((other) => other.s < 2 && touchingPlace(world.path, box, other) < s - 1e-9);
  if (noRoom) return;    // wait until the last box has moved on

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

function readSensors(world) {
  for (const sensor of world.sensors) {
    world.io.inputs[sensor.id] = world.boxes.some((box) => boxCutsBeam(world.path, box, sensor.at));
  }
}
