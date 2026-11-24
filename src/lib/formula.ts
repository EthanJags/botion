/**
 * Safe formula evaluator for database formula properties (no eval / new Function).
 * Supports Notion-like syntax: literals, prop("Name"), arithmetic, comparison,
 * logical operators (and/or/not, &&/||/!), ternary, function calls and method
 * call syntax (`prop("Name").length()` == `length(prop("Name"))`).
 */

export type FValue = number | string | boolean | Date | null | FValue[];

export class FormulaError extends Error {}

type Tok =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string }
  | { t: 'eof' };

const OPS = ['==', '!=', '>=', '<=', '&&', '||', '+', '-', '*', '/', '%', '^', '>', '<', '!', '?', ':', '(', ')', ',', '.', '[', ']'];

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      if (/[eE]/.test(src[j] || '') && /[-+0-9]/.test(src[j + 1] || '')) {
        j += 2;
        while (j < src.length && /[0-9]/.test(src[j])) j++;
      }
      out.push({ t: 'num', v: parseFloat(src.slice(i, j)) });
      i = j;
      continue;
    }
    if (c === '"' || c === "'" || c === '“' || c === '”') {
      const close = c === '“' ? '”' : c;
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== close && !(close === '"' && src[j] === '”')) {
        if (src[j] === '\\' && j + 1 < src.length) {
          const n = src[j + 1];
          s += n === 'n' ? '\n' : n === 't' ? '\t' : n;
          j += 2;
        } else s += src[j++];
      }
      if (j >= src.length) throw new FormulaError('Unterminated string');
      out.push({ t: 'str', v: s });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      out.push({ t: 'id', v: src.slice(i, j) });
      i = j;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new FormulaError(`Unexpected character "${c}"`);
    out.push({ t: 'op', v: op });
    i += op.length;
  }
  out.push({ t: 'eof' });
  return out;
}

type Node =
  | { k: 'lit'; v: FValue }
  | { k: 'id'; name: string }
  | { k: 'un'; op: string; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'tern'; c: Node; a: Node; b: Node }
  | { k: 'call'; name: string; args: Node[] }
  | { k: 'list'; items: Node[] };

const BIN_PREC: Record<string, number> = {
  or: 2,
  '||': 2,
  and: 3,
  '&&': 3,
  '==': 4,
  '!=': 4,
  '>': 5,
  '<': 5,
  '>=': 5,
  '<=': 5,
  '+': 6,
  '-': 6,
  '*': 7,
  '/': 7,
  '%': 7,
  '^': 8,
};

