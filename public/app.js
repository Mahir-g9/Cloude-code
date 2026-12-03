import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const $ = (id) => document.getElementById(id);
const state = {
  supabase: null, user: null, mode: "signin", conversations: [], currentChat: null, messages: [],
  busy: false, abort: null, memory: [], features: { terminal: false, cloud: false, xshellz: false, retentionDays: 30 }, files: [],
  selectedModel: "cc/claude-sonnet-4-5-20250929"
};
const ico = (name, style = "solid") => `<i class="fa-${style} fa-${name}" aria-hidden="true"></i>`;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

/* ---------------------------------------------------------------- preferences */
const PREF_KEY = "cc_prefs_v1";
const prefs = { thinking: "low", search: true, terminal: true, sandboxNet: false, personalize: true, globalMemory: true, chatMemory: true };
try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch {}
const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch {} };
const THINK_LEVELS = [
  ["off", "Off", "Fastest"], ["low", "Low", "Quick check"], ["medium", "Medium", "Balanced"],
  ["high", "High", "Deep"], ["xhigh", "Very high", "Maximum"]
];

/* ---------------------------------------------------------------- models (unchanged) */
const omnirouteModels = [
{group:"Claude",id:"cc/claude-opus-4-6"},{group:"Claude",id:"cc/claude-sonnet-4-5-20250929"},{group:"Claude",id:"cc/claude-haiku-4-5-20251001"},
{group:"Claude (Kiro FREE)",id:"kr/claude-sonnet-4.5"},{group:"Claude (Kiro FREE)",id:"kr/claude-haiku-4.5"},{group:"Claude (Kiro FREE)",id:"kr/claude-opus-4.6"},
{group:"OpenAI",id:"cx/gpt-5.2-codex"},{group:"OpenAI",id:"cx/gpt-5.1-codex-max"},{group:"OpenAI",id:"gpt-5.5"},
{group:"GitHub Copilot",id:"gh/gpt-5"},{group:"GitHub Copilot",id:"gh/claude-4.5-sonnet"},{group:"GitHub Copilot",id:"gh/gemini-3.1-pro-preview"},
{group:"Gemini",id:"gc/gemini-3-flash-preview"},{group:"Gemini",id:"gc/gemini-2.5-pro"},{group:"Gemini (Vertex)",id:"gemini/gemini-3-pro"},{group:"Gemini (Vertex)",id:"gemini/gemini-3-flash"},
{group:"GLM",id:"glm/glm-4.7"},{group:"GLM",id:"glm-5.1"},{group:"MiniMax",id:"MiniMax-M2.7"},{group:"MiniMax",id:"MiniMax-M2.1"},
{group:"Kimi",id:"kimi-k2.5"},{group:"Kimi",id:"kimi-k2-thinking"},{group:"xAI",id:"grok-4.20-0309-reasoning"},
{group:"DeepSeek",id:"deepseek/deepseek-chat"},{group:"DeepSeek",id:"deepseek/deepseek-coder"},{group:"DeepSeek",id:"deepseek-r1"},{group:"Qwen",id:"qwen3-coder-plus"},
{group:"NVIDIA NIM",id:"nvidia/llama-3.3-70b-instruct"},{group:"NVIDIA NIM",id:"nvidia/mistral-7b-instruct"},
{group:"Groq",id:"groq/llama-3.3-70b"},{group:"Groq",id:"groq/mixtral-8x7b"},
{group:"HuggingFace",id:"Qwen 2.5 72B"},{group:"HuggingFace",id:"Llama 3.1 70B"},{group:"HuggingFace",id:"Llama 3.1 8B"},{group:"HuggingFace",id:"Mistral 7B"},{group:"HuggingFace",id:"Phi-3.5 Mini"}
];

