// Stand-in for the SCL program. It runs once every scan.
// It sees ONLY the variable table: inputs in, outputs out. It never sees a box.
// This is the place where the SCL program will go.

const PICK_AFTER = 3000;   // milliseconds a box waits at B3 before it is picked up
const FULL_AFTER = 2000;   // B2 blocked this long means: the queue on M3 reaches back to here
const SPEED = 0.5;         // metres per second

// Time an input has been on, in milliseconds, counted like a TON: 0 in the first scan, -1 while off.
const onTime = (before, input, dt) => (input ? (before < 0 ? 0 : before + Math.round(dt * 1000)) : -1);

export function createLogic() {
  const memory = { enabled: true, atB2: -1, atB3: -1 };

  return function scan(inputs, outputs, dt) {
    if (inputs.Start) memory.enabled = true;
    if (inputs.Stop) memory.enabled = false;

    memory.atB2 = onTime(memory.atB2, inputs.B2, dt);
    memory.atB3 = onTime(memory.atB3, memory.enabled && inputs.B3, dt);

    // M3 keeps running: boxes queue up against the stop plate and touch each other
    outputs.M3_Run = memory.enabled;
    // M3 is full: stop M2
    outputs.M2_Run = memory.enabled && memory.atB2 < FULL_AFTER;
    // a box waits at the exit of M1 only while M2 stands still
    outputs.M1_Run = memory.enabled && !(inputs.B1 && !outputs.M2_Run);

    outputs.Pick = memory.atB3 >= PICK_AFTER;

    outputs.M1_Speed = SPEED;
    outputs.M2_Speed = SPEED;
    outputs.M3_Speed = SPEED;
    outputs.Lamp_Run = memory.enabled;
  };
}
