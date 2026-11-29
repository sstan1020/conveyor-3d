// SCL reader and runner (S7-1500 subset). No screen code and no 3D here.
// Translated from the C# reader of the old simulator.
// Values: integers = BigInt, REAL = number, BOOL = boolean, struct = Map (lower case keys), array = SclArray.

// ===================================================================== lexer

const KEYWORDS = new Set((
  'IF THEN ELSIF ELSE END_IF FOR TO BY DO END_FOR WHILE END_WHILE REPEAT UNTIL END_REPEAT CASE OF END_CASE ' +
  'EXIT CONTINUE RETURN GOTO AND OR XOR NOT MOD DIV TRUE FALSE NULL BEGIN END_REGION').split(' '));
const TYPED = new Set('T TIME LT LTIME DINT INT UINT UDINT REAL LREAL BYTE WORD DWORD USINT SINT BOOL B W DW'.split(' '));
const TWO = new Set([':=', '?=', '+=', '-=', '*=', '/=', '=>', '<=', '>=', '<>', '**', '..']);

const isLetter = (c) => c !== undefined && /\p{L}/u.test(c);
const isDigit = (c) => c !== undefined && c >= '0' && c <= '9';
const isWord = (c) => isLetter(c) || isDigit(c) || c === '_';

// T#500MS, T#1S, T#1M30S -> milliseconds
export function timeMs(text) {
  const negative = text.startsWith('-');
  const s = text.replace(/^-+/, '').toLowerCase();
  let ms = 0;
  let i = 0;
  while (i < s.length) {
    let j = i;
    while (j < s.length && (isDigit(s[j]) || s[j] === '.')) j++;
    if (j === i) break;
    const value = Number(s.slice(i, j));
    let k = j;
    while (k < s.length && isLetter(s[k])) k++;
    const unit = s.slice(j, k);
    ms += value * (unit === 'd' ? 864e5 : unit === 'h' ? 36e5 : unit === 'm' ? 6e4 : unit === 's' ? 1e3 : 1);
    i = k;
    if (s[i] === '_') i++;
  }
  return negative ? -ms : ms;
}

function radixValue(digits, radix) {
  let value = 0n;
  for (const c of digits.replace(/_/g, '')) {
    const d = parseInt(c, radix);
    if (Number.isNaN(d)) throw new SclError(`bad digit "${c}" in a base ${radix} number`, 0);
    value = value * BigInt(radix) + BigInt(d);
  }
  return value;
}

export function tokenize(source) {
  const src = source.replace(/^﻿+/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const out = [];
  const n = src.length;
  let i = 0;
  let line = 1;
  const add = (k, v, loc = false, quoted = false) => {
    const token = { k, v, line, loc, quoted };
    out.push(token);
    return token;
  };
  while (i < n) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (c === ' ' || c === '\t') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '(' && src[i + 1] === '*') {
      let e = src.indexOf('*)', i + 2);
      if (e < 0) e = n - 2;
      for (let j = i; j < e; j++) if (src[j] === '\n') line++;
      i = e + 2;
      continue;
    }
    if (c === '{') {
      const start = i;
      let depth = 0;
      do {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') depth--;
        else if (src[i] === '\n') line++;
        i++;
      } while (i < n && depth > 0);
      add('attr', src.slice(start, i));
      continue;
    }
    if (c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== "'") j++;
      add('str', src.slice(i + 1, j));
      i = j + 1;
      continue;
    }
    if (c === '"') {
      const e = src.indexOf('"', i + 1);
      if (e < 0) throw new SclError('a quoted name is not closed', line);
      add('id', src.slice(i + 1, e), false, true);
      i = e + 1;
      continue;
    }
    if (c === '#') {
      let j = i + 1;
      if (src[j] === '"') {
        const e = src.indexOf('"', j + 1);
        add('id', src.slice(j + 1, e), true);
        i = e + 1;
        continue;
      }
      while (j < n && isWord(src[j])) j++;
      add('id', src.slice(i + 1, j), true);
      i = j;
      continue;
    }
    if (isDigit(c)) {
      let j = i;
      while (j < n && (isDigit(src[j]) || src[j] === '_')) j++;
      if (src[j] === '#') {
        let e = j + 1;
        while (e < n && /[0-9a-fA-F_]/.test(src[e])) e++;
        const radix = Number(src.slice(i, j).replace(/_/g, ''));
        add('num', '').num = radixValue(src.slice(j + 1, e), radix);
        i = e;
        continue;
      }
      let real = false;
      if (src[j] === '.' && isDigit(src[j + 1])) {
        real = true;
        j++;
        while (j < n && isDigit(src[j])) j++;
        if ((src[j] === 'e' || src[j] === 'E') && (isDigit(src[j + 1]) || src[j + 1] === '-' || src[j + 1] === '+')) {
          j += 2;
          while (j < n && isDigit(src[j])) j++;
        }
      }
      const text = src.slice(i, j).replace(/_/g, '');
      add('num', text).num = real ? Number(text) : BigInt(text);
      i = j;
      continue;
    }
    if (isLetter(c) || c === '_') {
      let j = i;
      while (j < n && isWord(src[j])) j++;
      const word = src.slice(i, j);
      const upper = word.toUpperCase();
      if (src[j] === '#' && TYPED.has(upper)) {
        let e = j + 1;
        if (src[e] === '-') e++;
        while (e < n && (isWord(src[e]) || src[e] === '.' || src[e] === ':' || src[e] === '#')) e++;
        add('lit', src.slice(j + 1, e)).litType = upper;
        i = e;
        continue;
      }
      if (upper === 'REGION') { while (i < n && src[i] !== '\n') i++; continue; }
      if (KEYWORDS.has(upper)) add('kw', upper);
      else add('id', word);
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (TWO.has(two)) { add('op', two); i += 2; continue; }
    add('op', c);
    i++;
  }
  out.push({ k: 'eof', v: '', line });
  return out;
}

export class SclError extends Error {
  constructor(message, line) {
    super(line ? `${message} [SCL line ${line}]` : message);
    this.line = line;
  }
}

// ===================================================================== parser

const PRECEDENCE = {
  OR: 1, XOR: 2, AND: 3, '=': 4, '<>': 4, '<': 5, '>': 5, '<=': 5, '>=': 5,
  '+': 6, '-': 6, '*': 7, '/': 7, MOD: 7, DIV: 7, '**': 8,
};

class Parser {
  constructor(tokens, udts = new Map()) {
    this.t = tokens;
    this.p = 0;
    this.udts = udts;    // the named types, shared by all files of one program
  }

  get cur() { return this.t[this.p]; }
  at(o) { return this.t[Math.min(this.p + o, this.t.length - 1)]; }
  next() {
    if (this.cur.k === 'eof') throw this.err('the file ends too early');
    return this.t[this.p++];
  }
  isOp(v, o = 0) { const x = this.at(o); return x.k === 'op' && x.v === v; }
  isKw(v, o = 0) { const x = this.at(o); return x.k === 'kw' && x.v === v; }
  isId(v, o = 0) { const x = this.at(o); return x.k === 'id' && !x.loc && x.v.toUpperCase() === v; }
  err(message) { return new SclError(`SCL parse error: ${message} (at "${this.cur.v}")`, this.cur.line); }
  eatOp(v) { if (!this.isOp(v)) throw this.err('expected ' + v); return this.t[this.p++]; }
  eatKw(v) { if (!this.isKw(v)) throw this.err('expected ' + v); return this.t[this.p++]; }
  eatId(v) { if (!this.isId(v)) throw this.err('expected ' + v); return this.t[this.p++]; }

