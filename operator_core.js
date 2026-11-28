// The operator panel (操作台): push buttons, switches, emergency stops and lamps, any number.
// Rules only, no screen code. Each device either belongs to the program (it is a variable of the
// table, which a program or an SCL block can use) or works directly on the machine, like a
// device wired past the PLC.
//   button: on while it is held (at least one short pulse for a quick tap)
//   switch: turns on and off, and stays
//   estop : pressed it stays on (the variable is TRUE while pressed) until it is turned free
//   lamp  : lit by the program, or following any signal of the table
export const KINDS = {
  button: { prefix: 'S', label: '按钮' },
  switch: { prefix: 'SA', label: '开关' },
  estop: { prefix: 'ES', label: '急停' },
  lamp: { prefix: 'H', label: '指示灯' },
};
export const COLOURS = {
  green: '绿', red: '红', yellow: '黄', blue: '蓝', white: '白', black: '黑',
};
export const MOST_DEVICES = 24;
export const PULSE = 0.1;    // seconds a quick tap stays on, so that a scan cannot miss it

const text = (value, fallback) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 12) : fallback);

// turns anything (kept from before, or typed) into a list of devices with their own variable names
export function tidyDevices(raw) {
  const used = new Set();
  return (Array.isArray(raw) ? raw : []).filter((d) => d && KINDS[d.kind]).slice(0, MOST_DEVICES).map((d) => {
    const { prefix, label } = KINDS[d.kind];
    const fits = typeof d.var === 'string' && new RegExp(`^${prefix}\\d{1,3}$`).test(d.var) && !used.has(d.var);
    const name = fits ? d.var : freeName(used, prefix);
    used.add(name);
    return {
      kind: d.kind,
      var: name,
      name: text(d.name, `${label} ${name.slice(prefix.length)}`),
      mode: d.mode === 'direct' ? 'direct' : 'program',
      target: typeof d.target === 'string' ? d.target.slice(0, 40) : '',
      colour: COLOURS[d.colour] ? d.colour : { button: 'green', switch: 'black', estop: 'red', lamp: 'green' }[d.kind],
    };
  });
}

function freeName(used, prefix) {
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export function newDevice(devices, kind) {
  const used = new Set(devices.map((d) => d.var));
  return tidyDevices([...devices, { kind, var: freeName(used, KINDS[kind].prefix) }]).at(-1);
}

// ----- what the machine of the moment offers -----

export const motorsOf = (io) => Object.keys(io.outputs)
  .filter((key) => key.endsWith('_Run') && key !== 'Lamp_Run').map((key) => key.slice(0, -4));

// what a directly working button, switch or emergency stop can act on
export const actTargets = (io) => [...motorsOf(io), 'all', 'supply'];

// what a directly working lamp can follow: every on/off signal of the table
export const lampTargets = (io) => [
  ...Object.keys(io.inputs).filter((key) => typeof io.inputs[key] === 'boolean'),
  ...Object.keys(io.outputs).filter((key) => typeof io.outputs[key] === 'boolean'),
];

// ----- while running -----

export function createPanelState() {
  const states = new Map();    // variable name -> what the device is doing

  function of(device) {
    let state = states.get(device.var);
    // a new device, or one whose kind or way of working changed, starts fresh
    if (!state || state.kind !== device.kind || state.mode !== device.mode) {
      // a switch that works directly starts on, so adding it does not stop anything
      state = { kind: device.kind, mode: device.mode, on: device.kind === 'switch' && device.mode === 'direct', held: false, pulse: 0, stops: false, lit: false };
      states.set(device.var, state);
    }
    return state;
  }

  return {
    of,
    // a finger goes down on a device, or the mouse button
    press(device) {
      const state = of(device);
      if (device.kind === 'button') {
        state.held = true;
        state.pulse = PULSE;
        if (device.mode === 'direct') state.stops = !state.stops;    // each press: stop, run again
      } else if (device.kind === 'switch' || device.kind === 'estop') {
        state.on = !state.on;
      }
    },
    release(device) {
      const state = of(device);
      if (device.kind === 'button') state.held = false;
    },
    // before the program: the devices of the program write their inputs
    writeInputs(devices, io, dt) {
      for (const device of devices) {
        const state = of(device);
        if (device.kind === 'button') {
          state.on = state.held || state.pulse > 0;
          state.pulse = Math.max(0, state.pulse - dt);
        }
        if (device.kind !== 'lamp' && device.mode === 'program' && device.var in io.inputs) io.inputs[device.var] = state.on;
      }
    },
    // after the program, before the machine: the directly working devices cut what they act on
    // returns true when the supply is to stand still
    cut(devices, io) {
      let supplyOff = false;
      const motors = motorsOf(io);
      for (const device of devices) {
        if (device.mode !== 'direct' || device.kind === 'lamp') continue;
        const state = of(device);
        const stops = device.kind === 'switch' ? !state.on : device.kind === 'estop' ? state.on : state.stops;
        if (!stops) continue;
        if (device.target === 'supply') supplyOff = true;
        // (all: everything that moves, so the pick station too)
        if (device.target === 'all' && 'Pick' in io.outputs) io.outputs.Pick = false;
        for (const id of device.target === 'all' ? motors : [device.target]) {
          if (motors.includes(id)) io.outputs[`${id}_Run`] = false;
        }
      }
      return supplyOff;
    },
    // after the machine: which lamps are lit
    light(devices, io) {
      for (const device of devices) {
        if (device.kind !== 'lamp') continue;
        const key = device.mode === 'program' ? device.var : device.target;
        of(device).lit = Boolean(key in io.inputs ? io.inputs[key] : io.outputs[key]);
      }
    },
  };
}

// puts the variables of the devices into the table of a machine, and takes away those of before
export function addVariables(devices, io, before = []) {
  for (const key of before) {
    delete io.inputs[key];
    delete io.outputs[key];
  }
  const added = [];
  for (const device of devices) {
    if (device.mode !== 'program') continue;
    const group = device.kind === 'lamp' ? io.outputs : io.inputs;
    group[device.var] = false;
    added.push(device.var);
  }
  return added;
}
