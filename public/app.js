import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const $ = (id) => document.getElementById(id);
const state = {
  supabase: null, user: null, mode: "signin", conversations: [], currentChat: null, messages: [],
  busy: false, abort: null, memory: [], features: { terminal: false, cloud: false, xshellz: false, retentionDays: 30 }, files: [],
  selectedModel: "auto"
};
const ico = (name, style = "solid") => `<i class="fa-${style} fa-${name}" aria-hidden="true"></i>`;
/* ---------------------------------------------------------------- diagnostics: every failed request is recorded with what is needed to explain it */
const errorLog = [];
const kb = (n) => (n / 1024).toFixed(1) + " KB";
function whyNetwork(info) {
  const out = [];
  if (!navigator.onLine) out.push("Your phone is offline.");
  if (info.authBytes > 12000) out.push(`The login token sent with this request is ${kb(info.authBytes)}. Servers refuse headers over about 16 KB, and the browser then shows only "Failed to fetch". Old chats stored inside the token cause this. Reload the page and the app repairs it.`);
  if (info.bodyBytes > 5e6) out.push(`The request body is ${kb(info.bodyBytes)}, which may be too large.`);
  out.push("Other causes: the server is down or still waking up (free Render servers sleep for about a minute), the ngrok tunnel is offline, an extension or network blocks the request, or the server crashed while answering. Check the Render logs.");
  return out.join(" ");
}
function whyStatus(info, status) {
  const t = {
    431: info.authBytes > 8000 ? `Request headers too large. The login token is ${kb(info.authBytes)} (servers allow about 16 KB). Old chats stored inside it cause this. Reload: the app moves them out automatically.` : "Request headers too large.",
    413: "The request body is too large for the server.", 401: "Your login expired or is invalid. Sign out and sign in again.",
    403: "The server refused this request.", 404: "That address does not exist on the server. The deployed server.js may be an old version.",
    429: "Too many requests. Wait a minute.", 500: "The server hit an error. Check the Render logs.",
    502: "The server could not reach something it depends on (OmniRoute, the ngrok tunnel or Supabase). Check that they are running.",
    503: "A needed server setting is missing, or the service is starting up.", 504: "The server timed out waiting for something (ngrok tunnel or OmniRoute may be down)."
  };
  return t[status] || (status >= 500 ? "Server error. Check the Render logs." : "");
}
(() => {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const auth = (init.headers && (init.headers.Authorization || init.headers.authorization)) || "";
    const info = { time: new Date().toISOString(), method: (init.method || "GET").toUpperCase(), url: url.length > 170 ? url.slice(0, 170) + "…" : url, authBytes: String(auth).length, bodyBytes: typeof init.body === "string" ? init.body.length : 0, online: navigator.onLine };
    let res;
    try { res = await real(input, init); }
    catch (e) {
      if (e.name !== "AbortError") { errorLog.unshift({ ...info, kind: "network", error: `${e.name}: ${e.message}`, why: whyNetwork(info) }); errorLog.length = Math.min(errorLog.length, 25); }
      throw e;
    }
    if (!res.ok) {
      let body = ""; try { body = (await res.clone().text()).slice(0, 400); } catch {}
      let code = ""; try { code = JSON.parse(body).code || ""; } catch {}
      errorLog.unshift({ ...info, kind: "http", status: res.status, statusText: res.statusText, server: res.headers.get("server") || "", type: res.headers.get("content-type") || "", body, code, why: whyStatus(info, res.status) });
      errorLog.length = Math.min(errorLog.length, 25);
    }
    return res;
  };
})();
function errorReport() {
  const lines = ["Cloude Code error report", `time: ${new Date().toISOString()}`, `page: ${location.origin}`, `browser: ${navigator.userAgent}`, `online: ${navigator.onLine}`, `login token size: ${state.tokenBytes ? kb(state.tokenBytes) + (state.tokenBytes > 9000 ? " (TOO LARGE)" : " (ok)") : "unknown"}`, `features: ${JSON.stringify(state.features)}`, ""];
  if (!errorLog.length) lines.push("No errors recorded yet.");
  for (const [i, e] of errorLog.entries()) {
    lines.push(`#${i + 1}  ${e.time}  ${e.method} ${e.url}`);
    lines.push(e.kind === "network" ? `    NETWORK ERROR: ${e.error}` : `    HTTP ${e.status} ${e.statusText}  server=${e.server || "?"}  type=${e.type || "?"}${e.code ? "  code=" + e.code : ""}\n    response: ${e.body || "(empty)"}`);
    lines.push(`    sent: login token ${kb(e.authBytes)}, body ${kb(e.bodyBytes)}`, `    meaning: ${e.why || "unknown"}`, "");
  }
  return lines.join("\n");
}
function showDiagnostics() {
  let m = document.getElementById("diag-modal");
  if (!m) {
    m = document.createElement("div"); m.id = "diag-modal"; m.className = "modal hidden";
    m.innerHTML = `<div class="modal-card diag-card"><div class="modal-head"><div><h2>Error details</h2><p class="muted">Copy this report when asking for help. It contains sizes and messages, never your password or token.</p></div><button class="icon-btn" id="diag-close" type="button" aria-label="Close">${ico("xmark")}</button></div><pre id="diag-text" class="diag-text"></pre><div class="modal-actions"><button class="secondary-btn" id="diag-clear" type="button">Clear</button><button class="primary-btn" id="diag-copy" type="button">${ico("copy")} Copy report</button></div></div>`;
    document.body.append(m);
    m.addEventListener("click", (e) => { if (e.target === m) m.classList.add("hidden"); });
    m.querySelector("#diag-close").onclick = () => m.classList.add("hidden");
    m.querySelector("#diag-clear").onclick = () => { errorLog.length = 0; m.querySelector("#diag-text").textContent = errorReport(); };
    m.querySelector("#diag-copy").onclick = async () => toast((await copyText(errorReport())) ? "Report copied" : "Could not copy");
  }
  m.querySelector("#diag-text").textContent = errorReport();
  m.classList.remove("hidden");
}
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
let omnirouteModels = [   // fallback only: the real list comes from the server (edit MODELS in server.js)
{group:"Auto",id:"auto",label:"Auto (switches if one fails)"},
{group:"Kiro (free Claude)",id:"kr/claude-sonnet-4.5",label:"Claude Sonnet 4.5"},{group:"Kiro (free Claude)",id:"kr/claude-haiku-4.5",label:"Claude Haiku 4.5"},{group:"Kiro (free Claude)",id:"kr/claude-opus-4.6",label:"Claude Opus 4.6"},
{group:"Pollinations (no key)",id:"pol/claude"},{group:"Pollinations (no key)",id:"pol/claude-large"},{group:"Pollinations (no key)",id:"pol/openai"},{group:"Pollinations (no key)",id:"pol/openai-large"},{group:"Pollinations (no key)",id:"pol/gemini"},{group:"Pollinations (no key)",id:"pol/gemini-large"},{group:"Pollinations (no key)",id:"pol/deepseek"},{group:"Pollinations (no key)",id:"pol/grok"},{group:"Pollinations (no key)",id:"pol/kimi"},{group:"Pollinations (no key)",id:"pol/mistral"},
{group:"Antigravity",id:"antigravity/claude-3.5-sonnet"},{group:"Antigravity",id:"antigravity/gemini-1.5-pro"},
{group:"GitHub Copilot",id:"gh/gpt-5"},{group:"GitHub Copilot",id:"gh/claude-4.5-sonnet"},{group:"GitHub Copilot",id:"gh/gemini-3.1-pro-preview"},
{group:"xAI",id:"xai/grok-2"},{group:"xAI",id:"xai/grok-beta"},
{group:"Gemini CLI",id:"gc/gemini-3-flash-preview"},{group:"Gemini CLI",id:"gc/gemini-2.5-pro"}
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

function parseCardInfo(info) {
  const o = { title: "", width: 360, height: 240, background: "#ffffff", interactive: false, live: true };
  for (const m of info.replace(/^card\s*/i, "").matchAll(/(\w+)=("[^"]*"|'[^']*'|\S+)/g)) {
    const k = m[1].toLowerCase(), v = m[2].replace(/^["']|["']$/g, "");
    if (k === "title") o.title = v.slice(0, 80);
    else if (k === "width" || k === "height") { const n = parseInt(v, 10); if (Number.isFinite(n)) o[k] = Math.max(k === "width" ? 120 : 80, Math.min(k === "width" ? 800 : 900, n)); }
    else if (k === "interactive" || k === "live") o[k] = !/^(false|0|no)$/i.test(v);
    else if (k === "background" && /^(#[0-9a-fA-F]{3,8}|transparent|[a-z]{3,20}|(rgb|hsl)a?\([0-9.,%\sdeg]+\))$/.test(v)) o.background = v;
  }
  return o;
}
function cardPlaceholder(code, info, complete) {
  if (!complete) return '<div class="card-pending">Preparing a card…</div>';
  return `<div class="fence-card" data-card="${esc(JSON.stringify(parseCardInfo(info)))}" data-html="${esc(code)}"></div>`;
}
function codeBlock(code, info, complete = true) {
  if (/^card(\s|$)/i.test(info)) return cardPlaceholder(code, info, complete);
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
  return `<div class="${cls}" data-file="${esc(file)}"><div class="cc-head">${head}<span class="cc-lang">${esc(label || "text")}</span><span class="cc-spacer"></span><button class="cc-btn cc-open" type="button" title="Open" aria-label="Open"><i class="fa-solid fa-expand"></i></button><button class="cc-btn cc-copy" type="button" title="Copy" aria-label="Copy code"><i class="fa-regular fa-copy"></i></button>${file ? `<button class="cc-btn cc-dl" type="button" title="Download" aria-label="Download file"><i class="fa-solid fa-download"></i></button>` : ""}</div>${body}${more}</div>`;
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
      let closed = false;
      while (i < lines.length) { if (closeRe.test(lines[i])) { i++; closed = true; break; } body.push(lines[i]); i++; }
      out += codeBlock(body.join("\n"), info, closed || !streaming);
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

function toast(message, action) {
  const el = $("toast");
  el.textContent = message;
  const recent = errorLog[0] && Date.now() - Date.parse(errorLog[0].time) < 10000;
  if (!action && recent && /error|could not|failed|fail|unreachable|too large|couldn/i.test(message)) action = { label: "Details", fn: showDiagnostics };
  if (action) { const b = document.createElement("button"); b.type = "button"; b.className = "toast-btn"; b.textContent = action.label; b.addEventListener("click", action.fn); el.append(b); }
  el.classList.toggle("has-action", !!action);
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), action ? 9000 : 3200);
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
  state.tokenBytes = session.access_token.length;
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
  input.setAttribute("enterkeyhint", "enter");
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
      <div id="runner-status" class="runner-status" data-s="wait"><span class="rs-dot"></span><span class="rs-text">Checking…</span><button type="button" id="runner-check" class="rs-btn">Check phone</button></div>
      <p id="terminal-note" class="note hidden"></p>
    </div>
    <div class="settings-section">
      <div class="section-title">${ico("stethoscope")} Diagnostics</div>
      <p class="note" id="diag-info"></p>
      <div class="diag-actions"><button id="diag-open" class="secondary-btn" type="button">Show error details</button><button id="diag-copy2" class="secondary-btn" type="button">Copy report</button></div>
    </div>`;
  $("logout-btn").before(wrap);
  $("logout-btn").insertAdjacentHTML("afterbegin", ico("right-from-bracket") + " ");
  const bind = (id, key) => { const el = $(id); el.checked = !!prefs[key]; el.addEventListener("change", () => { prefs[key] = el.checked; savePrefs(); }); };
  bind("pref-personalize", "personalize"); bind("pref-global", "globalMemory"); bind("pref-chat", "chatMemory"); bind("pref-search", "search"); bind("pref-terminal", "terminal"); bind("pref-net", "sandboxNet");
  for (const id of ["pref-terminal", "pref-net"]) $(id).closest(".switch-row").addEventListener("click", () => { if ($(id).disabled) toast("Not set up yet. Follow the steps under the switches."); });
  $("runner-check").addEventListener("click", checkRunner);
  $("diag-open").addEventListener("click", showDiagnostics);
  $("diag-copy2").addEventListener("click", async () => toast((await copyText(errorReport())) ? "Report copied" : "Could not copy"));
  $("memory-list").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-i]"); if (!b) return;
    state.memory.splice(Number(b.dataset.i), 1); renderMemoryList();
    try { await saveConversations(); } catch (err) { toast("Could not save: " + err.message); }
  });
  $("memory-clear").addEventListener("click", async () => {
    if (!confirm("Delete everything the AI remembers about you, in all chats?")) return;
    state.memory = []; state.conversations.forEach((c) => { c.memory = []; if (c.loaded) c.dirty = true; }); renderMemoryList();
    try { await saveConversations(); toast("Memories cleared"); } catch (err) { toast("Could not save: " + err.message); }
  });
}
function renderMemoryList() {
  const list = $("memory-list"); if (!list) return;
  list.innerHTML = state.memory.length
    ? state.memory.map((m, i) => `<div class="mem-item"><span>${esc(m)}</span><button type="button" data-i="${i}" aria-label="Forget this">${ico("xmark")}</button></div>`).join("")
    : `<p class="note">Nothing remembered yet. Chat for a while and useful details will appear here.</p>`;
}
async function checkRunner() {
  const box = $("runner-status"), text = box.querySelector(".rs-text");
  if (!state.features.terminal) { box.dataset.s = "off"; text.textContent = (state.features.runnerMissing || []).length ? `Not set up. Missing on Render: ${state.features.runnerMissing.join(" and ")}` : "Not set up"; return; }
  box.dataset.s = "wait"; text.textContent = "Checking your phone…";
  try {
    const token = await getToken();
    const r = await fetch("/api/runner/status", { headers: { Authorization: `Bearer ${token}` } });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    box.dataset.s = j.reachable ? "ok" : "bad";
    text.textContent = j.reachable ? "Phone connected" : `Phone not reachable: ${j.detail}`;
  } catch (e) { box.dataset.s = "bad"; text.textContent = "Could not check: " + e.message; }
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
  const miss = (state.features.runnerMissing || []).join(" and ");
  note.textContent = state.features.terminal ? "" : `Not set up yet${miss ? ". Missing on Render: " + miss : ""}.\n1. Render → Environment: set RUNNER_URL (your ngrok https link) and RUNNER_SECRET (the text in ~/.runner_secret on your phone).\n2. Termux: RUNNER_MODE=1 RUNNER_ROOT=~/cloude-sandbox node server.js\n3. ngrok http 20140 (one tunnel for both the AI and the phone). Then reopen Settings.`;
  $("diag-info").textContent = state.tokenBytes ? `Login token: ${kb(state.tokenBytes)} ${state.tokenBytes > 9000 ? "(too large: reload to repair)" : "(healthy)"}. Failed requests are recorded here with the reason.` : "Failed requests are recorded here with the reason.";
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
function modelLabel(id) { const m = omnirouteModels.find((x) => x.id === id); return (m && m.label) || modelLabelFallback(id); }
const modelShort = (id) => (id === "auto" ? "Auto" : modelLabel(id));
function modelLabelFallback(id) { const labels = { "cc/claude-opus-4-6": "Claude Opus 4.6", "cc/claude-sonnet-4-5-20250929": "Claude Sonnet 4.5", "cc/claude-haiku-4-5-20251001": "Claude Haiku 4.5", "kr/claude-sonnet-4.5": "Claude Sonnet 4.5", "kr/claude-haiku-4.5": "Claude Haiku 4.5", "kr/claude-opus-4.6": "Claude Opus 4.6" }; return labels[id] || id; }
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
      state.selectedModel = m.id; $("selected-model-name").textContent = modelShort(m.id); closeModelPicker();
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
$("selected-model-name").textContent = modelShort(state.selectedModel);

$("auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.supabase) return setAuthMessage("Supabase is not configured.", true);
  const email = $("auth-email").value.trim(), password = $("auth-password").value, button = $("auth-submit");
  button.disabled = true; button.textContent = "Please wait…"; setAuthMessage("");
  try {
    if (state.mode === "signup") {
      const name = $("auth-name").value.trim();
      if (!name) throw new Error("Please enter your name.");
      const { data, error } = await state.supabase.auth.signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: window.location.origin } });
      if (error) throw error;
      if (data.session) { state.user = data.user; await enterApp(); }
      else setAuthMessage("Account created. Check your email and click the verification link, then sign in.");
    } else {
      const { data, error } = await state.supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      const sess = await ensureSmallToken(data.session);
      state.user = sess.user; await enterApp();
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
  if (state.entered) return;
  state.entered = true;
  showApp();
  $("side-name").textContent = displayName();
  $("side-email").textContent = state.user.email || "";
  $("avatar").textContent = displayName().slice(0, 1).toUpperCase();
  $("profile-name").value = displayName();
  try { await loadData(); } catch (e) { state.persist = true; state.dataReady = false; state.conversations = []; state.memory = []; toast("Could not load your chats: " + e.message); }
  state.currentChat = null; state.messages = [];
  renderChatList(); renderMessages(); renderMemoryList(); syncToggles();
  $("top-title").textContent = "New chat";
  await renderUsage();
  loadCreditsDashboard();
}

/* ---------------------------------------------------------------- storage: chats live in private cloud storage, NOT inside the login token */
// (Storing them in the token made it grow with every chat; past ~16 KB the server answers 431 and saving fails with "Failed to fetch".)
let saveChain = Promise.resolve();
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
async function loadData() {
  state.dataReady = false; state.conversations = []; state.memory = []; state.memorySavedJson = "[]";
  if (!state.features.cloud) { state.persist = false; toast("Chats are not being saved: add SUPABASE_SERVICE_KEY on Render. They disappear when you close the page."); return; }
  state.persist = true;
  const token = await getToken();
  const r = await fetch("/api/data", { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `HTTP ${r.status}`); }
  const j = await r.json();
  // only the chat LIST is loaded now; a chat's messages are fetched when you open it (so big chats never slow or break the app)
  state.conversations = (j.chats || []).map((c) => ({ ...c, messages: undefined, loaded: false })).sort((a, b) => b.updated_at - a.updated_at);
  state.memory = Array.isArray(j.memory) ? j.memory : [];
  state.memorySavedJson = JSON.stringify(state.memory);
  state.dataReady = true;
}
async function ensureLoaded(chat) {
  if (chat.loaded) return;
  const token = await getToken();
  const r = await fetch(`/api/chats/${encodeURIComponent(chat.id)}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `HTTP ${r.status}`); }
  const full = await r.json();
  chat.messages = full.messages || []; chat.memory = full.memory || []; chat.autoTitle = full.autoTitle; chat.userTitle = full.userTitle; chat.loaded = true;
}
const KEEP_MSGS = 800, KEEP_CHARS = 60000;
function packChat(c) {   // session-only `extra` is never saved; absurdly long messages are trimmed so one chat can never become unsavable
  const messages = (c.messages || []).slice(-KEEP_MSGS).map((m) => ({ ...m, extra: undefined, content: m.content.length > KEEP_CHARS ? m.content.slice(0, KEEP_CHARS) + "\n…[cut: too long to save]" : m.content }));
  return { id: c.id, title: c.title, created_at: c.created_at, updated_at: c.updated_at, model: c.model, memory: c.memory || [], autoTitle: c.autoTitle, userTitle: c.userTitle, messages };
}
// gzip big bodies (3-10x smaller on mobile data) and retry flaky server errors (520, 502, 503...) a few times before giving up
async function sendJson(method, url, obj) {
  let body = obj === undefined ? undefined : JSON.stringify(obj); const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (body && body.length > 80000 && typeof CompressionStream !== "undefined") {
    try { body = await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream("gzip"))).blob(); headers["Content-Encoding"] = "gzip"; } catch {}
  }
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    let r;
    try { const token = await getToken(); r = await fetch(url, { method, headers: { ...headers, Authorization: `Bearer ${token}` }, body }); }
    catch (e) { last = e; await sleepMs(500 * (attempt + 1) ** 2); continue; }
    if (r.ok) return r;
    const j = await r.clone().json().catch(() => ({}));
    last = new Error(j.error || `Could not save (HTTP ${r.status})`);
    if (![408, 425, 429, 500, 502, 503, 504, 520, 522, 524].includes(r.status)) throw last;
    await sleepMs(500 * (attempt + 1) ** 2);
  }
  throw last;
}
function saveConversations() {
  if (!state.persist || !state.dataReady) return Promise.resolve();   // never save over data we failed to load
  const cur = state.conversations.find((c) => c.id === state.currentChat);
  if (cur && cur.loaded) cur.dirty = true;
  const jobs = state.conversations.filter((c) => c.dirty && c.loaded).map((c) => { c.dirty = false; return { id: c.id, body: packChat(c) }; });
  const memJson = JSON.stringify(state.memory), mem = memJson !== state.memorySavedJson ? JSON.parse(memJson) : null;
  const job = saveChain.then(async () => {
    for (const j of jobs) { try { await sendJson("PUT", `/api/chats/${encodeURIComponent(j.id)}`, j.body); } catch (e) { const c = state.conversations.find((x) => x.id === j.id); if (c) c.dirty = true; throw e; } }
    if (mem) { await sendJson("PUT", "/api/memory", { memory: mem }); state.memorySavedJson = memJson; }
  });
  saveChain = job.catch(() => {});
  return job;
}
// An account whose login token is bloated by old chats cannot call the server at all. The repair needs only the small refresh token.
async function ensureSmallToken(session) {
  state.tokenBytes = session.access_token.length;
  if (!session.user?.user_metadata?.cloud_code_data && state.tokenBytes < 9000) return session;
  toast("Repairing your login: moving old chats out of it…");
  const r = await fetch("/api/migrate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: session.refresh_token }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error || `Repair failed (HTTP ${r.status})`) + " Tap Details for more.");
  const { data, error } = await state.supabase.auth.setSession({ access_token: j.access_token, refresh_token: j.refresh_token });
  if (error || !data.session) throw new Error("Could not start the repaired session. Please sign in again.");
  state.tokenBytes = data.session.access_token.length;
  if (j.migrated) toast("Done: your chats were moved out of your login token.");
  return data.session;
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
    const pin = document.createElement("button");
    pin.className = "pin-chat"; pin.type = "button"; pin.innerHTML = ico(chat.pinned ? "thumbtack" : "thumbtack-slash"); pin.title = chat.pinned ? "Unpin chat" : "Pin chat";
    pin.style.cssText = "background: none; border: 0; color: var(--muted); padding: 4px 6px; opacity: 0.6;";
    pin.addEventListener("click", async (e) => { 
      e.stopPropagation(); 
      chat.pinned = !chat.pinned; 
      renderChatList(); 
      const token = await getToken();
      fetch(`/api/chats/${encodeURIComponent(chat.id)}/pin`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ pinned: chat.pinned }) });
    });

    const del = document.createElement("button");
    del.className = "delete-chat"; del.type = "button"; del.innerHTML = ico("trash-can"); del.title = "Delete chat";
    del.setAttribute("aria-label", "Delete " + chat.title);
    del.addEventListener("click", (e) => { e.stopPropagation(); deleteChat(chat.id); });
    row.append(title, pin, del); list.append(row);
  }
}
function createConversation(title = "New chat") {
  const chat = { id: uuid(), title, created_at: Date.now(), updated_at: Date.now(), messages: [], loaded: true, dirty: true, autoTitle: true };
  state.conversations.unshift(chat);
  state.currentChat = chat.id; state.messages = [];
  renderChatList(); renderMessages();
  $("top-title").textContent = chat.title;
  return chat;
}
async function openChat(id) {
  const chat = state.conversations.find((i) => i.id === id);
  if (!chat) return;
  closeSidebar();
  if (!chat.loaded) {
    $("top-title").textContent = "Loading…";
    try { await ensureLoaded(chat); } catch (e) { $("top-title").textContent = chat.title; toast("Could not open this chat: " + e.message); return; }
  }
  state.currentChat = id; state.messages = chat.messages || [];
  if (chat.model && omnirouteModels.some((m) => m.id === chat.model)) state.selectedModel = chat.model;
  $("selected-model-name").textContent = modelShort(state.selectedModel);
  $("top-title").textContent = chat.title;
  renderMessages(); renderChatList();
}
$("top-title").style.cursor = "pointer"; $("top-title").title = "Tap to rename";
$("top-title").addEventListener("click", () => {
  const chat = state.conversations.find((c) => c.id === state.currentChat); if (!chat) return;
  const name = prompt("Rename this chat", chat.title); if (name === null) return;
  const t = name.replace(/\s+/g, " ").trim().slice(0, 60); if (!t) return;
  chat.title = t; chat.userTitle = true; chat.dirty = true; $("top-title").textContent = t; renderChatList();
  saveConversations().catch((e) => toast("Could not save: " + e.message));
});