  // ----- declarations

  // one file: its named types, and its function blocks added to `blocks`
  parseFile(blocks) {
    while (this.cur.k !== 'eof') {
      if (this.isId('TYPE')) this.parseTypeBlock();
      else if (this.isId('FUNCTION_BLOCK')) {
        const block = this.parseHeader();
        block.body = this.parseBody();
        if (this.isId('END_FUNCTION_BLOCK')) this.p++;
        blocks.push(block);
      } else if (this.isId('ORGANIZATION_BLOCK') || this.isId('FUNCTION')) {
        throw this.err(`${this.cur.v.toUpperCase()} cannot be read: only FUNCTION_BLOCK (call the blocks from one main FUNCTION_BLOCK)`);
      } else if (this.isId('DATA_BLOCK')) {
        while (this.cur.k !== 'eof' && !this.isId('END_DATA_BLOCK')) this.p++;    // data blocks are passed over
        if (this.cur.k !== 'eof') this.p++;
      } else if (blocks.length === 0) {
        throw this.err('expected FUNCTION_BLOCK');
      } else this.p++;    // whatever follows a block is passed over
    }
  }

  parseTypeBlock() {
    this.p++;
    while (this.cur.k === 'attr') this.p++;
    const typeName = this.next().v;
    while (this.cur.k === 'attr') this.p++;
    if (this.isId('VERSION')) { this.p++; this.eatOp(':'); this.p++; }
    const type = this.parseType('TYPE', []);
    type.name = typeName;    // a named type remembers its name, so TypeOf can tell it
    if (this.isOp(';')) this.p++;
    this.eatId('END_TYPE');
    this.udts.set(typeName.toLowerCase(), type);
  }

  parseHeader() {
    this.eatId('FUNCTION_BLOCK');
    const fb = { name: this.next().v, version: '', sections: [] };
    while (!this.isKw('BEGIN')) {
      if (this.cur.k === 'attr') { this.p++; continue; }
      if (this.isId('VERSION')) {
        this.p++;
        this.eatOp(':');
        fb.version = this.cur.k === 'num' && this.cur.v === '' ? String(this.cur.num) : this.cur.v;
        this.p++;
        continue;
      }
      if (this.cur.k === 'id' && this.cur.v.toUpperCase().startsWith('VAR')) { fb.sections.push(this.parseSection()); continue; }
      throw this.err('unexpected token in declarations');
    }
    this.eatKw('BEGIN');
    return fb;
  }

  parseSection() {
    const section = { kind: this.next().v.toUpperCase(), mods: [], vars: [] };
    while (this.cur.k === 'id' && ['RETAIN', 'NON_RETAIN', 'CONSTANT', 'DB_SPECIFIC'].some((word) => this.isId(word))) {
      section.mods.push(this.next().v.toUpperCase());
    }
    while (!this.isId('END_VAR')) section.vars.push(...this.parseDecl(section.kind, section.mods));
    this.p++;
    return section;
  }

  parseDecl(section, mods) {
    const names = [];
    let attrs = '';
    for (;;) {
      names.push(this.next().v);
      while (this.cur.k === 'attr') attrs += this.next().v;
      if (this.isOp(',')) { this.p++; continue; }
      break;
    }
    this.eatOp(':');
    const type = this.parseType(section, mods);
    let init = null;
    let aggregate = false;
    let aggList = null;
    if (this.isOp(':=')) {
      this.p++;
      if (this.isOp('(') && type.kind === 'struct') {
        const save = this.p;
        try {
          this.p++;
          aggList = [];
          for (;;) {
            aggList.push(this.parseExpr(1));
            if (this.isOp(',')) { this.p++; continue; }
            break;
          }
          this.eatOp(')');
        } catch {
          this.p = save;
          aggList = null;
          this.skipBalanced();
        }
        aggregate = true;
      } else if (this.isOp('(') || this.isOp('[')) {
        this.skipBalanced();
        aggregate = true;
      } else {
        init = this.parseExpr(1);
      }
    }
    this.eatOp(';');
    return names.map((name) => ({ name, key: name.toLowerCase(), section, mods, attrs, type, init, aggregate, aggList }));
  }

  skipBalanced() {
    let depth = 0;
    do {
      const x = this.next();
      if (x.k === 'op' && (x.v === '(' || x.v === '[')) depth++;
      else if (x.k === 'op' && (x.v === ')' || x.v === ']')) depth--;
    } while (depth > 0 && this.cur.k !== 'eof');
  }

  parseType(section, mods) {
    if (this.isId('REF_TO')) { this.p++; return { kind: 'ref', elem: this.parseType(section, mods) }; }
    if (this.isId('STRUCT')) {
      this.p++;
      const type = { kind: 'struct', members: [] };
      while (!this.isId('END_STRUCT')) type.members.push(...this.parseDecl(section, mods));
      this.p++;
      return type;
    }
    if (this.isId('ARRAY')) {
      this.p++;
      this.eatOp('[');
      const lo = this.parseExpr(1);
      this.eatOp('..');
      const hi = this.parseExpr(1);
      if (this.isOp(',')) throw this.err('multi-dimensional arrays are not supported');
      this.eatOp(']');
      this.eatKw('OF');
      return { kind: 'array', lo, hi, elem: this.parseType(section, mods) };
    }
    const nameToken = this.next();
    const udt = nameToken.quoted ? this.udts.get(nameToken.v.toLowerCase()) : undefined;
    if (udt) return udt;
    if (this.isOp('[')) this.skipBalanced();
    // a quoted name may be a type or a block that comes later: filled in once everything is read
    return { kind: 'base', name: nameToken.v, quoted: nameToken.quoted };
  }

  // ----- expressions

  parseExpr(minPrecedence = 1) {
    let a = this.parseUnary();
    for (;;) {
      const token = this.cur;
      let op = null;
      if (token.k === 'kw' && ['OR', 'XOR', 'AND', 'MOD', 'DIV'].includes(token.v)) op = token.v;
      else if (token.k === 'op' && Object.hasOwn(PRECEDENCE, token.v)) op = token.v;
      else if (token.k === 'op' && token.v === '&') op = 'AND';
      if (op === null) break;
      const precedence = PRECEDENCE[op];
      if (precedence < minPrecedence) break;
      this.p++;
      const b = this.parseExpr(op === '**' ? precedence : precedence + 1);
      a = { k: 'bin', op, a, b, line: token.line };
    }
    return a;
  }

  parseUnary() {
    if (this.isOp('-')) { const { line } = this.next(); return { k: 'un', op: '-', a: this.parseUnary(), line }; }
    if (this.isOp('+')) { this.p++; return this.parseUnary(); }
    if (this.isKw('NOT')) { const { line } = this.next(); return { k: 'un', op: 'NOT', a: this.parseUnary(), line }; }
    return this.parsePrimary();
  }