function parse(src: string): Node {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const isOp = (v: string) => {
    const t = peek();
    return t.t === 'op' && t.v === v;
  };
  const expect = (v: string) => {
    if (!isOp(v)) throw new FormulaError(`Expected "${v}"`);
    p++;
  };
  const binOp = (): string | null => {
    const t = peek();
    if (t.t === 'op' && BIN_PREC[t.v]) return t.v;
    if (t.t === 'id' && (t.v === 'and' || t.v === 'or')) return t.v;
    return null;
  };

  const args = (): Node[] => {
    const a: Node[] = [];
    expect('(');
    if (!isOp(')')) {
      a.push(expr(0));
      while (isOp(',')) {
        p++;
        a.push(expr(0));
      }
    }
    expect(')');
    return a;
  };

  const primary = (): Node => {
    const t = next();
    if (t.t === 'num') return { k: 'lit', v: t.v };
    if (t.t === 'str') return { k: 'lit', v: t.v };
    if (t.t === 'op') {
      if (t.v === '(') {
        const e = expr(0);
        expect(')');
        return e;
      }
      if (t.v === '[') {
        const items: Node[] = [];
        if (!isOp(']')) {
          items.push(expr(0));
          while (isOp(',')) {
            p++;
            items.push(expr(0));
          }
        }
        expect(']');
        return { k: 'list', items };
      }
      if (t.v === '-' || t.v === '+' || t.v === '!') return { k: 'un', op: t.v, a: unary() };
      throw new FormulaError(`Unexpected "${t.v}"`);
    }
    if (t.t === 'id') {
      if (t.v === 'true') return { k: 'lit', v: true };
      if (t.v === 'false') return { k: 'lit', v: false };
      if (t.v === 'not') return { k: 'un', op: '!', a: unary() };
      if (isOp('(')) return { k: 'call', name: t.v, args: args() };
      return { k: 'id', name: t.v };
    }
    throw new FormulaError('Unexpected end of formula');
  };

  const postfix = (n: Node): Node => {
    while (isOp('.')) {
      p++;
      const t = next();
      if (t.t !== 'id') throw new FormulaError('Expected function name after "."');
      const a = isOp('(') ? args() : [];
      n = { k: 'call', name: t.v, args: [n, ...a] };
    }
    return n;
  };

  const unary = (): Node => postfix(primary());

  function expr(minPrec: number): Node {
    let left = unary();
    for (;;) {
      const op = binOp();
      if (op) {
        const prec = BIN_PREC[op];
        if (prec < minPrec) break;
        p++;
        const right = expr(op === '^' ? prec : prec + 1);
        left = { k: 'bin', op, a: left, b: right };
        continue;
      }
      if (isOp('?') && minPrec <= 1) {
        p++;
        const a = expr(0);
        expect(':');
        const b = expr(1);
        left = { k: 'tern', c: left, a, b };
        continue;
      }
      break;
    }
    return left;
  }

  const root = expr(0);
  if (peek().t !== 'eof') throw new FormulaError('Unexpected token after end of formula');
  return root;
}

// ---------------------------------------------------------------------------

export interface FormulaContext {
  prop: (name: string) => FValue;
  now?: () => Date;
}

const isDate = (v: unknown): v is Date => v instanceof Date;

export function toText(v: FValue): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 1e10) / 1e10) : String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (isDate(v)) return formatDateFn(v, 'MMMM D, YYYY' + (v.getHours() || v.getMinutes() ? ' h:mm A' : ''));
  if (Array.isArray(v)) return v.map(toText).join(', ');
  return String(v);
}

function toNum(v: FValue): number {
  if (v === null || v === '') return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (isDate(v)) return v.getTime();
  if (typeof v === 'string') {
    const n = parseFloat(v.replace(/[,$€£¥%]/g, ''));
    return isNaN(n) ? NaN : n;
  }
  if (Array.isArray(v)) return v.length;
  return NaN;
}

function truthy(v: FValue): boolean {
  if (Array.isArray(v)) return v.length > 0;
  if (isDate(v)) return true;
  return !!v;
}

function isEmpty(v: FValue): boolean {
  return v === null || v === '' || v === 0 || v === false || (Array.isArray(v) && v.length === 0);
}

function eq(a: FValue, b: FValue): boolean {
  if (isDate(a) && isDate(b)) return a.getTime() === b.getTime();
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => eq(x, b[i]));
  if (typeof a === 'number' && typeof b === 'string') return a === toNum(b);
  if (typeof b === 'number' && typeof a === 'string') return b === toNum(a);
  return a === b;
}

function cmp(a: FValue, b: FValue): number {
  if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b);
  return toNum(a) - toNum(b);
}

const UNIT_MS: Record<string, number> = {
  millisecond: 1,
  second: 1000,
  minute: 60000,
  hour: 3600000,
  day: 86400000,
  week: 604800000,
};

function normUnit(u: FValue): string {
  let s = toText(u).toLowerCase().trim();
  if (s.endsWith('s')) s = s.slice(0, -1);
  return s;
}

function addToDate(d: FValue, n: FValue, unit: FValue): Date {
  if (!isDate(d)) throw new FormulaError('dateAdd() expects a date');
  const out = new Date(d);
  const amt = toNum(n);
  const u = normUnit(unit);
  if (u === 'year') out.setFullYear(out.getFullYear() + amt);
  else if (u === 'quarter') out.setMonth(out.getMonth() + amt * 3);
  else if (u === 'month') out.setMonth(out.getMonth() + amt);
  else if (UNIT_MS[u]) {
    if (u === 'day' || u === 'week') out.setDate(out.getDate() + amt * (u === 'week' ? 7 : 1));
    else out.setTime(out.getTime() + amt * UNIT_MS[u]);
  } else throw new FormulaError(`Unknown unit "${toText(unit)}"`);
  return out;
}

