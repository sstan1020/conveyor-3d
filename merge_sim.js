// Second sample machine: a main line infeed, and two branches that join the line from the side.
// Behind the infeed the joined line has its own motor.
// Machine only: no screen code and no control rules. The conveyors obey ONLY the variable table.
// Boxes that come together from different belts do not keep clear by themselves:
// if the control is wrong they hit, and the machine counts that from their real shapes.
import { PULSE_LENGTH, boxPose, boxCutsBeam, touchingPlace } from 'app/sim';

export const BOX = 0.6;           // box length along its travel
export const BOX_WIDTH = 0.4;
const BEND = 0.2;                 // radius of the join: small = close to a push from 90 degrees
const MAIN_HALF = 0.5;            // half the main belt width
const STRAIGHT = 3.0;             // straight part of a branch
const MAIN = { from: -5, to: 4.5 };    // x of the main line
const INFEED_END = -2.0;          // x where the main line infeed hands over to the joined line
const MAIN_EYE_X = -2.2;          // photo eye where a main line box waits, like the branch eyes
const JOINED = 'M3';              // motor of the joined line
const POINT_X = 2.6;              // the point behind both joins that the distances are measured to
const OUT_EYE = 'B3';             // photo eye at that point: with it the control can measure the distances
const JOINS = [
  { id: 'M1', eye: 'B1', joinX: -0.8, eyeToJoin: 1.0 },    // metres from the branch eye to the join
  { id: 'M2', eye: 'B2', joinX: 1.4, eyeToJoin: 1.0 },
];
const FEED_CLEAR = 0.35;          // free space the supply leaves between two boxes on one belt
const GRAZE = 0.001;              // cutting in by less than 1 mm is not a hit
// frames: the places booked by the main line, one colour for each branch (as many branches as
// there are; the colours start again after the last one), and the filter. Blue is only the filter.
// Each infeed has one colour: its rails, its boxes and the places they book.
export const MAIN_COLOUR = 0xffa31a;    // cardboard orange
export const BRANCH_COLOURS = [0xff3b30, 0xc060ff, 0x2ee6a8, 0xff77c8, 0xffd21f];
export const FILTER_COLOUR = 0x1e9bff;
export const branchColour = (index) => BRANCH_COLOURS[index % BRANCH_COLOURS.length];    // index 0 = first branch
export const routeColour = (route) => (route === 0 ? MAIN_COLOUR : branchColour(route - 1));    // route 0 = main line

const joinPlace = STRAIGHT + (BEND * Math.PI) / 2;    // metres along a branch to the middle of the main line
const pulses = (metres) => Math.round(metres / PULSE_LENGTH);

// Encoder pulses from each photo eye to the point, worked out from the drawing of the machine.
// The control starts with these and can measure them again with the eye at the point (calibration).
export const DISTANCES = {
  B0: pulses(POINT_X - MAIN_EYE_X),
  ...Object.fromEntries(JOINS.map((join) => [join.eye, pulses(join.eyeToJoin + POINT_X - join.joinX)])),
};

