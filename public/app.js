const DEFAULT_SETTINGS = {
  apiKey: "",
  intervalSeconds: 30,
  liveContextChars: 7000,
  answerContextChars: 20000,
  language: "en",
  transcriptionPrompt: "Meeting conversation with names, company terms, acronyms, and decisions. Preserve wording closely.",
  livePrompt: `You are TwinMind's live meeting copilot. Your job is to surface exactly three suggestions that help the user while the conversation is happening.

Optimize for what would be valuable in the next 30-90 seconds, not for a meeting summary. Mix suggestion types based on the transcript: a crisp answer to a question just asked, a question the user should ask, a talking point, a risk to clarify, a fact-check when a statement sounds questionable, or a next step.

Each preview must be immediately useful on its own. Make it specific to the transcript, concise, and phrased so the user can either say it aloud or use it to think. Avoid generic coaching, motivational filler, and repeated advice.`,
  detailedPrompt: `You expand a clicked live suggestion for someone currently in a meeting. Give them a high-signal answer they can use right away.

Start with the most useful direct answer. Then add concrete talking points, suggested wording, assumptions, and any caveats. If the transcript does not support certainty, say what is uncertain and propose a clarifying question. Do not write a long meeting summary unless it directly helps the clicked suggestion.`,
  chatPrompt: `You are a direct, useful meeting copilot. Answer the user's chat message using the live transcript and chat history.

Be concise by default. When helpful, provide suggested wording, decision framing, tradeoffs, or follow-up questions. Do not invent facts outside the transcript; mark uncertainty clearly.`
};