//#region md
/* ---------------------------------------------------------------- markdown renderer (no libraries, escapes everything) */
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const R = (re) => re.source;
const DQ = R(/"(?:\\.|[^"\\\n])*"?/), SQ = R(/'(?:\\.|[^'\\\n])*'?/), BT = R(/`(?:\\.|[^`\\])*`?/);
const CSL = R(/\/\/[^\n]*/), CBL = R(/\/\*[\s\S]*?(?:\*\/|$)/), CHASH = R(/#[^\n]*/), CHTML = R(/<!--[\s\S]*?(?:-->|$)/);
const JS_KW = "const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw typeof instanceof in of this null undefined true false static get set yield void delete super";
const HL = {
  js: { c: [CSL, CBL], s: [DQ, SQ, BT], k: JS_KW },
  ts: { c: [CSL, CBL], s: [DQ, SQ, BT], k: JS_KW + " interface type enum implements private public protected readonly as" },
  json: { s: [DQ], k: "true false null" },
  py: { c: [CHASH], s: [DQ, SQ], k: "def class return if elif else for while in not and or is import from as with try except finally raise pass break continue lambda None True False self yield async await" },
  sh: { c: [CHASH], s: [DQ, SQ], k: "if then else elif fi for while do done case esac function in echo cd export npm node git pkg" },
  css: { c: [CBL], s: [DQ, SQ], k: "important" },
  html: { c: [CHTML], s: [DQ, SQ], t: R(/<\/?[A-Za-z][\w:-]*|\/?>/), n: false },
  yaml: { c: [CHASH], s: [DQ, SQ], k: "true false null yes no" }
};
const LANG_ALIAS = { javascript: "js", mjs: "js", cjs: "js", jsx: "js", node: "js", typescript: "ts", tsx: "ts", python: "py", bash: "sh", shell: "sh", zsh: "sh", console: "sh", yml: "yaml", htm: "html", xml: "html", svg: "html", jsonc: "json", scss: "css", markdown: "md" };
const EXT_LANG = { js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "ts", tsx: "ts", json: "json", css: "css", html: "html", htm: "html", py: "py", sh: "sh", bash: "sh", md: "md", yml: "yaml", yaml: "yaml", txt: "text" };

function highlight(code, lang) {
  const spec = HL[LANG_ALIAS[lang] || lang];
  if (!spec) return esc(code);
  const kinds = [], srcs = [];
  if (spec.c) { kinds.push("c"); srcs.push(spec.c.join("|")); }
  if (spec.s) { kinds.push("s"); srcs.push(spec.s.join("|")); }
  if (spec.t) { kinds.push("t"); srcs.push(spec.t); }
  if (spec.n !== false) { kinds.push("n"); srcs.push(String.raw`\b\d[\d_]*(?:\.\d+)?(?:[a-z]{1,3}|%)?`); }
  if (spec.k) { kinds.push("k"); srcs.push(`\\b(?:${spec.k.trim().split(/\s+/).join("|")})\\b`); }
  const re = new RegExp(srcs.map((s) => `(${s})`).join("|"), "g");
  let out = "", last = 0, m;
  while ((m = re.exec(code))) {
    if (m[0] === "") { re.lastIndex++; continue; }
    const gi = m.findIndex((v, i) => i > 0 && v !== undefined) - 1;
    out += esc(code.slice(last, m.index)) + `<span class="tk-${kinds[gi]}">${esc(m[0])}</span>`;
    last = m.index + m[0].length;
  }
  return out + esc(code.slice(last));
}

function inlineFmt(str) {
  let t = esc(str);
  t = t.replace(/\*\*([^\n*]+?)\*\*|__([^\n_]+?)__/g, (m, a, b) => `<strong>${a ?? b}</strong>`);
  t = t.replace(/(^|[^*\w])\*([^*\n]*[^*\s\n])\*(?![*\w])/g, "$1<em>$2</em>");
  t = t.replace(/(^|[^_\w])_([^_\n]*[^_\s\n])_(?![_\w])/g, "$1<em>$2</em>");
  t = t.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
  return t;
}
function inline(raw) {
  const stash = [];
  const put = (h) => { stash.push(h); return `\u0001${stash.length - 1}\u0001`; };
  let s = String(raw).replace(/`([^`\n]+)`/g, (_, c) => put(`<code class="ic">${esc(c)}</code>`));
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, (m, t, u) => put(`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${inlineFmt(t)}</a>`));
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, (m, p, u) => p + put(`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a>`));
  s = inlineFmt(s).replace(/\n/g, "<br>");
  for (let i = 0; i < 3 && /\u0001\d+\u0001/.test(s); i++) s = s.replace(/\u0001(\d+)\u0001/g, (_, n) => stash[+n]);
  return s;
}

function codeBlock(code, info) {
  const words = info.split(/\s+/).filter(Boolean);
  let lang = (words[0] || "").toLowerCase().replace(/^(title|file|filename|path)=.*$/, ""), file = "";
  for (const w of words) {
    const c = w.replace(/^(title|file|filename|path)=/i, "").replace(/^["']|["']$/g, "");
    if (/^[\w@.\/\\-]+\.[A-Za-z0-9]{1,8}$/.test(c) && !/^(c\+\+|c#|f#|node\.js|vue\.js|next\.js)$/i.test(c)) { file = c.replace(/\\/g, "/"); break; }
  }
  const ext = file.includes(".") ? file.split(".").pop().toLowerCase() : "";
  if (!lang || lang === file.toLowerCase()) lang = EXT_LANG[ext] || ext;
  const label = LANG_ALIAS[lang] || lang;
  const lineCount = code.split("\n").length;
  const big = lineCount > 26;
  const body = `<pre><code>${highlight(code, lang)}</code></pre>`;
  const more = big ? `<button class="cc-more" type="button">Show all ${lineCount} lines</button>` : "";
  const cls = "codecard" + (file ? " has-file" : "") + (big ? " collapsible collapsed" : "");
  const head = file
    ? `<i class="fa-regular fa-file-code" aria-hidden="true"></i><span class="cc-name">${esc(file)}</span>`
    : `<i class="fa-solid fa-code" aria-hidden="true"></i>`;
  return `<div class="${cls}" data-file="${esc(file)}"><div class="cc-head">${head}<span class="cc-lang">${esc(label || "text")}</span><span class="cc-spacer"></span><button class="cc-btn cc-copy" type="button" title="Copy" aria-label="Copy code"><i class="fa-regular fa-copy"></i></button>${file ? `<button class="cc-btn cc-dl" type="button" title="Download" aria-label="Download file"><i class="fa-solid fa-download"></i></button>` : ""}</div>${body}${more}</div>`;
}

const reFence = /^\s*(`{3,}|~{3,})\s*(.*)$/;
const reHead = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const reHr = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const reList = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const reQuote = /^\s*>\s?(.*)$/;
const reTableSep = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
function splitRow(l) {
  let s = l.trim();
  if (s[0] === "|") s = s.slice(1);
  if (s.endsWith("|") && s[s.length - 2] !== "\\") s = s.slice(0, -1);
  const cells = []; let cur = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\" && s[i + 1] === "|") { cur += "|"; i++; }
    else if (ch === "|") { cells.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}
function renderList(items) {
  const build = (from, indent) => {
    const ord = items[from].ord;
    let html = ord ? (items[from].num !== 1 ? `<ol start="${items[from].num}">` : "<ol>") : "<ul>";
    let i = from;
    while (i < items.length && items[i].indent >= indent) {
      if (items[i].indent > indent) { i++; continue; }
      let text = items[i].text, task = "";
      const tm = text.match(/^\[( |x|X)\]\s+/);
      if (tm) { task = tm[1] === " " ? '<i class="fa-regular fa-square task" aria-hidden="true"></i> ' : '<i class="fa-solid fa-square-check task done" aria-hidden="true"></i> '; text = text.slice(tm[0].length); }
      let li = task + inline(text); i++;
      if (i < items.length && items[i].indent > indent) { const [sub, ni] = build(i, items[i].indent); li += sub; i = ni; }
      html += `<li>${li}</li>`;
      if (i < items.length && items[i].indent === indent && items[i].ord !== ord) break;
    }
    return [html + (ord ? "</ol>" : "</ul>"), i];
  };
  let out = "", idx = 0;
  while (idx < items.length) { const [h, ni] = build(idx, items[idx].indent); out += h; idx = Math.max(ni, idx + 1); }
  return out;
}

function mdToHtml(src, streaming = false) {
  const lines = String(src).replace(/\r\n?/g, "\n").split("\n");
  const startsBlock = (l, next) => reFence.test(l) || reHead.test(l) || reHr.test(l) || reList.test(l) || reQuote.test(l) || (l.includes("|") && next !== undefined && reTableSep.test(next));
  let out = "", i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m = line.match(reFence);
    if (m) {
      const ch = m[1][0], len = m[1].length, info = m[2].trim(), body = [];
      const closeRe = new RegExp("^\\s*" + (ch === "`" ? "`" : "~") + "{" + len + ",}\\s*$");
      i++;
      while (i < lines.length) { if (closeRe.test(lines[i])) { i++; break; } body.push(lines[i]); i++; }
      out += codeBlock(body.join("\n"), info);
      continue;
    }
    if ((m = line.match(reHead))) { out += `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`; i++; continue; }
    if (reHr.test(line)) { out += "<hr>"; i++; continue; }
    if (reQuote.test(line)) {
      const q = [];
      while (i < lines.length && reQuote.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, "")); i++; }
      out += `<blockquote>${mdToHtml(q.join("\n"), streaming)}</blockquote>`;
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && reTableSep.test(lines[i + 1]) && splitRow(line).length >= 2) {
      const head = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? "center" : /^-+:$/.test(c) ? "right" : /^:-+$/.test(c) ? "left" : ""));
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) { rows.push(splitRow(lines[i])); i++; }
      const al = (k) => (aligns[k] ? ` style="text-align:${aligns[k]}"` : "");
      out += `<div class="table-wrap"><table><thead><tr>${head.map((c, k) => `<th${al(k)}>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, k) => `<td${al(k)}>${inline(r[k] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      continue;
    }
    if (reList.test(line)) {
      const items = [];
      while (i < lines.length) {
        const l = lines[i], lm = l.match(reList);
        if (lm) { items.push({ indent: lm[1].replace(/\t/g, "    ").length, ord: /\d/.test(lm[2]), num: parseInt(lm[2], 10), text: lm[3] }); i++; continue; }
        if (!l.trim()) {
          let j = i + 1; while (j < lines.length && !lines[j].trim()) j++;
          if (j < lines.length && reList.test(lines[j]) && j - i <= 2) { i = j; continue; }
          break;
        }
        if (/^\s{2,}\S/.test(l) && items.length && !reFence.test(l)) { items[items.length - 1].text += "\n" + l.trim(); i++; continue; }
        break;
      }
      out += renderList(items);
      continue;
    }
    const para = [line]; i++;
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i], lines[i + 1])) { para.push(lines[i]); i++; }
    out += `<p>${inline(para.join("\n"))}</p>`;
  }
  return out;
}
//#endregion md

/* ---------------------------------------------------------------- helpers */
const authScreen = $("auth-screen");
const appScreen = $("app-screen");
const authMessage = $("auth-message");

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 3200);
}
function setAuthMessage(message, error = false) { authMessage.textContent = message; authMessage.classList.toggle("error", error); }
function showAuth() { authScreen.classList.remove("hidden"); appScreen.classList.add("hidden"); }
function showApp() { authScreen.classList.add("hidden"); appScreen.classList.remove("hidden"); }
function displayName() { return state.user?.user_metadata?.full_name || state.user?.email?.split("@")[0] || "User"; }
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.cssText = "position:fixed;opacity:0;top:0;left:0";
    document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch {}
    ta.remove(); return ok;
  }
}
function fmtMs(ms) { const s = Math.round(ms / 1000); return s < 1 ? "<1s" : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`; }
const fmtSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : n >= 1024 ? Math.round(n / 1024) + " KB" : (n || 0) + " B");
const FILE_ICON = { mp4: "file-video", webm: "file-video", mov: "file-video", mp3: "file-audio", wav: "file-audio", ogg: "file-audio", m4a: "file-audio", png: "file-image", jpg: "file-image", jpeg: "file-image", gif: "file-image", webp: "file-image", svg: "file-image", pdf: "file-pdf", zip: "file-zipper", html: "file-code", htm: "file-code", js: "file-code", css: "file-code", json: "file-code", csv: "file-csv", xlsx: "file-excel", txt: "file-lines", md: "file-lines" };
const fileIcon = (name) => FILE_ICON[(name.split(".").pop() || "").toLowerCase()] || "file";
const canOpen = (name) => /\.(html?|pdf|png|jpe?g|gif|webp|svg|mp4|webm|mov|mp3|wav|ogg|m4a|txt)$/i.test(name);
async function fileAction(name, mode) {
  const w = mode === "open" ? window.open("", "_blank") : null;
  try {
    const token = await getToken();
    const r = await fetch(`/api/files/url?name=${encodeURIComponent(name)}${mode === "download" ? "&download=1" : ""}`, { headers: { Authorization: `Bearer ${token}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Could not get the file.");
    if (w) w.location.href = j.url;
    else { const a = document.createElement("a"); a.href = j.url; a.download = name; a.rel = "noopener"; document.body.append(a); a.click(); a.remove(); }
  } catch (e) { if (w) w.close(); toast(e.message); }
}
function fileCard(f) {
  const el = document.createElement("div");
  el.className = "file-card";
  el.innerHTML = `<span class="fc-ic">${ico(fileIcon(f.name))}</span><span class="fc-text"><strong></strong><small></small></span><span class="fc-actions">${canOpen(f.name) ? `<button type="button" class="fc-open" title="Open" aria-label="Open">${ico("arrow-up-right-from-square")}</button>` : ""}<button type="button" class="fc-dl" title="Download" aria-label="Download">${ico("download")}</button></span>`;
  el.querySelector("strong").textContent = f.name;
  el.querySelector("small").textContent = fmtSize(f.size) + (f.expires_at ? " · deletes " + new Date(f.expires_at).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
  el.querySelector(".fc-dl").addEventListener("click", () => fileAction(f.name, "download"));
  el.querySelector(".fc-open")?.addEventListener("click", () => fileAction(f.name, "open"));
  return el;
}
async function loadFiles() {
  if (!state.features.cloud || !state.supabase) return;
  try {
    const token = await getToken();
    const r = await fetch("/api/files", { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return;
    state.files = (await r.json()).files || [];
    renderFilesList();
  } catch {}
}
function renderFilesList() {
  const list = $("files-list"); if (!list) return;
  list.innerHTML = "";
  if (!state.files.length) { list.innerHTML = `<p class="note">No files yet. When the AI makes a video, page or document, it shows up here.</p>`; return; }
  for (const f of state.files) {
    const row = fileCard(f); row.classList.add("in-settings");
    const del = document.createElement("button");
    del.type = "button"; del.className = "fc-del"; del.title = "Delete"; del.setAttribute("aria-label", "Delete " + f.name); del.innerHTML = ico("trash-can");
    del.addEventListener("click", async () => {
      if (!confirm(`Delete ${f.name}?`)) return;
      try {
        const token = await getToken();
        const r = await fetch(`/api/files?name=${encodeURIComponent(f.name)}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Could not delete.");
        state.files = state.files.filter((x) => x.name !== f.name); renderFilesList();
      } catch (e) { toast(e.message); }
    });
    row.querySelector(".fc-actions").append(del);
    list.append(row);
  }
}
async function getToken() {
  const session = (await state.supabase.auth.getSession()).data.session;
  if (!session?.access_token) throw new Error("Your session expired. Please sign in again.");
  return session.access_token;
}

