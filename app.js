(function () {
"use strict";
const F = window.Rupa;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const inputA = $("#input");
const inputB = $("#input-b");
const STORE = "rupa:v1";

const SAMPLE_A = {
  store: {
    name: "Corner Books",
    open: true,
    book: [
      { category: "reference", author: "Nigel Rees", title: "Sayings of the Century", price: 8.95 },
      { category: "fiction", author: "Evelyn Waugh", title: "Sword of Honour", price: 12.99 },
      { category: "fiction", author: "Herman Melville", title: "Moby Dick", isbn: "0-553-21311-3", price: 8.99 },
      { category: "fiction", author: "J. R. R. Tolkien", title: "The Lord of the Rings", isbn: "0-395-19395-8", price: 22.99 },
    ],
    bicycle: { color: "red", price: 19.95 },
    manager: null,
  },
};
const SAMPLE_B = {
  store: {
    name: "Corner Books",
    open: true,
    book: [
      { category: "reference", author: "Nigel Rees", title: "Sayings of the Century", price: 8.95 },
      { category: "fiction", author: "Evelyn Waugh", title: "Sword of Honour", price: 10.99 },
      { category: "fiction", author: "Herman Melville", title: "Moby Dick", isbn: "0-553-21311-3", price: 8.99 },
      { category: "fiction", author: "Ursula K. Le Guin", title: "The Dispossessed", price: 9.5 },
      { category: "fiction", author: "J. R. R. Tolkien", title: "The Lord of the Rings", isbn: "0-395-19395-8", price: 22.99 },
    ],
    bicycle: { color: "blue", price: 19.95 },
    hours: "9-18",
  },
};

const state = { tab: "format", style: "pretty", a: null, b: null };

/* ---------- storage ---------- */
function loadStore() { try { return JSON.parse(localStorage.getItem(STORE) || "null"); } catch { return null; } }
function saveStore() {
  try {
    const a = inputA.value, b = inputB.value;
    if (a.length + b.length < 2_000_000) localStorage.setItem(STORE, JSON.stringify({ a, b, tab: state.tab }));
  } catch { /* storage unavailable or full */ }
}

/* ---------- toast & copy ---------- */
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("show"), 1500);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast("Copied"); }
  catch {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.append(ta); ta.select();
    try { document.execCommand("copy"); toast("Copied"); } catch { toast("Copy is blocked here"); }
    ta.remove();
  }
}
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- parsing ---------- */
function parseText(text) {
  if (!text.trim()) return { empty: true };
  try { return F.parse(text); } catch (e) {
    if (e instanceof F.JsonError) return { error: e };
    return { error: { message: String(e.message || e), line: 1, col: 1, pos: 0 } };
  }
}

const bytes = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
const typeName = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

function renderGutter(editor, text, errLine) {
  const g = editor.querySelector(".gutter");
  const n = text.split("\n").length;
  let html = "";
  for (let k = 1; k <= n; k++) html += (k === errLine ? `<span class="err">${k}</span>` : k) + "\n";
  g.innerHTML = html;
  g.scrollTop = editor.querySelector("textarea").scrollTop;
}

function excerpt(text, line, col) {
  const lines = text.split("\n");
  const show = (s) => s.replace(/\t/g, "  ");
  const width = String(line).length;
  const out = [];
  const winStart = col > 70 ? col - 40 : 0;
  const cut = (s) => (winStart ? "..." + s.slice(winStart, winStart + 90) : s.slice(0, 110));
  if (line > 1) out.push(`${String(line - 1).padStart(width)} | ${esc(show(cut(lines[line - 2] || "")))}`);
  const cur = lines[line - 1] || "";
  out.push(`${String(line).padStart(width)} | ${esc(show(cut(cur)))}`);
  const before = cur.slice(winStart, col - 1);
  const pad = show(before).length + (winStart ? 3 : 0);
  out.push(`${" ".repeat(width)} | ${" ".repeat(pad)}<span class="caret">^</span>`);
  return out.join("\n");
}

