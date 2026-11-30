// A line as a file: JSON with a version number, so that an older file still opens after the format
// changes. It holds the line, the operator panel and maybe a program in SCL (as a list of its
// lines). Reading only checks the shape; the builder and the panel check every value. No screen code.

export const FILE_VERSION = 1;
const LONGEST = 300000;    // characters of a file

// the line of the text a JSON error is at, if the browser tells
function errorLine(text, message) {
  const told = /line (\d+)/.exec(message);
  if (told) return Number(told[1]);
  const at = /position (\d+)/.exec(message);
  return at ? text.slice(0, Number(at[1])).split('\n').length : null;
}

// "frames": memory frames, the places a line's program remembers, drawn on the belt. pos and from
// name two arrays of that program: encoder pulses until the front of an item reaches the "zero"
// place, and which infeed it came from (0 = empty). A wrong shape means no frames.
function framesOf(raw) {
  const name = (value) => typeof value === 'string' && /^\w{1,40}$/.test(value);
  const good = raw && name(raw.pos) && name(raw.from) && /^Enc\d{1,2}$/.test(raw.encoder)
    && Number.isInteger(raw.zero?.part) && raw.zero.part >= 0 && Number.isFinite(raw.zero.at)
    && raw.size > 0 && raw.size <= 3
    && Array.isArray(raw.colours) && raw.colours.length > 0 && raw.colours.every((one) => /^#[0-9a-f]{6}$/i.test(one));
  return good ? raw : null;
}

// the text of a file -> { name, layout, panel, frames (or null), program (text or null) }; says in
// plain words what is wrong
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
    frames: framesOf(data.frames),
    program: program.trim() ? program : null,
  };
}