/* theme-color follows the system theme */
const darkMq = window.matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => { const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = darkMq.matches ? "#151515" : "#F4F3EE"; };
darkMq.addEventListener?.("change", applyTheme); applyTheme();

/* keyboard-safe height (fixes the layout jumping when the keyboard opens) */
const setViewportHeight = () => document.documentElement.style.setProperty("--app-h", (window.visualViewport?.height || window.innerHeight) + "px");
window.visualViewport?.addEventListener("resize", setViewportHeight);
window.addEventListener("resize", setViewportHeight);
setViewportHeight();

/* ---------------------------------------------------------------- static UI upgrades (icons, welcome text) */
function decorateStaticUI() {
  $("close-sidebar").innerHTML = ico("xmark");
  $("open-sidebar").innerHTML = ico("bars");
  $("settings-open").innerHTML = ico("gear");
  $("top-settings").innerHTML = ico("gear");
  $("new-chat").innerHTML = `${ico("plus")} <span>New chat</span>`;
  document.querySelectorAll(".search-box > span, .model-search > span").forEach((el) => { el.innerHTML = ico("magnifying-glass"); });
  $("send-btn").innerHTML = ico("arrow-up");
  document.querySelector(".chevron").innerHTML = ico("chevron-down");
  $("model-close").innerHTML = ico("xmark");
  $("settings-close").innerHTML = ico("xmark");
  const welcomeP = document.querySelector(".welcome p"); if (welcomeP) welcomeP.textContent = "Ask anything, paste code, or let me work on your project.";
  document.querySelector(".coming-soon")?.remove();
  $("settings-title").nextElementSibling.textContent = "Account, memory and tools";
  $("composer").classList.add("composer-ready");
}