  parsePrimary() {
    const token = this.cur;
    const { line } = token;
    if (token.k === 'num') { this.p++; return { k: 'num', value: token.num, line }; }
    if (token.k === 'str') { this.p++; return { k: 'str', value: token.v, line }; }
    if (token.k === 'lit') { this.p++; return { k: 'lit', type: token.litType, text: token.v, line }; }
    if (token.k === 'kw' && (token.v === 'TRUE' || token.v === 'FALSE')) { this.p++; return { k: 'bool', value: token.v === 'TRUE', line }; }
    if (token.k === 'kw' && token.v === 'NULL') { this.p++; return { k: 'null', line }; }
    if (this.isOp('(')) {
      this.p++;
      const inner = this.parseExpr(1);
      this.eatOp(')');
      return inner;
    }
    if (token.k === 'id') {
      if (!token.loc && !token.quoted && this.isOp('(', 1)) {
        this.p++;
        return { k: 'call', name: token.v, args: this.parseArgs(), line };
      }
      return this.parseVar();
    }
    throw this.err('unexpected token in expression');
  }

  parseVar() {
    const token = this.next();
    const v = { k: 'var', name: token.v, key: token.v.toLowerCase(), loc: token.loc, quoted: token.quoted, sel: [], wholeDeref: false, line: token.line };
    for (;;) {
      if (this.isOp('.')) { this.p++; v.sel.push({ field: this.next().v.toLowerCase() }); continue; }
      if (this.isOp('[')) {
        this.p++;
        v.sel.push({ index: this.parseExpr(1) });
        if (this.isOp(',')) throw this.err('multi-dimensional arrays are not supported');
        this.eatOp(']');
        continue;
      }
      if (this.isOp('^')) {
        this.p++;
        v.wholeDeref = v.sel.length === 0 && !this.isOp('.') && !this.isOp('[');
        continue;
      }
      break;
    }
    return v;
  }

  parseArgs() {
    this.eatOp('(');
    const args = [];
    while (!this.isOp(')')) {
      const token = this.cur;
      if ((token.k === 'id' || token.k === 'kw') && (this.isOp(':=', 1) || this.isOp('=>', 1))) {
        const dir = this.at(1).v;
        this.p += 2;
        args.push({ name: token.v, dir, e: this.parseExpr(1) });
      } else {
        args.push({ name: null, dir: ':=', e: this.parseExpr(1) });
      }
      if (this.isOp(',')) this.p++;
    }
    this.eatOp(')');
    return args;
  }

  // ----- statements

  parseBody() { return this.parseStatements(() => this.isId('END_FUNCTION_BLOCK') || this.cur.k === 'eof'); }

  parseStatements(stop) {
    const list = [];
    while (!stop() && this.cur.k !== 'eof') {
      const s = this.parseStatement();
      if (s) list.push(s);
    }
    return list;
  }

  endStatement() { if (this.isOp(';')) this.p++; }

  labelAhead() {
    let q = this.p;
    while (q < this.t.length && !(this.t[q].k === 'op' && [':', ';', ':='].includes(this.t[q].v))) q++;
    return q < this.t.length && this.t[q].v === ':';
  }

  parseStatement() {
    const token = this.cur;
    const { line } = token;
    if (this.isOp(';')) { this.p++; return null; }
    if (token.k === 'kw') {
      switch (token.v) {
        case 'END_REGION': this.p++; return null;
        case 'IF': {
          this.p++;
          const s = { k: 'if', branches: [], otherwise: null, line };
          const stop = () => this.isKw('ELSIF') || this.isKw('ELSE') || this.isKw('END_IF');
          let condition = this.parseExpr(1);
          this.eatKw('THEN');
          s.branches.push({ condition, body: this.parseStatements(stop) });
          while (this.isKw('ELSIF')) {
            this.p++;
            condition = this.parseExpr(1);
            this.eatKw('THEN');
            s.branches.push({ condition, body: this.parseStatements(stop) });
          }
          if (this.isKw('ELSE')) { this.p++; s.otherwise = this.parseStatements(stop); }
          this.eatKw('END_IF');
          this.endStatement();
          return s;
        }
        case 'FOR': {
          this.p++;
          const v = this.parseVar();
          this.eatOp(':=');
          const from = this.parseExpr(1);
          this.eatKw('TO');
          const to = this.parseExpr(1);
          let by = null;
          if (this.isKw('BY')) { this.p++; by = this.parseExpr(1); }
          this.eatKw('DO');
          const body = this.parseStatements(() => this.isKw('END_FOR'));
          this.eatKw('END_FOR');
          this.endStatement();
          return { k: 'for', v, from, to, by, body, line };
        }
        case 'WHILE': {
          this.p++;
          const condition = this.parseExpr(1);
          this.eatKw('DO');
          const body = this.parseStatements(() => this.isKw('END_WHILE'));
          this.eatKw('END_WHILE');
          this.endStatement();
          return { k: 'while', condition, body, line };
        }
        case 'REPEAT': {
          this.p++;
          const body = this.parseStatements(() => this.isKw('UNTIL'));
          this.eatKw('UNTIL');
          const condition = this.parseExpr(1);
          this.eatKw('END_REPEAT');
          this.endStatement();
          return { k: 'repeat', condition, body, line };
        }
        case 'CASE': {
          this.p++;
          const selector = this.parseExpr(1);
          this.eatKw('OF');
          const s = { k: 'case', selector, arms: [], otherwise: null, line };
          const isLabel = () => this.cur.k === 'num' || (this.isOp('-') && this.at(1).k === 'num');
          while (!this.isKw('END_CASE')) {
            if (this.isKw('ELSE')) { this.p++; s.otherwise = this.parseStatements(() => this.isKw('END_CASE')); break; }
            const arm = { labels: [], body: null };
            for (;;) {
              const lo = this.parseExpr(1);
              let hi = lo;
              if (this.isOp('..')) { this.p++; hi = this.parseExpr(1); }
              arm.labels.push([lo, hi]);
              if (this.isOp(',')) { this.p++; continue; }
              break;
            }
            this.eatOp(':');
            arm.body = this.parseStatements(() => this.isKw('END_CASE') || this.isKw('ELSE') || (isLabel() && this.labelAhead()));
            s.arms.push(arm);
          }
          this.eatKw('END_CASE');
          this.endStatement();
          return s;
        }
        case 'EXIT': this.p++; this.endStatement(); return { k: 'exit', line };
        case 'CONTINUE': this.p++; this.endStatement(); return { k: 'continue', line };
        case 'RETURN': this.p++; this.endStatement(); return { k: 'return', line };
        case 'GOTO': {
          this.p++;
          const label = this.next().v.toLowerCase();
          this.endStatement();
          return { k: 'goto', label, line };
        }
        default: throw this.err('unexpected keyword');
      }
    }
    if (token.k === 'id' && !token.loc && !token.quoted && this.isOp(':', 1)) {
      this.p += 2;
      return { k: 'label', label: token.v.toLowerCase(), line };
    }
    if (token.k === 'id') {
      if (!token.loc && !token.quoted && this.isOp('(', 1)) {
        this.p++;
        const args = this.parseArgs();
        this.endStatement();
        return { k: 'callstatement', name: token.v, args, line };
      }
      const target = this.parseVar();
      if (this.isOp('(')) {
        const args = this.parseArgs();
        this.endStatement();
        return { k: 'instancecall', target, args, line };
      }
      const op = this.cur;
      if (op.k === 'op' && [':=', '?=', '+=', '-=', '*=', '/='].includes(op.v)) {
        this.p++;
        const e = this.parseExpr(1);
        this.endStatement();
        return { k: 'assign', target, op: op.v, e, line };
      }
      throw this.err('expected := or a call');
    }
    throw this.err('unexpected token');
  }
}

