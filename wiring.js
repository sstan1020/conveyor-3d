// Joins a user's SCL block to the variable table. No screen code and no 3D here.
// Every scan: block inputs are filled, the block runs once, its wired outputs drive the machine.
// Every machine output that is not wired stays with the demo logic.

const kindOf = (value) => (typeof value === 'boolean' ? 'bool' : typeof value === 'bigint' ? 'int' : typeof value === 'number' ? 'real'
  : typeof value === 'string' ? 'string' : null);

// a text place takes a text signal only, the others take numbers and on/off signals only
export const accepts = (place, signal) => (typeof signal === 'string') === (place.kind === 'string');
const signalOf = (table, name) => (name in table.inputs ? table.inputs[name] : table.outputs[name]);

// walks a value and its declared type together, to keep the names as written in the file
function collect(value, type, key, label, section, out) {
  if (kindOf(value)) {
    out.push({ path: key, label, section, kind: kindOf(value), start: typeof value === 'bigint' ? Number(value) : value });
  } else if (value instanceof Map && type?.kind === 'struct' && !value.has('$type')) {
    for (const member of type.members) {
      collect(value.get(member.key), member.type, `${key}.${member.key}`, `${label}.${member.name}`, section, out);
    }
  }
}

// What the block offers: places that can be set (inputs) and places that can drive the machine (outputs).
export function blockPlaces(program) {
  const instance = program.newInstance();
  const inputs = [];
  const outputs = [];
  const notWirable = [];
  for (const d of program.decls) {
    if (!['VAR_INPUT', 'VAR_OUTPUT', 'VAR_IN_OUT'].includes(d.section)) continue;
    const found = [];
    collect(instance.get(d.key), d.type, d.key, d.name, d.section, found);
    if (found.length === 0) notWirable.push(d.name);
    if (d.section !== 'VAR_OUTPUT') inputs.push(...found);
    if (d.section !== 'VAR_INPUT') outputs.push(...found);
  }
  return { inputs, outputs, notWirable };
}

// which kind of block output may drive a machine output
export const fits = (machineName, place) => (machineName.endsWith('_Speed') ? place.kind === 'int' || place.kind === 'real' : place.kind === 'bool');

const plain = (label) => label.toLowerCase().replace(/^(i|o|q)_/, '');

// same names are joined by themselves: I_Start or Start fits the signal Start
export function autoWiring(places, table) {
  const signals = [...Object.keys(table.inputs), ...Object.keys(table.outputs)];
  const wiring = { inputs: {}, outputs: {} };
  for (const place of places.inputs) {
    const signal = signals.find((name) => name.toLowerCase() === plain(place.label) && accepts(place, signalOf(table, name)));
    if (signal) wiring.inputs[place.path] = { from: signal, not: false };
  }
  for (const machineName of Object.keys(table.outputs)) {
    const place = places.outputs.find((one) => plain(one.label) === machineName.toLowerCase() && fits(machineName, one));
    if (place) wiring.outputs[machineName] = place.path;
  }
  return wiring;
}

// The table changed: the wiring as it is, plus same-name joins for signals that are NEW (not in
// `before`). A join the user took away stays away.
export function joinNew(wiring, places, table, before) {
  const fresh = autoWiring(places, table);
  const out = { inputs: { ...wiring.inputs }, outputs: { ...wiring.outputs } };
  for (const [path, source] of Object.entries(fresh.inputs)) if (!(path in out.inputs) && !before.has(source.from)) out.inputs[path] = source;
  for (const [machineName, path] of Object.entries(fresh.outputs)) if (!(machineName in out.outputs) && !before.has(machineName)) out.outputs[machineName] = path;
  return out;
}
export const signalNames = (table) => new Set([...Object.keys(table.inputs), ...Object.keys(table.outputs)]);

// drops entries that no longer fit the block (a saved wiring of an older version of the file)
export function cleanWiring(wiring, places, table) {
  const known = new Set([...Object.keys(table.inputs), ...Object.keys(table.outputs)]);
  const out = { inputs: {}, outputs: {} };
  for (const [path, source] of Object.entries(wiring.inputs ?? {})) {
    const place = places.inputs.find((p) => p.path === path);
    if (place && (source.from === undefined || (known.has(source.from) && accepts(place, signalOf(table, source.from))))) out.inputs[path] = source;
  }
  for (const [machineName, path] of Object.entries(wiring.outputs ?? {})) {
    const place = places.outputs.find((p) => p.path === path);
    if (machineName in table.outputs && place && fits(machineName, place)) out.outputs[machineName] = path;
  }
  return out;
}

function holder(instance, keys) {
  let current = instance;
  for (let i = 0; i < keys.length - 1; i++) current = current.get(keys[i]);
  return current;
}

function convert(value, kind) {
  if (kind === 'string') return String(value ?? '');
  if (kind === 'bool') return typeof value === 'boolean' ? value : Number(value) !== 0;
  if (kind === 'int') return BigInt(Math.trunc(Number(value) || 0));
  return Number(value) || 0;
}

// Returns a scan function with the same shape as the demo logic: (inputs, outputs, dt).
export function createSclScan(program, wiring, demoScan) {
  const places = blockPlaces(program);
  const instance = program.newInstance();
  const context = { nowMs: 0, line: 0 };

  const feeds = Object.entries(wiring.inputs).map(([path, source]) => {
    const place = places.inputs.find((p) => p.path === path);
    const keys = path.split('.');
    return { place, target: keys, key: keys.at(-1), source };
  });
  // a fixed value of an IN_OUT place is only its start value: the block may change it
  for (const { place, target, key, source } of feeds) {
    if (source.from === undefined) holder(instance, target).set(key, convert(source.value, place.kind));
  }
  const drives = Object.entries(wiring.outputs).map(([machineName, path]) => ({ machineName, keys: path.split('.') }));
  const taken = new Set(drives.map((drive) => drive.machineName));

  let guarded = null;
  const run = function scan(inputs, outputs, dt) {
    // 1. fill the block inputs; the machine outputs still hold the last scan, like a process image
    for (const { place, target, key, source } of feeds) {
      if (source.from === undefined) {
        if (place.section === 'VAR_INPUT') holder(instance, target).set(key, convert(source.value, place.kind));
        continue;
      }
      let value = source.from in inputs ? inputs[source.from] : outputs[source.from];
      if (source.not) value = !value;
      holder(instance, target).set(key, convert(value, place.kind));
    }

    // 2. one scan of the block, then its wired outputs drive the machine
    context.nowMs += dt * 1000;
    program.run(instance, context);
    for (const { machineName, keys } of drives) {
      const value = holder(instance, keys).get(keys.at(-1));
      outputs[machineName] = machineName.endsWith('_Speed')
        ? (Number.isFinite(Number(value)) ? Number(value) : 0)
        : Boolean(value);
    }

    // 3. the demo logic looks after the rest: it sees the block's outputs but cannot change them
    if (!guarded || guarded.of !== outputs) {
      const proxy = new Proxy(outputs, { set(table, name, value) { if (!taken.has(name)) table[name] = value; return true; } });
      guarded = { of: outputs, proxy };
    }
    demoScan(inputs, guarded.proxy, dt);
  };
  // what a block output holds now, also one that drives nothing (for the connector)
  run.read = (path) => {
    const keys = path.split('.');
    return holder(instance, keys).get(keys.at(-1));
  };
  return run;
}

// after a program error the line is stopped, like a PLC in STOP
export function stoppedScan(inputs, outputs) {
  for (const name of Object.keys(outputs)) if (!name.endsWith('_Speed')) outputs[name] = false;
}
