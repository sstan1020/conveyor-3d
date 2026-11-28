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
// Calibration (button input Calib) measures the distances with the photo eye at the point (B3):
// the line up to that eye runs empty, then one box of each infeed is released alone and the pulses
// are counted until its front reaches B3. Only when all are measured do they replace the distances.
// Pressing Calib again, or a box that never arrives, ends it and the old distances stay.
// It runs once every scan and sees ONLY the variable table, plus the distances of the machine.
// A place is a number: the pulse count at which the front of the box will reach the point.

const SPEED = 0.5;                 // metres per second
export const BOX_PULSES = 12;      // length of a box in encoder pulses
export const FREE_PULSES = 12;     // smallest free space between two booked places
export const FILTER_PULSES = 2;    // whole pulses an eye still counts as covered after the box has left
export const MEMORY_SIZE = 32;     // places the memory can hold
export const CALIBRATION_LIMIT = 400;    // pulses: a box that has not reached B3 by then will not come
export const INFEEDS = [{ eye: 'B0', motor: 'M0' }, { eye: 'B1', motor: 'M1' }, { eye: 'B2', motor: 'M2' }];
export const OUT_EYE = 'B3';
const JOINED = 'M3';

// distance: pulses from the eye of each infeed to the point.
// Two boxes on one belt must be more than filterPulses + 2 pulses apart, or the filter joins them.
export function createMergeLogic(distance, freePulses = FREE_PULSES, filterPulses = FILTER_PULSES) {
  const apart = BOX_PULSES + freePulses;
  const memory = {
    enabled: true, count: 0, enc: false,
    distance: { ...distance },    // the ones in use
    places: [],    // booked places: { front, belt } with belt = number of the infeed (0 = main line)
    infeeds: INFEEDS.map(() => ({
      own: null,       // the place of the box waiting at this eye
      going: false,    // a started box is still in the beam
      hold: -1,        // filter of the eye: pulses left, below 0 = free
    })),
    out: { hold: -1, covered: false },    // the eye at the point, filtered
    button: false,     // the calibration button in the last scan
    cal: null,         // while calibrating: { next: infeed to measure, from: count at its release, measured }
    report: null,      // how the last calibration ended: { number, done }
    measured: false,   // the distances in use come from a calibration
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

  function startCalibration() {
    // boxes waiting with a booked place give it back: they will not start now
    for (const feed of memory.infeeds) {
      if (feed.own !== null) memory.places = memory.places.filter((place) => place !== feed.own);
      feed.own = null;
    }
    memory.cal = { next: 0, from: null, measured: {} };
  }

  function endCalibration(done) {
    if (done) {
      Object.assign(memory.distance, memory.cal.measured);
      memory.measured = true;
    }
    memory.cal = null;
    memory.report = { number: (memory.report?.number ?? 0) + 1, done };
  }

  function scan(inputs, outputs) {
    if (inputs.Start) memory.enabled = true;
    if (inputs.Stop) memory.enabled = false;

    const pulse = inputs.Enc && !memory.enc;
    if (pulse) memory.count++;
    memory.enc = inputs.Enc;

    // the filter: loaded while the eye is covered, counted down by pulses after that. The first
    // pulse after the box has left is only part of one, so it lets go below zero.
    const filtered = (state, raw) => {
      if (raw) state.hold = filterPulses;
      else if (pulse && state.hold >= 0) state.hold--;
      return raw || state.hold >= 0;
    };
    const outCovered = filtered(memory.out, inputs[OUT_EYE]);
    const arrived = outCovered && !memory.out.covered;    // the front of a box has just reached B3
    memory.out.covered = outCovered;

    // a place that is well behind the point cannot be in the way any more
    memory.places = memory.places.filter((place) => place.front + apart > memory.count);

    if (inputs.Calib && !memory.button) {
      if (memory.cal === null) {
        startCalibration();
      } else {    // pressed again: give up. A box on its way gets a place by the old distance.
        if (memory.cal.from !== null) {
          const { next, from } = memory.cal;
          memory.places.push({ front: from + memory.distance[INFEEDS[next].eye], belt: next });
        }
        endCalibration(false);
      }
    }
    memory.button = inputs.Calib;

    INFEEDS.forEach(({ eye, motor }, k) => {
      const feed = memory.infeeds[k];
      const covered = filtered(feed, inputs[eye]);

      if (feed.going) {
        if (!covered) feed.going = false;    // the started box has left the eye
      } else if (covered && memory.enabled && memory.cal !== null) {
        // calibration: one box alone, on an empty line up to B3
        if (memory.cal.next === k && memory.cal.from === null && memory.places.length === 0 && !outCovered) {
          feed.going = true;
          memory.cal.from = memory.count;
        }
      } else if (covered && memory.enabled) {
        const soonest = memory.count + memory.distance[eye];    // the place it gets if it starts now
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

    if (memory.cal !== null && memory.cal.from !== null) {
      const { next, from } = memory.cal;
      if (arrived) {
        memory.cal.measured[INFEEDS[next].eye] = memory.count - from;
        memory.places.push({ front: memory.count, belt: next });    // it is at the point now
        memory.cal.from = null;
        memory.cal.next++;
        if (memory.cal.next === INFEEDS.length) endCalibration(true);
      } else if (memory.count - from > CALIBRATION_LIMIT) {
        endCalibration(false);
      }
    }

    outputs[`${JOINED}_Run`] = memory.enabled;
    outputs[`${JOINED}_Speed`] = SPEED;
    outputs.Lamp_Run = memory.enabled;
  }

  // for the picture only: the booked places (each as long as a box and the free space behind it)
  // and how far behind a box the filters hold on
  scan.booked = () => ({ places: memory.places.map((place) => ({ ...place })), length: apart, filter: filterPulses });
  // for the picture only: the distances in use and how a calibration is going
  scan.calibration = () => {
    const { cal } = memory;
    return {
      distance: { ...memory.distance },
      measured: memory.measured,
      running: cal === null ? null : {
        infeed: cal.next,
        counted: cal.from === null ? null : memory.count - cal.from,
        clearing: cal.from === null && (memory.places.length > 0 || memory.out.covered),
      },
      report: memory.report === null ? null : { ...memory.report },
    };
  };
  return scan;
}