// ===================================================================== values

export class SclArray {
  constructor(lo, items, snap = null) {
    this.lo = lo;            // first index (number)
    this.a = items;
    this.snap = snap;        // data written by Serialize
  }
}

const isStruct = (v) => v instanceof Map;
const isNumber = (v) => typeof v === 'bigint' || typeof v === 'number';
const ownKeys = (struct) => [...struct.keys()].filter((key) => !key.startsWith('$'));

function toLong(v) {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new TypeError('number is not finite');
    return BigInt(Math.trunc(v));
  }
  if (typeof v === 'boolean') return v ? 1n : 0n;
  throw new TypeError('number expected, got ' + (v === null ? 'null' : typeof v));
}

function toDouble(v) {
  if (typeof v === 'bigint' || typeof v === 'number' || typeof v === 'boolean') return Number(v);
  throw new TypeError('number expected, got ' + (v === null ? 'null' : typeof v));
}

const truthy = (v) => (typeof v === 'boolean' ? v : toLong(v) !== 0n);

function roundHalfEven(x) {
  const floor = Math.floor(x);
  const rest = x - floor;
  if (rest < 0.5) return floor;
  if (rest > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

export function copyValue(v) {
  if (isStruct(v)) {
    const out = new Map();
    for (const [key, value] of v) out.set(key, copyValue(value));
    return out;
  }
  if (v instanceof SclArray) return new SclArray(v.lo, v.a.map(copyValue), v.snap === null ? null : copyValue(v.snap));
  return v;
}

function zeroInto(struct) {
  for (const key of ownKeys(struct)) {
    const v = struct.get(key);
    if (isStruct(v)) zeroInto(v);
    else if (typeof v === 'bigint') struct.set(key, 0n);
    else if (typeof v === 'number') struct.set(key, 0);
    else if (typeof v === 'boolean') struct.set(key, false);
  }
}

function copyInto(target, source) {
  for (const [key, value] of source) {
    const old = target.get(key);
    if (isStruct(value) && isStruct(old)) copyInto(old, value);
    else if (value instanceof SclArray && old instanceof SclArray) {
      old.snap = value.snap;
      for (let i = 0; i < value.a.length && i < old.a.length; i++) {
        if (isStruct(value.a[i]) && isStruct(old.a[i])) copyInto(old.a[i], value.a[i]);
        else old.a[i] = value.a[i];
      }
    } else target.set(key, value);
  }
}

function isZero(v) {
  if (v === null || v === undefined) return true;
  if (typeof v === 'boolean') return !v;
  if (typeof v === 'bigint') return v === 0n;
  if (typeof v === 'number') return v === 0;
  if (v instanceof SclArray) return v.a.every(isZero) && isZero(v.snap);
  if (isStruct(v)) return ownKeys(v).every((key) => isZero(v.get(key)));
  return false;
}

const snapEqual = (a, b) => (isZero(a) && isZero(b)) || (a !== null && b !== null && equal(a, b));

function equal(l, r) {
  if (l === null || r === null) return l === null && r === null;
  if (typeof l === 'boolean' && typeof r === 'boolean') return l === r;
  if (typeof l === 'string' && typeof r === 'string') return l === r;
  if (typeof l === 'bigint' && typeof r === 'bigint') return l === r;
  if (isNumber(l) && isNumber(r)) return toDouble(l) === toDouble(r);
  if (l instanceof SclArray && r instanceof SclArray) {
    if (l.a.length !== r.a.length) return false;
    for (let i = 0; i < l.a.length; i++) if (!equal(l.a[i], r.a[i])) return false;
    return snapEqual(l.snap, r.snap);
  }
  if (isStruct(l) && isStruct(r)) return ownKeys(l).every((key) => r.has(key) && equal(l.get(key), r.get(key)));
  return l === r;
}

function compare(l, r) {
  const a = typeof l === 'bigint' && typeof r === 'bigint' ? l : toDouble(l);
  const b = typeof l === 'bigint' && typeof r === 'bigint' ? r : toDouble(r);
  return a < b ? -1 : a > b ? 1 : 0;
}

function arithmetic(op, l, r, line) {
  if (typeof l === 'bigint' && typeof r === 'bigint') {
    switch (op) {
      case '+': return l + r;
      case '-': return l - r;
      case '*': return l * r;
      case '/': case 'DIV': if (r === 0n) throw new SclError('division by zero', line); return l / r;
      case 'MOD': if (r === 0n) throw new SclError('division by zero', line); return l % r;
      case '**': return BigInt(Math.trunc(Math.pow(Number(l), Number(r))));
      default: break;
    }
  }
  const x = toDouble(l);
  const y = toDouble(r);
  switch (op) {
    case '+': return x + y;
    case '-': return x - y;
    case '*': return x * y;
    case '/': return x / y;
    case 'DIV': return toLong(x / y);
    case 'MOD': return x % y;
    case '**': return Math.pow(x, y);
    default: throw new SclError('operator ' + op, line);
  }
}

const INT_TYPES = /^(u?s?d?l?int|byte|word|dword|lword|time|ltime)$/;

// the built-in blocks: their members and start values
function systemBlock(name) {
  const make = (type, members) => new Map([...Object.entries(members), ['$type', type]]);
  switch (name) {
    case 'ton_time': case 'ton': return make('TON', { in: false, pt: 0n, q: false, et: 0n, $start: -1 });
    case 'tof_time': case 'tof': return make('TOF', { in: false, pt: 0n, q: false, et: 0n, $start: -1 });
    case 'tp_time': case 'tp': return make('TP', { in: false, pt: 0n, q: false, et: 0n, $start: -1, $in: false });
    case 'tonr_time': case 'tonr': return make('TONR', { in: false, r: false, pt: 0n, q: false, et: 0n, $acc: 0, $last: -1, $in: false });
    case 'ctu_int': case 'ctu_dint': case 'ctu': return make('CTU', { cu: false, r: false, pv: 0n, qu: false, cv: 0n, $cu: false });
    case 'ctd_int': case 'ctd': return make('CTD', { cd: false, ld: false, pv: 0n, qd: false, cv: 0n, $cd: false });
    case 'ctud_int': case 'ctud': return make('CTUD', { cu: false, cd: false, r: false, ld: false, pv: 0n, qu: false, qd: false, cv: 0n, $cu: false, $cd: false });
    case 'r_trig': return make('R_TRIG', { clk: false, q: false, m: false });
    case 'f_trig': return make('F_TRIG', { clk: false, q: false, m: false });
    default: return null;
  }
}

// ===================================================================== program

// the blocks a declared type holds instances of (also inside structs and arrays)
function blocksIn(type, found, seen = new Set()) {
  if (!type || seen.has(type)) return found;
  seen.add(type);
  if (type.kind === 'fb') found.add(type.fb);
  else if (type.kind === 'struct') for (const member of type.members) blocksIn(member.type, found, seen);
  else if (type.kind === 'array' || type.kind === 'ref') blocksIn(type.elem, found, seen);
  return found;
}

// names used before they were read are filled in: a named type, or a block used as an instance
function link(udts, programs) {
  const blocks = new Map(programs.map((p) => [p.name.toLowerCase(), p]));
  const done = new Set();
  const fill = (type) => {
    if (done.has(type)) return;
    done.add(type);
    if (type.kind === 'base' && type.quoted) {
      const udt = udts.get(type.name.toLowerCase());
      if (udt) { fill(udt); Object.assign(type, udt); return; }
      const block = blocks.get(type.name.toLowerCase());
      if (block) { type.kind = 'fb'; type.fb = block; }
    } else if (type.kind === 'struct') for (const member of type.members) fill(member.type);
    else if (type.kind === 'array' || type.kind === 'ref') fill(type.elem);
  };
  for (const udt of udts.values()) fill(udt);
  for (const program of programs) for (const d of program.decls) fill(d.type);
}

// a call whose block is not there is told when the files are loaded, not first while running
function checkCalls(programs) {
  const typeOf = (program, target) => {
    let type = program.vars.get(target.key)?.type;
    for (const sel of target.sel) {
      type = sel.field === undefined ? type?.elem : type?.kind === 'struct' ? type.members.find((m) => m.key === sel.field)?.type : undefined;
    }
    return type;
  };
  for (const program of programs) {
    const visit = (node) => {
      if (Array.isArray(node)) { node.forEach(visit); return; }
      if (!node || typeof node !== 'object') return;
      if (node.k === 'instancecall') {
        const type = typeOf(program, node.target);
        if (type?.kind === 'base' && type.quoted) {
          throw new SclError(`${program.name} 要调用 FB "${type.name}"：请把它的文件一起选上`, node.line);
        }
        if (!program.vars.has(node.target.key)) {
          throw new SclError(`${program.name} 调用了 "${node.target.name}"，它不是本块声明的实例（全局背景 DB 还读不了，请在主 FB 的 VAR 里声明实例）`, node.line);
        }
      }
      for (const value of Object.values(node)) visit(value);
    };
    visit(program.body);
  }
}

// the main block: the one no other block uses. Its list of used blocks, directly and further down.
function mainBlock(programs) {
  const uses = new Map(programs.map((p) => {
    const found = new Set();
    for (const d of p.decls) blocksIn(d.type, found);
    return [p, found];
  }));
  const walk = (program, path, reached) => {
    if (path.includes(program)) throw new SclError(`the blocks hold each other in a circle: ${[...path, program].map((p) => p.name).join(' -> ')}`);
    for (const used of uses.get(program)) {
      reached.add(used);
      walk(used, [...path, program], reached);
    }
    return reached;
  };
  for (const program of programs) walk(program, [], new Set());
  const taken = new Set([...uses.values()].flatMap((set) => [...set]));
  const tops = programs.filter((p) => !taken.has(p));
  if (tops.length !== 1) {
    throw new SclError(`有 ${tops.length} 个 FB 没有被别的 FB 调用（${tops.map((p) => p.name).join('、')}）。需要一个主 FB：在 VAR 里声明它们并调用`);
  }
  tops[0].calls = [...walk(tops[0], [], new Set())].map((p) => p.name);
  return tops[0];
}

export class FbProgram {
  static compile(text) {
    return FbProgram.compileFiles([{ name: '', text }]);
  }

  // files: { name, text } each; they may hold types and any number of function blocks. Returns the
  // main block; the others are the ones it declares instances of.
  static compileFiles(files) {
    const udts = new Map();
    const parsed = [];
    for (const file of files) {
      try {
        new Parser(tokenize(file.text), udts).parseFile(parsed);
      } catch (error) {
        if (files.length > 1 && file.name) error.message = `${file.name}: ${error.message}`;
        throw error;
      }
    }
    if (parsed.length === 0) throw new SclError('no FUNCTION_BLOCK found');
    const names = new Set();
    const programs = parsed.map((block) => {
      if (names.has(block.name.toLowerCase())) throw new SclError(`the block ${block.name} is there twice`);
      names.add(block.name.toLowerCase());
      const program = new FbProgram();
      program.name = block.name;
      program.version = block.version;
      program.body = block.body;
      program.decls = block.sections.flatMap((section) => section.vars);
      program.vars = new Map(program.decls.map((d) => [d.key, d]));
      program.calls = [];
      program.consts = new Map();
      for (const d of program.decls) if (d.mods.includes('CONSTANT')) program.consts.set(d.key, program.evalConst(d.init));
      return program;
    });
    link(udts, programs);
    checkCalls(programs);
    return programs.length === 1 && blocksIn({ kind: 'struct', members: programs[0].decls }, new Set()).size === 0
      ? programs[0] : mainBlock(programs);
  }

  evalConst(e) {
    if (!e) return 0n;
    return new Machine(this, new Map(), new Map(), newContext()).eval(e);
  }

  initValue(type, init, aggregate) {
    if (type.kind === 'struct') {
      const out = new Map();
      for (const member of type.members) out.set(member.key, this.initValue(member.type, member.init, member.aggregate));
      if (type.name) out.set('$udt', type.name);
      return out;
    }
    if (type.kind === 'ref') return null;
    if (type.kind === 'fb') {    // an instance of another block: its own memory, marked with the block
      const inner = type.fb.newInstance();
      inner.set('$type', 'FB');
      inner.set('$fb', type.fb);
      return inner;
    }
    if (type.kind === 'array') {
      const lo = Number(toLong(this.evalConst(type.lo)));
      const hi = Number(toLong(this.evalConst(type.hi)));
      const items = new Array(hi - lo + 1);
      const first = this.initValue(type.elem, null, false);
      const shared = !isStruct(first) && !(first instanceof SclArray);
      for (let i = 0; i < items.length; i++) items[i] = i === 0 || shared ? first : this.initValue(type.elem, null, false);
      return new SclArray(lo, items);
    }
    const name = type.name.toLowerCase();
    if (init && !aggregate) {
      const v = this.evalConst(init);
      return (name === 'real' || name === 'lreal') && typeof v === 'bigint' ? Number(v) : v;
    }
    if (name === 'bool') return false;
    if (name === 'real' || name === 'lreal') return 0;
    if (name === 'string' || name === 'wstring' || name === 'char') return '';
    if (name === 'variant') return null;
    if (name === 'dtl') {
      return new Map([['year', 1970n], ['month', 1n], ['day', 1n], ['weekday', 5n], ['hour', 0n], ['minute', 0n], ['second', 0n], ['nanosecond', 0n]]);
    }
    const block = systemBlock(name);
    if (block) return block;
    if (INT_TYPES.test(name)) return 0n;
    return new Map();    // a type we know nothing about
  }

  newInstance() {
    const instance = new Map();
    for (const d of this.decls) {
      if (d.section === 'VAR_TEMP' || d.mods.includes('CONSTANT')) continue;
      const v = this.initValue(d.type, d.init, d.aggregate);
      if (d.aggList && isStruct(v)) {    // (a, b, c) start value: members in declaration order
        const keys = ownKeys(v);
        for (let i = 0; i < d.aggList.length && i < keys.length; i++) v.set(keys[i], this.evalConst(d.aggList[i]));
      }
      instance.set(d.key, v);
    }
    return instance;
  }

  // one scan of the block
  run(instance, context) {
    const temp = new Map();
    for (const d of this.decls) if (d.section === 'VAR_TEMP') temp.set(d.key, this.initValue(d.type, d.init, d.aggregate));
    const machine = new Machine(this, instance, temp, context);
    try {
      machine.execList(this.body);
    } catch (error) {
      if (error instanceof SclError) throw error;
      throw new SclError(error.message, context.line);
    }
  }
}

export const newContext = () => ({ nowMs: 0, line: 0 });

// ===================================================================== runner

const NORMAL = 0;
const EXIT = 1;
const CONTINUE = 2;
const RETURN = 3;
const GOTO = 4;
const CONVERSION = /^[A-Z0-9]+_TO_([A-Z0-9]+)$/;

class Machine {
  constructor(program, statics, temp, context) {
    this.program = program;
    this.s = statics;
    this.t = temp;
    this.context = context;
    this.gotoLabel = null;
  }

  base(v) {
    if (v.loc && v.sel.length === 0 && this.program.consts.has(v.key)) return this.program.consts.get(v.key);
    if (this.t.has(v.key)) return this.t.get(v.key);
    if (this.s.has(v.key)) return this.s.get(v.key);
    throw new SclError(`undeclared variable ${v.loc ? '#' : ''}${v.name}`, v.line);
  }

  index(array, e, line) {
    const i = Number(toLong(this.eval(e)));
    const k = i - array.lo;
    if (k < 0 || k >= array.a.length) throw new SclError(`array index ${i} outside ${array.lo}..${array.lo + array.a.length - 1}`, line);
    return k;
  }

  step(current, sel, line) {
    if (sel.field !== undefined) {
      if (isStruct(current) && current.has(sel.field)) return current.get(sel.field);
      throw new SclError('no member ' + sel.field, line);
    }
    if (current instanceof SclArray) return current.a[this.index(current, sel.index, line)];
    throw new SclError('index on a non-array', line);
  }

  read(v) {
    let current = this.base(v);
    for (const sel of v.sel) current = this.step(current, sel, v.line);
    return current;
  }

  write(v, value) {
    if (v.sel.length === 0) {
      if (this.t.has(v.key)) this.t.set(v.key, value);
      else if (this.s.has(v.key)) this.s.set(v.key, value);
      else throw new SclError('undeclared variable ' + v.name, v.line);
      return;
    }
    let current = this.base(v);
    for (let i = 0; i < v.sel.length - 1; i++) current = this.step(current, v.sel[i], v.line);
    const last = v.sel[v.sel.length - 1];
    if (last.field !== undefined) {
      if (!isStruct(current)) throw new SclError('no member ' + last.field, v.line);
      current.set(last.field, value);
    } else {
      if (!(current instanceof SclArray)) throw new SclError('index on a non-array', v.line);
      current.a[this.index(current, last.index, v.line)] = value;
    }
  }

  eval(e) {
    switch (e.k) {
      case 'num': case 'bool': case 'str': return e.value;
      case 'null': return null;
      case 'lit': {
        if (['T', 'TIME', 'LT', 'LTIME'].includes(e.type)) return toLong(timeMs(e.text));
        const hash = e.text.indexOf('#');
        if (hash > 0 && /^\d+$/.test(e.text.slice(0, hash))) return radixValue(e.text.slice(hash + 1), Number(e.text.slice(0, hash)));
        return /^[+-]?\d+$/.test(e.text) ? BigInt(e.text) : Number(e.text);
      }
      case 'var':
        // a quoted type name, as in TypeOf(x) = "Type"
        if (e.quoted && e.sel.length === 0 && !this.t.has(e.key) && !this.s.has(e.key)) return e.name;
        return this.read(e);
      case 'call': return this.callFunction(e);
      case 'un': {
        const a = this.eval(e.a);
        if (e.op === '-') return typeof a === 'bigint' ? -a : -toDouble(a);
        return typeof a === 'boolean' ? !a : ~toLong(a);
      }
      case 'bin': return this.binary(e);
      default: throw new SclError('cannot evaluate ' + e.k, e.line);
    }
  }

  binary(e) {
    if (e.op === 'AND' || e.op === 'OR' || e.op === 'XOR') {
      const a = this.eval(e.a);
      if (typeof a === 'boolean') {
        if (e.op === 'AND' && !a) return false;
        if (e.op === 'OR' && a) return true;
        const b = truthy(this.eval(e.b));
        return e.op === 'XOR' ? a !== b : b;
      }
      const x = toLong(a);
      const y = toLong(this.eval(e.b));
      return e.op === 'AND' ? x & y : e.op === 'OR' ? x | y : x ^ y;
    }
    const l = this.eval(e.a);
    const r = this.eval(e.b);
    switch (e.op) {
      case '=': return equal(l, r);
      case '<>': return !equal(l, r);
      case '<': return compare(l, r) < 0;
      case '>': return compare(l, r) > 0;
      case '<=': return compare(l, r) <= 0;
      case '>=': return compare(l, r) >= 0;
      default: return arithmetic(e.op, l, r, e.line);
    }
  }

  callFunction(call) {
    const name = call.name.toUpperCase();
    const named = new Map();
    const getters = new Map();
    const positional = [];
    for (const arg of call.args) {
      if (arg.name === null) positional.push(this.eval(arg.e));
      else if (arg.dir === ':=') named.set(arg.name.toUpperCase(), this.eval(arg.e));
      else getters.set(arg.name.toUpperCase(), () => this.read(arg.e));
    }

    const conversion = CONVERSION.exec(name);
    if (conversion) {
      const x = positional[0];
      if (typeof x === 'boolean') return x ? 1n : 0n;
      if (conversion[1].includes('REAL')) return toDouble(x);
      return typeof x === 'number' ? toLong(roundHalfEven(x)) : toLong(x);    // TIA rounds REAL to the nearest integer
    }

    switch (name) {
      case 'RD_LOC_T': {
        const out = getters.get('OUT')();
        const now = new Date(Date.UTC(2026, 10, 4, 12, 0, 0) + Math.floor(this.context.nowMs));
        out.set('year', BigInt(now.getUTCFullYear()));
        out.set('month', BigInt(now.getUTCMonth() + 1));
        out.set('day', BigInt(now.getUTCDate()));
        out.set('weekday', BigInt(now.getUTCDay() + 1));
        out.set('hour', BigInt(now.getUTCHours()));
        out.set('minute', BigInt(now.getUTCMinutes()));
        out.set('second', BigInt(now.getUTCSeconds()));
        out.set('nanosecond', BigInt(now.getUTCMilliseconds()) * 1000000n);
        return 0n;
      }
      case 'SERIALIZE': {
        const source = named.get('SRC_VARIABLE');
        if (source === null || source === undefined) return 0x80B2n;
        getters.get('DEST_ARRAY')().snap = copyValue(source);
        return 0n;
      }
      case 'DESERIALIZE': {
        const { snap } = named.get('SRC_ARRAY');
        const targetExpr = call.args.find((arg) => arg.name?.toUpperCase() === 'DEST_VARIABLE').e;
        const target = this.read(targetExpr);
        const bit = (i) => (i < 8 ? 1n << BigInt(8 + i) : 1n << BigInt(i - 8));    // bytes are big endian
        if (isStruct(target)) {
          if (typeof snap === 'bigint') {    // Word into a struct of Bools: bit i of byte i / 8
            ownKeys(target).slice(0, 16).forEach((key, i) => target.set(key, (snap & bit(i)) !== 0n));
            return 0n;
          }
          if (snap === null) { zeroInto(target); return 0n; }    // never serialized = all zero bytes
          copyInto(target, copyValue(snap));
          return 0n;
        }
        if (typeof target === 'bigint') {    // struct or array of Bools (or a Word) into a Word
          let word = 0n;
          if (isStruct(snap)) ownKeys(snap).slice(0, 16).forEach((key, i) => { if (truthy(snap.get(key))) word |= bit(i); });
          else if (snap instanceof SclArray) snap.a.slice(0, 16).forEach((value, i) => { if (truthy(value)) word |= bit(i); });
          else if (typeof snap === 'bigint') word = snap;
          this.write(targetExpr, word);
          return 0n;
        }
        return 0x80B2n;
      }
      case 'RUNTIME': {    // seconds since the previous call with the same memory variable
        const memory = call.args[0].e;
        const previous = toDouble(this.read(memory));
        const now = this.context.nowMs / 1000 + 1;
        this.write(memory, now);
        return previous === 0 ? 0 : now - previous;
      }
      case 'SWAP_WORD':
      case 'SWAP': {
        const word = toLong(positional[0]) & 0xFFFFn;
        return ((word & 0xFFn) << 8n) | (word >> 8n);
      }
      case 'FILL_BLK': return 0n;    // only used to zero a TEMP array, which starts at zero here
      case 'MOVE_BLK_VARIANT': {    // works as a safe move
        const source = named.get('SRC');
        const target = getters.get('DEST')();
        const count = Number(toLong(named.get('COUNT')));
        const from = Number(toLong(named.get('SRC_INDEX')));
        const to = Number(toLong(named.get('DEST_INDEX')));
        if (count < 0 || from < 0 || to < 0 || from + count > source.a.length || to + count > target.a.length) return 0x8152n;
        const buffer = source.a.slice(from, from + count).map(copyValue);
        for (let k = 0; k < count; k++) target.a[to + k] = buffer[k];
        return 0n;
      }
      case 'REF': return positional[0];    // the pointer is the object itself
      case 'TYPEOF': return isStruct(positional[0]) && positional[0].has('$udt') ? positional[0].get('$udt') : null;
      case 'ABS': {
        const a = positional[0];
        if (typeof a === 'bigint') return a < 0n ? -a : a;
        return Math.abs(toDouble(a));
      }
      case 'MIN':
      case 'MAX': {
        const values = positional.length
          ? positional
          : [...named].filter(([key]) => key.startsWith('IN')).map(([, value]) => value);
        if (values.length === 0) break;
        const wantLess = name === 'MIN';
        const list = values.every((v) => typeof v === 'bigint') ? values : values.map(toDouble);
        return list.reduce((best, v) => ((wantLess ? v < best : v > best) ? v : best));
      }
      case 'LIMIT': {
        const low = toLong(positional[0]);
        const value = toLong(positional[1]);
        const high = toLong(positional[2]);
        const raised = value > low ? value : low;
        return raised < high ? raised : high;
      }
      default: break;
    }
    throw new SclError('unsupported function ' + call.name, call.line);
  }

  execList(list) {
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.k === 'label') continue;
      const flow = this.exec(s);
      if (flow === NORMAL) continue;
      if (flow === GOTO) {
        const j = list.findIndex((x) => x.k === 'label' && x.label === this.gotoLabel);
        if (j >= 0) { i = j; continue; }
      }
      return flow;
    }
    return NORMAL;
  }

  exec(s) {
    this.context.line = s.line;
    switch (s.k) {
      case 'assign': {
        const value = this.eval(s.e);
        if (s.op === '?=') { this.write(s.target, value); return NORMAL; }    // the pointer takes the object
        if (s.op !== ':=') {
          this.write(s.target, arithmetic(s.op[0], this.read(s.target), value, s.line));
          return NORMAL;
        }
        if (s.target.wholeDeref) {    // Ref^ := x writes into the object the pointer points to
          const pointed = this.read(s.target);
          if (isStruct(pointed) && isStruct(value)) {
            for (const [key, item] of copyValue(value)) pointed.set(key, item);
            return NORMAL;
          }
        }
        const declared = s.target.sel.length === 0 ? this.program.vars.get(s.target.key) : undefined;
        this.write(s.target, declared?.type.kind === 'ref' ? value : copyValue(value));
        return NORMAL;
      }
      case 'callstatement':
        this.callFunction(s);
        return NORMAL;
      case 'instancecall':
        this.callBlock(s);
        return NORMAL;
      case 'if': {
        for (const branch of s.branches) if (truthy(this.eval(branch.condition))) return this.execList(branch.body);
        return s.otherwise ? this.execList(s.otherwise) : NORMAL;
      }
      case 'for': {
        const to = toLong(this.eval(s.to));
        const by = s.by ? toLong(this.eval(s.by)) : 1n;
        this.write(s.v, toLong(this.eval(s.from)));
        let guard = 0;
        while (by > 0n ? toLong(this.read(s.v)) <= to : toLong(this.read(s.v)) >= to) {
          if (++guard > 200000) throw new SclError('FOR watchdog', s.line);
          const flow = this.execList(s.body);
          if (flow === EXIT) break;
          if (flow === RETURN || flow === GOTO) return flow;
          this.write(s.v, toLong(this.read(s.v)) + by);
        }
        return NORMAL;
      }
      case 'while': {
        let guard = 0;
        while (truthy(this.eval(s.condition))) {
          if (++guard > 200000) throw new SclError('WHILE watchdog', s.line);
          const flow = this.execList(s.body);
          if (flow === EXIT) break;
          if (flow === RETURN || flow === GOTO) return flow;
        }
        return NORMAL;
      }
      case 'repeat': {
        let guard = 0;
        do {
          if (++guard > 200000) throw new SclError('REPEAT watchdog', s.line);
          const flow = this.execList(s.body);
          if (flow === EXIT) break;
          if (flow === RETURN || flow === GOTO) return flow;
        } while (!truthy(this.eval(s.condition)));
        return NORMAL;
      }
      case 'case': {
        const selector = toLong(this.eval(s.selector));
        for (const arm of s.arms) {
          for (const [lo, hi] of arm.labels) {
            if (selector >= toLong(this.eval(lo)) && selector <= toLong(this.eval(hi))) return this.execList(arm.body);
          }
        }
        return s.otherwise ? this.execList(s.otherwise) : NORMAL;
      }
      case 'exit': return EXIT;
      case 'continue': return CONTINUE;
      case 'return': return RETURN;
      case 'goto': this.gotoLabel = s.label; return GOTO;
      default: throw new SclError('cannot execute ' + s.k, s.line);
    }
  }

  // a call of one of the loaded blocks: inputs go in, the caller's own variables are handed to the
  // IN_OUTs (what the block changes, the caller sees), it runs once, outputs come out
  callUserBlock(block, s) {
    const program = block.get('$fb');
    const given = new Map();
    for (const arg of s.args) {
      if (arg.name === null) throw new SclError(`call of ${program.name}: every parameter needs its name`, s.line);
      const d = program.vars.get(arg.name.toLowerCase());
      const fits = arg.dir === '=>' ? d?.section === 'VAR_OUTPUT' : d?.section === 'VAR_INPUT' || d?.section === 'VAR_IN_OUT';
      if (!fits) throw new SclError(`${program.name} has no ${arg.dir === '=>' ? 'output' : 'input'} ${arg.name}`, s.line);
      given.set(d.key, arg);
    }
    const handed = [];
    for (const d of program.decls) {
      const arg = given.get(d.key);
      if (d.section === 'VAR_IN_OUT') {
        // as in TIA, a Variant may be given NULL: the block then sees nothing connected
        if (arg?.e.k === 'null' && d.type.name?.toLowerCase() === 'variant') {
          block.set(d.key, null);
          continue;
        }
        if (!arg || arg.e.k !== 'var') throw new SclError(`${program.name}: the IN_OUT ${d.name} needs a variable`, s.line);
        block.set(d.key, this.read(arg.e));
        handed.push([d.key, arg.e]);
      } else if (d.section === 'VAR_INPUT' && arg) {    // an input left out keeps its last value
        const value = this.eval(arg.e);
        block.set(d.key, typeof block.get(d.key) === 'number' && typeof value === 'bigint' ? Number(value) : copyValue(value));
      }
    }
    try {
      program.run(block, this.context);
    } catch (error) {
      if (error instanceof SclError && !error.block) {    // say in which block it happened
        error.block = program.name;
        error.message = `${program.name}: ${error.message}`;
      }
      throw error;
    }
    this.context.line = s.line;
    for (const [key, e] of handed) this.write(e, block.get(key));
    for (const arg of s.args) if (arg.dir === '=>') this.write(arg.e, copyValue(block.get(arg.name.toLowerCase())));
  }

  // calls of an instance: a loaded block, or a timer, counter or edge detector
  callBlock(s) {
    const block = this.read(s.target);
    const type = isStruct(block) ? block.get('$type') : undefined;
    if (!type) {
      throw new SclError(`调用不了 #${s.target.name}：如果它是一个 FB，请把它的文件一起选上`, s.line);
    }
    if (type === 'FB') {
      this.callUserBlock(block, s);
      return;
    }
    for (const arg of s.args) if (arg.dir === ':=') block.set(arg.name.toLowerCase(), this.eval(arg.e));

    const get = (key) => block.get(key);
    const set = (key, value) => block.set(key, value);
    const on = (key) => truthy(get(key));
    const long = (key) => toLong(get(key));
    const now = this.context.nowMs;
    const min = (a, b) => (a < b ? a : b);
    const outputs = (rename = (arg) => arg.name.toLowerCase()) => {
      for (const arg of s.args) if (arg.dir === '=>') this.write(arg.e, block.get(rename(arg)));
    };

    switch (type) {
      case 'TON': {    // on-delay on the scan clock
        const pt = long('pt');
        let start = get('$start');
        if (!on('in')) { set('q', false); set('et', 0n); set('$start', -1); }
        else {
          if (start < 0) { start = now; set('$start', start); }
          const et = toLong(now - start);
          set('et', min(et, pt));
          set('q', et >= pt);
        }
        outputs();
        return;
      }
      case 'TOF': {    // off-delay: Q follows IN at once and stays TRUE for PT after IN fell
        const pt = long('pt');
        let start = get('$start');
        if (on('in')) { set('q', true); set('et', 0n); set('$start', -1); }
        else if (on('q')) {
          if (start < 0) { start = now; set('$start', start); }
          const et = toLong(now - start);
          set('et', min(et, pt));
          if (et >= pt) set('q', false);
        }
        outputs();
        return;
      }
      case 'TP': {    // pulse: a rising edge of IN gives Q for PT
        const input = on('in');
        const pt = long('pt');
        let start = get('$start');
        if (start < 0 && input && !on('$in')) { start = now; set('$start', start); }
        if (start >= 0) {
          const et = toLong(now - start);
          if (et < pt) { set('q', true); set('et', et); }
          else if (input) { set('q', false); set('et', pt); }
          else { set('q', false); set('et', 0n); set('$start', -1); }
        }
        set('$in', input);
        outputs();
        return;
      }
      case 'TONR': {    // time adds up while IN, R clears it
        const input = on('in');
        const reset = on('r');
        const pt = long('pt');
        let total = get('$acc');
        const last = get('$last');
        if (reset) total = 0;
        else if (input && on('$in') && last >= 0) total += now - last;
        if (total > Number(pt)) total = Number(pt);
        set('$acc', total);
        set('$last', now);
        set('$in', input && !reset);
        set('et', toLong(total));
        set('q', !reset && total >= Number(pt));
        outputs();
        return;
      }
      case 'CTU': {
        const up = on('cu');
        let cv = long('cv');
        const edge = up && !on('$cu');
        set('$cu', up);
        if (on('r')) cv = 0n;
        else if (edge && cv < 32767n) cv++;
        set('cv', cv);
        set('qu', cv >= long('pv'));
        outputs((arg) => (arg.name.toLowerCase() === 'q' ? 'qu' : arg.name.toLowerCase()));
        return;
      }
      case 'CTD': {
        const down = on('cd');
        let cv = long('cv');
        const edge = down && !on('$cd');
        set('$cd', down);
        if (on('ld')) cv = long('pv');
        else if (edge && cv > -32768n) cv--;
        set('cv', cv);
        set('qd', cv <= 0n);
        outputs((arg) => (arg.name === 'Q' ? 'qd' : arg.name.toLowerCase()));
        return;
      }
      case 'CTUD': {
        const up = on('cu');
        const down = on('cd');
        let cv = long('cv');
        const pv = long('pv');
        const upEdge = up && !on('$cu');
        const downEdge = down && !on('$cd');
        set('$cu', up);
        set('$cd', down);
        if (on('r')) cv = 0n;
        else if (on('ld')) cv = pv;
        else {
          if (upEdge && !downEdge && cv < 32767n) cv++;
          if (downEdge && !upEdge && cv > -32768n) cv--;
        }
        set('cv', cv);
        set('qu', cv >= pv);
        set('qd', cv <= 0n);
        outputs();
        return;
      }
      case 'R_TRIG':
      case 'F_TRIG': {
        const clock = on('clk');
        set('q', type === 'R_TRIG' ? clock && !on('m') : !clock && on('m'));
        set('m', clock);
        outputs();
        return;
      }
      default: throw new SclError('unsupported function block ' + type, s.line);
    }
  }
}