function between(a: FValue, b: FValue, unit: FValue): number {
  if (!isDate(a) || !isDate(b)) throw new FormulaError('dateBetween() expects two dates');
  const u = normUnit(unit);
  if (u === 'year' || u === 'month' || u === 'quarter') {
    let months = (a.getFullYear() - b.getFullYear()) * 12 + (a.getMonth() - b.getMonth());
    if (a.getTime() >= b.getTime() && a.getDate() < b.getDate()) months--;
    if (a.getTime() < b.getTime() && a.getDate() > b.getDate()) months++;
    return u === 'year' ? Math.trunc(months / 12) : u === 'quarter' ? Math.trunc(months / 3) : months;
  }
  if (!UNIT_MS[u]) throw new FormulaError(`Unknown unit "${toText(unit)}"`);
  return Math.trunc((a.getTime() - b.getTime()) / UNIT_MS[u]);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatDateFn(d: Date, fmt: string): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const h12 = d.getHours() % 12 || 12;
  const map: Record<string, string> = {
    YYYY: String(d.getFullYear()),
    YY: String(d.getFullYear()).slice(-2),
    MMMM: MONTHS[d.getMonth()],
    MMM: MONTHS[d.getMonth()].slice(0, 3),
    MM: pad(d.getMonth() + 1),
    M: String(d.getMonth() + 1),
    DD: pad(d.getDate()),
    D: String(d.getDate()),
    dddd: DAYS[d.getDay()],
    ddd: DAYS[d.getDay()].slice(0, 3),
    HH: pad(d.getHours()),
    H: String(d.getHours()),
    hh: pad(h12),
    h: String(h12),
    mm: pad(d.getMinutes()),
    ss: pad(d.getSeconds()),
    A: d.getHours() < 12 ? 'AM' : 'PM',
    a: d.getHours() < 12 ? 'am' : 'pm',
  };
  return fmt.replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|ss|A|a/g, (m, lit) => (lit !== undefined ? lit : map[m]));
}

type Fn = (args: FValue[], ctx: FormulaContext) => FValue;

const num1 = (f: (n: number) => number): Fn => (a) => f(toNum(a[0]));