/* ---------------------------------------------------------------- message rendering */
function ensureParts(content) {
  if (content._p) return content._p;
  const p = (content._p = {});
  p.think = document.createElement("details"); p.think.className = "thinking hidden";
  p.think.innerHTML = `<summary>${ico("brain")}<span class="think-label">Thinking…</span></summary><div class="think-body"></div>`;
  p.tools = document.createElement("div"); p.tools.className = "tools";
  p.body = document.createElement("div"); p.body.className = "md";
  p.cards = document.createElement("div"); p.cards.className = "cards";
  p.files = document.createElement("div"); p.files.className = "files";
  p.notes = document.createElement("div"); p.notes.className = "mem-notes";
  p.status = document.createElement("div"); p.status.className = "status hidden";
  p.status.innerHTML = `<span class="dots"><i></i><i></i><i></i></span><span class="status-text"></span>`;
  content.append(p.think, p.tools, p.body, p.cards, p.files, p.notes, p.status);
  return p;
}
function mountFenceCards(root) {
  for (const el of root.querySelectorAll(".fence-card")) {
    let c; try { c = JSON.parse(el.dataset.card); } catch { continue; }
    c.html = el.dataset.html || "";
    if (c.html.trim().length >= 10) el.replaceWith(buildCard(c));
  }
}
const setBody = (p, text, streaming) => { p.body.innerHTML = mdToHtml(text, streaming); if (!streaming) mountFenceCards(p.body); };
function setStatus(p, text) { p.status.classList.toggle("hidden", !text); if (text) p.status.querySelector(".status-text").textContent = text; }
function setThink(p, text, ms, live) {
  p.think.classList.toggle("hidden", !text);
  if (!text) return;
  p.think.querySelector(".think-body").textContent = text;
  p.think.querySelector(".think-label").textContent = live ? "Thinking…" : `Thought for ${fmtMs(ms)}`;
  p.think.classList.toggle("live", live);
}
const BACKEND_TAG = { termux: "Phone", supabase: "Cloud", xshellz: "xShellz", web: "Web", memory: "Memory", router: "Command" };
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
  p.cards.innerHTML = ""; for (const c of msg.extra?.cards || []) p.cards.append(buildCard(c));
  p.notes.innerHTML = ""; for (const n of msg.extra?.notes || []) addMemNote(p, n);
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
  const openIt = () => openViewer({ title: card.dataset.file || "Code", file: card.dataset.file || "", code, lang: (card.querySelector(".cc-lang")?.textContent || "").toLowerCase() });
  if (e.target.closest(".cc-open")) openIt();
  else if (e.target.closest(".cc-copy")) {
    const b = e.target.closest(".cc-copy"), ok = await copyText(code);
    b.innerHTML = ico(ok ? "check" : "xmark"); setTimeout(() => { b.innerHTML = ico("copy", "regular"); }, 1400);
  } else if (e.target.closest(".cc-dl")) downloadText((card.dataset.file || "file.txt").split("/").pop(), code);
  else if (e.target.closest(".cc-more")) {
    const collapsed = card.classList.toggle("collapsed");
    e.target.closest(".cc-more").textContent = collapsed ? `Show all ${code.split("\n").length} lines` : "Show less";
  } else if (card.classList.contains("has-file") || e.target.closest(".cc-head")) openIt();   // tapping a file card opens it, like an artifact
});

