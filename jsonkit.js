// Core JSON tools: a position-aware parser, formatter, path queries, structural diff,
// TypeScript inference and CSV export. Browser: window.Rupa. Node: require("./jsonkit.js").
(function (root) {
"use strict";

/* ---------- parser ---------- */

function lineCol(text, pos) {
  let line = 1, col = 1;
  for (let k = 0; k < pos && k < text.length; k++) {
    if (text[k] === "\n") { line++; col = 1; } else col++;
  }
  return { line, col };
}

function show(c) {
  if (c === undefined) return "end of input";
  if (c === "\n") return "a line break";
  if (c === "\t") return "a tab";
  return `'${c}'`;
}

class JsonError extends Error {
  constructor(message, pos, text) {
    super(message);
    this.pos = pos;
    Object.assign(this, lineCol(text, pos));
  }
}

const NUM_RE = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

function parse(text) {
  let i = 0;
  const warnings = [];
  const fail = (msg, at = i) => { throw new JsonError(msg, at, text); };
  const warn = (msg, at) => warnings.push({ msg, pos: at, ...lineCol(text, at) });

  const ws = () => {
    while (i < text.length) {
      const c = text.charCodeAt(i);
      if (c === 32 || c === 9 || c === 10 || c === 13) i++;
      else if (c === 0x2f && (text[i + 1] === "/" || text[i + 1] === "*")) fail("Comments are not allowed in JSON");
      else break;
    }
  };

  function value() {
    ws();
    const c = text[i];
    if (c === "{") return object();
    if (c === "[") return array();
    if (c === '"') return string();
    if (c === "-" || (c >= "0" && c <= "9")) return number();
    if (text.startsWith("true", i)) { i += 4; return true; }
    if (text.startsWith("false", i)) { i += 5; return false; }
    if (text.startsWith("null", i)) { i += 4; return null; }
    if (c === undefined) fail("Unexpected end of input, expected a value");
    if (c === "'") fail("Strings must use double quotes, not single quotes");
    if (/[A-Za-z_$]/.test(c)) {
      const w = /[A-Za-z_$][\w$]*/y; w.lastIndex = i;
      const word = w.exec(text)[0];
      if (word === "undefined" || word === "NaN" || word === "Infinity") fail(`${word} is not a valid JSON value`);
      if (word === "True" || word === "False" || word === "None" || word === "Null") fail(`Unexpected word "${word}". JSON literals are lowercase: true, false, null`);
      fail(`Unexpected word "${word}", expected a value`);
    }
    if (c === "}" || c === "]") fail(`Unexpected ${show(c)}, expected a value`);
    fail(`Unexpected character ${show(c)}, expected a value`);
  }

  function object() {
    const open = i++;
    const o = {};
    const seen = new Set();
    ws();
    if (text[i] === "}") { i++; return o; }
    for (;;) {
      ws();
      if (text[i] !== '"') {
        if (text[i] === undefined) fail(`Unexpected end of input: the object opened at line ${lineCol(text, open).line} is never closed`);
        if (text[i] === "'") fail("Property names must use double quotes, not single quotes");
        if (/[A-Za-z_$]/.test(text[i])) fail("Property names must be double-quoted strings");
        fail(`Expected a property name in double quotes, found ${show(text[i])}`);
      }
      const kpos = i;
      const k = string();
      if (seen.has(k)) warn(`Duplicate key "${k}"; the last value wins`, kpos);
      seen.add(k);
      ws();
      if (text[i] !== ":") fail(`Expected ':' after property name "${k}", found ${show(text[i])}`);
      i++;
      const v = value();
      Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
      ws();
      if (text[i] === ",") {
        const comma = i++;
        ws();
        if (text[i] === "}") fail("Trailing comma is not allowed before '}'", comma);
        continue;
      }
      if (text[i] === "}") { i++; return o; }
      if (text[i] === undefined) fail(`Unexpected end of input: the object opened at line ${lineCol(text, open).line} is never closed`);
      fail(`Expected ',' or '}' after property value, found ${show(text[i])}`);
    }
  }

  function array() {
    const open = i++;
    const a = [];
    ws();
    if (text[i] === "]") { i++; return a; }
    for (;;) {
      a.push(value());
      ws();
      if (text[i] === ",") {
        const comma = i++;
        ws();
        if (text[i] === "]") fail("Trailing comma is not allowed before ']'", comma);
        continue;
      }
      if (text[i] === "]") { i++; return a; }
      if (text[i] === undefined) fail(`Unexpected end of input: the array opened at line ${lineCol(text, open).line} is never closed`);
      fail(`Expected ',' or ']' after array item, found ${show(text[i])}`);
    }
  }

  function string() {
    const start = i++;
    let out = "";
    for (;;) {
      const c = text[i];
      if (c === undefined) fail("Unterminated string: missing closing double quote", start);
      if (c === '"') { i++; return out; }
      if (c === "\\") {
        const e = text[i + 1];
        const map = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
        if (e in map) { out += map[e]; i += 2; continue; }
        if (e === "u") {
          const hex = text.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail("Invalid unicode escape: \\u must be followed by four hex digits");
          out += String.fromCharCode(parseInt(hex, 16));
          i += 6;
          continue;
        }
        fail(`Invalid escape sequence \\${e === undefined ? "" : e}`);
      }
      if (c.charCodeAt(0) < 0x20) fail(c === "\n" ? "Line break inside a string; escape it as \\n" : c === "\t" ? "Tab inside a string; escape it as \\t" : "Control character inside a string must be escaped");
      out += c;
      i++;
    }
  }

  function number() {
    const start = i;
    if (text[i] === "-" && !(text[i + 1] >= "0" && text[i + 1] <= "9")) fail("Expected a digit after '-'");
    if (text[i] === "0" && /\d/.test(text[i + 1] || "")) fail("Numbers cannot have leading zeros");
    NUM_RE.lastIndex = i;
    const m = NUM_RE.exec(text);
    i += m[0].length;
    if (text[i] === ".") fail("Expected a digit after the decimal point", i + 1);
    if (text[i] === "e" || text[i] === "E") fail("Expected a digit in the exponent", i + 1);
    const raw = m[0];
    const n = Number(raw);
    if (/^-?\d+$/.test(raw) && !Number.isSafeInteger(n)) warn(`${raw} is larger than JavaScript can represent exactly; it becomes ${n}`, start);
    return n;
  }

  let result;
  try {
    result = value();
  } catch (e) {
    if (e instanceof RangeError) throw new JsonError("Nesting is too deep to parse", i, text);
    throw e;
  }
  ws();
  if (i < text.length) fail(`Unexpected ${show(text[i])} after the end of the JSON value`);
  return { value: result, warnings };
}

/* ---------- formatting & stats ---------- */

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (isObj(v)) {
    const o = {};
    for (const k of Object.keys(v).sort()) Object.defineProperty(o, k, { value: sortKeys(v[k]), enumerable: true, writable: true, configurable: true });
    return o;
  }
  return v;
}

function format(v, indent = 2, sorted = false) {
  return JSON.stringify(sorted ? sortKeys(v) : v, null, indent);
}

function stats(v) {
  let nodes = 0, maxDepth = 0, keys = 0;
  (function walk(x, d) {
    nodes++;
    if (d > maxDepth) maxDepth = d;
    if (Array.isArray(x)) x.forEach((y) => walk(y, d + 1));
    else if (isObj(x)) for (const k of Object.keys(x)) { keys++; walk(x[k], d + 1); }
  })(v, 0);
  return { nodes, depth: maxDepth, keys };
}

/* ---------- path query (JSONPath subset) ---------- */

const IDENT = /^[A-Za-z_$][\w$]*$/;
const pathKey = (k) => (typeof k === "number" ? `[${k}]` : IDENT.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`);

function parseQuery(q) {
  let s = q.trim();
  if (s.startsWith("$")) s = s.slice(1);
  else if (s && !s.startsWith(".") && !s.startsWith("[")) s = "." + s;
  const steps = [];
  let i = 0;
  const err = (m) => { throw new Error(`Query error at position ${i + 1}: ${m}`); };
  while (i < s.length) {
    let desc = false;
    if (s.startsWith("..", i)) { desc = true; i += 2; }
    else if (s[i] === ".") i++;
    else if (s[i] !== "[") err(`unexpected '${s[i]}'`);

    if (s[i] === "[") {
      const close = findClose(s, i);
      if (close < 0) err("missing ]");
      steps.push({ desc, sel: parseBracket(s.slice(i + 1, close).trim(), err) });
      i = close + 1;
    } else if (s[i] === "*") {
      steps.push({ desc, sel: { kind: "wild" } });
      i++;
    } else {
      const m = /^[A-Za-z_$][\w$-]*/.exec(s.slice(i));
      if (!m) err("expected a property name");
      steps.push({ desc, sel: { kind: "names", names: [m[0]] } });
      i += m[0].length;
    }
  }
  return steps;
}

function findClose(s, i) {
  let depth = 0, quote = null;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (quote) { if (c === "\\") k++; else if (c === quote) quote = null; continue; }
    if (c === "'" || c === '"') quote = c;
    else if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") { depth--; if (depth === 0 && c === "]") return k; }
  }
  return -1;
}

function parseLiteral(t, err) {
  t = t.trim();
  if (/^'.*'$/.test(t)) return t.slice(1, -1).replace(/\\'/g, "'");
  if (/^".*"$/.test(t)) return JSON.parse(t);
  if (t === "true") return true;
  if (t === "false") return false;
  if (t === "null") return null;
  if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(t)) return Number(t);
  return err(`cannot read the value ${t}`);
}

function parseBracket(inner, err) {
  if (inner === "*") return { kind: "wild" };
  if (inner.startsWith("?")) {
    const m = /^\?\s*\((.*)\)$/.exec(inner);
    if (!m) err("filters look like [?(@.price < 10)]");
    return { kind: "filter", test: compileFilter(m[1], err) };
  }
  const slice = /^(-?\d*)\s*:\s*(-?\d*)$/.exec(inner);
  if (slice) return { kind: "slice", start: slice[1] === "" ? null : Number(slice[1]), end: slice[2] === "" ? null : Number(slice[2]) };
  const parts = inner.split(/,(?=(?:[^'"]|'[^']*'|"[^"]*")*$)/).map((p) => p.trim());
  if (parts.every((p) => /^-?\d+$/.test(p))) return { kind: "indices", list: parts.map(Number) };
  return { kind: "names", names: parts.map((p) => { const v = parseLiteral(p, err); if (typeof v !== "string") err("use quotes around names in brackets"); return v; }) };
}

function getPath(v, rel) {
  if (!rel) return { ok: true, v };
  for (const part of rel.split(".")) {
    if (v === null || typeof v !== "object" || !(part in v)) return { ok: false };
    v = v[part];
  }
  return { ok: true, v };
}

function compileFilter(expr, err) {
  const ors = expr.split("||").map((o) => o.split("&&").map((c) => {
    const m = /^\s*@((?:\.[A-Za-z_$][\w$]*)*)\s*(?:(==|!=|<=|>=|<|>|=~)\s*(.+?))?\s*$/.exec(c);
    if (!m) err(`cannot read the condition "${c.trim()}"`);
    const rel = m[1].slice(1);
    if (!m[2]) return (x) => getPath(x, rel).ok;
    const op = m[2];
    let lit;
    if (op === "=~") {
      const rm = /^\/(.*)\/([a-z]*)$/.exec(m[3].trim());
      if (!rm) err("=~ needs a regex like /abc/i");
      lit = new RegExp(rm[1], rm[2]);
    } else lit = parseLiteral(m[3], err);
    return (x) => {
      const g = getPath(x, rel);
      if (!g.ok) return false;
      const a = g.v;
      switch (op) {
        case "==": return a === lit;
        case "!=": return a !== lit;
        case "<": return a < lit;
        case "<=": return a <= lit;
        case ">": return a > lit;
        case ">=": return a >= lit;
        case "=~": return typeof a === "string" && lit.test(a);
      }
      return false;
    };
  }));
  return (x) => ors.some((ands) => ands.every((f) => f(x)));
}

function children(node) {
  const { value, path } = node;
  if (Array.isArray(value)) return value.map((v, k) => ({ value: v, path: path + pathKey(k) }));
  if (isObj(value)) return Object.keys(value).map((k) => ({ value: value[k], path: path + pathKey(k) }));
  return [];
}

function descendants(node, out = []) {
  out.push(node);
  for (const c of children(node)) descendants(c, out);
  return out;
}

function query(data, q) {
  const steps = parseQuery(q);
  let nodes = [{ value: data, path: "$" }];
  for (const { desc, sel } of steps) {
    const pool = desc ? nodes.flatMap((n) => descendants(n)) : nodes;
    const next = [];
    for (const n of pool) {
      const v = n.value;
      if (sel.kind === "wild") next.push(...children(n));
      else if (sel.kind === "names") {
        if (isObj(v)) for (const k of sel.names) if (Object.prototype.hasOwnProperty.call(v, k)) next.push({ value: v[k], path: n.path + pathKey(k) });
      } else if (sel.kind === "indices") {
        if (Array.isArray(v)) for (let k of sel.list) { if (k < 0) k += v.length; if (k >= 0 && k < v.length) next.push({ value: v[k], path: n.path + pathKey(k) }); }
      } else if (sel.kind === "slice") {
        if (Array.isArray(v)) {
          const len = v.length;
          let s = sel.start ?? 0, e = sel.end ?? len;
          if (s < 0) s = Math.max(0, len + s);
          if (e < 0) e = Math.max(0, len + e);
          for (let k = s; k < Math.min(e, len); k++) next.push({ value: v[k], path: n.path + pathKey(k) });
        }
      } else if (sel.kind === "filter") {
        for (const c of children(n)) if (sel.test(c.value)) next.push(c);
      }
    }
    nodes = next;
  }
  return nodes;
}

/* ---------- structural diff ---------- */

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, k) => deepEqual(x, b[k]));
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
}

const kindOf = (v) => (Array.isArray(v) ? "array" : isObj(v) ? "object" : "prim");

/** Align two arrays with an LCS over deep equality. Returns ops: ["eq",i,j] | ["del",i] | ["ins",j]. */
function alignArrays(a, b) {
  const n = a.length, m = b.length;
  if (n * m > 250000) {
    const ops = [];
    for (let k = 0; k < Math.max(n, m); k++) {
      if (k < n && k < m) {
        if (deepEqual(a[k], b[k])) ops.push(["eq", k, k]);
        else ops.push(["del", k], ["ins", k]);
      } else if (k < n) ops.push(["del", k]);
      else ops.push(["ins", k]);
    }
    return ops;
  }
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--)
    dp[x][y] = deepEqual(a[x], b[y]) ? dp[x + 1][y + 1] + 1 : Math.max(dp[x + 1][y], dp[x][y + 1]);
  const ops = [];
  let x = 0, y = 0;
  while (x < n && y < m) {
    if (deepEqual(a[x], b[y])) { ops.push(["eq", x++, y++]); }
    else if (dp[x + 1][y] >= dp[x][y + 1]) ops.push(["del", x++]);
    else ops.push(["ins", y++]);
  }
  while (x < n) ops.push(["del", x++]);
  while (y < m) ops.push(["ins", y++]);
  return ops;
}

/**
 * Diff two values. Returns { lines, added, removed, changed } where each line is
 * { sign: " " | "+" | "-", depth, text, path }.
 */
function diff(a, b, { showUnchanged = false } = {}) {
  const lines = [];
  const counts = { added: 0, removed: 0, changed: 0 };
  const label = (key) => (key === null ? "" : typeof key === "number" ? "" : JSON.stringify(key) + ": ");

  function summary(v) {
    if (Array.isArray(v)) return v.length ? `[ ${v.length} item${v.length > 1 ? "s" : ""} ]` : "[]";
    const n = Object.keys(v).length;
    return n ? `{ ${n} key${n > 1 ? "s" : ""} }` : "{}";
  }

  function emit(v, key, depth, sign, path) {
    const pre = label(key);
    if (Array.isArray(v) || isObj(v)) {
      const entries = Array.isArray(v) ? v.map((x, k) => [k, x]) : Object.keys(v).map((k) => [k, v[k]]);
      if (!entries.length) { lines.push({ sign, depth, text: pre + (Array.isArray(v) ? "[]" : "{}"), path }); return; }
      lines.push({ sign, depth, text: pre + (Array.isArray(v) ? "[" : "{"), path });
      for (const [k, x] of entries) emit(x, k, depth + 1, sign, path + pathKey(k));
      lines.push({ sign, depth, text: Array.isArray(v) ? "]" : "}", path });
    } else {
      lines.push({ sign, depth, text: pre + JSON.stringify(v), path });
    }
  }

  function walk(x, y, key, depth, path) {
    if (deepEqual(x, y)) {
      if (!showUnchanged && kindOf(x) !== "prim") lines.push({ sign: " ", depth, text: label(key) + summary(x), path, folded: true });
      else emit(x, key, depth, " ", path);
      return;
    }
    const kx = kindOf(x), ky = kindOf(y);
    if (kx !== ky || kx === "prim") {
      counts.changed++;
      emit(x, key, depth, "-", path);
      emit(y, key, depth, "+", path);
      return;
    }
    const pre = label(key);
    if (kx === "object") {
      lines.push({ sign: " ", depth, text: pre + "{", path });
      const keys = Object.keys(x).concat(Object.keys(y).filter((k) => !Object.prototype.hasOwnProperty.call(x, k)));
      for (const k of keys) {
        const inX = Object.prototype.hasOwnProperty.call(x, k), inY = Object.prototype.hasOwnProperty.call(y, k);
        const p = path + pathKey(k);
        if (inX && !inY) { counts.removed++; emit(x[k], k, depth + 1, "-", p); }
        else if (!inX && inY) { counts.added++; emit(y[k], k, depth + 1, "+", p); }
        else walk(x[k], y[k], k, depth + 1, p);
      }
      lines.push({ sign: " ", depth, text: "}", path });
      return;
    }
    lines.push({ sign: " ", depth, text: pre + "[", path });
    const ops = alignArrays(x, y);
    for (let k = 0; k < ops.length; k++) {
      const op = ops[k];
      if (op[0] === "eq") { walk(x[op[1]], y[op[2]], op[2], depth + 1, path + pathKey(op[2])); continue; }
      // Pair a run of deletions with the insertions that follow so edited items diff in place.
      const dels = [], ins = [];
      while (k < ops.length && ops[k][0] === "del") dels.push(ops[k++][1]);
      while (k < ops.length && ops[k][0] === "ins") ins.push(ops[k++][1]);
      k--;
      const pairs = Math.min(dels.length, ins.length);
      for (let p = 0; p < pairs; p++) {
        const dx = x[dels[p]], iy = y[ins[p]];
        if (kindOf(dx) !== "prim" && kindOf(dx) === kindOf(iy)) walk(dx, iy, ins[p], depth + 1, path + pathKey(ins[p]));
        else { counts.changed++; emit(dx, dels[p], depth + 1, "-", path + pathKey(dels[p])); emit(iy, ins[p], depth + 1, "+", path + pathKey(ins[p])); }
      }
      for (let p = pairs; p < dels.length; p++) { counts.removed++; emit(x[dels[p]], dels[p], depth + 1, "-", path + pathKey(dels[p])); }
      for (let p = pairs; p < ins.length; p++) { counts.added++; emit(y[ins[p]], ins[p], depth + 1, "+", path + pathKey(ins[p])); }
    }
    lines.push({ sign: " ", depth, text: "]", path });
  }

  walk(a, b, null, 0, "$");
  return { lines, ...counts };
}

/* ---------- TypeScript ---------- */

const pascal = (s) => {
  const p = String(s).replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : "")).replace(/^[a-z]/, (c) => c.toUpperCase());
  return /^[A-Za-z_$]/.test(p) ? p : "T" + p;
};
const singular = (s) => (/ies$/i.test(s) ? s.slice(0, -3) + "y" : /(ss|us)$/i.test(s) ? s : /s$/i.test(s) ? s.slice(0, -1) : s + "Item");

function toTypeScript(data, rootName = "Root") {
  const decls = [];
  const bySig = new Map();
  const used = new Set();

  function uniqueName(base) {
    let name = base || "Item", k = 2;
    while (used.has(name)) name = base + k++;
    used.add(name);
    return name;
  }

  function typeOf(values, hint) {
    const prims = new Set();
    const objs = [], arrs = [];
    for (const v of values) {
      if (v === null) prims.add("null");
      else if (Array.isArray(v)) arrs.push(v);
      else if (typeof v === "object") objs.push(v);
      else prims.add(typeof v);
    }
    const parts = [];
    if (objs.length) parts.push(iface(objs, hint));
    if (arrs.length) {
      const items = arrs.flat();
      const el = items.length ? typeOf(items, singular(hint)) : "unknown";
      parts.push(el.includes(" | ") ? `(${el})[]` : `${el}[]`);
    }
    for (const p of ["string", "number", "boolean", "null"]) if (prims.has(p)) parts.push(p);
    return parts.join(" | ") || "unknown";
  }

  function iface(objs, hint) {
    const keys = [];
    const seen = new Set();
    for (const o of objs) for (const k of Object.keys(o)) if (!seen.has(k)) { seen.add(k); keys.push(k); }
    const props = keys.map((k) => {
      const vals = objs.filter((o) => Object.prototype.hasOwnProperty.call(o, k)).map((o) => o[k]);
      const optional = vals.length < objs.length;
      const name = IDENT.test(k) ? k : JSON.stringify(k);
      return `  ${name}${optional ? "?" : ""}: ${typeOf(vals, pascal(k))};`;
    });
    const body = props.join("\n");
    if (bySig.has(body)) return bySig.get(body);
    const name = uniqueName(pascal(hint));
    bySig.set(body, name);
    decls.push(`export interface ${name} {\n${body}\n}`);
    return name;
  }

  const root = pascal(rootName) || "Root";
  let top;
  if (isObj(data)) {
    top = typeOf([data], root);
    if (top !== root) decls.push(`export type ${root} = ${top};`);
  } else {
    used.add(root);
    top = typeOf([data], root);
    decls.push(`export type ${root} = ${top};`);
  }
  return decls.reverse().join("\n\n") + "\n";
}

/* ---------- CSV ---------- */

function flatten(v, prefix, out) {
  if (isObj(v)) {
    const ks = Object.keys(v);
    if (!ks.length && prefix) out[prefix] = "{}";
    for (const k of ks) flatten(v[k], prefix ? `${prefix}.${k}` : k, out);
  } else if (Array.isArray(v)) {
    out[prefix || "value"] = JSON.stringify(v);
  } else {
    out[prefix || "value"] = v === null ? "" : String(v);
  }
  return out;
}

function toCSV(data, delimiter = ",") {
  const rows = Array.isArray(data) ? data : [data];
  if (!rows.length) return { csv: "", columns: 0, rows: 0 };
  const flat = rows.map((r) => flatten(r, "", {}));
  const cols = [];
  const seen = new Set();
  for (const r of flat) for (const k of Object.keys(r)) if (!seen.has(k)) { seen.add(k); cols.push(k); }
  const cell = (s) => {
    s = s === undefined ? "" : String(s);
    return s.includes(delimiter) || /["\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.map(cell).join(delimiter)].concat(flat.map((r) => cols.map((c) => cell(r[c])).join(delimiter)));
  return { csv: lines.join("\r\n") + "\r\n", columns: cols.length, rows: flat.length };
}

const api = { parse, lineCol, format, sortKeys, stats, query, parseQuery, diff, deepEqual, toTypeScript, toCSV, pathKey, JsonError };
if (typeof module !== "undefined" && module.exports) module.exports = api;
root.Rupa = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