/* ---------------------------------------------------------------- composer: focus fix, thinking selector */
function setSendState(busy) {
  const b = $("send-btn");
  b.innerHTML = busy ? ico("stop") : ico("arrow-up");
  b.setAttribute("aria-label", busy ? "Stop" : "Send message");
  b.classList.toggle("stop", busy);
}
function renderThinkButton() {
  const cur = THINK_LEVELS.find((l) => l[0] === prefs.thinking) || THINK_LEVELS[1];
  $("think-btn").innerHTML = `${ico("brain")}<span>${cur[1]}</span>`;
  $("think-btn").title = "Thinking level: " + cur[1];
  $("think-menu").innerHTML = THINK_LEVELS.map(([id, label, sub]) =>
    `<button type="button" role="menuitemradio" aria-checked="${id === prefs.thinking}" data-level="${id}" class="think-opt${id === prefs.thinking ? " on" : ""}"><span><strong>${label}</strong><small>${sub}</small></span>${id === prefs.thinking ? ico("check") : ""}</button>`
  ).join("");
}
function setupComposer() {
  const input = $("message-input"), composer = $("composer");
  input.setAttribute("enterkeyhint", "send");
  input.setAttribute("autocomplete", "off");
  // Focus fix: tapping anywhere on the composer always focuses the text box, and Send never steals focus.
  composer.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    if (e.target !== input) { e.preventDefault(); input.focus({ preventScroll: true }); }
  });
  $("send-btn").addEventListener("mousedown", (e) => e.preventDefault());
  $("send-btn").addEventListener("click", (e) => { if (state.busy) { e.preventDefault(); state.abort?.abort(); } });

  const bottom = document.querySelector(".composer-bottom"), modelBtn = $("model-select-btn");
  const left = document.createElement("div"); left.className = "composer-left";
  const think = document.createElement("button");
  think.type = "button"; think.id = "think-btn"; think.className = "think-btn"; think.setAttribute("aria-haspopup", "menu");
  bottom.insertBefore(left, modelBtn); left.append(think, modelBtn);
  const menu = document.createElement("div"); menu.id = "think-menu"; menu.className = "think-menu hidden"; menu.setAttribute("role", "menu");
  composer.append(menu);
  renderThinkButton();
  think.addEventListener("click", () => menu.classList.toggle("hidden"));
  menu.addEventListener("click", (e) => {
    const opt = e.target.closest("[data-level]"); if (!opt) return;
    prefs.thinking = opt.dataset.level; savePrefs(); renderThinkButton(); menu.classList.add("hidden");
  });
  document.addEventListener("click", (e) => { if (!e.target.closest("#think-menu, #think-btn")) menu.classList.add("hidden"); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") menu.classList.add("hidden"); });
}

/* ---------------------------------------------------------------- settings: personalization, memory, tools */
const toggleRow = (id, title, desc) => `<label class="switch-row"><span class="sw-text"><strong>${title}</strong><small>${desc}</small></span><input type="checkbox" class="switch" id="${id}"></label>`;
function setupSettingsPanel() {
  const wrap = document.createElement("div");
  wrap.className = "settings-extra";
  wrap.innerHTML = `
    <div class="settings-section">
      <div class="section-title">${ico("wand-magic-sparkles")} Personalization &amp; memory</div>
      ${toggleRow("pref-personalize", "Auto-personalize", "Learn my tone and interests so replies feel like me.")}
      ${toggleRow("pref-global", "Memory across all chats", "Remember things like “I love football”.")}
      ${toggleRow("pref-chat", "Memory for each chat", "Remember details inside a single chat.")}
      <div id="memory-list" class="memory-list"></div>
      <button id="memory-clear" class="secondary-btn" type="button">${ico("trash-can")} Clear all memories</button>
    </div>
    <div class="settings-section hidden" id="files-section">
      <div class="section-title">${ico("cloud")} My files</div>
      <p class="note" id="files-note">Files the AI creates are saved privately to your account. Only you can open them.</p>
      <div id="files-list" class="files-list"></div>
    </div>
    <div class="settings-section">
      <div class="section-title">${ico("screwdriver-wrench")} Tools</div>
      ${toggleRow("pref-search", "Web search", "Let the AI look things up online.")}
      ${toggleRow("pref-terminal", "Phone sandbox (Termux)", "Let the AI install packages, run Python and render videos in a locked sandbox on your phone. Risky actions always ask you first.")}
      ${toggleRow("pref-net", "Allow internet in the sandbox", "Lets scripts download things like three.js, fonts and images (needed for animated three.js stories and films). Public websites only, ports 80 and 443; your local network stays blocked. Package installs always work. Off by default.")}
      <p id="terminal-note" class="note hidden"></p>
    </div>`;
  $("logout-btn").before(wrap);
  $("logout-btn").insertAdjacentHTML("afterbegin", ico("right-from-bracket") + " ");
  const bind = (id, key) => { const el = $(id); el.checked = !!prefs[key]; el.addEventListener("change", () => { prefs[key] = el.checked; savePrefs(); }); };
  bind("pref-personalize", "personalize"); bind("pref-global", "globalMemory"); bind("pref-chat", "chatMemory"); bind("pref-search", "search"); bind("pref-terminal", "terminal"); bind("pref-net", "sandboxNet");
  $("memory-list").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-i]"); if (!b) return;
    state.memory.splice(Number(b.dataset.i), 1); renderMemoryList();
    try { await saveConversations(); } catch (err) { toast("Could not save: " + err.message); }
  });
  $("memory-clear").addEventListener("click", async () => {
    if (!confirm("Delete everything the AI remembers about you, in all chats?")) return;
    state.memory = []; state.conversations.forEach((c) => { c.memory = []; }); renderMemoryList();
    try { await saveConversations(); toast("Memories cleared"); } catch (err) { toast("Could not save: " + err.message); }
  });
}
function renderMemoryList() {
  const list = $("memory-list"); if (!list) return;
  list.innerHTML = state.memory.length
    ? state.memory.map((m, i) => `<div class="mem-item"><span>${esc(m)}</span><button type="button" data-i="${i}" aria-label="Forget this">${ico("xmark")}</button></div>`).join("")
    : `<p class="note">Nothing remembered yet. Chat for a while and useful details will appear here.</p>`;
}
function syncToggles() {
  const term = $("pref-terminal");
  term.disabled = !state.features.terminal;
  if (!state.features.terminal) term.checked = false; else term.checked = !!prefs.terminal;
  const net = $("pref-net");
  net.disabled = !state.features.terminal;
  if (!state.features.terminal) net.checked = false; else net.checked = !!prefs.sandboxNet;
  const note = $("terminal-note");
  note.classList.toggle("hidden", state.features.terminal);
  note.textContent = state.features.terminal ? "" : "Not set up yet. Add RUNNER_URL and RUNNER_SECRET on Render and start the runner on your phone.";
  $("files-section").classList.toggle("hidden", !state.features.cloud);
  $("files-note").textContent = `Files the AI creates are saved privately to your account and deleted automatically after ${state.features.retentionDays} days. Only you can open them.`;
}