/* ---------------------------------------------------------------- viewer (artifact style): full code, live preview, 3-dot menu */
function downloadText(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
async function shareItem(c) {
  const name = c.file || ((c.title || "card").replace(/[^\w.-]+/g, "_") + ".html");
  try {
    const file = new File([c.code], name, { type: c.card ? "text/html" : "text/plain" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: c.title || name }); return; }
    if (navigator.share) { await navigator.share({ title: c.title || name, text: c.code }); return; }
  } catch (e) { if (e.name === "AbortError") return; }
  toast((await copyText(c.code)) ? "Sharing isn't available here, so the code was copied" : "Could not share");
}
let popEl = null;
function closePopup() { popEl?.remove(); popEl = null; }
function popupMenu(anchor, items) {
  closePopup();
  const m = document.createElement("div"); m.className = "pop-menu"; m.setAttribute("role", "menu");
  for (const it of items) {
    const b = document.createElement("button"); b.type = "button"; b.innerHTML = `${ico(it.icon)}<span></span>`; b.querySelector("span").textContent = it.label;
    b.addEventListener("click", () => { closePopup(); it.run(); }); m.append(b);
  }
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  m.style.top = Math.max(8, Math.min(r.bottom + 6, window.innerHeight - m.offsetHeight - 8)) + "px";
  m.style.right = Math.max(8, window.innerWidth - r.right) + "px";
  popEl = m;
}
document.addEventListener("click", (e) => { if (popEl && !e.target.closest(".pop-menu, .v-dots, .card-dots")) closePopup(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePopup(); });
const menuFor = (c, extra = []) => [
  ...extra,
  { icon: "code", label: "Code", run: () => { openViewer(c); setViewerTab("code"); } },
  { icon: "copy", label: "Copy full code", run: async () => toast((await copyText(c.code)) ? "Code copied" : "Could not copy") },
  { icon: "download", label: "Download", run: () => downloadText(c.file || ((c.title || "card").replace(/[^\w.-]+/g, "_") + ".html"), c.code) },
  { icon: "share-nodes", label: "Share", run: () => shareItem(c) }
];
let viewerEl = null, viewerCtx = null;
function ensureViewer() {
  if (viewerEl) return viewerEl;
  const v = document.createElement("div");
  v.id = "viewer"; v.className = "viewer hidden";
  v.innerHTML = `<div class="v-head"><button type="button" class="v-close" aria-label="Close">${ico("xmark")}</button><div class="v-title"></div><div class="v-tabs"><button type="button" data-tab="preview">Preview</button><button type="button" data-tab="code">Code</button></div><button type="button" class="v-dots" aria-label="More">${ico("ellipsis-vertical")}</button></div><div class="v-body"><pre class="v-code"><code></code></pre><div class="v-preview"></div></div>`;
  document.body.append(v);
  v.querySelector(".v-close").onclick = closeViewer;
  v.querySelector(".v-tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) setViewerTab(b.dataset.tab); });
  v.querySelector(".v-dots").onclick = (e) => popupMenu(e.currentTarget, menuFor(viewerCtx, viewerCtx.card ? [{ icon: "play", label: "Preview", run: () => setViewerTab("preview") }] : []));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !v.classList.contains("hidden") && !popEl) closeViewer(); });
  return (viewerEl = v);
}
function openViewer(ctx) {   // { title, code, lang, file, card? }
  const v = ensureViewer(); viewerCtx = ctx;
  v.querySelector(".v-title").textContent = ctx.title || ctx.file || "Code";
  v.querySelector("code").innerHTML = highlight(ctx.code, ctx.lang || "");
  v.querySelector('[data-tab="preview"]').classList.toggle("hidden", !ctx.card);
  v.classList.remove("hidden"); document.body.classList.add("no-scroll");
  setViewerTab(ctx.card ? "preview" : "code");
}
function setViewerTab(tab) {
  const v = viewerEl, preview = v.querySelector(".v-preview");
  v.querySelectorAll(".v-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  v.querySelector(".v-code").classList.toggle("hidden", tab !== "code");
  preview.classList.toggle("hidden", tab !== "preview");
  preview.innerHTML = "";
  if (tab === "preview" && viewerCtx.card) preview.append(buildCard(viewerCtx.card, { full: true }));
}
function closeViewer() { viewerEl.classList.add("hidden"); viewerEl.querySelector(".v-preview").innerHTML = ""; document.body.classList.remove("no-scroll"); }

/* ---------------------------------------------------------------- cards: AI-made live visuals in an isolated sandbox */
// The card runs inside <iframe sandbox="allow-scripts"> WITHOUT allow-same-origin, so it gets its own empty origin: it cannot read
// app.js variables, cookies, localStorage or your login. The page it loads (/card-frame) also forbids network requests.
const cardRegistry = new Set();
window.addEventListener("message", (e) => {
  for (const r of cardRegistry) {
    if (!r.iframe.isConnected) { cardRegistry.delete(r); continue; }
    if (e.source === r.iframe.contentWindow && e.data && e.data.type === "card-ready") r.iframe.contentWindow.postMessage({ type: "card", html: r.card.html, background: r.card.background, live: r.card.live !== false }, "*");
  }
});
const cardCtx = (c) => ({ title: c.title || "Card", code: c.html, lang: "html", file: (c.title || "card").replace(/[^\w.-]+/g, "_") + ".html", card: c });
function buildCard(c, opts = {}) {
  const el = document.createElement("div");
  el.className = "card-wrap" + (opts.full ? " full" : "");
  const interactive = opts.full || c.interactive === true;
  el.innerHTML = `<div class="card-bar"><span class="card-title"></span><span class="card-badges"></span><button type="button" class="card-btn card-open" title="Open" aria-label="Open">${ico("expand")}</button><button type="button" class="card-btn card-dots" title="More" aria-label="More">${ico("ellipsis-vertical")}</button></div><div class="card-stage"><iframe class="card-frame" title="card" loading="lazy"></iframe><div class="card-shield"></div></div>`;
  el.querySelector(".card-title").textContent = c.title || "";
  el.querySelector(".card-badges").textContent = `${c.live === false ? "Static" : "Live"} · ${interactive ? "Tap to play" : "View only"}`;
  const stage = el.querySelector(".card-stage");
  stage.style.setProperty("--w", c.width || 360); stage.style.setProperty("--h", c.height || 240);
  if (c.background) stage.style.background = c.background;
  const iframe = el.querySelector("iframe");
  iframe.setAttribute("sandbox", "allow-scripts allow-pointer-lock");
  iframe.referrerPolicy = "no-referrer";
  cardRegistry.add({ iframe, card: c });
  iframe.src = "/card-frame";
  const shield = el.querySelector(".card-shield");
  if (interactive) shield.classList.add("hidden"); else shield.addEventListener("click", () => openViewer(cardCtx(c)));
  el.querySelector(".card-open").addEventListener("click", () => openViewer(cardCtx(c)));
  el.querySelector(".card-dots").addEventListener("click", (e) => popupMenu(e.currentTarget, menuFor(cardCtx(c), [{ icon: "expand", label: "Open preview", run: () => openViewer(cardCtx(c)) }])));
  return el;
}
function addMemNote(p, text, icon = "brain") {
  const d = document.createElement("div"); d.className = "mem-note";
  d.innerHTML = `${ico(icon)}<span></span>`; d.querySelector("span").textContent = text; p.notes.append(d);
}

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
    asst = { id: uuid(), role: "assistant", content: "", files: [], created_at: Date.now(), model: state.selectedModel, extra: { thinking: "", thinkMs: 0, thinkDone: false, tools: [], cards: [], notes: [] } };
    chat.messages.push(asst); state.messages = chat.messages;
    const row = appendRow(asst); p = ensureParts(row.content);
    setStatus(p, "Thinking…"); area.scrollTop = area.scrollHeight;

    let thinkStart = 0, queued = false;
    const paint = () => {
      queued = false;
      if (asst.extra.done) return;   // a late refresh must never overwrite the finished message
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
      chat: { id: chat.id, title: chat.title, user: !!chat.userTitle, n: chat.messages.length },
      memory: { global: prefs.personalize && prefs.globalMemory ? state.memory : [], chat: prefs.personalize && prefs.chatMemory ? chat.memory || [] : [], globalOn: !!prefs.globalMemory, chatOn: !!prefs.chatMemory }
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
      else if (ev === "card") { asst.extra.cards.push(d); p.cards.append(buildCard(d)); area.scrollTop = area.scrollHeight; }
      else if (ev === "memory") applyMemoryEvent(d, chat, asst, p);
      else if (ev === "file") { asst.files.push({ name: d.name, size: d.size, expires_at: d.expires_at }); p.files.append(fileCard(d)); area.scrollTop = area.scrollHeight; loadFiles(); }
      else if (ev === "notice") toast(d.text);
      else if (ev === "error") throw new Error(d.message);
      else if (ev === "switch") { asst.model = d.to; const text = `Switched to ${modelLabel(d.to)}: ${d.from === "auto" ? "Auto" : modelLabel(d.from)} was ${d.reason}`; asst.extra.notes.push(text); addMemNote(p, text, "shuffle"); }
      else if (ev === "title") { if (!chat.userTitle) { chat.title = d.title; chat.autoTitle = false; chat.dirty = true; $("top-title").textContent = d.title; renderChatList(); const text = "Renamed chat: " + d.title; asst.extra.notes.push(text); addMemNote(p, text, "pen"); } }
      else if (ev === "done") asst.model = d.model || asst.model;
    });
  } catch (error) {
    if (error.name !== "AbortError") toast("AI error: " + error.message);
  } finally {
    if (asst) {
      asst.extra.done = true;
      if (thinkingStillOpen(asst)) asst.extra.thinkDone = true;
      if (!asst.content.trim() && asst.files.length) asst.content = "Saved to your files: " + asst.files.map((f) => f.name).join(", ");
      if (!asst.files.length) delete asst.files;
      const keep = asst.content.trim().length > 0;
      if (!keep) { chat.messages = chat.messages.filter((m) => m !== asst); state.messages = chat.messages; }
      if (p) { setStatus(p, null); if (keep) { const c = p.body.parentElement; setBody(p, asst.content, false); setThink(p, asst.extra.thinking, asst.extra.thinkMs, false); addActions(c, asst); } else renderMessages(); }
      chat.updated_at = Date.now();
    }
    state.busy = false; state.abort = null; setSendState(false);
    try { await saveConversations(); renderChatList(); await renderUsage();
  loadCreditsDashboard(); } catch (e) { toast("Could not save: " + e.message); }
    if (chat && asst && asst.content.trim()) updateMemory(chat, asst, p);
  }
});
const thinkingStillOpen = (asst) => !!asst.extra.thinking && !asst.extra.thinkDone;

