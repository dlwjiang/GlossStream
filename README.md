# GlossStream 语注流

GlossStream follows English and Mandarin speech. It keeps the speaker’s words in view, offers a short explanation when a connection is easy to miss and collects details for later.

## Try it

```bash
npm install
npm run dev
```

**Try a conversation** plays a short checkout story in English or Mandarin. Choose **Long talk · 中英** for 25 code-switched passages with 97 notes. Both are scripted text replays that work without a microphone or API keys. Use **Settings → Pipeline & models → Simulate** to exercise the selected live pipeline with sample speech instead. Cloud stages can incur charges during simulation.

For a real talk, check the selected providers, get permission to capture speech and choose **Start Mic**. You can also type a sentence. Starting live input from a scripted demo starts a fresh session.

## Listen and review

- **Cues** controls automatic interruptions. Off leaves notes available on request. Essential, Balanced and More leave at least 20, 12 and 5 seconds respectively between new cues. Balanced is the default.
- **EN**, **中文** and **Both** control explanations. Spoken words stay in their original language. The first visit uses 中文 for Chinese browser locales and EN otherwise. Existing language choices are preserved.
- **Settings → Explanation style** changes future AI notes. Plain, Practical and Expert are independent of cue frequency. Scripted and offline notes use fixed wording.
- Tap a phrase or cue to hold a note. **Simpler** asks for a brief explanation. **Source transcript** shows what the answer was based on. **Catch me up** works even if no terms were detected. Scroll up or open Notes to pause automatic cues. **Back to live** returns to the latest speech without playing a backlog.
- **Save** bookmarks a note for the session. **I know this** hides the concept until you restore it under **Known** or start a new session. **Notes** lets you filter or search a snapshot. **View map** shows the matching completed notes beside or below the transcript.
- **Room display** enlarges the shared transcript and removes personal actions. It changes the view on this device only. Each independent listener needs their own input. There is no presenter-to-phone sync.
- **Settings → Clear session** stops input and clears the transcript, notes, bookmarks, new Known choices and session statistics. Reloading also discards session notes.

## Processing and privacy

The initial preset uses a local phrase detector and offline definitions. The standalone demos do not require a model download. Live use of GlossTrigger-v2 downloads [the local ONNX model](https://huggingface.co/dlwj/glosstrigger-v2) and caches it in IndexedDB. The built-in phrase list runs while it loads or if loading fails. Mic input with the simulator preset uses the browser’s speech recognition, which may send audio to its own service.

Cloud processing is optional. Set `OPENAI_API_KEY` or `GEMINI_API_KEY` in a local `.env` or `.env.local` using `.env.example` as a guide. The development proxy detects keys. Choose the desired preset in Settings. Configured keys alone do not switch providers. Keys entered under **API Keys** and your preferences are saved in browser local storage. Check any custom endpoints before use.

The selected speech service receives microphone or uploaded audio. Cloud extractors and glossers can receive transcripts, context and custom guidance. The OpenAI and Gemini Discourse presets use overlapping transcript windows, exact evidence checks and a bilingual concept registry. A brief cue can accompany the extraction. A separate full note can finish later. Legacy single-pass and phrase glossing routes can also supply a short cue with their existing requests.

**Catch me up** and **Simpler** stay out of the transcript. A cloud request sends up to 720 recent transcript characters to the selected glosser. Simpler can also send the phrase and up to 320 characters of its previous explanation. Provider charges and data policies apply. Local help uses scripted recaps, a matching short explanation or a labeled quote. Bookmarks and new Known choices stay in the current session. Previously saved known terms from older versions still affect the underlying pipeline until restored.

## Timing and evaluation

[The scheduler](src/lib/listener.ts) considers anchored offers from the latest two utterances, skips offers more than eight seconds old and allows up to nine seconds to read the current cue. It waits for confirmed evidence on the Discourse path. Very long partial transcripts or a slow provider can leave a useful explanation in Notes without a live cue.

**Stats** counts selected and skipped cue offers. The delay starts when the local transcript contains the end of a phrase and stops at cue selection. It excludes earlier microphone and transcription delay. The scripted demos use simulated timings.

Read the [design system](DESIGN_SYSTEM.md) and [listening study](LISTENING_STUDY.md) for the design assumptions, replay results and human checks.

## Verification

```bash
npx tsc --noEmit
npm test
npm run build
```

The tests use synthetic speech, scripted playback and mocked service responses. The optional `npm run verify:model` downloads GlossTrigger-v2 for model parity and polysemy checks.
