// The operator panel on screen: the devices to tap, and in edit mode their settings.
// The list is kept in this browser, one list for each sample. The rules are in operator_core.js.
import { KINDS, COLOURS, MOST_DEVICES, tidyDevices, newDevice, createPanelState, addVariables,
  actTargets, lampTargets } from 'app/operator-core';

// cap colours: [standing, lit]
const CAPS = {
  green: ['#2c7a4f', '#2ee06f'], red: ['#a8362e', '#ff4a3d'], yellow: ['#a87d0c', '#ffd21f'],
  blue: ['#2a5c94', '#35a2ff'], white: ['#aeb7c2', '#ffffff'], black: ['#2c2c2a', '#6b6b66'],
};

function element(tag, text, className) {
  const out = document.createElement(tag);
  if (text !== undefined) out.textContent = text;
  if (className) out.className = className;
  return out;
}

function button(text, onClick, className) {
  const out = element('button', text, className);
  out.type = 'button';
  out.addEventListener('click', onClick);
  return out;
}

function row(label, control) {
  const out = element('label', undefined, 'field');
  out.append(element('span', label), control);
  return out;
}

function choice(options, value, onChange) {
  const select = element('select');
  for (const [key, label] of options) {
    const option = element('option', label);
    option.value = key;
    select.append(option);
  }
  select.value = value;
  select.addEventListener('change', () => onChange(select.value));
  return select;
}