function applyMemoryEvent(d, chat, asst, p) {   // the AI used the memory tool
  if (d.scope === "permanent") { if (!prefs.globalMemory) return; state.memory = d.list; }
  else if (d.scope === "chat") { if (!prefs.chatMemory) return; chat.memory = d.list; }
  else return;
  renderMemoryList();
  const text = (d.change === "removed" ? "Removed from memory: " : "Saved to memory: ") + d.text;
  asst.extra.notes.push(text); addMemNote(p, text);
  saveConversations().catch((e) => toast("Could not save: " + e.message));
}
async function updateMemory(chat, asst, p) {   // automatic: after a reply, quietly learn durable facts
  if (!prefs.personalize || !(prefs.globalMemory || prefs.chatMemory)) return;
  const lastUser = [...chat.messages].reverse().find((m) => m.role === "user");
  if (!lastUser || lastUser.content.length < 20) return;
  try {
    const token = await getToken();
    const before = { g: [...state.memory], c: [...(chat.memory || [])] };
    const r = await fetch("/api/memory/extract", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ model: state.selectedModel, messages: chat.messages.slice(-4).map((m) => ({ role: m.role, content: m.content })), global: prefs.globalMemory ? state.memory : [], chat: prefs.chatMemory ? chat.memory || [] : [] })
    });
    if (!r.ok) return;
    const j = await r.json();
    if (prefs.globalMemory && Array.isArray(j.global)) state.memory = j.global;
    if (prefs.chatMemory && Array.isArray(j.chat)) chat.memory = j.chat;
    const added = [...state.memory.filter((x) => !before.g.includes(x)), ...(chat.memory || []).filter((x) => !before.c.includes(x))];
    if (added.length && asst && p) { const text = "Saved to memory: " + added.join("; "); asst.extra.notes.push(text); addMemNote(p, text); }
    await saveConversations(); renderMemoryList();
  } catch {}
}