function renderStatus(el, res, text, which) {
  el.className = "status";
  if (res.empty) { el.innerHTML = `<span class="meta">Paste JSON${which ? " for the second document" : ""}, open a file, or drop one onto the editor.</span>`; return; }
  if (res.error) {
    const e = res.error;
    el.className = "status bad";
    el.innerHTML = `<div class="head"><span>Line ${e.line}, column ${e.col}</span><button class="goto" data-pos="${e.pos}" data-which="${which}">Go to error</button></div>
      <p class="msg">${esc(e.message)}</p><pre>${excerpt(text, e.line, e.col)}</pre>`;
    return;
  }
  const v = res.value;
  const st = F.stats(v);
  const shape = Array.isArray(v) ? `array of ${v.length}` : v !== null && typeof v === "object" ? `object with ${Object.keys(v).length} key${Object.keys(v).length === 1 ? "" : "s"}` : typeName(v);
  let html = `<span class="ok">Valid JSON.</span> <span class="meta">${shape}, ${st.nodes} values, depth ${st.depth}, ${bytes(new Blob([text]).size)}</span>`;
  if (res.warnings.length) html += `<ul>${res.warnings.slice(0, 8).map((w) => `<li>Line ${w.line}, column ${w.col}: ${esc(w.msg)}</li>`).join("")}</ul>`;
  el.innerHTML = html;
}

document.addEventListener("click", (e) => {
  const b = e.target.closest(".goto");
  if (!b) return;
  const ta = b.dataset.which ? inputB : inputA;
  const pos = Number(b.dataset.pos);
  ta.focus();
  ta.setSelectionRange(pos, Math.min(pos + 1, ta.value.length));
  const line = ta.value.slice(0, pos).split("\n").length;
  ta.scrollTop = Math.max(0, (line - 4) * parseFloat(getComputedStyle(ta).lineHeight));
});

/* ---------- JSON highlighting ---------- */
const TOKEN_RE = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
function highlight(json) {
  if (json.length > 1_500_000) return esc(json);
  let out = "", last = 0, m;
  TOKEN_RE.lastIndex = 0;
  while ((m = TOKEN_RE.exec(json))) {
    out += esc(json.slice(last, m.index));
    if (m[1]) out += m[2] ? `<span class="k">${esc(m[1])}</span>${m[2]}` : `<span class="s">${esc(m[1])}</span>`;
    else if (m[3]) out += `<span class="l">${m[3]}</span>`;
    else out += `<span class="n">${m[0]}</span>`;
    last = TOKEN_RE.lastIndex;
  }
  return out + esc(json.slice(last));
}

const needValid = (el, res) => {
  if (res.empty) { el.innerHTML = `<span class="empty-note">Nothing to show yet. Add some JSON on the left.</span>`; return false; }
  if (res.error) { el.innerHTML = `<span class="empty-note">Fix the error on line ${res.error.line} first.</span>`; return false; }
  return true;
};

/* ---------- panels ---------- */
function indentValue() { const v = $("#indent").value; return v === "tab" ? "\t" : Number(v); }

function formatted() {
  const res = state.a;
  if (!res || res.error || res.empty) return null;
  const v = $("#sort").checked ? F.sortKeys(res.value) : res.value;
  return state.style === "min" ? JSON.stringify(v) : JSON.stringify(v, null, indentValue());
}

function renderFormat() {
  const el = $("#format-out");
  if (!needValid(el, state.a)) return;
  el.innerHTML = highlight(formatted());
}

function renderTree() {
  const host = $("#tree");
  if (!needValid(host, state.a)) return;
  host.textContent = "";
  const ul = document.createElement("ul");
  ul.append(treeNode(null, state.a.value, "$", 0));
  host.append(ul);
}

function primSpan(v) {
  const s = document.createElement("span");
  s.className = typeof v === "string" ? "s" : typeof v === "number" ? "n" : "l";
  s.textContent = JSON.stringify(v);
  return s;
}