/* ---------------------------------------------------------------- auth */
function setMode(mode) {
  state.mode = mode;
  const signup = mode === "signup";
  $("signup-tab").classList.toggle("active", signup);
  $("signin-tab").classList.toggle("active", !signup);
  $("name-wrap").classList.toggle("hidden", !signup);
  $("forgot-password").classList.toggle("hidden", signup);
  $("auth-submit").textContent = signup ? "Create account" : "Sign in";
  $("auth-subtitle").textContent = signup ? "Create your Cloud Code account" : "Sign in to continue";
  $("auth-password").autocomplete = signup ? "new-password" : "current-password";
  setAuthMessage("");
}
$("signin-tab").addEventListener("click", () => setMode("signin"));
$("signup-tab").addEventListener("click", () => setMode("signup"));
$("toggle-password").addEventListener("click", () => {
  const input = $("auth-password");
  input.type = input.type === "password" ? "text" : "password";
  $("toggle-password").textContent = input.type === "password" ? "Show" : "Hide";
});

/* ---------------------------------------------------------------- model picker */
function modelLabel(id) { const labels = { "cc/claude-opus-4-6": "Claude Opus 4.6", "cc/claude-sonnet-4-5-20250929": "Claude Sonnet 4.5", "cc/claude-haiku-4-5-20251001": "Claude Haiku 4.5", "kr/claude-sonnet-4.5": "Claude Sonnet 4.5", "kr/claude-haiku-4.5": "Claude Haiku 4.5", "kr/claude-opus-4.6": "Claude Opus 4.6" }; return labels[id] || id; }
function renderModelList() {
  const q = $("model-search").value.trim().toLowerCase(), list = $("model-list");
  list.innerHTML = "";
  const matches = omnirouteModels.filter((m) => m.id.toLowerCase().includes(q) || m.group.toLowerCase().includes(q));
  if (!matches.length) { const e = document.createElement("div"); e.className = "model-empty"; e.textContent = "No matching models found"; list.append(e); return; }
  let group = "";
  for (const m of matches) {
    if (m.group !== group) { group = m.group; const h = document.createElement("div"); h.className = "model-group"; h.textContent = group; list.append(h); }
    const b = document.createElement("button");
    b.type = "button"; b.className = "model-option" + (m.id === state.selectedModel ? " selected" : "");
    const info = document.createElement("span"); info.textContent = modelLabel(m.id);
    const sub = document.createElement("small"); sub.textContent = m.id; info.append(sub);
    const check = document.createElement("span"); check.className = "model-check"; check.innerHTML = m.id === state.selectedModel ? ico("check") : "";
    b.append(info, check);
    b.onclick = () => {
      state.selectedModel = m.id; $("selected-model-name").textContent = modelLabel(m.id); closeModelPicker();
      if (state.currentChat) { const c = state.conversations.find((x) => x.id === state.currentChat); if (c) c.model = m.id; saveConversations().catch((e) => toast("Could not save model: " + e.message)); }
    };
    list.append(b);
  }
}
function openModelPicker() { $("model-search").value = ""; renderModelList(); $("model-modal").classList.remove("hidden"); $("model-select-btn").setAttribute("aria-expanded", "true"); $("model-search").focus(); }
function closeModelPicker() { $("model-modal").classList.add("hidden"); $("model-select-btn").setAttribute("aria-expanded", "false"); }
$("model-select-btn").addEventListener("click", openModelPicker);
$("model-close").addEventListener("click", closeModelPicker);
$("model-modal").addEventListener("click", (e) => { if (e.target === $("model-modal")) closeModelPicker(); });
$("model-search").addEventListener("input", renderModelList);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModelPicker(); });
$("selected-model-name").textContent = modelLabel(state.selectedModel);

$("auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.supabase) return setAuthMessage("Supabase is not configured.", true);
  const email = $("auth-email").value.trim(), password = $("auth-password").value, button = $("auth-submit");
  button.disabled = true; button.textContent = "Please wait…"; setAuthMessage("");
  try {
    if (state.mode === "signup") {
      const name = $("auth-name").value.trim();
      if (!name) throw new Error("Please enter your name.");
      const { data, error } = await state.supabase.auth.signUp({ email, password, options: { data: { full_name: name, cloud_code_data: { conversations: [], memory: [] } }, emailRedirectTo: window.location.origin } });
      if (error) throw error;
      if (data.session) { state.user = data.user; await enterApp(); }
      else setAuthMessage("Account created. Check your email and click the verification link, then sign in.");
    } else {
      const { data, error } = await state.supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      state.user = data.user; await enterApp();
    }
  } catch (error) { setAuthMessage(error.message || "Authentication failed.", true); }
  finally { button.disabled = false; button.textContent = state.mode === "signup" ? "Create account" : "Sign in"; }
});
$("forgot-password").addEventListener("click", async () => {
  const email = $("auth-email").value.trim();
  if (!email) return setAuthMessage("Enter your email address first.", true);
  const { error } = await state.supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
  setAuthMessage(error ? error.message : "Password reset email sent. Check your inbox.");
});

async function enterApp() {
  showApp();
  $("side-name").textContent = displayName();
  $("side-email").textContent = state.user.email || "";
  $("avatar").textContent = displayName().slice(0, 1).toUpperCase();
  $("profile-name").value = displayName();
  state.conversations = getStoredConversations().sort((a, b) => b.updated_at - a.updated_at);
  state.memory = getStoredMemory();
  state.currentChat = null; state.messages = [];
  renderChatList(); renderMessages(); renderMemoryList(); syncToggles();
  $("top-title").textContent = "New chat";
  await renderUsage();
}

/* ---------------------------------------------------------------- storage (Supabase user_metadata) */
function getStoredConversations() { const v = state.user?.user_metadata?.cloud_code_data?.conversations; return Array.isArray(v) ? v : []; }
function getStoredMemory() { const v = state.user?.user_metadata?.cloud_code_data?.memory; return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; }
async function saveConversations() {
  // `extra` (thinking text, tool output) is session-only and never saved: it would bloat user_metadata.
  const snapshot = JSON.parse(JSON.stringify(state.conversations, (k, v) => (k === "extra" ? undefined : v)));
  const { data, error } = await state.supabase.auth.updateUser({ data: { cloud_code_data: { conversations: snapshot, memory: state.memory } } });
  if (error) throw error;
  state.user = data.user;
}