$("message-input").addEventListener("input", (e) => { e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 180) + "px"; });
$("message-input").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); $("composer").requestSubmit(); } });   // plain Enter = new line; the Send button (or Ctrl+Enter) sends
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
  try { if (state.persist && state.dataReady) await sendJson("DELETE", `/api/chats/${encodeURIComponent(id)}`); renderChatList(); await renderUsage();
  loadCreditsDashboard(); toast("Conversation deleted"); }
  catch (error) { toast("Could not delete conversation: " + error.message); }
}
async function renderUsage() {
  const all = state.conversations.flatMap((c) => (c.messages ? c.messages.filter((m) => m.role === "user").map((m) => m.created_at) : c.ut || [])).map((t) => ({ created_at: t }));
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
function openSettings() { $("settings-modal").classList.remove("hidden"); renderUsage(); renderMemoryList(); syncToggles(); loadFiles(); checkRunner(); }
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
  state.user = null; state.currentChat = null; state.messages = []; state.memory = []; state.entered = false; state.dataReady = false;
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
    state.features = { terminal: false, cloud: false, xshellz: false, retentionDays: 30, runnerMissing: [], ...(config.features || {}) };
    if (Array.isArray(config.models) && config.models.length) {
      omnirouteModels = config.models;
      if (!omnirouteModels.some((m) => m.id === state.selectedModel)) state.selectedModel = omnirouteModels[0].id;
      $("selected-model-name").textContent = modelShort(state.selectedModel);
    }
    syncToggles();
    state.supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    let { data: { session } } = await state.supabase.auth.getSession();
    if (session?.user) {
      try { session = await ensureSmallToken(session); } catch (e) { showAuth(); setAuthMessage(e.message, true); return; }
      state.user = session.user; await enterApp();
    } else showAuth();
    state.supabase.auth.onAuthStateChange(async (_event, sessionNow) => {
      if (sessionNow?.user) { state.user = sessionNow.user; if (appScreen.classList.contains("hidden")) await enterApp(); }
      else { state.user = null; state.entered = false; showAuth(); }
    });
  } catch (error) { showAuth(); setAuthMessage(error.message, true); }
}
init();


