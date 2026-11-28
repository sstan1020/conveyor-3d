// Simulation only: no Three.js and no screen code in this file.
// Units: metres and seconds. x and z are the two directions on the floor.

export function createWorld() {
  return {
    conveyors: [
      {
        id: 'C1', speed: 0.5, running: true,
        // The path reads like driving directions: each piece goes on from where the one before ended.
        path: {
          start: { x: -3.3, z: -1.6, angle: 0 },
          pieces: [
            { length: 5 },                 // straight on
            { radius: 1.6, turn: 180 },    // curve, in degrees
            { length: 5 },                 // straight back
          ],
        },
        // Timed stop bar at the end, a stand-in until the variable table drives it.
        // openTime 5.25 s: the bar does not rise at the very moment a box reaches it.
        stopper: { closed: true, timeLeft: 48, closedTime: 12, openTime: 5.25 },
      },
    ],
    feeders: [
      // puts a new box on the start of a conveyor
      { conveyorId: 'C1', every: 2.4, timeLeft: 0, size: 0.6 },
    ],
    boxes: [],    // s = how far the centre of the box has travelled along its conveyor
    nextBoxId: 1,
  };
}

export function findConveyor(world, id) {
  return world.conveyors.find((conveyor) => conveyor.id === id);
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

// A box rests on its front and its rear, like a car on two axles, so it turns gently into a curve.
export function boxPose(conveyor, s, size) {
  const rear = poseOnPath(conveyor.path, s - size / 2);
  const front = poseOnPath(conveyor.path, s + size / 2);
  return {
    x: (rear.x + front.x) / 2,
    z: (rear.z + front.z) / 2,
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
export function touchingPlace(conveyor, box, ahead) {
  const aheadPose = boxPose(conveyor, ahead.s, ahead.size);
  const cutsIn = (s) => footprintsOverlap(boxPose(conveyor, s, box.size), box.size, aheadPose, ahead.size);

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

// ----- one step of time -----

export function stepWorld(world, dt) {
  for (const conveyor of world.conveyors) {
    stepStopper(conveyor.stopper, dt);
    if (conveyor.running) moveBoxes(world, conveyor, dt);
  }
  for (const feeder of world.feeders) stepFeeder(world, feeder, dt);
}

function stepStopper(stopper, dt) {
  stopper.timeLeft -= dt;
  if (stopper.timeLeft > 0) return;
  stopper.closed = !stopper.closed;
  stopper.timeLeft += stopper.closed ? stopper.closedTime : stopper.openTime;
}

function moveBoxes(world, conveyor, dt) {
  const length = pathLength(conveyor.path);
  // front box first, so each box sees the new place of the one ahead
  const queue = world.boxes
    .filter((box) => box.conveyorId === conveyor.id)
    .sort((a, b) => b.s - a.s);

  let ahead = null;
  for (const box of queue) {
    let furthest = box.s + conveyor.speed * dt;

    // rule 1: no further than touching the box ahead
    if (ahead) furthest = Math.min(furthest, touchingPlace(conveyor, box, ahead));

    // rule 2: a closed stop bar holds a box that has not passed it yet
    const stopAt = length - box.size / 2;
    if (conveyor.stopper.closed && box.s <= stopAt) furthest = Math.min(furthest, stopAt);

    box.s = Math.max(box.s, furthest);    // never backwards
    ahead = box;
  }

  // For now a box leaves when its centre reaches the end. Later it is handed to the next conveyor.
  world.boxes = world.boxes.filter((box) => box.conveyorId !== conveyor.id || box.s < length);
}

function stepFeeder(world, feeder, dt) {
  feeder.timeLeft = Math.max(0, feeder.timeLeft - dt);
  const conveyor = findConveyor(world, feeder.conveyorId);
  if (feeder.timeLeft > 0 || !conveyor.running) return;

  const box = { id: world.nextBoxId, conveyorId: conveyor.id, s: feeder.size / 2, size: feeder.size };
  const noRoom = world.boxes.some((other) =>
    other.conveyorId === conveyor.id && touchingPlace(conveyor, box, other) < box.s - 1e-9);
  if (noRoom) return;    // wait until the last box has moved on

  world.boxes.push(box);
  world.nextBoxId++;
  feeder.timeLeft = feeder.every;
}
