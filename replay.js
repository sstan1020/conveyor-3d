// Plays a recorded run of a merge line again and again: the boxes, photo eyes, motors and memory
// frames exactly as they were recorded. No PLC program, no SCL and no machine rules here: it only
// puts things where the recording says. No screen code.

export function createReplay(record) {
  const { scene, pictures, every, frameColours } = record;
  const length = (pictures.length - 1) * every;    // seconds, then it starts again
  let time = 0;          // where the playing is now
  let before = 0;        // where it was one step earlier: the picture glides from there
  let playing = true;

  const world = {
    path: scene.paths[0],
    conveyors: scene.conveyors.map((c) => ({ ...c, path: scene.paths[c.path] })),
    sensors: scene.sensors.map((s) => ({ ...s, path: scene.paths[s.path] })),
    stopPlate: false,
    boxWidth: scene.boxWidth,
    ...scene.view,
    io: { inputs: { Start: false, Stop: false }, outputs: { Lamp_Run: true } },
    blocked: {},
    boxes: [],
    marks: [],
    delivered: 0,
    collisions: 0,
  };

  // the recorded picture at or before a time, the one after it, and how far between them
  function around(t) {
    const i = Math.min(pictures.length - 2, Math.floor(t / every));
    return { now: pictures[i], next: pictures[i + 1], part: Math.min(1, t / every - i) };
  }

  // every box at a time: [number, belt, place in m, hit]
  function boxesAt(t) {
    const { now, next, part } = around(t);
    const later = new Map(next[4].map((box) => [box[0], box[2]]));
    return now[4].map(([id, route, s, hit]) => [id, route, (s + ((later.get(id) ?? s) - s) * part) / 1000, hit]);
  }

  function show(wrapped) {
    const earlier = wrapped ? null : new Map(boxesAt(before).map((box) => [box[0], box[2]]));
    world.boxes = boxesAt(time).map(([id, route, s, hit]) => ({
      id, path: scene.paths[route], size: scene.boxSize, width: scene.boxWidth, hit: Boolean(hit),
      paint: scene.paint?.[route] ?? undefined,    // its colour: the same as its memory frames
      s, prevS: earlier?.get(id) ?? s,
    }));
    const [eyes, motors, hits, out] = around(time).now;
    scene.eyes.forEach((key, k) => {
      world.blocked[key] = Boolean(eyes & (2 ** k));
      world.io.inputs[key] = world.blocked[key];
    });
    scene.motors.forEach((key, k) => { world.io.outputs[`${key}_Run`] = playing && Boolean(motors & (2 ** k)); });
    world.delivered = out;
    world.collisions = hits;
  }

  show(true);
  return {
    world,
    length,
    get time() { return time; },
    // one step of time; the buttons Start and Stop play and pause
    step(machine, dt) {
      if (machine.io.inputs.Start) playing = true;
      if (machine.io.inputs.Stop) playing = false;
      machine.io.outputs.Lamp_Run = playing;
      before = time;
      let wrapped = false;
      if (playing) {
        time += dt;
        if (time >= length) {    // the end: from the start again
          time -= length;
          before = time;
          wrapped = true;
        }
      }
      show(wrapped);
    },
    // the memory frames between the step before and the last one, like the boxes
    marks(between) {
      const { now, next, part } = around(before + (time - before) * between);
      return now[5].map(([from, to, colour]) => {
        // the same frame in the next picture: the same colour, a little further on
        const later = next[5].filter((f) => f[2] === colour && f[1] >= to - 1 && f[1] - to < 150).sort((a, b) => a[1] - b[1])[0];
        const mix = (a, b) => (a + (b - a) * part) / 1000;
        return {
          from: later ? mix(from, later[0]) : from / 1000, to: later ? mix(to, later[1]) : to / 1000,
          width: scene.boxWidth + 0.2, colour: frameColours[colour],
        };
      });
    },
  };
}