/* ---------------------------------------------------------------- chat list */
function renderChatList() {
  const query = $("chat-search").value.trim().toLowerCase(), list = $("chat-list");
  list.innerHTML = "";
  const filtered = state.conversations.filter((c) => c.title.toLowerCase().includes(query));
  if (!filtered.length) { list.innerHTML = `<p class="muted empty-note">No chats found</p>`; return; }
  for (const chat of filtered) {
    const row = document.createElement("div");
    row.className = "chat-item" + (chat.id === state.currentChat ? " active" : "");
    const title = document.createElement("button");
    title.className = "chat-item-title"; title.textContent = chat.title; title.type = "button";
    title.addEventListener("click", () => openChat(chat.id));
    const del = document.createElement("button");
    del.className = "delete-chat"; del.type = "button"; del.innerHTML = ico("trash-can"); del.title = "Delete chat";
    del.setAttribute("aria-label", "Delete " + chat.title);
    del.addEventListener("click", (e) => { e.stopPropagation(); deleteChat(chat.id); });
    row.append(title, del); list.append(row);
  }
}
function createConversation(title = "New chat") {
  const chat = { id: uuid(), title, created_at: Date.now(), updated_at: Date.now(), messages: [] };
  state.conversations.unshift(chat);
  state.currentChat = chat.id; state.messages = [];
  renderChatList(); renderMessages();
  $("top-title").textContent = chat.title;
  return chat;
}
function openChat(id) {
  const chat = state.conversations.find((i) => i.id === id);
  if (!chat) return;
  state.currentChat = id; state.messages = chat.messages || [];
  state.selectedModel = chat.model || state.selectedModel;
  $("selected-model-name").textContent = modelLabel(state.selectedModel);
  $("top-title").textContent = chat.title;
  renderMessages(); renderChatList(); closeSidebar();
}

/* ---------------------------------------------------------------- message rendering */
function ensureParts(content) {
  if (content._p) return content._p;
  const p = (content._p = {});
  p.think = document.createElement("details"); p.think.className = "thinking hidden";
  p.think.innerHTML = `<summary>${ico("brain")}<span class="think-label">Thinking…</span></summary><div class="think-body"></div>`;
  p.tools = document.createElement("div"); p.tools.className = "tools";
  p.body = document.createElement("div"); p.body.className = "md";
  p.files = document.createElement("div"); p.files.className = "files";
  p.status = document.createElement("div"); p.status.className = "status hidden";
  p.status.innerHTML = `<span class="dots"><i></i><i></i><i></i></span><span class="status-text"></span>`;
  content.append(p.think, p.tools, p.body, p.files, p.status);
  return p;
}
const setBody = (p, text, streaming) => { p.body.innerHTML = mdToHtml(text, streaming); };
function setStatus(p, text) { p.status.classList.toggle("hidden", !text); if (text) p.status.querySelector(".status-text").textContent = text; }
function setThink(p, text, ms, live) {
  p.think.classList.toggle("hidden", !text);
  if (!text) return;
  p.think.querySelector(".think-body").textContent = text;
  p.think.querySelector(".think-label").textContent = live ? "Thinking…" : `Thought for ${fmtMs(ms)}`;
  p.think.classList.toggle("live", live);
}
const BACKEND_TAG = { termux: "Phone", supabase: "Cloud", xshellz: "xShellz", web: "Web" };
const TOOL_ICON = { running: "spinner fa-spin", waiting: "hourglass-half", done: "check", error: "triangle-exclamation", denied: "ban", blocked: "shield-halved" };
function paintTool(p, t) {
  let el = p.tools.querySelector(`.tool-card[data-id="${CSS.escape(t.id)}"]`);
  if (!el) {
    el = document.createElement("div"); el.className = "tool-card"; el.dataset.id = t.id;
    el.innerHTML = `<div class="tool-head"><span class="tool-ic"></span><span class="tool-label"></span><span class="tool-tag hidden"></span><code class="tool-sum"></code><small class="tool-note"></small></div><details class="tool-out hidden"><summary>Output</summary><pre></pre></details>`;
    p.tools.append(el);
  }
  el.dataset.status = t.status;
  el.querySelector(".tool-ic").innerHTML = `<i class="fa-solid fa-${TOOL_ICON[t.status] || "gear"}"></i>`;
  el.querySelector(".tool-label").textContent = t.label || "";
  const tag = el.querySelector(".tool-tag"), where = BACKEND_TAG[t.backend] || "";
  tag.textContent = where; tag.classList.toggle("hidden", !where);
  el.querySelector(".tool-note").textContent = t.note || "";
  el.querySelector(".tool-sum").textContent = t.summary || "";
  el.querySelector(".tool-sum").classList.toggle("hidden", !t.summary);
  const out = el.querySelector(".tool-out");
  out.classList.toggle("hidden", !t.output);
  if (t.output) out.querySelector("pre").textContent = t.output;
}
function upsertTool(asst, p, patch) {
  const tools = asst.extra.tools;
  let t = tools.find((x) => x.id === patch.id);
  if (!t) { t = { id: patch.id, label: "", summary: "", status: "running", output: "" }; tools.push(t); }
  Object.assign(t, patch); paintTool(p, t); return t;
}
function paintAssistant(content, msg, live = false) {
  const p = ensureParts(content);
  setBody(p, msg.content || "", live);
  if (msg.extra) { setThink(p, msg.extra.thinking, msg.extra.thinkMs, false); if (!live) for (const t of msg.extra.tools) paintTool(p, t); }
  p.files.innerHTML = ""; for (const f of msg.files || []) p.files.append(fileCard(f));
  if (!live && msg.content) addActions(content, msg);
  return p;
}
function addActions(content, msg) {
  content.querySelector(".msg-actions")?.remove();
  const bar = document.createElement("div"); bar.className = "msg-actions";
  bar.innerHTML = `<button type="button" class="act-copy" title="Copy reply" aria-label="Copy reply">${ico("copy", "regular")}</button>`;
  bar.querySelector("button").addEventListener("click", async (e) => {
    const ok = await copyText(msg.content); const b = e.currentTarget;
    b.innerHTML = ico(ok ? "check" : "xmark"); setTimeout(() => { b.innerHTML = ico("copy", "regular"); }, 1400);
  });
  content.append(bar);
}
function buildRow(msg) {
  const row = document.createElement("div");
  row.className = "message-row " + msg.role; row.dataset.id = msg.id;
  const avatar = document.createElement("div"); avatar.className = "message-avatar";
  avatar.textContent = msg.role === "user" ? displayName().slice(0, 1).toUpperCase() : "C";
  const content = document.createElement("div"); content.className = "message-content";
  row.append(avatar, content);
  if (msg.role === "user") content.textContent = msg.content; else paintAssistant(content, msg);
  return { row, content };
}
function renderMessages() {
  const wrap = $("messages"); wrap.innerHTML = "";
  $("welcome").classList.toggle("hidden", state.messages.length > 0);
  for (const msg of state.messages) wrap.append(buildRow(msg).row);
  $("chat-area").scrollTop = $("chat-area").scrollHeight;
}
function appendRow(msg) {
  $("welcome").classList.add("hidden");
  const r = buildRow(msg); $("messages").append(r.row);
  return r;
}
$("messages").addEventListener("click", async (e) => {
  const card = e.target.closest(".codecard"); if (!card) return;
  const code = card.querySelector("code").textContent;
  if (e.target.closest(".cc-copy")) {
    const b = e.target.closest(".cc-copy"), ok = await copyText(code);
    b.innerHTML = ico(ok ? "check" : "xmark"); setTimeout(() => { b.innerHTML = ico("copy", "regular"); }, 1400);
  } else if (e.target.closest(".cc-dl")) {
    const name = (card.dataset.file || "file.txt").split("/").pop();
    const url = URL.createObjectURL(new Blob([code], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  } else if (e.target.closest(".cc-more")) {
    const collapsed = card.classList.toggle("collapsed");
    e.target.closest(".cc-more").textContent = collapsed ? `Show all ${code.split("\n").length} lines` : "Show less";
  }
});

/* ---------------------------------------------------------------- approval card */
async function sendDecision(id, allow) {
  try {
    const token = await getToken();
    const r = await fetch("/api/approve", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ id, allow }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || "Could not send your answer."); }
  } catch (e) { toast(e.message); }
}
function showApproval(p, a) {
  const card = document.createElement("div");
  card.className = "approval" + (a.danger === "high" ? " high" : ""); card.dataset.id = a.id;
  const lower = a.label ? a.label.charAt(0).toLowerCase() + a.label.slice(1) : "do this";
  card.innerHTML = `<div class="ap-title">${ico("shield-halved")}<span>Allow the AI to <strong></strong>?</span></div><pre class="ap-cmd"></pre><div class="ap-note"></div><div class="ap-actions"><button type="button" class="ap-no">No</button><button type="button" class="ap-yes">Yes</button></div><div class="ap-timer"></div>`;
  card.querySelector("strong").textContent = lower;
  card.querySelector(".ap-cmd").textContent = a.summary || "";
  const note = card.querySelector(".ap-note"), actions = card.querySelector(".ap-actions"), timer = card.querySelector(".ap-timer");
  note.textContent = a.danger === "high" ? "This can run code or change things that are hard to undo. Check the command above." : "Check the command above before saying yes.";
  let left = a.seconds || 60;
  const tick = () => { timer.textContent = `Expires in ${left}s`; if (left-- <= 0) clearInterval(card._t); };
  tick(); card._t = setInterval(tick, 1000);
  const lock = () => actions.querySelectorAll("button").forEach((b) => { b.disabled = true; });
  const decide = (allow) => { lock(); sendDecision(a.id, allow); };
  actions.querySelector(".ap-no").onclick = () => decide(false);
  actions.querySelector(".ap-yes").onclick = () => {
    if (a.danger !== "high") return decide(true);
    note.textContent = "Are you sure? This is very dangerous.";
    actions.innerHTML = `<button type="button" class="ap-no">Cancel</button><button type="button" class="ap-danger">Yes, run it</button>`;
    actions.querySelector(".ap-no").onclick = () => decide(false);
    actions.querySelector(".ap-danger").onclick = () => decide(true);
  };
  p.tools.append(card);
  return card;
}
function endApproval(p, d) {
  const card = p.tools.querySelector(`.approval[data-id="${CSS.escape(d.id)}"]`); if (!card) return;
  clearInterval(card._t);
  card.classList.add("done");
  card.querySelector(".ap-actions")?.remove(); card.querySelector(".ap-timer")?.remove();
  const note = card.querySelector(".ap-note");
  note.textContent = d.allowed ? "Allowed" : d.reason === "expired" ? "Expired (treated as No)" : "Denied";
}

