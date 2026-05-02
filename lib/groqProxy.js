const GROQ_BASE_URL = "https://api.groq.com/openai/v1";
const CHAT_MODEL = "openai/gpt-oss-120b";
const TRANSCRIPTION_MODEL = "whisper-large-v3";
const MAX_AUDIO_BYTES = 100 * 1024 * 1024;
const MAX_JSON_BYTES = 2 * 1024 * 1024;

function writeJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function collectBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Request body is too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function getAction(req) {
  const url = new URL(req.url || "", "http://localhost");
  return url.searchParams.get("action") || url.pathname.split("/").filter(Boolean).pop();
}

function getApiKey(req, jsonBody) {
  return req.headers["x-groq-api-key"] || req.headers.authorization?.replace(/^Bearer\s+/i, "") || jsonBody?.apiKey;
}

function trimText(text, maxChars) {
  const value = String(text || "").trim();
  if (!value || value.length <= maxChars) return value;
  return value.slice(value.length - maxChars);
}

function parseJsonBody(buffer) {
  if (!buffer.length) return {};
  try {
    return JSON.parse(buffer.toString("utf8"));
  } catch {
    throw new Error("Invalid JSON request body");
  }
}

function normalizeSuggestions(raw) {
  const suggestions = Array.isArray(raw?.suggestions) ? raw.suggestions : Array.isArray(raw) ? raw : [];
  const normalized = suggestions.slice(0, 3).map((item, index) => ({
    id: item.id || `suggestion-${Date.now()}-${index}`,
    type: String(item.type || "talking_point").slice(0, 40),
    title: String(item.title || item.heading || `Suggestion ${index + 1}`).slice(0, 90),
    preview: String(item.preview || item.summary || item.body || "").slice(0, 420),
    whyNow: String(item.whyNow || item.reason || "").slice(0, 240),
    followUpQuestion: String(item.followUpQuestion || item.question || "").slice(0, 180)
  }));

  while (normalized.length < 3) {
    normalized.push({
      id: `fallback-${Date.now()}-${normalized.length}`,
      type: "clarifier",
      title: "Ask for the decision or next step",
      preview: "The recent context was thin, so the safest useful move is to clarify what decision, owner, or follow-up is needed next.",
      whyNow: "Low transcript signal",
      followUpQuestion: "What decision should we make before moving on?"
    });
  }

  return normalized;
}

function extractJsonObject(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) throw new Error("Empty model response");

  try {
    return JSON.parse(trimmed);
  } catch {
    const first = trimmed.indexOf("{");
    const last = trimmed.lastIndexOf("}");
    if (first === -1 || last === -1 || last <= first) throw new Error("Model did not return JSON");
    return JSON.parse(trimmed.slice(first, last + 1));
  }
}

function buildSuggestionMessages(body) {
  const settings = body.settings || {};
  const livePrompt = settings.livePrompt || "";
  const contextChars = Number(settings.liveContextChars || 7000);
  const recentTranscript = trimText(body.recentTranscript || body.transcript || "", contextChars);
  const prior = Array.isArray(body.previousSuggestions) ? body.previousSuggestions.slice(0, 12) : [];

  return [
    {
      role: "system",
      content: `${livePrompt}

Return only valid JSON with this exact shape:
{"suggestions":[{"type":"question|talking_point|answer|fact_check|clarifier|risk|next_step","title":"short title","preview":"2-4 specific sentences that already help without clicking","whyNow":"why this is useful right now","followUpQuestion":"optional short question"}]}

Rules:
- Return exactly 3 suggestions.
- Do not repeat older suggestions.
- Prefer concrete wording the user can say in the meeting.
- If someone asked a question, include one answer card when useful.
- If a claim sounds uncertain, include a fact-check or clarifier instead of pretending certainty.
- Use the recent transcript first, but consider the session arc.`
    },
    {
      role: "user",
      content: JSON.stringify({
        recentTranscript,
        sessionSummary: body.sessionSummary || "",
        previousSuggestions: prior,
        now: new Date().toISOString()
      })
    }
  ];
}

