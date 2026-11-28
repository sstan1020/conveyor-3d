// Control for a line the user built (until an SCL block can be loaded on it):
// every motor runs while the line is on, each at its own speed, and a pick station takes
// the box a second after it arrives. It sees only the variable table.
const PICK_AFTER = 1000;    // milliseconds

export function createBuildLogic(speeds, pickEye) {
  const memory = { enabled: true, atPick: -1 };

  return function scan(inputs, outputs, dt) {
    if (inputs.Start) memory.enabled = true;
    if (inputs.Stop) memory.enabled = false;
    speeds.forEach((speed, i) => {
      outputs[`M${i + 1}_Run`] = memory.enabled;
      outputs[`M${i + 1}_Speed`] = speed;
    });
    if (pickEye) {
      // counted like a TON: 0 in the first scan, -1 while off
      memory.atPick = memory.enabled && inputs[pickEye] ? (memory.atPick < 0 ? 0 : memory.atPick + Math.round(dt * 1000)) : -1;
      outputs.Pick = memory.atPick >= PICK_AFTER;
    }
    outputs.Lamp_Run = memory.enabled;
  };
}
