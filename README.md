# GlossStream 语注流

Real-time bilingual (**English / Mandarin Chinese code-switching**) technical talk companion built on a **modular 3-stage hybrid pipeline** — pair a **$0 local browser ONNX phrase trigger (`GlossTrigger-v2`)** with toggleable **OpenAI (ChatGPT)** and **Google Gemini** streaming models.

## Architecture

1. **Stage 1 — Speech / Input (ASR)**
   - **Live Talk Simulator** (`$0`, built-in progressive EN/ZH talks including the café `"yield"` polysemy stress test)
   - **Browser Web Speech API** (`$0`, `zh-CN` / `en-US`)
   - **OpenAI Transcribe** (`gpt-4o-mini-transcribe`, `gpt-4o-transcribe`, `whisper-1`) via VAD mic chunks or dropped audio files
   - **Google Gemini Audio** (`gemini-2.5-flash-lite`, `gemini-2.5-flash`) via inline 16 kHz WAV chunks
2. **Stage 2 — Context-Aware Phrase Trigger & Depth Scorer**
   - **`GlossTrigger-v2` Local ONNX ([`dlwj/glosstrigger-v2`](https://huggingface.co/dlwj/glosstrigger-v2))**: `$0`, **`42.59 MB`** pure-op W8 INT8 single-file ONNX (`15L` `mmBERT-small`, `38,579`-token EN+ZH BPE vocab, `ir_version=9`, **`9.67 ms`** Apple Silicon / **`11.54 ms`** Linux CPU, `1.000000` JS↔Python parity), cached in 16 MB IndexedDB chunks, continuous difficulty depth `d ∈ [0, 1]` for `<1 ms` Audience Depth slider re-filtering, and hard same-sentence polysemy suppression (`5.0%` trap FP on `Hard-Mixed-Polysemy-40`, `92.53%` streaming prefix stability, catches `distributed lock` & `tail latency` while suppressing café `yield` at `d=0.0472`).
   - **Cloud A/B Baseline**: Switch Stage 2 to **OpenAI** (`gpt-4.1-nano`, `gpt-4.1-mini`, `gpt-4o-mini`) or **Gemini** (`gemini-2.5-flash-lite`, `gemini-2.5-flash`) to compare latency, tokens, and `$/hr` live.
   - **Offline Heuristic Demo**: `$0` zero-key fallback.
3. **Stage 3 — Streaming 1-Sentence Contextual Glosser (SSE)**
   - **Google Gemini SSE** (`gemini-2.5-flash-lite`, `gemini-2.5-flash`, `gemini-2.5-pro`)
   - **OpenAI Chat Completions SSE** (`gpt-4.1-nano`, `gpt-4.1-mini`, `gpt-4o-mini`, `gpt-5-mini`)
   - **Offline Demo SSE** (`$0`)

## Quick Start

```bash
npm install
npm run dev
```

- Works immediately in **Zero-Key Demo** mode (no API keys required).
- Click **API Keys** in the header to paste your **OpenAI** and/or **Gemini** API keys (`localStorage`-only in your browser) and switch between **Recommended Hybrid**, **All-OpenAI Hybrid**, **Pure Gemini A/B**, and **Pure OpenAI A/B** presets — or mix any Stage 1 / 2 / 3 providers independently.

### Optional Server-Side Key Proxy

If you prefer keeping API keys in `.env` instead of browser `localStorage`:

```bash
cp .env.example .env
# add OPENAI_API_KEY and/or GEMINI_API_KEY to .env
npm run proxy
```

Then open **API Keys → Show custom base URLs** and set:
- OpenAI Base URL: `http://localhost:8787/openai/v1`
- Gemini Base URL: `http://localhost:8787/gemini/v1beta`

## Verification & Tests

```bash
npx tsc --noEmit
npm test
npm run build
npm run verify:model  # Downloads dlwj/glosstrigger-v2 and verifies Node ORT parity + cafe polysemy
```
