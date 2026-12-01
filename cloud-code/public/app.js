import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const $ = (id) => document.getElementById(id);
const state = { supabase: null, user: null, mode: "signin", conversations: [], currentChat: null, messages: [], busy: false, selectedModel: "cc/claude-sonnet-4-5-20250929" };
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


const authScreen = $("auth-screen");
const appScreen = $("app-screen");
const authMessage = $("auth-message");

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 2800);
}
function setAuthMessage(message, error = false) {
  authMessage.textContent = message;
  authMessage.classList.toggle("error", error);
}
function showAuth() {
  authScreen.classList.remove("hidden");
  appScreen.classList.add("hidden");
}
function showApp() {
  authScreen.classList.add("hidden");
  appScreen.classList.remove("hidden");
}
function displayName() {
  return state.user?.user_metadata?.full_name || state.user?.email?.split("@")[0] || "User";
}
function escapeText(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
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

function modelLabel(id){const labels={"cc/claude-opus-4-6":"Claude Opus 4.6","cc/claude-sonnet-4-5-20250929":"Claude Sonnet 4.5","cc/claude-haiku-4-5-20251001":"Claude Haiku 4.5","kr/claude-sonnet-4.5":"Claude Sonnet 4.5","kr/claude-haiku-4.5":"Claude Haiku 4.5","kr/claude-opus-4.6":"Claude Opus 4.6"};return labels[id]||id;}
function renderModelList(){const q=$("model-search").value.trim().toLowerCase(),list=$("model-list");list.innerHTML="";const matches=omnirouteModels.filter(m=>m.id.toLowerCase().includes(q)||m.group.toLowerCase().includes(q));if(!matches.length){const e=document.createElement("div");e.className="model-empty";e.textContent="No matching models found";list.append(e);return;}let group="";for(const m of matches){if(m.group!==group){group=m.group;const h=document.createElement("div");h.className="model-group";h.textContent=group;list.append(h);}const b=document.createElement("button");b.type="button";b.className="model-option"+(m.id===state.selectedModel?" selected":"");const info=document.createElement("span");info.textContent=modelLabel(m.id);const sub=document.createElement("small");sub.textContent=m.id;info.append(sub);const check=document.createElement("span");check.className="model-check";check.textContent=m.id===state.selectedModel?"✓":"";b.append(info,check);b.onclick=()=>{state.selectedModel=m.id;$("selected-model-name").textContent=modelLabel(m.id);closeModelPicker();if(state.currentChat){const c=state.conversations.find(x=>x.id===state.currentChat);if(c)c.model=m.id;saveConversations().catch(e=>toast("Could not save model: "+e.message));}};list.append(b);}}
function openModelPicker(){$("model-search").value="";renderModelList();$("model-modal").classList.remove("hidden");$("model-select-btn").setAttribute("aria-expanded","true");$("model-search").focus();}
function closeModelPicker(){$("model-modal").classList.add("hidden");$("model-select-btn").setAttribute("aria-expanded","false");}
$("model-select-btn").addEventListener("click",openModelPicker);$("model-close").addEventListener("click",closeModelPicker);$("model-modal").addEventListener("click",e=>{if(e.target===$("model-modal"))closeModelPicker();});$("model-search").addEventListener("input",renderModelList);document.addEventListener("keydown",e=>{if(e.key==="Escape")closeModelPicker();});$("selected-model-name").textContent=modelLabel(state.selectedModel);

$("auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.supabase) return setAuthMessage("Supabase is not configured.", true);
  const email = $("auth-email").value.trim();
  const password = $("auth-password").value;
  const button = $("auth-submit");
  button.disabled = true;
  button.textContent = "Please wait…";
  setAuthMessage("");
  try {
    if (state.mode === "signup") {
      const name = $("auth-name").value.trim();
      if (!name) throw new Error("Please enter your name.");
      const { data, error } = await state.supabase.auth.signUp({
        email, password,
        options: { data: { full_name: name, cloud_code_data: { conversations: [] } }, emailRedirectTo: window.location.origin }
      });
      if (error) throw error;
      if (data.session) {
        state.user = data.user;
        await enterApp();
      } else {
        setAuthMessage("Account created. Check your email and click the verification link, then sign in.");
      }
    } else {
      const { data, error } = await state.supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      state.user = data.user;
      await enterApp();
    }
  } catch (error) {
    setAuthMessage(error.message || "Authentication failed.", true);
  } finally {
    button.disabled = false;
    button.textContent = state.mode === "signup" ? "Create account" : "Sign in";
  }
});

$("forgot-password").addEventListener("click", async () => {
  const email = $("auth-email").value.trim();
  if (!email) return setAuthMessage("Enter your email address first.", true);
  const { error } = await state.supabase.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin
  });
  setAuthMessage(error ? error.message : "Password reset email sent. Check your inbox.");
});