const FUNCS: Record<string, Fn> = {
  concat: (a) => (a.some(Array.isArray) ? a.flatMap((x) => (Array.isArray(x) ? x : [x])) : a.map(toText).join('')),
  join: (a) => {
    if (Array.isArray(a[0])) return a[0].map(toText).join(toText(a[1] ?? ''));
    const [sep, ...rest] = a;
    return rest.map(toText).join(toText(sep));
  },
  length: (a) => (Array.isArray(a[0]) ? a[0].length : toText(a[0]).length),
  lower: (a) => toText(a[0]).toLowerCase(),
  upper: (a) => toText(a[0]).toUpperCase(),
  trim: (a) => toText(a[0]).trim(),
  contains: (a) => (Array.isArray(a[0]) ? a[0].some((x) => eq(x, a[1])) : toText(a[0]).includes(toText(a[1]))),
  includes: (a) => FUNCS.contains(a, {} as FormulaContext),
  test: (a) => {
    try {
      return new RegExp(toText(a[1])).test(toText(a[0]));
    } catch {
      throw new FormulaError('Invalid regular expression');
    }
  },
  replace: (a) => {
    try {
      return toText(a[0]).replace(new RegExp(toText(a[1])), toText(a[2] ?? ''));
    } catch {
      return toText(a[0]).replace(toText(a[1]), toText(a[2] ?? ''));
    }
  },
  replaceAll: (a) => {
    try {
      return toText(a[0]).replace(new RegExp(toText(a[1]), 'g'), toText(a[2] ?? ''));
    } catch {
      return toText(a[0]).split(toText(a[1])).join(toText(a[2] ?? ''));
    }
  },
  slice: (a) => {
    const s = Array.isArray(a[0]) ? a[0] : toText(a[0]);
    return s.slice(toNum(a[1]), a[2] === undefined ? undefined : toNum(a[2])) as FValue;
  },
  substring: (a) => FUNCS.slice(a, {} as FormulaContext),
  repeat: (a) => toText(a[0]).repeat(Math.max(0, Math.min(1000, toNum(a[1])))),
  split: (a) => toText(a[0]).split(toText(a[1] ?? '')),
  round: (a) => {
    const d = a[1] === undefined ? 0 : toNum(a[1]);
    const f = Math.pow(10, d);
    return Math.round(toNum(a[0]) * f) / f;
  },
  floor: num1(Math.floor),
  ceil: num1(Math.ceil),
  abs: num1(Math.abs),
  sqrt: num1(Math.sqrt),
  cbrt: num1(Math.cbrt),
  exp: num1(Math.exp),
  ln: num1(Math.log),
  log10: num1(Math.log10),
  log2: num1(Math.log2),
  sign: num1(Math.sign),
  pow: (a) => Math.pow(toNum(a[0]), toNum(a[1])),
  mod: (a) => toNum(a[0]) % toNum(a[1]),
  min: (a) => Math.min(...a.flatMap((x) => (Array.isArray(x) ? x : [x])).map(toNum)),
  max: (a) => Math.max(...a.flatMap((x) => (Array.isArray(x) ? x : [x])).map(toNum)),
  sum: (a) => a.flatMap((x) => (Array.isArray(x) ? x : [x])).reduce<number>((s, x) => s + toNum(x), 0),
  mean: (a) => {
    const xs = a.flatMap((x) => (Array.isArray(x) ? x : [x])).map(toNum);
    return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0;
  },
  pi: () => Math.PI,
  e: () => Math.E,
  now: (_a, ctx) => (ctx.now ? ctx.now() : new Date()),
  today: () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  },
  dateAdd: (a) => addToDate(a[0], a[1], a[2] ?? 'days'),
  dateSubtract: (a) => addToDate(a[0], -toNum(a[1]), a[2] ?? 'days'),
  dateBetween: (a) => between(a[0], a[1], a[2] ?? 'days'),
  formatDate: (a) => {
    if (!isDate(a[0])) return '';
    return formatDateFn(a[0], a[1] === undefined ? 'MMMM D, YYYY' : toText(a[1]));
  },
  parseDate: (a) => {
    const d = new Date(toText(a[0]));
    if (isNaN(d.getTime())) throw new FormulaError('Invalid date');
    return d;
  },
  year: (a) => (isDate(a[0]) ? a[0].getFullYear() : null),
  month: (a) => (isDate(a[0]) ? a[0].getMonth() + 1 : null),
  date: (a) => (isDate(a[0]) ? a[0].getDate() : null),
  day: (a) => (isDate(a[0]) ? a[0].getDay() : null),
  hour: (a) => (isDate(a[0]) ? a[0].getHours() : null),
  minute: (a) => (isDate(a[0]) ? a[0].getMinutes() : null),
  timestamp: (a) => (isDate(a[0]) ? a[0].getTime() : null),
  fromTimestamp: (a) => new Date(toNum(a[0])),
  toNumber: (a) => {
    const v = a[0];
    if (isDate(v)) return v.getTime();
    const n = toNum(v);
    return isNaN(n) ? null : n;
  },
  format: (a) => toText(a[0]),
  empty: (a) => isEmpty(a[0]),
  not: (a) => !truthy(a[0]),
  and: (a) => a.every(truthy),
  or: (a) => a.some(truthy),
  first: (a) => (Array.isArray(a[0]) ? a[0][0] ?? null : null),
  last: (a) => (Array.isArray(a[0]) ? a[0][a[0].length - 1] ?? null : null),
  at: (a) => (Array.isArray(a[0]) ? a[0][toNum(a[1])] ?? null : toText(a[0]).charAt(toNum(a[1]))),
  reverse: (a) => (Array.isArray(a[0]) ? [...a[0]].reverse() : toText(a[0]).split('').reverse().join('')),
  sort: (a) => (Array.isArray(a[0]) ? [...a[0]].sort(cmp) : a[0]),
  unique: (a) => (Array.isArray(a[0]) ? a[0].filter((x, i, arr) => arr.findIndex((y) => eq(x, y)) === i) : a[0]),
  style: (a) => toText(a[0]),
  unstyle: (a) => toText(a[0]),
  link: (a) => toText(a[0]),
};