export function createMergeWorld(seed = 1) {
  const mainPath = { start: { x: MAIN.from, z: 0, angle: 0 }, pieces: [{ length: MAIN.to - MAIN.from }] };
  // the main line rail is open on the branch side, as wide as each branch belt
  const openings = JOINS.map((join) => ({
    side: -1, from: join.joinX - BEND - MAIN_HALF - MAIN.from, to: join.joinX - BEND + MAIN_HALF - MAIN.from,
  }));
  const infeedEnd = INFEED_END - MAIN.from;
  const conveyors = [
    { id: 'M0', path: mainPath, from: 0, to: infeedEnd, plateSide: -1, rail: routeColour(0) },
    { id: JOINED, path: mainPath, from: infeedEnd, to: MAIN.to - MAIN.from, plateSide: -1, openings },
  ];
  const sensors = [{ id: 'B0', path: mainPath, at: MAIN_EYE_X - MAIN.from }];

  // a route is the way one kind of box goes: its infeed (main line or branch), then the joined line
  const routes = [{ motor: 'M0', path: mainPath, end: MAIN.to - MAIN.from, handOver: infeedEnd }];
  JOINS.forEach((join, k) => {
    // down the branch, round the bend, then along the main line to its end
    const path = {
      start: { x: join.joinX - BEND, z: -BEND - STRAIGHT, angle: Math.PI / 2 },
      pieces: [{ length: STRAIGHT }, { radius: BEND, turn: -90 }, { length: MAIN.to - join.joinX }],
    };
    const eyeAt = joinPlace - join.eyeToJoin;
    const beltEnd = STRAIGHT - (MAIN_HALF - BEND);    // where the branch belt meets the side of the main belt
    conveyors.push({ id: join.id, path, from: 0, to: beltEnd, plateAtStart: true, rail: routeColour(k + 1) });
    conveyors.push({ id: `${join.id}-bend`, motor: JOINED, path, from: beltEnd, to: joinPlace, lineOnly: true });
    sensors.push({ id: join.eye, path, at: eyeAt });
    routes.push({ motor: join.id, path, end: joinPlace + MAIN.to - join.joinX, handOver: beltEnd });
  });
  // the eye behind both joins sees the boxes of every route
  sensors.push({ id: OUT_EYE, path: mainPath, at: POINT_X - MAIN.from, common: true });

  let state = seed * 7907 + 13;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;

  return {
    path: mainPath,
    conveyors,
    sensors,
    routes,
    stopPlate: false,
    // the start view the user chose from the angles shown on screen (X = -lift, Y = turn):
    // wide screens -46 / 55, a phone held upright -33 / 50 at 160 %
    wideTurn: 55,
    wideLift: 46,
    tallTurn: 50,
    tallLift: 33,
    tallZoom: 1.6,
    boxWidth: BOX_WIDTH,
    random,
    // supply of each route: seconds to the next box, then the shortest and the extra random pause.
    // All three together stay under what the joined line can carry, so no infeed queues for long.
    feeders: [
      { timeLeft: 0.5, least: 6, extra: 7 },
      { timeLeft: 1.5, least: 6, extra: 7 },
      { timeLeft: 3.0, least: 6, extra: 7 },
    ],
    beltTravel: 0,    // micrometres of the joined line, for the encoder
    prevBeltTravel: 0,
    io: {
      inputs: { Start: false, Stop: false, Calib: false, B0: false, B1: false, B2: false, B3: false, Enc: false },
      outputs: {
        M0_Run: false, M0_Speed: 0,
        M1_Run: false, M1_Speed: 0,
        M2_Run: false, M2_Speed: 0,
        M3_Run: false, M3_Speed: 0,
        Lamp_Run: false,
      },
    },
    boxes: [],    // s = how far the centre of the box has travelled along its route
    nextBoxId: 1,
    delivered: 0,
    collisions: 0,
    hitPairs: new Set(),
  };
}

// The booked places as flat frames on the main line. A place is the encoder count at which the
// front of its box reaches the point; the frame starts there and reaches back its length.
// The frames show what the control believes: if they do not sit on the boxes, the control is wrong.
export function bookedFrames(world, booked, between = 1) {
  // pulses counted so far, with the part of a pulse in between, so the frames glide like the belt
  const travel = world.prevBeltTravel + (world.beltTravel - world.prevBeltTravel) * between;
  const count = travel / (PULSE_LENGTH * 1e6);
  return booked.places.map((place) => {
    const front = POINT_X - (place.front - count) * PULSE_LENGTH - MAIN.from;
    return {
      kind: 'booked',
      id: place.front,
      belt: place.belt,
      path: world.path,
      front,
      from: Math.max(0, front - booked.length * PULSE_LENGTH),
      to: Math.min(MAIN.to - MAIN.from, front),
      width: BOX_WIDTH + 0.18,
      colour: routeColour(place.belt),
    };
  }).filter((frame) => frame.to > frame.from);
}

// Behind every box: how far the photo eye filters of the control still hold on.
export function filterFrames(world, pulses, between = 1) {
  return world.boxes.map((box) => {
    const rear = box.prevS + (box.s - box.prevS) * between - box.size / 2;
    return {
      kind: 'filter', box: box.id, path: box.path,
      from: Math.max(0, rear - pulses * PULSE_LENGTH), to: rear,
      width: box.width + 0.08, colour: FILTER_COLOUR, lift: 0.002,
    };
  });
}