async function enterApp() {
  showApp();
  $("side-name").textContent = displayName();
  $("side-email").textContent = state.user.email || "";
  $("avatar").textContent = displayName().slice(0, 1).toUpperCase();
  $("profile-name").value = displayName();
  state.conversations = getStoredConversations().sort((a, b) => b.updated_at - a.updated_at);
  state.currentChat = null;
  state.messages = [];
  renderChatList();
  renderMessages();
  $("top-title").textContent = "New chat";
  await renderUsage();
}
function getStoredConversations() {
  const value = state.user?.user_metadata?.cloud_code_data?.conversations;
  return Array.isArray(value) ? value : [];
}
async function saveConversations() {
  const snapshot = JSON.parse(JSON.stringify(state.conversations));
  const { data, error } = await state.supabase.auth.updateUser({
    data: { cloud_code_data: { conversations: snapshot } }
  });
  if (error) throw error;
  state.user = data.user;
}
function renderChatList() {
  const query = $("chat-search").value.trim().toLowerCase();
  const list = $("chat-list");
  list.innerHTML = "";
  const filtered = state.conversations.filter(c => c.title.toLowerCase().includes(query));
  if (!filtered.length) {
    list.innerHTML = `<p class="muted" style="font-size:12px;padding:8px">No chats found</p>`;
    return;
  }
  for (const chat of filtered) {
    const row = document.createElement("div");
    row.className = "chat-item" + (chat.id === state.currentChat ? " active" : "");
    const title = document.createElement("button");
    title.className = "chat-item-title";
    title.textContent = chat.title;
    title.type = "button";
    title.addEventListener("click", () => openChat(chat.id));
    const del = document.createElement("button");
    del.className = "delete-chat";
    del.type = "button";
    del.textContent = "×";
    del.title = "Delete chat";
    del.setAttribute("aria-label", "Delete " + chat.title);
    del.addEventListener("click", (e) => { e.stopPropagation(); deleteChat(chat.id); });
    row.append(title, del);
    list.append(row);
  }
}
function createConversation(title = "New chat") {
  const chat = { id: crypto.randomUUID(), title, created_at: Date.now(), updated_at: Date.now(), messages: [] };
  state.conversations.unshift(chat);
  state.currentChat = chat.id;
  state.messages = [];
  renderChatList();
  renderMessages();
  $("top-title").textContent = chat.title;
  return chat;
}
function openChat(id) {
  const chat = state.conversations.find(item => item.id === id);
  if (!chat) return;
  state.currentChat = id;
  state.messages = chat.messages || [];
  state.selectedModel = chat.model || state.selectedModel;
  $("selected-model-name").textContent = modelLabel(state.selectedModel);
  $("top-title").textContent = chat.title;
  renderMessages();
  renderChatList();
  closeSidebar();
}
function renderMessages() {
  const wrap = $("messages");
  wrap.innerHTML = "";
  $("welcome").classList.toggle("hidden", state.messages.length > 0);
  for (const msg of state.messages) {
    const row = document.createElement("div");
    row.className = "message-row " + msg.role;
    const avatar = document.createElement("div");
    avatar.className = "message-avatar";
    avatar.textContent = msg.role === "user" ? displayName().slice(0,1).toUpperCase() : "C";
    const content = document.createElement("div");
    content.className = "message-content";
    content.textContent = msg.content;
    row.append(avatar, content);
    wrap.append(row);
  }
  $("chat-area").scrollTop = $("chat-area").scrollHeight;
}
$("new-chat").addEventListener("click", async () => {
  state.currentChat = null;
  state.messages = [];
  $("top-title").textContent = "New chat";
  renderMessages();
  renderChatList();
  closeSidebar();
  $("message-input").focus();
});
$("chat-search").addEventListener("input", renderChatList);