export const FORMULA_FUNCTIONS: { name: string; sig: string; desc: string }[] = [
  { name: 'if', sig: 'if(condition, ifTrue, ifFalse)', desc: 'Returns the first value if the condition is true, otherwise the second.' },
  { name: 'ifs', sig: 'ifs(cond1, val1, cond2, val2, …, else)', desc: 'Returns the value of the first true condition.' },
  { name: 'concat', sig: 'concat(a, b, …)', desc: 'Joins text together.' },
  { name: 'join', sig: 'join(list, separator)', desc: 'Joins list items with a separator.' },
  { name: 'length', sig: 'length(text)', desc: 'Number of characters (or list items).' },
  { name: 'lower', sig: 'lower(text)', desc: 'Converts text to lowercase.' },
  { name: 'upper', sig: 'upper(text)', desc: 'Converts text to uppercase.' },
  { name: 'contains', sig: 'contains(text, search)', desc: 'True if the text contains the search value.' },
  { name: 'replace', sig: 'replace(text, pattern, replacement)', desc: 'Replaces the first match.' },
  { name: 'replaceAll', sig: 'replaceAll(text, pattern, replacement)', desc: 'Replaces all matches.' },
  { name: 'slice', sig: 'slice(text, start, end)', desc: 'Extracts part of a text.' },
  { name: 'round', sig: 'round(number, digits?)', desc: 'Rounds a number.' },
  { name: 'floor', sig: 'floor(number)', desc: 'Rounds down.' },
  { name: 'ceil', sig: 'ceil(number)', desc: 'Rounds up.' },
  { name: 'abs', sig: 'abs(number)', desc: 'Absolute value.' },
  { name: 'min', sig: 'min(a, b, …)', desc: 'Smallest number.' },
  { name: 'max', sig: 'max(a, b, …)', desc: 'Largest number.' },
  { name: 'sum', sig: 'sum(a, b, …)', desc: 'Adds numbers together.' },
  { name: 'sqrt', sig: 'sqrt(number)', desc: 'Square root.' },
  { name: 'pow', sig: 'pow(base, exponent)', desc: 'Raises base to the exponent.' },
  { name: 'now', sig: 'now()', desc: 'Current date and time.' },
  { name: 'today', sig: 'today()', desc: "Today's date." },
  { name: 'dateAdd', sig: 'dateAdd(date, amount, "days")', desc: 'Adds time to a date (years, months, weeks, days, hours, minutes).' },
  { name: 'dateSubtract', sig: 'dateSubtract(date, amount, "days")', desc: 'Subtracts time from a date.' },
  { name: 'dateBetween', sig: 'dateBetween(date1, date2, "days")', desc: 'Time between two dates.' },
  { name: 'formatDate', sig: 'formatDate(date, "MMMM D, YYYY")', desc: 'Formats a date as text.' },
  { name: 'toNumber', sig: 'toNumber(value)', desc: 'Converts a value to a number.' },
  { name: 'format', sig: 'format(value)', desc: 'Converts a value to text.' },
  { name: 'empty', sig: 'empty(value)', desc: 'True if the value is empty.' },
  { name: 'not', sig: 'not(value)', desc: 'Logical NOT.' },
];

const MAX_STEPS = 100000;