// panel: where it is drawn. world(): the machine of the moment. nameOf(key): a signal in words.
// changed(): the variables of the table changed. close(): the ✕ button.
// shared: a panel that came with a link; the panel kept here stays untouched.
export function createOperator({ panel, key, world, nameOf, changed, resized, close, shared }) {
  const borrowed = shared !== undefined && shared !== null;
  let devices = borrowed ? tidyDevices(shared) : load();
  const state = createPanelState();
  let editing = devices.length === 0;
  let chosen = null;    // the variable name of the device whose settings are shown
  const caps = new Map();    // variable name -> its tile, for showing what it does

  function load() {
    try { return tidyDevices(JSON.parse(localStorage.getItem(key))); } catch { return []; }
  }

  function keep() {
    if (borrowed) return;
    try { localStorage.setItem(key, JSON.stringify(devices)); } catch { /* private window: not kept */ }
  }

  // the variables of the devices go into the table of this machine
  function attach(machine) {
    machine.panelKeys = addVariables(devices, machine.io, machine.panelKeys);
  }

  function change(next) {
    devices = tidyDevices(next);
    if (borrowed) document.body.dataset.unsaved = 'yes';    // update.js must not throw this away
    keep();
    attach(world());
    draw();
    changed();
  }

  const targetText = (target) => (target === 'all' ? '全部动作' : target === 'supply' ? '供箱口' : target ? `电机 ${target}` : '还没选');

  function tile(device) {
    const out = element('button', undefined, `dev ${device.kind}`);
    out.type = 'button';
    const cap = element('span', undefined, 'cap');
    const [standing, lit] = CAPS[device.colour];
    cap.style.setProperty('--standing', standing);
    cap.style.setProperty('--lit', lit);
    const what = device.mode === 'program' ? device.var + (device.contact === 'nc' ? ' 常闭' : '')
      : device.kind === 'lamp' ? `跟着 ${device.target || '?'}` : `直接 ${device.target === 'all' ? '全部' : device.target === 'supply' ? '供箱' : device.target || '?'}`;
    out.append(cap, element('span', device.name, 'devName'), element('small', what));
    if (editing) {
      out.classList.toggle('picked', device.var === chosen);
      out.addEventListener('click', () => { chosen = device.var; draw(); });
    } else if (device.kind !== 'lamp') {
      const down = () => { state.press(device); show(); };
      const up = () => { state.release(device); show(); };
      out.addEventListener('pointerdown', (event) => { if (event.button > 0) return; out.setPointerCapture?.(event.pointerId); down(); });
      out.addEventListener('pointerup', up);
      out.addEventListener('pointercancel', up);
      out.addEventListener('lostpointercapture', up);
      // with the keyboard: the button is on while the key is held
      out.addEventListener('keydown', (event) => { if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) { event.preventDefault(); event.stopPropagation(); down(); } });
      out.addEventListener('keyup', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); up(); } });
      out.addEventListener('contextmenu', (event) => event.preventDefault());    // a long press on a phone
    }
    caps.set(device.var, out);
    return out;
  }

  function settings(device) {
    const index = devices.indexOf(device);
    const set = (field) => (value) => change(devices.map((d, i) => (i === index ? { ...d, [field]: value } : d)));
    const out = element('div', undefined, 'devSettings');
    const name = element('input');
    name.value = device.name;
    name.maxLength = 12;
    name.addEventListener('change', () => set('name')(name.value));
    const lamp = device.kind === 'lamp';
    out.append(element('h2', `${KINDS[device.kind].label}（${device.var}）`), row('名字', name),
      row('颜色', choice(Object.entries(COLOURS), device.colour, set('colour'))),
      row('作用', choice([['program', `接程序（${device.var}）`], ['direct', lamp ? '跟着信号' : '直接控制']], device.mode, (mode) => {
        const io = world().io;
        const target = (lamp ? lampTargets(io) : actTargets(io))[0] ?? '';
        change(devices.map((d, i) => (i === index ? { ...d, mode, target: d.target || target } : d)));
      })));
    if (device.mode === 'direct') {
      const options = lamp
        ? lampTargets(world().io).filter((k) => k !== device.var).map((k) => [k, `${k}（${nameOf(k)}）`])
        : actTargets(world().io).map((t) => [t, targetText(t)]);
      if (!options.some(([value]) => value === device.target)) options.unshift([device.target, device.target ? `${device.target}（现在没有）` : '请选择']);
      out.append(row(lamp ? '跟着' : '控制', choice(options, device.target, set('target'))));
    }
    if (!lamp && device.mode === 'program') {
      out.append(row('触点', choice([['no', '常开（动作 = TRUE）'], ['nc', '常闭（动作 = FALSE）']], device.contact, set('contact'))));
    }
    const how = {
      button: device.mode === 'program' ? '' : '按一下停，再按恢复',
      switch: device.mode === 'program' ? '' : '开着运行，关掉停',
      estop: '再点一下复位',
      lamp: '',
    }[device.kind];
    if (how) out.append(element('div', how, 'note'));
    out.append(button('删除这个', () => { chosen = null; change(devices.filter((_, i) => i !== index)); }));
    return out;
  }

  function draw() {
    const scroll = panel.scrollTop;
    panel.textContent = '';
    caps.clear();
    const head = element('div', undefined, 'operatorHead');
    head.append(element('b', '操作台'), button(editing ? '完成' : '编辑', () => { editing = !editing; chosen = null; draw(); resized(); }), button('✕', close));
    panel.append(head);
    if (!devices.length && !editing) panel.append(element('div', '点“编辑”添加按钮和灯', 'note'));
    const grid = element('div', undefined, 'devices');
    for (const device of devices) grid.append(tile(device));
    panel.append(grid);
    if (editing) {
      const add = element('div', undefined, 'templates');
      for (const [kind, { label }] of Object.entries(KINDS)) {
        const one = button(`＋${label}`, () => { const device = newDevice(devices, kind); chosen = device.var; change([...devices, device]); resized(); });
        one.disabled = devices.length >= MOST_DEVICES;
        add.append(one);
      }
      panel.append(add);
      const picked = devices.find((d) => d.var === chosen);
      if (picked) panel.append(settings(picked));
      else if (devices.length) panel.append(element('div', '点一个可以改', 'note'));
    }
    panel.scrollTop = scroll;
    show();
  }

  // what each device does right now: pressed, switched, lit
  function show() {
    for (const device of devices) {
      const out = caps.get(device.var);
      if (!out) continue;
      const now = state.of(device);
      const on = device.kind === 'lamp' ? now.lit : device.kind === 'button' ? now.held : now.on;
      out.classList.toggle('on', on && !editing);
      if (device.kind === 'button') out.classList.toggle('stops', device.mode === 'direct' && now.stops && !editing);
    }
  }

  draw();

  return {
    attach,
    draw,
    show,
    devices: () => devices,
    // devices made for a program (their names are theirs already); the table gets their variables
    add(list) {
      devices = tidyDevices([...devices, ...list]);
      [editing, chosen] = [false, null];    // ready to be used: a tap works the device
      keep();
      attach(world());
      draw();
    },
    // the scan: before the program, after the program, after the machine
    before: (machine, dt) => state.writeInputs(devices, machine.io, dt),
    cut: (machine) => { machine.supplyOff = state.cut(devices, machine.io); },
    after: (machine) => state.light(devices, machine.io),
    // a variable of the panel in words, for the variable table
    describe(variable) {
      const device = devices.find((d) => d.var === variable);
      return device ? `操作台：${device.name}${device.contact === 'nc' ? '（常闭）' : ''}` : null;
    },
  };
}
