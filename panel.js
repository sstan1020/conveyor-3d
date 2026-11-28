// The SCL panel on screen: load a file, join the block to the variable table, switch programs.
// The file is read inside this browser only. Nothing is sent anywhere and the file text is not kept.
import { FbProgram } from 'app/scl';
import { blockPlaces, autoWiring, cleanWiring, createSclScan, fits, accepts } from 'app/wiring';

const EXAMPLE = './demo/FB_Demo_Line.scl?v=22';

function element(tag, text, className) {
  const out = document.createElement(tag);
  if (text !== undefined) out.textContent = text;
  if (className) out.className = className;
  return out;
}

function chooser(options, selected, onChange) {
  const select = element('select');
  for (const [value, text] of options) {
    const option = element('option', text);
    option.value = value;
    select.append(option);
  }
  select.value = selected;
  select.addEventListener('change', () => onChange(select.value));
  return select;
}

// table() = the variable table of the machine of the moment; useDemo() and useBlock(scan, name)
// switch the program; example: whether the example block fits this machine
export function createSclPanel({ panel, table, makeDemoScan, useDemo, useBlock, example: hasExample = true }) {
  let program = null;
  let places = null;
  let wiring = null;

  const status = element('div', '现在运行：演示逻辑', 'status');
  const actions = element('div', undefined, 'actions');
  const fileInput = element('input');
  fileInput.type = 'file';
  fileInput.multiple = true;
  fileInput.accept = '.scl,.udt,.txt';
  fileInput.hidden = true;
  const choose = element('button', '选择 .scl 文件');
  const example = element('button', '载入示例');
  const back = element('button', '换回演示逻辑');
  back.hidden = true;
  example.hidden = !hasExample;
  actions.append(choose, example, back, fileInput);
  const privacy = element('div', '文件只在你自己的浏览器里读取和运行，不会上传。', 'note');
  const message = element('div', undefined, 'error');
  message.hidden = true;
  const editor = element('div');
  panel.append(status, actions, privacy, message, editor);

  function showError(text) {
    message.textContent = text;
    message.hidden = false;
  }

  const storageKey = () => `sim3d-wiring:${program.name}`;

  function remember() {
    try { localStorage.setItem(storageKey(), JSON.stringify(wiring)); } catch { /* private window: not kept */ }
  }

  function recall() {
    try { return JSON.parse(localStorage.getItem(storageKey())); } catch { return null; }
  }

  // (re)start the block with the present wiring
  function start() {
    message.hidden = true;
    const driven = Object.keys(wiring.outputs).length;
    useBlock(createSclScan(program, wiring, makeDemoScan()), `${program.name} V${program.version}`);
    status.textContent = driven
      ? `现在运行：${program.name} V${program.version}（它控制 ${driven} 个输出，其余由演示逻辑控制）`
      : `${program.name} V${program.version} 在运行，但还没有输出接到机器，请在下面接线。`;
    back.hidden = false;
  }

  function wiringChanged() {
    remember();
    start();
    draw();
  }

  function draw() {
    editor.textContent = '';
    if (!program) return;
    const io = table();
    const signals = [...Object.keys(io.inputs), ...Object.keys(io.outputs)];
    const valueOf = (name) => (name in io.inputs ? io.inputs[name] : io.outputs[name]);

    editor.append(element('h2', '机器的输出 ← 由谁控制'));
    for (const machineName of Object.keys(io.outputs)) {
      const options = [['', '演示逻辑'], ...places.outputs.filter((p) => fits(machineName, p)).map((p) => [p.path, `FB: ${p.label}`])];
      const row = element('label', undefined, 'wire');
      row.append(element('code', machineName), chooser(options, wiring.outputs[machineName] ?? '', (path) => {
        if (path) wiring.outputs[machineName] = path;
        else delete wiring.outputs[machineName];
        wiringChanged();
      }));
      editor.append(row);
    }

    editor.append(element('h2', 'FB 的输入 ← 接什么'));
    for (const place of places.inputs) {
      const source = wiring.inputs[place.path];
      const row = element('div', undefined, 'wire');
      const options = [['', '固定值'], ...signals.filter((name) => accepts(place, valueOf(name))).map((name) => [name, name])];
      row.append(element('code', place.label), chooser(options, source?.from ?? '', (from) => {
        if (from) wiring.inputs[place.path] = { from, not: false };
        else delete wiring.inputs[place.path];
        wiringChanged();
      }));

      const extra = element('span', undefined, 'extra');
      if (source?.from !== undefined) {
        if (place.kind === 'bool') {
          const box = element('input');
          box.type = 'checkbox';
          box.checked = source.not;
          box.addEventListener('change', () => { source.not = box.checked; wiringChanged(); });
          extra.append(box, '取反');
        }
      } else {
        const value = source ? source.value : place.start;
        const field = element('input');
        if (place.kind === 'bool') {
          field.type = 'checkbox';
          field.checked = Boolean(value);
          field.addEventListener('change', () => { wiring.inputs[place.path] = { value: field.checked }; wiringChanged(); });
          extra.append(field, '开');
        } else if (place.kind === 'string') {
          field.type = 'text';
          field.value = value;
          field.addEventListener('change', () => { wiring.inputs[place.path] = { value: field.value }; wiringChanged(); });
          extra.append(field);
        } else {
          field.type = 'number';
          field.value = value;
          field.step = place.kind === 'real' ? 'any' : '1';
          field.addEventListener('change', () => {
            if (field.value === '') delete wiring.inputs[place.path];
            else wiring.inputs[place.path] = { value: Number(field.value) };
            wiringChanged();
          });
          extra.append(field);
        }
      }
      row.append(extra);
      editor.append(row);
    }

    if (places.notWirable.length) {
      editor.append(element('div', `这些接不了（数组或特殊类型），保持起始值：${places.notWirable.join('、')}`, 'note'));
    }
    editor.append(element('div', '改了接线或数值后，FB 从头开始运行。', 'note'));
  }

  function load(text) {
    let next;
    let nextPlaces;
    try {
      next = FbProgram.compile(text);
      nextPlaces = blockPlaces(next);
    } catch (error) {
      showError(`读不了这个程序：${error.message}`);
      return;
    }
    program = next;
    places = nextPlaces;
    const saved = recall();
    wiring = saved ? cleanWiring(saved, places, table()) : autoWiring(places, table());
    start();
    draw();
  }

  choose.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const texts = await Promise.all([...fileInput.files].map((file) => file.text()));
    fileInput.value = '';
    if (!texts.length) return;
    // files with only types go first, the file with the block goes last
    const clean = texts.map((text) => text.replace(/^﻿/, ''));
    const hasBlock = (text) => /^\s*FUNCTION_BLOCK\b/m.test(text);
    if (clean.filter(hasBlock).length > 1) { showError('一次只能载入一个 FB（可以同时选它用到的类型文件）。'); return; }
    load([...clean.filter((t) => !hasBlock(t)), ...clean.filter(hasBlock)].join('\n'));
  });

  example.addEventListener('click', async () => {
    try {
      const response = await fetch(EXAMPLE);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      load(await response.text());
    } catch (error) {
      showError(`示例没载入：${error.message}`);
    }
  });

  back.addEventListener('click', () => {
    program = null;
    useDemo();
    status.textContent = '现在运行：演示逻辑';
    back.hidden = true;
    message.hidden = true;
    draw();
  });

  // the machine or its variables changed: keep what still fits and join new names by themselves.
  // restart: the block starts again, as after any change of wiring (also when nothing changed)
  function refresh(restart) {
    if (!program) {
      draw();
      return false;
    }
    const kept = cleanWiring(wiring, places, table());
    const fresh = autoWiring(places, table());
    const next = { inputs: { ...fresh.inputs, ...kept.inputs }, outputs: { ...fresh.outputs, ...kept.outputs } };
    const changed = JSON.stringify(next) !== JSON.stringify(wiring);
    wiring = next;
    if (changed || restart) start();
    draw();
    return true;
  }

  return {
    chooseFile: () => fileInput.click(),
    refresh,
    programFailed(error) {
      status.textContent = '程序出错，整条线已停。改好后重新载入，或换回演示逻辑。';
      showError(`运行出错：${error.message}`);
    },
  };
}