function keyLabel(parent, key) {
  const frag = document.createDocumentFragment();
  if (key === null) return frag;
  const k = document.createElement("span");
  k.className = typeof key === "number" ? "meta" : "k";
  k.textContent = typeof key === "number" ? String(key) : JSON.stringify(key);
  frag.append(k, document.createTextNode(": "));
  return frag;
}

function treeNode(key, value, path, depth) {
  const li = document.createElement("li");
  li.dataset.path = path;
  const isArr = Array.isArray(value);
  if (value !== null && typeof value === "object") {
    const entries = isArr ? value.map((v, k) => [k, v]) : Object.keys(value).map((k) => [k, value[k]]);
    const det = document.createElement("details");
    const sum = document.createElement("summary");
    sum.append(keyLabel(li, key));
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = isArr ? `[ ${entries.length} ]` : `{ ${entries.length} }`;
    sum.append(meta);
    det.append(sum);
    let filled = false;
    det._fill = () => {
      if (filled) return;
      filled = true;
      const ul = document.createElement("ul");
      for (const [k, v] of entries) ul.append(treeNode(k, v, path + F.pathKey(k), depth + 1));
      det.append(ul);
    };
    det.addEventListener("toggle", () => { if (det.open) det._fill(); });
    if (depth < 2) { det._fill(); det.open = true; }
    li.append(det);
  } else {
    const leaf = document.createElement("span");
    leaf.className = "leaf";
    leaf.tabIndex = 0;
    leaf.append(keyLabel(li, key), primSpan(value));
    li.append(leaf);
  }
  return li;
}

function selectTreeLine(target) {
  const li = target.closest("li[data-path]");
  if (!li) return null;
  document.querySelectorAll("#tree .sel").forEach((x) => x.classList.remove("sel"));
  const line = target.closest("summary, .leaf");
  if (line) line.classList.add("sel");
  $("#tree-path").textContent = li.dataset.path;
  return li.dataset.path;
}
$("#tree").addEventListener("click", (e) => selectTreeLine(e.target));
$("#tree").addEventListener("focusin", (e) => selectTreeLine(e.target));
const sendToQuery = (path) => { $("#query").value = path; setTab("query"); };
$("#tree").addEventListener("dblclick", (e) => { const p = selectTreeLine(e.target); if (p) sendToQuery(p); });
$("#tree").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.classList.contains("leaf")) { const p = selectTreeLine(e.target); if (p) sendToQuery(p); }
});
function openAll(det) { det._fill && det._fill(); det.open = true; det.querySelectorAll(":scope > ul > li > details").forEach(openAll); }
$("#expand-all").addEventListener("click", () => document.querySelectorAll("#tree > ul > li > details").forEach(openAll));
$("#collapse-all").addEventListener("click", () => document.querySelectorAll("#tree details").forEach((d) => { d.open = false; }));

function renderQuery() {
  const out = $("#query-out");
  const status = $("#query-status");
  out.innerHTML = "";
  if (!state.a || state.a.empty) { status.textContent = "Add some JSON on the left to query it."; return; }
  if (state.a.error) { status.textContent = `Fix the error on line ${state.a.error.line} first.`; return; }
  const q = $("#query").value;
  if (!q.trim()) { status.textContent = "Type a path such as $.store.book[0].title"; return; }
  let nodes;
  try { nodes = F.query(state.a.value, q); } catch (e) { status.textContent = e.message; return; }
  status.textContent = nodes.length ? `${nodes.length} result${nodes.length > 1 ? "s" : ""}` : "No results. Check the property names against the tree view.";
  out.innerHTML = nodes.slice(0, 500).map((n) => {
    let s = JSON.stringify(n.value, null, 2);
    if (s.length > 4000) s = s.slice(0, 4000) + "\n...";
    return `<li><span class="p">${esc(n.path)}</span><pre>${highlight(s)}</pre></li>`;
  }).join("") + (nodes.length > 500 ? `<li class="p">Showing the first 500.</li>` : "");
}

