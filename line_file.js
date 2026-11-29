// A line as a file: JSON with a version number, so that an older file still opens after the format
// changes. It holds the line, the operator panel and maybe a program in SCL (as a list of its
// lines). Reading only checks the shape; the builder and the panel check every value. No screen code.

export const FILE_VERSION = 1;
const LONGEST = 300000;    // characters of a file

// what is written into a file. variables: their names and meanings, for reading only (not read back)
export function makeFile({ name, layout, panel = [], program = null, variables = null }) {
  const supply = { ...layout.supply };
  delete supply.perBatch;    // the machine's own settings, not part of a line
  delete supply.pause;
  const file = { version: FILE_VERSION, name, layout: { ...layout, supply }, panel };
  if (variables) file.variables = variables;
  if (program) file.program = String(program).replaceAll('\r\n', '\n').split('\n');
  return file;
}

// a short value on one line, a long one spread out, so the file can be read and changed by hand
const oneLine = (value) => {
  if (Array.isArray(value)) return `[${value.map(oneLine).join(', ')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, x]) => x !== undefined);
    return entries.length ? `{ ${entries.map(([k, x]) => `${JSON.stringify(k)}: ${oneLine(x)}`).join(', ')} }` : '{}';
  }
  return JSON.stringify(value);
};
function spread(value, pad) {
  const short = oneLine(value);
  if (!value || typeof value !== 'object' || short.length + pad.length <= 100) return short;
  const inner = `${pad}  `;
  if (Array.isArray(value)) return `[\n${value.map((x) => inner + spread(x, inner)).join(',\n')}\n${pad}]`;
  const entries = Object.entries(value).filter(([, x]) => x !== undefined);
  return `{\n${entries.map(([k, x]) => `${inner}${JSON.stringify(k)}: ${spread(x, inner)}`).join(',\n')}\n${pad}}`;
}
export const fileText = (file) => `${spread(file, '')}\n`;

// the line of the text a JSON error is at, if the browser tells
function errorLine(text, message) {
  const told = /line (\d+)/.exec(message);
  if (told) return Number(told[1]);
  const at = /position (\d+)/.exec(message);
  return at ? text.slice(0, Number(at[1])).split('\n').length : null;
}

// the text of a file -> { name, layout, panel, program (text or null) }; says in plain words what is
// wrong
export function readLineFile(text) {
  if (typeof text !== 'string' || text.length > LONGEST) throw new Error('这个文件太大，读不了');
  const plain = text.replace(/^﻿/, '');
  let data;
  try {
    data = JSON.parse(plain);
  } catch (error) {
    const line = errorLine(plain, error.message);
    throw new Error(`文件写得不对${line ? `，在第 ${line} 行附近` : ''}（常见原因：多了或少了逗号、引号、括号）`);
  }
  if (!Number.isInteger(data?.version) || data.version < 1) throw new Error('文件里缺少 "version"（版本号）');
  if (data.version > FILE_VERSION) throw new Error(`这个文件是更新的网页做的（版本 ${data.version}），请先刷新网页`);
  if (!Array.isArray(data.layout?.parts) || !data.layout.parts.length) throw new Error('文件里缺少 "layout" 里的 "parts"（输送机清单）');
  const program = Array.isArray(data.program) ? data.program.join('\n') : typeof data.program === 'string' ? data.program : '';
  return {
    name: typeof data.name === 'string' ? data.name.slice(0, 60) : '',
    layout: data.layout,
    panel: Array.isArray(data.panel) ? data.panel : [],
    program: program.trim() ? program : null,
  };
}