$("composer").addEventListener("submit", async (event) => {
  event.preventDefault(); const content=$("message-input").value.trim(); if(!content||state.busy)return;
  state.busy=true;$("send-btn").disabled=true;$("send-btn").textContent="…";
  try {
    let chat=state.conversations.find(c=>c.id===state.currentChat);if(!chat)chat=createConversation(content.slice(0,42));
    chat.model=state.selectedModel;chat.messages=chat.messages||[];chat.messages.push({id:crypto.randomUUID(),role:"user",content,created_at:Date.now()});chat.updated_at=Date.now();state.messages=chat.messages;
    $("message-input").value="";$("message-input").style.height="auto";renderMessages();await saveConversations();
    const session=(await state.supabase.auth.getSession()).data.session; if(!session?.access_token)throw Error("Your session expired. Please sign in again.");
    const messages=chat.messages.slice(-40).map(m=>({role:m.role,content:m.content}));
    const response=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${session.access_token}`},body:JSON.stringify({model:state.selectedModel,messages})});
    const result=await response.json().catch(()=>({}));if(!response.ok)throw Error(result.error||`AI request failed (${response.status})`);
    chat.messages.push({id:crypto.randomUUID(),role:"assistant",content:result.reply,created_at:Date.now(),model:result.model||state.selectedModel});chat.updated_at=Date.now();state.messages=chat.messages;
    await saveConversations();renderChatList();renderMessages();await renderUsage();
  } catch(error){renderMessages();toast("AI error: "+error.message);} finally{$("send-btn").disabled=false;$("send-btn").textContent="↑";state.busy=false;}
});
$("message-input").addEventListener("input", (e) => {
  e.target.style.height = "auto";
  e.target.style.height = Math.min(e.target.scrollHeight, 180) + "px";
});
$("message-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("composer").requestSubmit();
  }
});

async function deleteChat(id) {
  if (!confirm("Delete this conversation and its messages?")) return;
  state.conversations = state.conversations.filter(c => c.id !== id);
  if (state.currentChat === id) {
    state.currentChat = null; state.messages = [];
    $("top-title").textContent = "New chat"; renderMessages();
  }
  try {
    await saveConversations();
    renderChatList();
    await renderUsage();
    toast("Conversation deleted");
  } catch (error) { toast("Could not delete conversation: " + error.message); }
}
async function renderUsage() {
  const allMessages = state.conversations.flatMap(c => c.messages || []).filter(m => m.role === "user");
  const today = new Date(); today.setHours(0,0,0,0);
  const todayCount = allMessages.filter(m => m.created_at >= today.getTime()).length;
  $("usage-count").textContent = `${todayCount} messages`;
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i); d.setHours(0,0,0,0);
    const next = new Date(d); next.setDate(next.getDate()+1);
    days.push({ count: allMessages.filter(m => m.created_at >= d.getTime() && m.created_at < next.getTime()).length });
  }
  const max = Math.max(1, ...days.map(d => d.count));
  $("usage-chart").innerHTML = days.map(d =>
    `<div class="bar-wrap" title="${d.count} messages"><div class="bar" style="height:${Math.max(4, d.count/max*100)}%"></div></div>`
  ).join("");
}
function openSettings() {
  $("settings-modal").classList.remove("hidden");
  renderUsage();
}
function closeSettings() { $("settings-modal").classList.add("hidden"); }
$("settings-open").addEventListener("click", openSettings);
$("top-settings").addEventListener("click", openSettings);
$("settings-close").addEventListener("click", closeSettings);
$("settings-modal").addEventListener("click", e => { if (e.target === $("settings-modal")) closeSettings(); });
$("save-profile").addEventListener("click", async () => {
  const name = $("profile-name").value.trim();
  if (!name) return toast("Name cannot be empty");
  const { data, error } = await state.supabase.auth.updateUser({ data: { full_name: name } });
  if (error) return toast(error.message);
  state.user = data.user;
  $("side-name").textContent = name;
  $("avatar").textContent = name.slice(0,1).toUpperCase();
  toast("Name updated");
});
$("logout-btn").addEventListener("click", () => {
  closeSettings();
  $("confirm-modal").classList.remove("hidden");
});
$("cancel-logout").addEventListener("click", () => $("confirm-modal").classList.add("hidden"));
$("confirm-logout").addEventListener("click", async () => {
  const { error } = await state.supabase.auth.signOut();
  if (error) return toast(error.message);
  $("confirm-modal").classList.add("hidden");
  state.user = null; state.currentChat = null; state.messages = [];
  showAuth(); setAuthMessage("You have been logged out.");
});
$("open-sidebar").addEventListener("click", () => $("sidebar").classList.add("open"));
$("close-sidebar").addEventListener("click", closeSidebar);
function closeSidebar() { $("sidebar").classList.remove("open"); }

async function init() {
  try {
    const response = await fetch("/api/config", { cache: "no-store" });
    const config = await response.json();
    if (!response.ok) throw new Error(config.error || "Server configuration error");
    state.supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const { data: { session } } = await state.supabase.auth.getSession();
    if (session?.user) {
      state.user = session.user;
      await enterApp();
    } else showAuth();

    state.supabase.auth.onAuthStateChange(async (_event, sessionNow) => {
      if (sessionNow?.user) {
        state.user = sessionNow.user;
        if (appScreen.classList.contains("hidden")) await enterApp();
      } else {
        state.user = null;
        showAuth();
      }
    });
  } catch (error) {
    showAuth();
    setAuthMessage(error.message, true);
  }
}
init();