function buildChatMessages(body) {
  const settings = body.settings || {};
  const contextChars = Number(settings.answerContextChars || 20000);
  const transcript = trimText(body.transcript || "", contextChars);
  const prompt = body.mode === "suggestion" ? settings.detailedPrompt : settings.chatPrompt;
  const chatHistory = Array.isArray(body.messages) ? body.messages.slice(-14) : [];
  const clickedSuggestion = body.suggestion || null;

  return [
    {
      role: "system",
      content: `${prompt || ""}

You are inside one continuous live meeting session. Use the transcript as evidence. Be direct, practical, and careful about uncertainty.`
    },
    {
      role: "user",
      content: JSON.stringify({
        transcript,
        clickedSuggestion,
        instruction: body.mode === "suggestion"
          ? "Expand the clicked suggestion into a useful answer the user can act on immediately."
          : "Answer the user's latest chat message using the transcript when relevant."
      })
    },
    ...chatHistory.map((message) => ({
      role: message.role === "assistant" ? "assistant" : "user",
      content: String(message.content || "").slice(0, 6000)
    }))
  ];
}

async function transcribe(req, res, apiKey, bodyBuffer) {
  const contentType = req.headers["content-type"];
  if (!contentType?.includes("multipart/form-data")) {
    writeJson(res, 400, { error: "Expected multipart/form-data audio upload" });
    return;
  }

  const response = await fetch(`${GROQ_BASE_URL}/audio/transcriptions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": contentType
    },
    body: bodyBuffer
  });

  const text = await response.text();
  res.writeHead(response.status, {
    "Content-Type": response.headers.get("content-type") || "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(text);
}

async function suggest(res, apiKey, body) {
  const response = await fetch(`${GROQ_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: CHAT_MODEL,
      messages: buildSuggestionMessages(body),
      temperature: 0.35,
      top_p: 0.9,
      max_completion_tokens: 900,
      response_format: { type: "json_object" }
    })
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    writeJson(res, response.status, { error: payload?.error?.message || "Groq suggestion request failed" });
    return;
  }

  const content = payload?.choices?.[0]?.message?.content || "";
  const parsed = extractJsonObject(content);
  writeJson(res, 200, {
    suggestions: normalizeSuggestions(parsed),
    model: CHAT_MODEL,
    usage: payload.usage || null
  });
}

function writeStreamHeaders(res) {
  res.writeHead(200, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });
}

function extractSseDelta(line) {
  if (!line.startsWith("data:")) return "";
  const data = line.slice(5).trim();
  if (!data || data === "[DONE]") return "";
  try {
    const parsed = JSON.parse(data);
    return parsed.choices?.[0]?.delta?.content || "";
  } catch {
    return "";
  }
}

async function chat(res, apiKey, body) {
  const response = await fetch(`${GROQ_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: CHAT_MODEL,
      messages: buildChatMessages(body),
      temperature: body.mode === "suggestion" ? 0.25 : 0.35,
      top_p: 0.9,
      max_completion_tokens: body.mode === "suggestion" ? 1400 : 1200,
      stream: true
    })
  });

  if (!response.ok || !response.body) {
    const errorText = await response.text().catch(() => "");
    writeJson(res, response.status || 502, { error: errorText || "Groq chat request failed" });
    return;
  }

  writeStreamHeaders(res);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";

    for (const line of lines) {
      const delta = extractSseDelta(line);
      if (delta) res.write(delta);
    }
  }

  res.end();
}

async function handleGroqRequest(req, res) {
  if (req.method !== "POST") {
    writeJson(res, 405, { error: "Method not allowed" });
    return;
  }

  const action = getAction(req);
  const isTranscribe = action === "transcribe";
  const bodyBuffer = await collectBody(req, isTranscribe ? MAX_AUDIO_BYTES : MAX_JSON_BYTES);
  const jsonBody = isTranscribe ? null : parseJsonBody(bodyBuffer);
  const apiKey = getApiKey(req, jsonBody);

  if (!apiKey) {
    writeJson(res, 401, { error: "Add your Groq API key in Settings first." });
    return;
  }

  if (isTranscribe) {
    await transcribe(req, res, apiKey, bodyBuffer);
    return;
  }

  if (action === "suggest") {
    await suggest(res, apiKey, jsonBody);
    return;
  }

  if (action === "chat") {
    await chat(res, apiKey, jsonBody);
    return;
  }

  writeJson(res, 404, { error: "Unknown Groq action" });
}

module.exports = {
  CHAT_MODEL,
  TRANSCRIPTION_MODEL,
  handleGroqRequest
};
