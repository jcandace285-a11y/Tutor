// Writing Workshop front end: guided steps, one helper agent per step.
// Everything is saved in the browser (localStorage) so a student can come back later.

const STORAGE_KEY = "writing-workshop-v1";

const els = {
  steps: document.getElementById("steps"),
  type: document.getElementById("writing-type"),
  notes: document.getElementById("notes"),
  draft: document.getElementById("draft"),
  wordCount: document.getElementById("word-count"),
  agentCard: document.getElementById("agent-card"),
  messages: document.getElementById("messages"),
  form: document.getElementById("chat-form"),
  input: document.getElementById("chat-input"),
  send: document.getElementById("send-btn"),
  prev: document.getElementById("prev-btn"),
  next: document.getElementById("next-btn"),
};

let agents = [];
let busy = false;
let state = loadState();

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && typeof saved === "object") return saved;
  } catch {}
  return { step: 0, writingType: "narrative", notes: "", draft: "", chats: {} };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function currentAgent() {
  return agents[state.step];
}

function chatFor(agentId) {
  if (!state.chats[agentId]) state.chats[agentId] = [];
  return state.chats[agentId];
}

function renderSteps() {
  els.steps.innerHTML = "";
  agents.forEach((agent, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "step" + (i === state.step ? " active" : "") + (i < state.step ? " done" : "");
    btn.textContent = `${agent.emoji} ${agent.step}`;
    btn.addEventListener("click", () => goToStep(i));
    els.steps.appendChild(btn);
  });
  els.prev.disabled = state.step === 0;
  els.next.disabled = state.step === agents.length - 1;
}

function renderAgentCard() {
  const agent = currentAgent();
  els.agentCard.innerHTML = "";
  const title = document.createElement("strong");
  title.textContent = `${agent.emoji} ${agent.name}`;
  const tag = document.createElement("span");
  tag.textContent = agent.tagline;
  els.agentCard.append(title, tag);
}

function addBubble(role, text) {
  const div = document.createElement("div");
  div.className = `bubble ${role}`;
  div.textContent = text;
  els.messages.appendChild(div);
  els.messages.scrollTop = els.messages.scrollHeight;
  return div;
}

function renderMessages() {
  const agent = currentAgent();
  els.messages.innerHTML = "";
  addBubble("assistant", agent.greeting);
  for (const turn of chatFor(agent.id)) addBubble(turn.role, turn.text);
}

function renderWordCount() {
  const words = els.draft.value.trim().split(/\s+/).filter(Boolean).length;
  els.wordCount.textContent = `${words} word${words === 1 ? "" : "s"}`;
}

function renderAll() {
  renderSteps();
  renderAgentCard();
  renderMessages();
}

function goToStep(i) {
  if (busy || i < 0 || i >= agents.length) return;
  state.step = i;
  saveState();
  renderAll();
  els.input.focus();
}

function setBusy(value) {
  busy = value;
  els.send.disabled = value;
  els.input.disabled = value;
}

async function sendMessage(message) {
  const agent = currentAgent();
  const history = chatFor(agent.id);

  addBubble("user", message);
  const reply = addBubble("assistant", "");
  reply.classList.add("thinking");
  setBusy(true);

  let text = "";
  let failed = null;
  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        agentId: agent.id,
        writingType: state.writingType,
        notes: state.notes,
        draft: state.draft,
        history,
        message,
      }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || "Something went wrong.");
    }

    // Read newline-delimited JSON events as they stream in.
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.type === "text") {
          text += event.text;
          reply.classList.remove("thinking");
          reply.textContent = text;
          els.messages.scrollTop = els.messages.scrollHeight;
        } else if (event.type === "error") {
          failed = event.message;
        }
      }
    }
  } catch (err) {
    failed = err.message || "Something went wrong.";
  }

  reply.classList.remove("thinking");
  if (failed && !text) {
    reply.classList.add("error");
    reply.textContent = failed;
  } else {
    // Only completed exchanges are remembered, so the history always alternates user/assistant.
    history.push({ role: "user", text: message }, { role: "assistant", text });
    saveState();
  }
  setBusy(false);
  els.input.focus();
}

els.form.addEventListener("submit", (e) => {
  e.preventDefault();
  const message = els.input.value.trim();
  if (!message || busy) return;
  els.input.value = "";
  sendMessage(message);
});

els.notes.addEventListener("input", () => {
  state.notes = els.notes.value;
  saveState();
});

els.draft.addEventListener("input", () => {
  state.draft = els.draft.value;
  renderWordCount();
  saveState();
});

els.type.addEventListener("change", () => {
  state.writingType = els.type.value;
  saveState();
});

els.prev.addEventListener("click", () => goToStep(state.step - 1));
els.next.addEventListener("click", () => goToStep(state.step + 1));

async function init() {
  const res = await fetch("/api/agents");
  agents = await res.json();
  if (state.step >= agents.length) state.step = 0;
  els.type.value = state.writingType;
  els.notes.value = state.notes;
  els.draft.value = state.draft;
  renderWordCount();
  renderAll();
}

init();