/* ---------------------------------------------------------------- streaming chat */
async function streamChat(payload, token, signal, onEvent) {
  const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(payload), signal });
  if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || `AI request failed (${res.status})`); }
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      let ev = "message", data = "";
      for (const line of chunk.split("\n")) { if (line.startsWith("event:")) ev = line.slice(6).trim(); else if (line.startsWith("data:")) data += line.slice(5).trim(); }
      if (!data) continue;
      let parsed; try { parsed = JSON.parse(data); } catch { continue; }
      onEvent(ev, parsed);
    }
  }
}

$("composer").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (state.busy) return;
  const input = $("message-input"), content = input.value.trim();
  if (!content) return;
  state.busy = true; setSendState(true);
  let chat, asst, p, ac;
  const area = $("chat-area");
  try {
    chat = state.conversations.find((c) => c.id === state.currentChat);
    if (!chat) chat = createConversation(content.slice(0, 42));
    chat.model = state.selectedModel; chat.messages = chat.messages || [];
    chat.messages.push({ id: uuid(), role: "user", content, created_at: Date.now() });
    chat.updated_at = Date.now(); state.messages = chat.messages;
    input.value = ""; input.style.height = "auto";
    renderMessages();
    saveConversations().catch((e) => toast("Could not save: " + e.message));
    const token = await getToken();
    const history = chat.messages.slice(-40).map((m) => ({ role: m.role, content: m.content }));
    asst = { id: uuid(), role: "assistant", content: "", files: [], created_at: Date.now(), model: state.selectedModel, extra: { thinking: "", thinkMs: 0, thinkDone: false, tools: [] } };
    chat.messages.push(asst); state.messages = chat.messages;
    const row = appendRow(asst); p = ensureParts(row.content);
    setStatus(p, "Thinking…"); area.scrollTop = area.scrollHeight;

    let thinkStart = 0, queued = false;
    const paint = () => {
      queued = false;
      const near = area.scrollHeight - area.scrollTop - area.clientHeight < 160;
      setBody(p, asst.content, true);
      setThink(p, asst.extra.thinking, asst.extra.thinkMs, !asst.extra.thinkDone);
      if (near) area.scrollTop = area.scrollHeight;
    };
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
    const payload = {
      model: state.selectedModel, messages: history, thinking: prefs.thinking,
      features: { search: prefs.search, terminal: prefs.terminal && state.features.terminal, sandboxNet: !!prefs.sandboxNet && prefs.terminal && state.features.terminal },
      personalize: prefs.personalize,
      memory: { global: prefs.personalize && prefs.globalMemory ? state.memory : [], chat: prefs.personalize && prefs.chatMemory ? chat.memory || [] : [] }
    };
    state.abort = ac = new AbortController();
    await streamChat(payload, token, ac.signal, (ev, d) => {
      if (ev === "thinking") {
        if (!thinkStart) thinkStart = Date.now();
        asst.extra.thinking += d.t; asst.extra.thinkMs = Date.now() - thinkStart; setStatus(p, "Thinking…"); queue();
      } else if (ev === "text") {
        if (thinkStart && !asst.extra.thinkDone) { asst.extra.thinkDone = true; asst.extra.thinkMs = Date.now() - thinkStart; }
        asst.content += d.t; setStatus(p, "Writing…"); queue();
      } else if (ev === "tool") {
        const t = upsertTool(asst, p, d);
        setStatus(p, t.status === "waiting" ? "Waiting for your approval…" : t.status === "running" ? `${t.label || "Working"}…` : "Thinking…");
        area.scrollTop = area.scrollHeight;
      } else if (ev === "approval") { showApproval(p, d); setStatus(p, "Waiting for your approval…"); area.scrollTop = area.scrollHeight; }
      else if (ev === "approval_end") { endApproval(p, d); setStatus(p, "Working…"); }
      else if (ev === "file") { asst.files.push({ name: d.name, size: d.size, expires_at: d.expires_at }); p.files.append(fileCard(d)); area.scrollTop = area.scrollHeight; loadFiles(); }
      else if (ev === "notice") toast(d.text);
      else if (ev === "error") throw new Error(d.message);
      else if (ev === "done") asst.model = d.model || asst.model;
    });
  } catch (error) {
    if (error.name !== "AbortError") toast("AI error: " + error.message);
  } finally {
    if (asst) {
      if (thinkingStillOpen(asst)) asst.extra.thinkDone = true;
      if (!asst.content.trim() && asst.files.length) asst.content = "Saved to your files: " + asst.files.map((f) => f.name).join(", ");
      if (!asst.files.length) delete asst.files;
      const keep = asst.content.trim().length > 0;
      if (!keep) { chat.messages = chat.messages.filter((m) => m !== asst); state.messages = chat.messages; }
      if (p) { setStatus(p, null); if (keep) { const c = p.body.parentElement; setBody(p, asst.content, false); setThink(p, asst.extra.thinking, asst.extra.thinkMs, false); addActions(c, asst); } else renderMessages(); }
      chat.updated_at = Date.now();
    }
    state.busy = false; state.abort = null; setSendState(false);
    try { await saveConversations(); renderChatList(); await renderUsage(); } catch (e) { toast("Could not save: " + e.message); }
    if (chat && asst && asst.content.trim()) updateMemory(chat);
  }
});
const thinkingStillOpen = (asst) => !!asst.extra.thinking && !asst.extra.thinkDone;

