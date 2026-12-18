# GlossStream 语注流

Real-time bilingual (**English / Mandarin Chinese code-switching**) technical talk companion built on a **modular 3-stage hybrid pipeline** — pair a **$0 local browser ONNX phrase trigger (`GlossTrigger-v2`)** with toggleable **OpenAI (ChatGPT)** and **Google Gemini** streaming models.

## Architecture

1. **Stage 1 — Speech / Input (ASR)**
   - **Live Talk Simulator** (`$0`, built-in progressive EN/ZH talks including the café `"yield"` polysemy stress test)
   - **Browser Web Speech API** (`$0`, `zh-CN` / `en-US`)
   - **OpenAI Transcribe** (`gpt-4o-mini-transcribe`, `gpt-4o-transcribe`, `whisper-1`) via VAD mic chunks or dropped audio files
   - **Google Gemini Audio** (`gemini-3.5-flash-lite`, `gemini-3.5-flash`) via inline 16 kHz WAV chunks
2. **Stage 2 — Context-Aware Phrase Trigger & Depth Scorer**
   - **`GlossTrigger-v2` Local ONNX ([`dlwj/glosstrigger-v2`](https://huggingface.co/dlwj/glosstrigger-v2))**: `$0`, **`42.59 MB`** pure-op W8 INT8 single-file ONNX (`15L` `mmBERT-small`, `38,579`-token EN+ZH BPE vocab, `ir_version=9`, **`9.67 ms`** Apple Silicon / **`11.54 ms`** Linux CPU, `1.000000` JS↔Python parity), cached in 16 MB IndexedDB chunks, continuous difficulty depth `d ∈ [0, 1]` for `<1 ms` Audience Depth slider re-filtering, and hard same-sentence polysemy suppression (`5.0%` trap FP on `Hard-Mixed-Polysemy-40`, `92.53%` streaming prefix stability, catches `distributed lock` & `tail latency` while suppressing café `yield` at `d=0.0472`).
   - **Cloud A/B Baseline**: Switch Stage 2 to **OpenAI** (`gpt-4.1-nano`, `gpt-4.1-mini`, `gpt-4o-mini`) or **Gemini** (`gemini-3.5-flash-lite`, `gemini-3.5-flash`) to compare latency, tokens, and `$/hr` live.
   - **Offline Heuristic Demo**: `$0` zero-key fallback.
3. **Stage 3 — Streaming 1-Sentence Contextual Glosser (SSE)**
   - **Google Gemini SSE** (`gemini-3.5-flash-lite`, `gemini-3.5-flash`, `gemini-3-flash-preview`)
   - **OpenAI Chat Completions SSE** (`gpt-4.1-nano`, `gpt-4.1-mini`, `gpt-4o-mini`, `gpt-5-mini`)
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