function renderDiff() {
  renderStatus($("#status-b"), state.b, inputB.value, "b");
  renderGutter($("#editor-b"), inputB.value, state.b && state.b.error ? state.b.error.line : 0);
  const out = $("#diff-out");
  const sum = $("#diff-summary");
  sum.textContent = "";
  if (!needValid(out, state.a)) return;
  if (state.b.empty) { out.innerHTML = `<span class="empty-note">Paste a second document above to compare.</span>`; return; }
  if (state.b.error) { out.innerHTML = `<span class="empty-note">Fix the error in the second document first.</span>`; return; }
  const d = F.diff(state.a.value, state.b.value, { showUnchanged: $("#show-unchanged").checked });
  if (!d.added && !d.removed && !d.changed) sum.textContent = "The documents are identical.";
  else sum.innerHTML = `<span class="a">${d.added} added</span>, <span class="r">${d.removed} removed</span>, ${d.changed} changed`;
  out.innerHTML = d.lines.map((l) => {
    const cls = l.sign === "+" ? "add" : l.sign === "-" ? "del" : l.folded ? "fold" : "";
    return `<span class="ln ${cls}" title="${esc(l.path)}"><span class="sg">${l.sign === " " ? "" : l.sign}</span>${"  ".repeat(l.depth)}${esc(l.text)}</span>`;
  }).join("");
}

function renderTS() {
  const el = $("#ts-out");
  if (!needValid(el, state.a)) return;
  el.textContent = F.toTypeScript(state.a.value, $("#ts-root").value.trim() || "Root");
}

function firstObjectArray(root) {
  const queue = [{ value: root, path: "$" }];
  while (queue.length) {
    const { value, path } = queue.shift();
    if (Array.isArray(value)) {
      if (value.length && value.every((x) => x !== null && typeof x === "object" && !Array.isArray(x))) return { value, path };
      value.forEach((x, k) => queue.push({ value: x, path: path + F.pathKey(k) }));
    } else if (value !== null && typeof value === "object") {
      for (const k of Object.keys(value)) queue.push({ value: value[k], path: path + F.pathKey(k) });
    }
  }
  return null;
}

function csvDelim() { const v = $("#delim").value; return v === "tab" ? "\t" : v; }
function renderCSV() {
  const el = $("#csv-out");
  const sum = $("#csv-summary");
  sum.textContent = "";
  if (!needValid(el, state.a)) return;
  let v = state.a.value;
  let note = "";
  if (!Array.isArray(v)) {
    const found = firstObjectArray(v);
    if (found) { v = found.value; note = ` Rows taken from ${found.path}, the first array of objects.`; }
    else note = " The root is not an array, so it became a single row.";
  }
  const r = F.toCSV(v, csvDelim());
  el.textContent = r.csv || "";
  if (!r.rows) { el.innerHTML = `<span class="empty-note">The array is empty, so there are no rows.</span>`; return; }
  sum.textContent = `${r.rows} row${r.rows > 1 ? "s" : ""}, ${r.columns} column${r.columns > 1 ? "s" : ""}. Nested objects use dotted column names; arrays are kept as JSON.${note}`;
}

const RENDER = { format: renderFormat, tree: renderTree, query: renderQuery, diff: renderDiff, ts: renderTS, csv: renderCSV };

/* ---------- update loop ---------- */
function refresh({ a = true, b = true } = {}) {
  if (a) {
    state.a = parseText(inputA.value);
    renderStatus($("#status"), state.a, inputA.value, "");
    renderGutter($("#editor-a"), inputA.value, state.a.error ? state.a.error.line : 0);
  }
  if (b) state.b = parseText(inputB.value);
  RENDER[state.tab]();
  saveStore();
}

let t;
const later = (opts) => { clearTimeout(t); t = setTimeout(() => refresh(opts), 160); };
inputA.addEventListener("input", () => later({ a: true, b: false }));
inputB.addEventListener("input", () => later({ a: false, b: true }));
for (const id of ["editor-a", "editor-b"]) {
  const ed = document.getElementById(id);
  const ta = ed.querySelector("textarea");
  const g = ed.querySelector(".gutter");
  ta.addEventListener("scroll", () => { g.scrollTop = ta.scrollTop; });
  ed.addEventListener("dragover", (e) => { e.preventDefault(); });
  ed.addEventListener("drop", (e) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f) readFile(f, ta);
  });
}

