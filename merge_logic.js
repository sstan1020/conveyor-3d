// Control of the merge sample. Two rules:
//   1. every box books its place at one point behind both joins, and a branch box starts only
//      when its place there is free;
//   2. while both branches have a box waiting they take turns: the one that went last lets the other go.
// Without rule 2 the branch further from the point books first all the time and the other hardly gets in.
// It runs once every scan and sees ONLY the variable table, plus three distances measured on the machine.
// A place is a number: the pulse count at which the front of the box will reach the point.
// The main line never waits: if its boxes leave no space big enough, the branches wait.

const SPEED = 0.5;                 // metres per second
export const BOX_PULSES = 12;      // length of a box in encoder pulses
export const FREE_PULSES = 12;     // smallest free space between two booked places

// distance: pulses from the eyes B0, B1, B2 to the point.
// B0 must be further away than B1 and B2 by more than a box and the free space, so that
// every main line box that could come into the way has booked before a branch box starts.
export function createMergeLogic(distance, freePulses = FREE_PULSES) {
  const apart = BOX_PULSES + freePulses;
  const memory = {
    enabled: true, count: 0, enc: false, mainEye: false,
    places: [],               // booked places
    going: [false, false],    // a started box is still in the beam of its branch eye
    last: -1,                 // the branch that went last
  };

  function scan(inputs, outputs) {
    if (inputs.Start) memory.enabled = true;
    if (inputs.Stop) memory.enabled = false;

    if (inputs.Enc && !memory.enc) memory.count++;
    memory.enc = inputs.Enc;
    // a place that is well behind the point cannot be in the way any more
    memory.places = memory.places.filter((place) => place + apart > memory.count);

    // the main line never waits: its box books as soon as its front reaches B0
    if (inputs.B0 && !memory.mainEye) memory.places.push(memory.count + distance.B0);
    memory.mainEye = inputs.B0;

    ['B1', 'B2'].forEach((eye, k) => {
      const waiting = inputs[eye];
      if (memory.going[k]) {
        if (!waiting) memory.going[k] = false;    // the started box has left the eye
      } else if (waiting && memory.enabled) {
        const other = 1 - k;
        const otherWaits = inputs[`B${other + 1}`] && !memory.going[other];
        const place = memory.count + distance[eye];    // the place it gets if it starts now
        const free = memory.places.every((booked) => Math.abs(booked - place) >= apart);
        if (free && !(otherWaits && memory.last === k)) {
          memory.places.push(place);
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

  // for the picture only: the booked places, each as long as a box and the free space behind it
  scan.booked = () => ({ fronts: [...memory.places], length: apart });
  return scan;
}