export function stepMergeWorld(world, dt) {
  world.prevBeltTravel = world.beltTravel;
  for (const box of world.boxes) box.prevS = box.s;    // the picture glides from prevS to s
  moveBoxes(world, dt);
  countHits(world);
  stepFeeders(world, dt);
  readSensors(world);
  stepEncoder(world, dt);
}

function moveBoxes(world, dt) {
  const { outputs } = world.io;
  world.routes.forEach((route, k) => {
    // the front box of this route first
    const queue = world.boxes.filter((box) => box.route === k).sort((a, b) => b.s - a.s);
    let ahead = null;
    for (const box of queue) {
      // the infeed carries the box until its centre is over the joined line
      const onBranch = box.s < route.handOver;
      const motor = onBranch ? route.motor : JOINED;
      let furthest = box.s + (outputs[`${motor}_Run`] ? outputs[`${motor}_Speed`] * dt : 0);
      if (onBranch && ahead && furthest > box.s && furthest > ahead.s - (ahead.size + box.size) / 2 - 0.3) {
        furthest = Math.min(furthest, touchingPlace(route.path, box, ahead));
      }
      box.s = Math.max(box.s, furthest);    // never backwards
      ahead = box;
    }
  });
  const before = world.boxes.length;
  world.boxes = world.boxes.filter((box) => box.s < world.routes[box.route].end);
  world.delivered += before - world.boxes.length;
}

// Do two box footprints (length along travel, width across) cut into each other?
export function boxesCutIn(a, boxA, b, boxB) {
  for (const axis of [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2]) {
    const apart = Math.abs((b.x - a.x) * Math.cos(axis) + (b.z - a.z) * Math.sin(axis));
    const reach = (pose, box) => ((box.size - GRAZE) / 2) * Math.abs(Math.cos(axis - pose.angle))
      + ((box.width - GRAZE) / 2) * Math.abs(Math.sin(axis - pose.angle));
    if (apart >= reach(a, boxA) + reach(b, boxB)) return false;
  }
  return true;
}

function countHits(world) {
  const poses = world.boxes.map((box) => boxPose(box.path, box.s, box.size));
  for (let i = 0; i < poses.length; i++) {
    for (let j = i + 1; j < poses.length; j++) {
      if (Math.hypot(poses[i].x - poses[j].x, poses[i].z - poses[j].z) > 1) continue;
      const a = world.boxes[i];
      const b = world.boxes[j];
      if (!boxesCutIn(poses[i], a, poses[j], b)) continue;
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

function stepFeeders(world, dt) {
  world.feeders.forEach((feeder, k) => {
    const route = world.routes[k];
    feeder.timeLeft = Math.max(0, feeder.timeLeft - dt);
    if (feeder.timeLeft > 0 || world.supplyOff || !world.io.outputs[`${route.motor}_Run`]) return;
    const s = BOX / 2;
    if (world.boxes.some((box) => box.route === k && box.s < s + BOX + FEED_CLEAR)) return;
    world.boxes.push({ id: world.nextBoxId++, route: k, path: route.path, s, prevS: s, size: BOX, width: BOX_WIDTH, hit: false,
      paint: routeColour(k) });
    feeder.timeLeft = feeder.least + world.random() * feeder.extra;    // boxes come at uneven times
  });
}

function readSensors(world) {
  for (const sensor of world.sensors) {
    if (sensor.common) {
      // every route ends on the straight main line, so along each one the eye is the same way before its end
      world.io.inputs[sensor.id] = world.boxes.some((box) => {
        const route = world.routes[box.route];
        return boxCutsBeam(route.path, box, route.end - (MAIN.to - POINT_X));
      });
    } else {
      // an infeed eye stands on one route and only that route's boxes can reach it
      world.io.inputs[sensor.id] = world.boxes.some((box) => box.path === sensor.path && boxCutsBeam(sensor.path, box, sensor.at));
    }
  }
}

// the joined line turns an encoder: the signal changes every half pulse of travel
function stepEncoder(world, dt) {
  const { inputs, outputs } = world.io;
  if (outputs[`${JOINED}_Run`]) world.beltTravel += Math.max(0, Math.round(outputs[`${JOINED}_Speed`] * dt * 1e6));
  inputs.Enc = Math.floor(world.beltTravel / (PULSE_LENGTH * 5e5)) % 2 === 1;
}
