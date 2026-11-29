// Control for a line the user built (until an SCL block can be loaded on it):
// every motor runs while the line is on, each at its own speed, a divert takes every second
// box, and a pick station takes the box a second after it arrives. It sees only the variable table.
const PICK_AFTER = 1000;    // milliseconds

export function createBuildLogic(speeds, pickEye, switches = []) {
  const memory = { enabled: true, atPick: -1, boxAt: {} };

  return function scan(inputs, outputs, dt) {
    if (inputs.Start) memory.enabled = true;
    if (inputs.Stop) memory.enabled = false;
    speeds.forEach((speed, i) => {
      outputs[`M${i + 1}_Run`] = memory.enabled;
      outputs[`M${i + 1}_Speed`] = speed;
    });
    // diverts: every second box turns off (the machine counts the boxes that have passed). A switch
    // changes only when the next box reaches its eye, never under the box before
    for (const name of switches) {
      const arrived = inputs[`${name}_At`] && !memory.boxAt[name];
      memory.boxAt[name] = inputs[`${name}_At`];
      if (arrived) outputs[name] = inputs[`${name}_Count`] % 2 === 1;
    }
    if (pickEye) {
      // counted like a TON: 0 in the first scan, -1 while off
      memory.atPick = memory.enabled && inputs[pickEye] ? (memory.atPick < 0 ? 0 : memory.atPick + Math.round(dt * 1000)) : -1;
      outputs.Pick = memory.atPick >= PICK_AFTER;
    }
    outputs.Lamp_Run = memory.enabled;
  };
}