// ==========================================
// PREMIUM USAGE DASHBOARD UI
// ==========================================
async function loadCreditsDashboard() {
  try {
    const token = await getToken();
    const res = await fetch('/api/credits', { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return;
    const data = await res.json();
    
    // Create the UI element
    let widget = document.getElementById('credits-widget');
    if (!widget) {
      widget = document.createElement('div');
      widget.id = 'credits-widget';
      widget.style.cssText = 'padding: 12px; margin: 10px 12px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--r); font-size: 12px;';
      
      // Insert into the sidebar above the user profile
      const sideBottom = document.querySelector('.side-bottom');
      if (sideBottom) sideBottom.before(widget);
      else document.body.appendChild(widget);
    }

    const makeBar = (label, used, max) => {
      const pct = Math.min(100, (used / max) * 100);
      return `
        <div style="margin-bottom: 8px;">
          <div style="display: flex; justify-content: space-between; margin-bottom: 4px; color: var(--text2);">
            <span>${label}</span>
            <span>${used} / ${max} used</span>
          </div>
          <div style="height: 6px; background: var(--chip); border-radius: 3px; overflow: hidden;">
            <div style="height: 100%; width: ${pct}%; background: ${pct > 80 ? 'var(--danger)' : 'var(--accent)'}; border-radius: 3px; transition: width 1s ease-in-out;"></div>
          </div>
        </div>
      `;
    };

    widget.innerHTML = `
      <div style="font-weight: 800; margin-bottom: 10px; display: flex; align-items: center; gap: 6px;">
        <i class="fa-solid fa-bolt" style="color: var(--accent);"></i> Premium Credits
      </div>
      ${makeBar('Claude (Kiro)', data.kiro.used, data.kiro.max_limit)}
      ${makeBar('GitHub Copilot', data.github.used, data.github.max_limit)}
    `;
  } catch (e) { console.error('Failed to load credits:', e); }
}


// ==========================================
// UPDATE 4: DIRECT-TO-SUPABASE UPLOADS
// Bypasses Render's RAM limit by uploading directly from the browser
// ==========================================
async function handleDirectUpload(file) {
  try {
    toast("Getting secure upload link...");
    const token = await getToken();
    
    // 1. Get the signed URL from Render
    const res = await fetch(`/api/get-upload-url?filename=${encodeURIComponent(file.name)}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) throw new Error("Could not get upload URL.");
    const { signedUrl, name } = await res.json();
    
    // 2. Upload directly to Supabase
    toast("Uploading file directly to cloud...");
    const uploadRes = await fetch(signedUrl, {
      method: 'PUT',
      body: file,
      headers: { 'Content-Type': file.type || 'application/octet-stream' }
    });
    if (!uploadRes.ok) throw new Error("Upload failed at Supabase.");
    
    // 3. Tell the AI the file is ready
    toast("File uploaded successfully!");
    const input = document.getElementById('message-input');
    if (input) {
      input.value = `I just uploaded a file named "${name}". Please analyze it.`;
      // Trigger the send button
      const sendBtn = document.getElementById('send-btn');
      if (sendBtn) sendBtn.click();
    }
  } catch (e) {
    toast("Upload error: " + e.message);
  }
}

// Attach this to any file inputs on the page
document.addEventListener('change', (e) => {
  if (e.target && e.target.type === 'file' && e.target.files.length > 0) {
    const file = e.target.files[0];
    // Only intercept if it's not already handled by the old code
    if (window.preventDefaultFileUpload) {
      e.preventDefault();
      e.stopPropagation();
      handleDirectUpload(file);
    }
  }
}, true);


// ==========================================
// PREMIUM ATTACHMENT UI (Bottom Sheet)
// ==========================================
function setupAttachmentUI() {
  if (document.getElementById('attach-sheet')) return;

  // 1. Create the + Button
  const composerBottom = document.querySelector('.composer-bottom');
  if (!composerBottom) return;

  const plusBtn = document.createElement('button');
  plusBtn.type = 'button';
  plusBtn.className = 'icon-btn';
  plusBtn.innerHTML = '<i class="fa-solid fa-plus"></i>';
  plusBtn.style.cssText = 'font-size: 20px; margin-right: 8px; color: var(--text2);';
  
  // Insert + button at the start of the composer bottom
  composerBottom.insertBefore(plusBtn, composerBottom.firstChild);

  // 2. Create the Bottom Sheet HTML
  const sheet = document.createElement('div');
  sheet.id = 'attach-sheet';
  sheet.style.cssText = 'position: fixed; inset: 0; background: rgba(0,0,0,0.5); z-index: 1000; display: none; opacity: 0; transition: opacity 0.3s;';
  
  sheet.innerHTML = `
    <div style="position: absolute; bottom: 0; left: 0; width: 100%; background: var(--bg); border-radius: 24px 24px 0 0; padding: 20px; transform: translateY(100%); transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1); box-sizing: border-box;">
      <div style="width: 40px; height: 5px; background: var(--border); border-radius: 3px; margin: 0 auto 20px;"></div>
      
      <h3 style="margin: 0 0 20px 0; text-align: center; font-size: 18px; font-weight: 700; color: var(--text);">Add to chat</h3>
      
      <div style="display: flex; gap: 12px; margin-bottom: 24px;">
        <!-- Camera -->
        <button type="button" class="attach-opt" data-type="camera" style="flex: 1; background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 16px 0; display: flex; flex-direction: column; align-items: center; gap: 8px; color: var(--text);">
          <div style="width: 48px; height: 48px; border-radius: 50%; background: var(--chip); display: grid; place-items: center; font-size: 20px;"><i class="fa-solid fa-camera"></i></div>
          <span style="font-size: 14px; font-weight: 600;">Camera</span>
        </button>
        <!-- Photos -->
        <button type="button" class="attach-opt" data-type="photos" style="flex: 1; background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 16px 0; display: flex; flex-direction: column; align-items: center; gap: 8px; color: var(--text);">
          <div style="width: 48px; height: 48px; border-radius: 50%; background: var(--chip); display: grid; place-items: center; font-size: 20px;"><i class="fa-solid fa-image"></i></div>
          <span style="font-size: 14px; font-weight: 600;">Photos</span>
        </button>
        <!-- Files -->
        <button type="button" class="attach-opt" data-type="files" style="flex: 1; background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 16px 0; display: flex; flex-direction: column; align-items: center; gap: 8px; color: var(--text);">
          <div style="width: 48px; height: 48px; border-radius: 50%; background: var(--chip); display: grid; place-items: center; font-size: 20px;"><i class="fa-solid fa-file"></i></div>
          <span style="font-size: 14px; font-weight: 600;">Files</span>
        </button>
      </div>
      
      <!-- Hidden File Inputs -->
      <input type="file" id="input-camera" accept="image/*" capture="environment" style="display:none;">
      <input type="file" id="input-photos" accept="image/*" style="display:none;">
      <input type="file" id="input-files" style="display:none;">
    </div>
  `;
  
  document.body.appendChild(sheet);

  const sheetInner = sheet.querySelector('div');

  // 3. Open/Close Logic
  plusBtn.addEventListener('click', () => {
    sheet.style.display = 'block';
    // Trigger reflow to ensure transition plays
    void sheet.offsetWidth;
    sheet.style.opacity = '1';
    sheetInner.style.transform = 'translateY(0)';
  });

  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) {
      sheet.style.opacity = '0';
      sheetInner.style.transform = 'translateY(100%)';
      setTimeout(() => { sheet.style.display = 'none'; }, 300);
    }
  });

  // 4. Connect buttons to file inputs
  const closeSheet = () => {
    sheet.style.opacity = '0';
    sheetInner.style.transform = 'translateY(100%)';
    setTimeout(() => { sheet.style.display = 'none'; }, 300);
  };

  sheet.querySelectorAll('.attach-opt').forEach(btn => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.type;
      if (type === 'camera') document.getElementById('input-camera').click();
      if (type === 'photos') document.getElementById('input-photos').click();
      if (type === 'files') document.getElementById('input-files').click();
      closeSheet();
    });
  });

  // 5. Handle the file selection with our Direct Upload logic!
  ['input-camera', 'input-photos', 'input-files'].forEach(id => {
    document.getElementById(id).addEventListener('change', (e) => {
      if (e.target.files.length > 0) {
        const file = e.target.files[0];
        // Calls the function we made in Update 4
        if (typeof handleDirectUpload === 'function') {
          handleDirectUpload(file);
        } else {
          toast("Upload logic not found.");
        }
        e.target.value = ''; // Reset input
      }
    });
  });
}

// Run when the app starts
const originalDecorate = window.decorateStaticUI;
window.decorateStaticUI = function() {
  if (originalDecorate) originalDecorate();
  setupAttachmentUI();
};