export function evaluate(node: Node, ctx: FormulaContext): FValue {
  let steps = 0;
  const ev = (n: Node): FValue => {
    if (++steps > MAX_STEPS) throw new FormulaError('Formula is too complex');
    switch (n.k) {
      case 'lit':
        return n.v;
      case 'list':
        return n.items.map(ev);
      case 'id':
        if (n.name === 'pi') return Math.PI;
        if (n.name === 'e') return Math.E;
        throw new FormulaError(`Unknown name "${n.name}"`);
      case 'un': {
        const v = ev(n.a);
        if (n.op === '!') return !truthy(v);
        if (n.op === '-') return -toNum(v);
        return toNum(v);
      }
      case 'tern':
        return truthy(ev(n.c)) ? ev(n.a) : ev(n.b);
      case 'bin': {
        if (n.op === 'and' || n.op === '&&') return truthy(ev(n.a)) && truthy(ev(n.b));
        if (n.op === 'or' || n.op === '||') return truthy(ev(n.a)) || truthy(ev(n.b));
        const a = ev(n.a);
        const b = ev(n.b);
        switch (n.op) {
          case '+':
            if (typeof a === 'string' || typeof b === 'string') return toText(a) + toText(b);
            if (Array.isArray(a) || Array.isArray(b)) return [...(Array.isArray(a) ? a : [a]), ...(Array.isArray(b) ? b : [b])];
            return toNum(a) + toNum(b);
          case '-':
            return toNum(a) - toNum(b);
          case '*':
            return toNum(a) * toNum(b);
          case '/':
            return toNum(b) === 0 ? (toNum(a) === 0 ? NaN : toNum(a) > 0 ? Infinity : -Infinity) : toNum(a) / toNum(b);
          case '%':
            return toNum(a) % toNum(b);
          case '^':
            return Math.pow(toNum(a), toNum(b));
          case '==':
            return eq(a, b);
          case '!=':
            return !eq(a, b);
          case '>':
            return cmp(a, b) > 0;
          case '<':
            return cmp(a, b) < 0;
          case '>=':
            return cmp(a, b) >= 0;
          case '<=':
            return cmp(a, b) <= 0;
        }
        throw new FormulaError(`Unknown operator ${n.op}`);
      }
      case 'call': {
        const name = n.name;
        if (name === 'prop') {
          if (n.args.length !== 1) throw new FormulaError('prop() takes one argument');
          return ctx.prop(toText(ev(n.args[0])));
        }
        if (name === 'if') {
          if (n.args.length < 2) throw new FormulaError('if() needs a condition and a value');
          return truthy(ev(n.args[0])) ? ev(n.args[1]) : n.args[2] ? ev(n.args[2]) : null;
        }
        if (name === 'ifs') {
          for (let i = 0; i + 1 < n.args.length; i += 2) if (truthy(ev(n.args[i]))) return ev(n.args[i + 1]);
          return n.args.length % 2 === 1 ? ev(n.args[n.args.length - 1]) : null;
        }
        const fn = FUNCS[name];
        if (!fn) throw new FormulaError(`Unknown function "${name}"`);
        return fn(n.args.map(ev), ctx);
      }
    }
  };
  return ev(node);
}

const cache = new Map<string, Node | FormulaError>();

/** Compile (cached) and evaluate. Throws FormulaError on syntax / runtime errors. */
export function evaluateFormula(src: string, ctx: FormulaContext): FValue {
  if (!src || !src.trim()) return null;
  let node = cache.get(src);
  if (!node) {
    try {
      node = parse(src);
    } catch (e) {
      node = e instanceof FormulaError ? e : new FormulaError(String(e));
    }
    if (cache.size > 500) cache.clear();
    cache.set(src, node);
  }
  if (node instanceof FormulaError) throw node;
  const v = evaluate(node, ctx);
  if (typeof v === 'number' && isNaN(v)) return null;
  return v;
}

/** Evaluate, returning an error message instead of throwing. */
export function tryFormula(src: string, ctx: FormulaContext): { value: FValue; error?: string } {
  try {
    return { value: evaluateFormula(src, ctx) };
  } catch (e) {
    return { value: null, error: e instanceof Error ? e.message : String(e) };
  }
}
