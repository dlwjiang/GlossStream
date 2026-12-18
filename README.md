# GlossStream 语注流

Real-time bilingual (**English / Mandarin Chinese code-switching**) technical talk companion built on a **modular 3-stage hybrid pipeline** — pair a **$0 local browser ONNX phrase trigger (`GlossTrigger-v2`)** with toggleable **OpenAI (ChatGPT)** and **Google Gemini** streaming models.

## Architecture

1. **Stage 1 — Speech / Input (ASR)**
   - **OpenAI Live Transcribe (`gpt-live-transcribe`, `$0.017/min`)**: True real-time 24 kHz PCM16 WebSocket streaming over OpenAI Realtime (`wss://api.openai.com/v1/realtime?intent=transcription`, automatically proxied by `npm run dev` when using `.env`), plus **`gpt-transcribe`** (`$0.0045/min`) for REST chunks and uploaded audio files.
   - **Browser Web Speech API** (`$0`, `zh-CN` / `en-US`, ~150 ms live interims)
   - **Google Gemini Audio** (`gemini-3.5-flash-lite`, `gemini-3.6-flash`) via inline 16 kHz WAV chunks
   - **Live Talk Simulator** (`$0`, built-in progressive EN/ZH talks including the café `"yield"` polysemy stress test)
2. **Stage 2 — Context-Aware Phrase Trigger & Depth Scorer**
   - **`GlossTrigger-v2` Local ONNX ([`dlwj/glosstrigger-v2`](https://huggingface.co/dlwj/glosstrigger-v2))**: `$0`, **`42.59 MB`** pure-op W8 INT8 single-file ONNX (`15L` `mmBERT-small`, `38,579`-token EN+ZH BPE vocab, `ir_version=9`, **`9.67 ms`** Apple Silicon / **`11.54 ms`** Linux CPU, `1.000000` JS↔Python parity), cached in 16 MB IndexedDB chunks, continuous difficulty depth `d ∈ [0, 1]` for `<1 ms` Audience Depth slider re-filtering, and hard same-sentence polysemy suppression (`5.0%` trap FP on `Hard-Mixed-Polysemy-40`, `92.53%` streaming prefix stability, catches `distributed lock` & `tail latency` while suppressing café `yield` at `d=0.0472`).
   - **Cloud A/B Baseline**: Switch Stage 2 to **OpenAI** (`gpt-6-luna`, `gpt-5.4-nano`, `gpt-5.4-mini` with `reasoning_effort: "none"`) or **Gemini** (`gemini-3.5-flash-lite`, `gemini-3.6-flash`) to compare latency, tokens, and `$/hr` live.
   - **Offline Heuristic Demo**: `$0` zero-key fallback.
3. **Stage 3 — Streaming 1-Sentence Contextual Glosser (SSE)**
   - **OpenAI Chat Completions SSE** (`gpt-6-luna` `$0.10/$0.50`, `gpt-5.4-nano` `$0.20/$1.25`, `gpt-5.4-mini` — all with `reasoning_effort: "none"` for minimal TTFT)
   - **Google Gemini SSE** (`gemini-3.5-flash-lite` `<0.5s` TTFT with `thinkingLevel: "MINIMAL"`, `gemini-3.6-flash`, `gemini-3.8-flash`)
   - **Offline Demo SSE** (`$0`)

## Quick Start

```bash
cp .env.example .env   # optional: add OPENAI_API_KEY and/or GEMINI_API_KEY
npm install
npm run dev
```

- **One command (`npm run dev`):** Automatically proxies any `OPENAI_API_KEY` / `GEMINI_API_KEY` found in `.env` (or `.env.local`) without needing a second terminal or exposing keys in browser `localStorage`.
- **Or paste in UI:** Leave `.env` blank and click **API Keys** in the header to save keys in `localStorage` (works on static deployments too).
- **Or Zero-Key Demo:** Works immediately with no keys at all.

## Verification & Tests

```bash
npx tsc --noEmit
npm test
npm run build
npm run verify:model  # Downloads dlwj/glosstrigger-v2 and verifies Node ORT parity + cafe polysemy
```