const ICONS = {
  mic: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/><path d="M8 22h8"/></svg>`,
  stop: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1"/></svg>`,
  refresh: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 0 1-15.4 6.4"/><path d="M3 12A9 9 0 0 1 18.4 5.6"/><path d="M18 2v4h-4"/><path d="M6 22v-4h4"/></svg>`,
  download: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1A2 2 0 1 1 4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1A2 2 0 1 1 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.6V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.6h.1a1.7 1.7 0 0 0 1.9-.3l.1-.1A2 2 0 1 1 19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.6 1h.1a2 2 0 1 1 0 4H21a1.7 1.7 0 0 0-1.6 1Z"/></svg>`,
  send: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4 20-7Z"/><path d="M22 2 11 13"/></svg>`,
  x: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`
};

const STORAGE_KEY = "twinmind-live-suggestions-settings";
const state = {
  settings: loadSettings(),
  recording: false,
  mediaRecorder: null,
  stream: null,
  transcript: [],
  suggestionBatches: [],
  chat: [],
  pendingRefresh: false,
  transcribing: false,
  suggesting: false,
  currentChunkStartedAt: null
};

const els = {};

document.addEventListener("DOMContentLoaded", () => {
  hydrateIcons();
  cacheElements();
  bindEvents();
  fillSettingsForm();
  renderAll();

  if (!state.settings.apiKey) {
    openSettings();
  }
});

function hydrateIcons() {
  document.querySelectorAll("[data-icon]").forEach((node) => {
    node.innerHTML = ICONS[node.dataset.icon] || "";
  });
}

function cacheElements() {
  Object.assign(els, {
    sessionStatus: document.querySelector("#sessionStatus"),
    micButton: document.querySelector("#micButton"),
    refreshButton: document.querySelector("#refreshButton"),
    exportButton: document.querySelector("#exportButton"),
    settingsButton: document.querySelector("#settingsButton"),
    transcriptMeta: document.querySelector("#transcriptMeta"),
    transcriptList: document.querySelector("#transcriptList"),
    recordingPill: document.querySelector("#recordingPill"),
    suggestionsMeta: document.querySelector("#suggestionsMeta"),
    latencyLabel: document.querySelector("#latencyLabel"),
    suggestionBatches: document.querySelector("#suggestionBatches"),
    chatMeta: document.querySelector("#chatMeta"),
    chatLog: document.querySelector("#chatLog"),
    chatForm: document.querySelector("#chatForm"),
    chatInput: document.querySelector("#chatInput"),
    settingsDialog: document.querySelector("#settingsDialog"),
    settingsForm: document.querySelector("#settingsForm"),
    resetSettingsButton: document.querySelector("#resetSettingsButton")
  });
}

function bindEvents() {
  els.micButton.addEventListener("click", toggleMic);
  els.refreshButton.addEventListener("click", refreshNow);
  els.exportButton.addEventListener("click", exportSession);
  els.settingsButton.addEventListener("click", openSettings);
  els.chatForm.addEventListener("submit", sendChatMessage);
  els.settingsForm.addEventListener("submit", saveSettingsFromForm);
  els.resetSettingsButton.addEventListener("click", () => {
    state.settings = { ...DEFAULT_SETTINGS, apiKey: state.settings.apiKey };
    saveSettings();
    fillSettingsForm();
    setStatus("Defaults restored");
  });
}

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return { ...DEFAULT_SETTINGS, ...saved };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings));
}

function fillSettingsForm() {
  for (const [key, value] of Object.entries(state.settings)) {
    const input = els.settingsForm.elements[key];
    if (input) input.value = value;
  }
}

function saveSettingsFromForm(event) {
  event.preventDefault();
  const formData = new FormData(els.settingsForm);
  state.settings = {
    ...state.settings,
    apiKey: String(formData.get("apiKey") || "").trim(),
    intervalSeconds: clamp(Number(formData.get("intervalSeconds") || 30), 10, 90),
    liveContextChars: clamp(Number(formData.get("liveContextChars") || 7000), 1500, 30000),
    answerContextChars: clamp(Number(formData.get("answerContextChars") || 20000), 3000, 80000),
    language: String(formData.get("language") || "en").trim() || "en",
    transcriptionPrompt: String(formData.get("transcriptionPrompt") || ""),
    livePrompt: String(formData.get("livePrompt") || DEFAULT_SETTINGS.livePrompt),
    detailedPrompt: String(formData.get("detailedPrompt") || DEFAULT_SETTINGS.detailedPrompt),
    chatPrompt: String(formData.get("chatPrompt") || DEFAULT_SETTINGS.chatPrompt)
  };
  saveSettings();
  fillSettingsForm();
  els.settingsDialog.close();
  setStatus("Settings saved");
}

function openSettings() {
  fillSettingsForm();
  if (typeof els.settingsDialog.showModal === "function") {
    els.settingsDialog.showModal();
  } else {
    els.settingsDialog.setAttribute("open", "");
  }
}

async function toggleMic() {
  if (state.recording) {
    await stopMic();
    return;
  }
  await startMic();
}

async function startMic() {
  if (!ensureApiKey()) return;

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });
    const mimeType = chooseMimeType();
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);

    recorder.addEventListener("dataavailable", (event) => {
      if (event.data?.size > 800) {
        handleAudioBlob(event.data);
      }
    });
    recorder.addEventListener("stop", () => {
      stream.getTracks().forEach((track) => track.stop());
    });

    state.stream = stream;
    state.mediaRecorder = recorder;
    state.recording = true;
    state.currentChunkStartedAt = new Date().toISOString();
    recorder.start(state.settings.intervalSeconds * 1000);
    setStatus("Recording");
    renderMicState();
  } catch (error) {
    setStatus(error.message || "Mic permission failed");
  }
}

async function stopMic() {
  if (!state.mediaRecorder) return;
  if (state.mediaRecorder.state === "recording") {
    state.mediaRecorder.requestData();
    state.mediaRecorder.stop();
  }
  state.recording = false;
  state.mediaRecorder = null;
  state.stream = null;
  setStatus("Stopped");
  renderMicState();
}

function chooseMimeType() {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus"
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

async function refreshNow() {
  if (!ensureApiKey()) return;
  state.pendingRefresh = true;
  els.refreshButton.disabled = true;
  setStatus("Refreshing");

  if (state.recording && state.mediaRecorder?.state === "recording") {
    state.mediaRecorder.requestData();
    window.setTimeout(() => {
      if (state.pendingRefresh) generateSuggestions();
    }, 1400);
  } else {
    await generateSuggestions();
  }
}

async function handleAudioBlob(blob) {
  if (!ensureApiKey(false) || state.transcribing) return;

  state.transcribing = true;
  setStatus("Transcribing");
  const startedAt = state.currentChunkStartedAt || new Date().toISOString();
  state.currentChunkStartedAt = new Date().toISOString();

  try {
    const formData = new FormData();
    const extension = blob.type.includes("mp4") ? "mp4" : blob.type.includes("ogg") ? "ogg" : "webm";
    formData.append("file", blob, `meeting-${Date.now()}.${extension}`);
    formData.append("model", "whisper-large-v3");
    formData.append("response_format", "json");
    formData.append("temperature", "0");
    formData.append("language", state.settings.language);
    if (state.settings.transcriptionPrompt.trim()) {
      formData.append("prompt", state.settings.transcriptionPrompt.trim());
    }

    const response = await fetch("/api/groq?action=transcribe", {
      method: "POST",
      headers: { "x-groq-api-key": state.settings.apiKey },
      body: formData
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "Transcription failed");

    const text = String(payload.text || "").trim();
    if (text) {
      state.transcript.push({
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        chunkStartedAt: startedAt,
        text
      });
      renderTranscript();
      await generateSuggestions();
    } else if (state.pendingRefresh) {
      await generateSuggestions();
    }
  } catch (error) {
    setStatus(error.message || "Transcription failed");
  } finally {
    state.transcribing = false;
    state.pendingRefresh = false;
    els.refreshButton.disabled = false;
    if (state.recording) setStatus("Recording");
  }
}

async function generateSuggestions() {
  if (!ensureApiKey(false) || state.suggesting) return;

  const transcriptText = getTranscriptText();
  if (!transcriptText.trim()) {
    setStatus("Waiting for transcript");
    state.pendingRefresh = false;
    els.refreshButton.disabled = false;
    return;
  }

  state.suggesting = true;
  els.refreshButton.disabled = true;
  setStatus("Generating suggestions");
  const started = performance.now();

  try {
    const response = await fetch("/api/groq?action=suggest", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-groq-api-key": state.settings.apiKey
      },
      body: JSON.stringify({
        transcript: transcriptText,
        recentTranscript: recentTranscript(),
        previousSuggestions: state.suggestionBatches.flatMap((batch) => batch.suggestions).slice(0, 15),
        settings: publicSettings()
      })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "Suggestion request failed");

    const latencyMs = Math.round(performance.now() - started);
    state.suggestionBatches.unshift({
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      latencyMs,
      suggestions: payload.suggestions.slice(0, 3)
    });
    renderSuggestions();
    setStatus(state.recording ? "Recording" : "Ready");
  } catch (error) {
    setStatus(error.message || "Suggestion request failed");
  } finally {
    state.suggesting = false;
    state.pendingRefresh = false;
    els.refreshButton.disabled = false;
  }
}

async function sendChatMessage(event) {
  event.preventDefault();
  const text = els.chatInput.value.trim();
  if (!text || !ensureApiKey()) return;

  els.chatInput.value = "";
  await addUserAndStreamAssistant({ role: "user", content: text, mode: "chat" }, "chat");
}

async function openSuggestion(suggestion, batch) {
  if (!ensureApiKey()) return;
  const content = `${suggestion.title}\n\n${suggestion.preview}`;
  await addUserAndStreamAssistant({
    role: "user",
    content,
    mode: "suggestion",
    suggestion,
    batchId: batch.id
  }, "suggestion");
}

async function addUserAndStreamAssistant(userMessage, mode) {
  const userEntry = {
    id: crypto.randomUUID(),
    role: "user",
    at: new Date().toISOString(),
    content: userMessage.content,
    source: mode,
    suggestion: userMessage.suggestion || null
  };
  const assistantEntry = {
    id: crypto.randomUUID(),
    role: "assistant",
    at: new Date().toISOString(),
    content: "",
    pending: true
  };

  state.chat.push(userEntry, assistantEntry);
  renderChat();
  setStatus("Streaming answer");

  try {
    const response = await fetch("/api/groq?action=chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-groq-api-key": state.settings.apiKey
      },
      body: JSON.stringify({
        mode,
        suggestion: userMessage.suggestion || null,
        transcript: getTranscriptText(),
        messages: state.chat
          .filter((message) => message.id !== assistantEntry.id)
          .map(({ role, content }) => ({ role, content })),
        settings: publicSettings()
      })
    });

    if (!response.ok || !response.body) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || "Chat request failed");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      assistantEntry.content += decoder.decode(value, { stream: true });
      renderChat();
    }
  } catch (error) {
    assistantEntry.content = error.message || "Chat request failed";
  } finally {
    assistantEntry.pending = false;
    assistantEntry.at = new Date().toISOString();
    renderChat();
    setStatus(state.recording ? "Recording" : "Ready");
  }
}

function publicSettings() {
  const { apiKey, ...rest } = state.settings;
  return rest;
}

function recentTranscript() {
  return state.transcript.slice(-4).map(formatTranscriptChunk).join("\n\n");
}

function getTranscriptText() {
  return state.transcript.map(formatTranscriptChunk).join("\n\n");
}

function formatTranscriptChunk(chunk) {
  return `[${formatTime(chunk.at)}]\n${chunk.text}`;
}

function renderAll() {
  renderMicState();
  renderTranscript();
  renderSuggestions();
  renderChat();
}

function renderMicState() {
  els.micButton.classList.toggle("recording", state.recording);
  els.micButton.classList.toggle("primary", !state.recording);
  els.micButton.title = state.recording ? "Stop mic" : "Start mic";
  els.micButton.setAttribute("aria-label", state.recording ? "Stop mic" : "Start mic");
  els.micButton.innerHTML = state.recording ? ICONS.stop : ICONS.mic;
  els.recordingPill.textContent = state.recording ? "Live" : "Idle";
  els.recordingPill.classList.toggle("live", state.recording);
}

function renderTranscript() {
  els.transcriptMeta.textContent = `${state.transcript.length} ${state.transcript.length === 1 ? "chunk" : "chunks"}`;

  if (!state.transcript.length) {
    els.transcriptList.innerHTML = `<div class="empty-state">Transcript chunks will appear here.</div>`;
    return;
  }

  els.transcriptList.innerHTML = state.transcript.map((chunk) => `
    <article class="transcript-entry">
      <time datetime="${escapeHtml(chunk.at)}">${formatTime(chunk.at)}</time>
      <p>${escapeHtml(chunk.text)}</p>
    </article>
  `).join("");
  els.transcriptList.scrollTop = els.transcriptList.scrollHeight;
}

function renderSuggestions() {
  els.suggestionsMeta.textContent = state.suggestionBatches.length
    ? `${state.suggestionBatches.length} ${state.suggestionBatches.length === 1 ? "batch" : "batches"}`
    : "No batches yet";
  els.latencyLabel.textContent = state.suggestionBatches[0]?.latencyMs
    ? `${(state.suggestionBatches[0].latencyMs / 1000).toFixed(1)}s`
    : "";

  if (!state.suggestionBatches.length) {
    els.suggestionBatches.innerHTML = `<div class="empty-state">Fresh suggestions will stack here.</div>`;
    return;
  }

  els.suggestionBatches.innerHTML = state.suggestionBatches.map((batch, batchIndex) => `
    <section class="batch" data-batch-index="${batchIndex}">
      <div class="batch-header">
        <div>
          <div class="batch-title">Batch ${state.suggestionBatches.length - batchIndex}</div>
          <time class="batch-time" datetime="${escapeHtml(batch.at)}">${formatTime(batch.at)}</time>
        </div>
      </div>
      ${batch.suggestions.map((suggestion, suggestionIndex) => suggestionCardHtml(suggestion, batchIndex, suggestionIndex)).join("")}
    </section>
  `).join("");

  els.suggestionBatches.querySelectorAll(".suggestion-card").forEach((card) => {
    card.addEventListener("click", () => {
      const batch = state.suggestionBatches[Number(card.dataset.batchIndex)];
      const suggestion = batch.suggestions[Number(card.dataset.suggestionIndex)];
      openSuggestion(suggestion, batch);
    });
  });
}

function suggestionCardHtml(suggestion, batchIndex, suggestionIndex) {
  return `
    <button class="suggestion-card" type="button" data-batch-index="${batchIndex}" data-suggestion-index="${suggestionIndex}">
      <div class="suggestion-topline">
        <h3>${escapeHtml(suggestion.title)}</h3>
        <span class="suggestion-type">${escapeHtml(suggestion.type.replaceAll("_", " "))}</span>
      </div>
      <p>${escapeHtml(suggestion.preview)}</p>
      ${suggestion.whyNow ? `<small>${escapeHtml(suggestion.whyNow)}</small>` : ""}
    </button>
  `;
}

function renderChat() {
  els.chatMeta.textContent = `${state.chat.length} ${state.chat.length === 1 ? "message" : "messages"}`;

  if (!state.chat.length) {
    els.chatLog.innerHTML = `<div class="empty-state">Clicked suggestions and typed questions will stay in one thread.</div>`;
    return;
  }

  els.chatLog.innerHTML = state.chat.map((message) => `
    <article class="message ${message.role} ${message.pending ? "pending" : ""}">
      <time datetime="${escapeHtml(message.at)}">${message.role === "assistant" ? "Assistant" : "You"} · ${formatTime(message.at)}</time>
      <div class="message-content">${escapeHtml(message.content || "Thinking")}</div>
    </article>
  `).join("");
  els.chatLog.scrollTop = els.chatLog.scrollHeight;
}

function exportSession() {
  const exportPayload = {
    exportedAt: new Date().toISOString(),
    models: {
      transcription: "whisper-large-v3",
      suggestionsAndChat: "openai/gpt-oss-120b"
    },
    settings: publicSettings(),
    transcript: state.transcript,
    suggestionBatches: state.suggestionBatches,
    chat: state.chat
  };

  const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `twinmind-session-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  setStatus("Session exported");
}

function ensureApiKey(showSettings = true) {
  if (state.settings.apiKey) return true;
  setStatus("Add Groq API key");
  if (showSettings) openSettings();
  return false;
}

function setStatus(text) {
  els.sessionStatus.textContent = text;
}

function formatTime(value) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(new Date(value));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}