function readFile(file, ta) {
  const r = new FileReader();
  r.onload = () => { ta.value = String(r.result); refresh(); toast(`Loaded ${file.name}`); };
  r.onerror = () => toast("Could not read that file");
  r.readAsText(file);
}

/* ---------- tabs ---------- */
const tabs = [...document.querySelectorAll('[role="tab"]')];
function setTab(name) {
  state.tab = name;
  for (const b of tabs) {
    const on = b.dataset.tab === name;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
    document.getElementById(b.getAttribute("aria-controls")).hidden = !on;
  }
  $("#input-label-extra").textContent = name === "diff" ? "(first document)" : "";
  RENDER[name]();
  saveStore();
}
tabs.forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
$(".tabs").addEventListener("keydown", (e) => {
  const i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  let n = null;
  if (e.key === "ArrowRight") n = (i + 1) % tabs.length;
  if (e.key === "ArrowLeft") n = (i - 1 + tabs.length) % tabs.length;
  if (e.key === "Home") n = 0;
  if (e.key === "End") n = tabs.length - 1;
  if (n === null) return;
  e.preventDefault();
  tabs[n].focus();
  setTab(tabs[n].dataset.tab);
});

/* ---------- controls ---------- */
document.querySelectorAll(".seg [role=radio]").forEach((b) => b.addEventListener("click", () => {
  state.style = b.dataset.style;
  document.querySelectorAll(".seg [role=radio]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
  renderFormat();
}));
$("#indent").addEventListener("change", renderFormat);
$("#sort").addEventListener("change", renderFormat);
$("#apply-format").addEventListener("click", () => { const f = formatted(); if (f !== null) { inputA.value = f; refresh(); toast("Input replaced"); } });
$("#dl-format").addEventListener("click", () => { const f = formatted(); if (f !== null) download("data.json", f + "\n", "application/json"); });
$("#dl-ts").addEventListener("click", () => download("types.ts", $("#ts-out").textContent, "text/plain"));
$("#dl-csv").addEventListener("click", () => download("data.csv", $("#csv-out").textContent, "text/csv"));
document.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", () => copyText(document.getElementById(b.dataset.copy).textContent)));
$("#ts-root").addEventListener("input", renderTS);
$("#delim").addEventListener("change", renderCSV);
$("#show-unchanged").addEventListener("change", renderDiff);
$("#query").addEventListener("input", () => { clearTimeout(t); t = setTimeout(renderQuery, 120); });
document.querySelectorAll(".chip[data-q]").forEach((c) => c.addEventListener("click", () => { $("#query").value = c.dataset.q; renderQuery(); }));
$("#swap").addEventListener("click", () => { const x = inputA.value; inputA.value = inputB.value; inputB.value = x; refresh(); });
$("#sample").addEventListener("click", () => {
  inputA.value = JSON.stringify(SAMPLE_A, null, 2);
  inputB.value = JSON.stringify(SAMPLE_B, null, 2);
  refresh();
});
$("#clear").addEventListener("click", () => { inputA.value = ""; refresh(); inputA.focus(); });
$("#file").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) readFile(f, inputA); e.target.value = ""; });

/* ---------- theme ---------- */
const root = document.documentElement;
try { const th = localStorage.getItem("rupa:theme"); if (th) root.dataset.theme = th; } catch { /* ignore */ }
$("#theme").addEventListener("click", () => {
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  try { localStorage.setItem("rupa:theme", root.dataset.theme); } catch { /* ignore */ }
});

/* ---------- boot ---------- */
const saved = loadStore();
if (saved && (saved.a || saved.b)) {
  inputA.value = saved.a || "";
  inputB.value = saved.b || "";
} else {
  inputA.value = JSON.stringify(SAMPLE_A, null, 2);
  inputB.value = JSON.stringify(SAMPLE_B, null, 2);
}
refresh();
setTab(saved && RENDER[saved.tab] ? saved.tab : "format");
})();
