// Control of the merge sample, in one rule: as soon as a box reaches the photo eye of its infeed
// it books a place at one point behind both joins (while the memory has room): the earliest free
// place from the soonest it could get there. It starts when the time for its place has come.
// All infeeds work the same way: the main line infeed (B0, M0) and the branches (B1/M1, B2/M2).
// The joined line behind them (M3) runs all the time. Because every box that gets onto it has
// booked, a place may be booked far ahead; and because a booking never moves, no infeed waits
// longer than for the boxes that booked before it.
// Every photo eye goes through a filter first: it counts as covered until some whole encoder
// pulses after the box has left, so a short gap in the signal is not seen as a new box.
// After the filter only the filtered signal is used.
// It runs once every scan and sees ONLY the variable table, plus the distances measured on the machine.
// A place is a number: the pulse count at which the front of the box will reach the point.

const SPEED = 0.5;                 // metres per second
export const BOX_PULSES = 12;      // length of a box in encoder pulses
export const FREE_PULSES = 12;     // smallest free space between two booked places
export const FILTER_PULSES = 2;    // whole pulses an eye still counts as covered after the box has left
export const MEMORY_SIZE = 32;     // places the memory can hold
export const INFEEDS = [{ eye: 'B0', motor: 'M0' }, { eye: 'B1', motor: 'M1' }, { eye: 'B2', motor: 'M2' }];
const JOINED = 'M3';

// distance: pulses from the eye of each infeed to the point.
// Two boxes on one belt must be more than filterPulses + 2 pulses apart, or the filter joins them.
export function createMergeLogic(distance, freePulses = FREE_PULSES, filterPulses = FILTER_PULSES) {
  const apart = BOX_PULSES + freePulses;
  const memory = {
    enabled: true, count: 0, enc: false,
    places: [],    // booked places: { front, belt } with belt = number of the infeed (0 = main line)
    infeeds: INFEEDS.map(() => ({
      own: null,       // the place of the box waiting at this eye
      going: false,    // a started box is still in the beam
      hold: -1,        // filter of the eye: pulses left, below 0 = free
    })),
  };

  // the earliest place at or after `from` that keeps its distance to every booked one
  function earliestFree(from) {
    let place = from;
    for (const front of memory.places.map((other) => other.front).sort((a, b) => a - b)) {
      if (front - place >= apart) break;                    // it fits in front of this one
      if (place - front < apart) place = front + apart;     // behind this one
    }
    return place;
  }

  function scan(inputs, outputs) {
    if (inputs.Start) memory.enabled = true;
    if (inputs.Stop) memory.enabled = false;

    const pulse = inputs.Enc && !memory.enc;
    if (pulse) memory.count++;
    memory.enc = inputs.Enc;

    // a place that is well behind the point cannot be in the way any more
    memory.places = memory.places.filter((place) => place.front + apart > memory.count);

    INFEEDS.forEach(({ eye, motor }, k) => {
      const feed = memory.infeeds[k];
      // the filter: loaded while the eye is covered, counted down by pulses after that. The first
      // pulse after the box has left is only part of one, so it lets go below zero.
      if (inputs[eye]) feed.hold = filterPulses;
      else if (pulse && feed.hold >= 0) feed.hold--;
      const covered = inputs[eye] || feed.hold >= 0;

      if (feed.going) {
        if (!covered) feed.going = false;    // the started box has left the eye
      } else if (covered && memory.enabled) {
        const soonest = memory.count + distance[eye];    // the place it gets if it starts now
        if (feed.own === null && memory.places.length < MEMORY_SIZE) {
          feed.own = { front: earliestFree(soonest), belt: k };    // booked the moment the box is there
          memory.places.push(feed.own);
        }
        if (feed.own !== null && soonest >= feed.own.front) {    // its time has come
          feed.own = null;
          feed.going = true;
        }
      } else if (!covered && feed.own !== null) {
        memory.places = memory.places.filter((place) => place !== feed.own);    // the box was taken away
        feed.own = null;
      }
      // an infeed runs to bring the next box to its eye, and to send a started box on
      outputs[`${motor}_Run`] = memory.enabled && (feed.going || !covered);
      outputs[`${motor}_Speed`] = SPEED;
    });

    outputs[`${JOINED}_Run`] = memory.enabled;
    outputs[`${JOINED}_Speed`] = SPEED;
    outputs.Lamp_Run = memory.enabled;
  }

  // for the picture only: the booked places (each as long as a box and the free space behind it)
  // and how far behind a box the filters hold on
  scan.booked = () => ({ places: memory.places.map((place) => ({ ...place })), length: apart, filter: filterPulses });
  return scan;
}
