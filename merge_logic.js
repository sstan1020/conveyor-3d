// Control of the merge sample. Two rules:
//   1. every box books its place at one point behind both joins, and a branch box starts only
//      when its place there is free;
//   2. while both branches have a box waiting they take turns: the one that went last lets the other go.
// Without rule 2 the branch further from the point books first all the time and the other hardly gets in.
// Every photo eye goes through a filter first: it counts as covered until some whole encoder
// pulses after the box has left, so a short gap in the signal is not seen as a new box.
// After the filter only the filtered signal is used.
// It runs once every scan and sees ONLY the variable table, plus three distances measured on the machine.
// A place is a number: the pulse count at which the front of the box will reach the point.
// The main line never waits: if its boxes leave no space big enough, the branches wait.

const SPEED = 0.5;                 // metres per second
export const BOX_PULSES = 12;      // length of a box in encoder pulses
export const FREE_PULSES = 12;     // smallest free space between two booked places
export const FILTER_PULSES = 2;    // whole pulses an eye still counts as covered after the box has left

// distance: pulses from the eyes B0, B1, B2 to the point.
// B0 must be further away than B1 and B2 by more than a box and the free space, so that
// every main line box that could come into the way has booked before a branch box starts.
// Two boxes on one belt must be more than filterPulses + 2 pulses apart, or the filter joins them.
export function createMergeLogic(distance, freePulses = FREE_PULSES, filterPulses = FILTER_PULSES) {
  const apart = BOX_PULSES + freePulses;
  const memory = {
    enabled: true, count: 0, enc: false, mainEye: false,
    places: [],               // booked places: { front, belt } with belt 0 = main line, 1.. = branch
    going: [false, false],    // a started box is still in the beam of its branch eye
    last: -1,                 // the branch that went last
    hold: { B0: -1, B1: -1, B2: -1 },    // filter of each eye: pulses left, below 0 = free
  };

  function scan(inputs, outputs) {
    if (inputs.Start) memory.enabled = true;
    if (inputs.Stop) memory.enabled = false;

    const pulse = inputs.Enc && !memory.enc;
    if (pulse) memory.count++;
    memory.enc = inputs.Enc;

    // the filters: loaded while the eye is covered, counted down by pulses after that. The first
    // pulse after the box has left is only part of one, so it lets go below zero.
    for (const eye of Object.keys(memory.hold)) {
      if (inputs[eye]) memory.hold[eye] = filterPulses;
      else if (pulse && memory.hold[eye] >= 0) memory.hold[eye]--;
    }
    const covered = (eye) => inputs[eye] || memory.hold[eye] >= 0;

    // a place that is well behind the point cannot be in the way any more
    memory.places = memory.places.filter((place) => place.front + apart > memory.count);

    // the main line never waits: its box books as soon as its front reaches B0
    const mainEye = covered('B0');
    if (mainEye && !memory.mainEye) memory.places.push({ front: memory.count + distance.B0, belt: 0 });
    memory.mainEye = mainEye;

    ['B1', 'B2'].forEach((eye, k) => {
      const waiting = covered(eye);
      if (memory.going[k]) {
        if (!waiting) memory.going[k] = false;    // the started box has left the eye
      } else if (waiting && memory.enabled) {
        const other = 1 - k;
        const otherWaits = covered(`B${other + 1}`) && !memory.going[other];
        const place = memory.count + distance[eye];    // the place it gets if it starts now
        const free = memory.places.every((booked) => Math.abs(booked.front - place) >= apart);
        if (free && !(otherWaits && memory.last === k)) {
          memory.places.push({ front: place, belt: k + 1 });
          memory.going[k] = true;
          memory.last = k;
        }
      }
      // a branch runs to bring the next box to the eye, and runs to send a started box in
      outputs[`M${k + 1}_Run`] = memory.enabled && (memory.going[k] || !waiting);
      outputs[`M${k + 1}_Speed`] = SPEED;
    });

    outputs.M0_Run = memory.enabled;
    outputs.M0_Speed = SPEED;
    outputs.Lamp_Run = memory.enabled;
  }

  // for the picture only: the booked places (each as long as a box and the free space behind it)
  // and how far behind a box the filters hold on
  scan.booked = () => ({ places: memory.places.map((place) => ({ ...place })), length: apart, filter: filterPulses });
  return scan;
}
