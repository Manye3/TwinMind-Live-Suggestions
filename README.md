# TwinMind Live Suggestions

A dependency-light web app for the TwinMind live suggestions assignment. It listens to the user's microphone, sends roughly 30-second chunks to Groq Whisper Large V3, generates exactly three live suggestions with Groq GPT-OSS 120B, and expands clicked suggestions in a continuous chat panel.

## Features

- Start/stop microphone recording.
- Transcript chunks append automatically on the configured cadence and auto-scroll.
- Live suggestions refresh after each audio chunk or from the manual refresh button.
- Each refresh creates exactly three fresh suggestion cards and keeps older batches below.
- Suggestion clicks add the card to the single session chat and stream a detailed answer.
- Users can type direct chat questions in the same thread.
- Settings dialog for Groq API key, prompts, language, cadence, and context windows.
- JSON export with transcript, suggestion batches, chat history, settings, model IDs, and timestamps.

## Stack

- Plain HTML/CSS/JavaScript frontend.
- Node 18 built-in `http` server for local development.
- Vercel-compatible `/api/groq` serverless endpoint.
- Groq OpenAI-compatible APIs:
  - Transcription: `whisper-large-v3`
  - Suggestions/chat: `openai/gpt-oss-120b`

No Groq API key is hard-coded. The user pastes their key in Settings; it is stored only in browser `localStorage` and sent as an `x-groq-api-key` header to the local/serverless proxy.

## Local Setup

```bash
npm start
```

Open `http://localhost:3000`, paste a Groq API key in Settings, and start the mic.

The app uses browser microphone APIs, so run it from `localhost` or HTTPS. If the browser denies mic access, check site permissions and reload.

## Deployment

This project is ready for Vercel:

```bash
vercel
```

Vercel will serve files from `public/` and route `/api/groq?action=...` to `api/groq.js`. Other static hosts can work too if they support a Node serverless function or if you run `server.js` on a Node host such as Render, Railway, or Replit.

## Prompt Strategy

The live suggestion prompt is optimized for the next 30-90 seconds of the meeting instead of summary writing. It asks the model to choose a varied mix from question, talking point, direct answer, fact-check, clarifier, risk, or next step, depending on the current transcript.

The model receives recent transcript context plus a small list of prior suggestions. This helps it avoid repetition while staying fast. Defaults:

- Live suggestions: last `7000` transcript characters.
- Expanded answers: last `20000` transcript characters.
- Refresh cadence: `30` seconds.
- Suggestion response format: JSON object with exactly three suggestions.

The clicked-suggestion prompt is separate from direct chat because the user needs a longer, immediately usable expansion. Direct chat stays concise by default and uses the transcript only when relevant.

## Tradeoffs

- Audio chunking uses `MediaRecorder.start(timeslice)`, which produces browser-native `webm`, `ogg`, or `mp4` blobs depending on support. Groq supports those formats through the transcription endpoint.
- The proxy parses Groq streaming Server-Sent Events and forwards plain text chunks to keep chat latency low without adding dependencies.
- There is no login or persistence beyond browser `localStorage`, matching the assignment.
- The UI favors a faithful three-column working surface over a marketing page, so the first screen is the actual product.