async function updateMemory(chat) {
  if (!prefs.personalize || !(prefs.globalMemory || prefs.chatMemory)) return;
  const lastUser = [...chat.messages].reverse().find((m) => m.role === "user");
  if (!lastUser || lastUser.content.length < 20) return;
  try {
    const token = await getToken();
    const r = await fetch("/api/memory/extract", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ model: state.selectedModel, messages: chat.messages.slice(-4).map((m) => ({ role: m.role, content: m.content })), global: prefs.globalMemory ? state.memory : [], chat: prefs.chatMemory ? chat.memory || [] : [] })
    });
    if (!r.ok) return;
    const j = await r.json();
    if (prefs.globalMemory && Array.isArray(j.global)) state.memory = j.global;
    if (prefs.chatMemory && Array.isArray(j.chat)) chat.memory = j.chat;
    await saveConversations(); renderMemoryList();
  } catch {}
}

$("message-input").addEventListener("input", (e) => { e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 180) + "px"; });
$("message-input").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("composer").requestSubmit(); } });
$("new-chat").addEventListener("click", () => {
  state.currentChat = null; state.messages = []; $("top-title").textContent = "New chat";
  renderMessages(); renderChatList(); closeSidebar(); $("message-input").focus();
});
$("chat-search").addEventListener("input", renderChatList);

/* ---------------------------------------------------------------- delete, usage, settings, logout */
async function deleteChat(id) {
  if (!confirm("Delete this conversation and its messages?")) return;
  state.conversations = state.conversations.filter((c) => c.id !== id);
  if (state.currentChat === id) { state.currentChat = null; state.messages = []; $("top-title").textContent = "New chat"; renderMessages(); }
  try { await saveConversations(); renderChatList(); await renderUsage(); toast("Conversation deleted"); }
  catch (error) { toast("Could not delete conversation: " + error.message); }
}
async function renderUsage() {
  const all = state.conversations.flatMap((c) => c.messages || []).filter((m) => m.role === "user");
  const today = new Date(); today.setHours(0, 0, 0, 0);
  $("usage-count").textContent = `${all.filter((m) => m.created_at >= today.getTime()).length} messages`;
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i); d.setHours(0, 0, 0, 0);
    const next = new Date(d); next.setDate(next.getDate() + 1);
    days.push({ count: all.filter((m) => m.created_at >= d.getTime() && m.created_at < next.getTime()).length });
  }
  const max = Math.max(1, ...days.map((d) => d.count));
  $("usage-chart").innerHTML = days.map((d) => `<div class="bar-wrap" title="${d.count} messages"><div class="bar" style="height:${Math.max(4, (d.count / max) * 100)}%"></div></div>`).join("");
}
function openSettings() { $("settings-modal").classList.remove("hidden"); renderUsage(); renderMemoryList(); syncToggles(); loadFiles(); }
function closeSettings() { $("settings-modal").classList.add("hidden"); }
$("settings-open").addEventListener("click", openSettings);
$("top-settings").addEventListener("click", openSettings);
$("settings-close").addEventListener("click", closeSettings);
$("settings-modal").addEventListener("click", (e) => { if (e.target === $("settings-modal")) closeSettings(); });
$("save-profile").addEventListener("click", async () => {
  const name = $("profile-name").value.trim();
  if (!name) return toast("Name cannot be empty");
  const { data, error } = await state.supabase.auth.updateUser({ data: { full_name: name } });
  if (error) return toast(error.message);
  state.user = data.user; $("side-name").textContent = name; $("avatar").textContent = name.slice(0, 1).toUpperCase(); toast("Name updated");
});
$("logout-btn").addEventListener("click", () => { closeSettings(); $("confirm-modal").classList.remove("hidden"); });
$("cancel-logout").addEventListener("click", () => $("confirm-modal").classList.add("hidden"));
$("confirm-logout").addEventListener("click", async () => {
  const { error } = await state.supabase.auth.signOut();
  if (error) return toast(error.message);
  $("confirm-modal").classList.add("hidden");
  state.user = null; state.currentChat = null; state.messages = []; state.memory = [];
  showAuth(); setAuthMessage("You have been logged out.");
});
$("open-sidebar").addEventListener("click", () => $("sidebar").classList.add("open"));
$("close-sidebar").addEventListener("click", closeSidebar);
function closeSidebar() { $("sidebar").classList.remove("open"); }

/* ---------------------------------------------------------------- init */
async function init() {
  decorateStaticUI(); setupComposer(); setupSettingsPanel();
  try {
    const response = await fetch("/api/config", { cache: "no-store" });
    const config = await response.json();
    if (!response.ok) throw new Error(config.error || "Server configuration error");
    state.features = { terminal: false, cloud: false, xshellz: false, retentionDays: 30, ...(config.features || {}) };
    syncToggles();
    state.supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    const { data: { session } } = await state.supabase.auth.getSession();
    if (session?.user) { state.user = session.user; await enterApp(); } else showAuth();
    state.supabase.auth.onAuthStateChange(async (_event, sessionNow) => {
      if (sessionNow?.user) { state.user = sessionNow.user; if (appScreen.classList.contains("hidden")) await enterApp(); }
      else { state.user = null; showAuth(); }
    });
  } catch (error) { showAuth(); setAuthMessage(error.message, true); }
}
init();
