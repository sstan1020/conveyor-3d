// Two more samples for visitors: sorting by destination, and accumulation without pressure.
// Each is a line made of parts with its own control, written for these samples. The control sees
// only the variable table, like a PLC. No screen code and no 3D here.

// ----- sorting: the reader reads where a box wants to go; red turns off left, blue turns off right
// ----- (the boxes have the colour of the rails of their way), yellow goes straight on

const RED = 2;     // destination numbers
const BLUE = 3;
export const SORT_LAYOUT = {
  parts: [{ type: 'straight', length: 5 }, { type: 'straight', length: 5 }],
  eyes: [],
  readers: [{ part: 0, at: 1.1 }],
  diverts: [
    { part: 0, at: 3.9, angle: 45, side: 'left', length: 2.6, speed: 0.5, end: 'exit', eyes: [], readers: [] },
    { part: 1, at: 2.4, angle: 45, side: 'right', length: 2.6, speed: 0.5, end: 'exit', eyes: [], readers: [] },
  ],
  end: 'exit',
  supply: { every: 2.2, perBatch: Infinity, pause: 0,
    dest: [2, 1, 3, 1, 2, 3, 1, 3, 2],
    colour: ['red', 'yellow', 'blue', 'yellow', 'red', 'blue', 'yellow', 'blue', 'red'] },
};

export function createSortLogic() {
  // for each parting, the destinations of the boxes on their way to it, in their order
  const memory = { enabled: true, lastBox: 0, toFirst: [], toSecond: [], passed1: 0, passed2: 0 };
  return function scan(inputs, outputs) {
    if (inputs.Start) memory.enabled = true;
    if (inputs.Stop) memory.enabled = false;
    for (const motor of ['M1', 'M2', 'M3', 'M4']) {
      outputs[`${motor}_Run`] = memory.enabled;
      outputs[`${motor}_Speed`] = 0.5;
    }
    // a new box at the reader: its destination goes to the end of the first list
    if (inputs.Rd1 && inputs.Rd1_Id !== memory.lastBox) {
      memory.lastBox = inputs.Rd1_Id;
      memory.toFirst.push(inputs.Rd1_Dest);
    }
    // a box passed the first parting: unless it turned off, it is now on its way to the second
    for (; memory.passed1 < inputs.D1_Count; memory.passed1++) {
      const destination = memory.toFirst.shift();
      if (destination !== RED) memory.toSecond.push(destination);
    }
    for (; memory.passed2 < inputs.D2_Count; memory.passed2++) memory.toSecond.shift();
    // each switch is set for the box that gets to it next
    outputs.D1 = memory.toFirst[0] === RED;
    outputs.D2 = memory.toSecond[0] === BLUE;
    outputs.Lamp_Run = memory.enabled;
  };
}

// ----- accumulation: five short conveyors, each with an eye near its end. A box moves on only when
// ----- the next conveyor is free, so boxes queue without touching. The end takes them slowly.

const ZONES = 5;
export const ACCUMULATE_LAYOUT = {
  parts: Array.from({ length: ZONES }, () => ({ type: 'straight', length: 1.4 })),
  eyes: Array.from({ length: ZONES - 1 }, (_, part) => ({ part, at: 1.3 })),    // the last zone uses the pick eye
  end: 'pick',
  supply: { every: 1.6, perBatch: Infinity, pause: 0, colour: 'cycle', gap: 0.15 },    // a new box keeps its distance too
};
const TAKE_AFTER = 5000;    // milliseconds a box waits at the pick station

export function createAccumulateLogic() {
  // coming: a box has left the eye before and has not reached this zone's eye yet
  const memory = { enabled: true, coming: new Array(ZONES + 2).fill(false), was: new Array(ZONES + 1).fill(false), waiting: -1 };
  return function scan(inputs, outputs, dt) {
    if (inputs.Start) memory.enabled = true;
    if (inputs.Stop) memory.enabled = false;
    for (let zone = 1; zone <= ZONES; zone++) {
      const eye = inputs[`B${zone}`];
      if (eye && !memory.was[zone]) memory.coming[zone] = false;    // arrived
      if (!eye && memory.was[zone]) memory.coming[zone + 1] = true;    // left: on its way into the next zone
      memory.was[zone] = eye;
    }
    for (let zone = 1; zone <= ZONES; zone++) {
      // stop with a box at the eye while the next zone is taken; the last zone holds it for the pick
      const taken = zone === ZONES || memory.coming[zone + 1] || inputs[`B${zone + 1}`];
      const hold = inputs[`B${zone}`] && taken;
      outputs[`M${zone}_Run`] = memory.enabled && !hold;
      outputs[`M${zone}_Speed`] = 0.5;
    }
    // the pick station takes the box a few seconds after it arrives
    memory.waiting = memory.enabled && inputs[`B${ZONES}`] ? (memory.waiting < 0 ? 0 : memory.waiting + Math.round(dt * 1000)) : -1;
    outputs.Pick = memory.waiting >= TAKE_AFTER;
    outputs.Lamp_Run = memory.enabled;
  };
}
