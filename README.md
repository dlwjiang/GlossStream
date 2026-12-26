# GlossStream 语注流

GlossStream follows English and Mandarin speech. It pairs the speaker’s words with bilingual notes and collects them for later review.

## Try it

```bash
npm install
npm run dev
```

**Try a conversation** plays the original 25-passage English and Mandarin talk. **Load full transcript instantly** opens all 25 passages and 97 notes in the selected view. **Short demo** plays a 45-second checkout story in English or Mandarin. During playback, **Full transcript** skips to the end of the current demo. These scripted examples need no microphone or API keys.

On the welcome screen, choose any example directly. When a transcript is open and input has stopped, **Try a conversation** stays visible. Open **Samples** for the full transcript, short demo or individual sentences. Sample sentences and **Settings → Pipeline & models → Simulate** use the selected live pipeline. Cloud stages can incur charges.

For a real talk, check the selected providers, get permission to capture speech and choose **Start Mic**. The waveform stays visible during capture. The simulator preset uses Mandarin recognition for Chinese browser locales and English otherwise. To select a different recognition language, choose **Settings → Pipeline & models → Web Speech**. You can also type a sentence. Starting live input from a demo or sample-only transcript starts a fresh session.

## Listen and review

- **Cards** is the default view. Follow the lines from marked phrases to notes beside the transcript, or find the cards below it on smaller screens. Tap a card or phrase for details.
- **Both** shows English and Chinese explanations by default. Choose **EN** or **中文** for a single language. The transcript keeps the speaker’s words. On smaller screens, view and language controls are in **Settings**.
- **Focus** shows one brief cue at a time below the transcript. **Settings → Cues in Focus and Room display** controls timing in those two views. Essential, Balanced and More leave at least 20, 12 and 5 seconds respectively between new cues. Balanced is the default. Off keeps personal notes available on request.
- **Settings → Explanation style** changes future AI notes. Plain, Practical and Expert are independent of cue frequency. Scripted and offline notes use fixed wording.
- Tap a phrase or cue to hold a note. **Simpler** asks for a brief explanation. **Source transcript** shows what the answer was based on. **Catch me up** works even if no terms were detected. In Focus, scroll up or open Notes to pause automatic cues. **Back to live** returns to the latest speech without playing a backlog.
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

**Stats** counts selected and skipped cue offers. In Cards, timed cues count as skipped even when their notes are visible. The delay starts when the local transcript contains the end of a phrase and stops at cue selection. It excludes earlier microphone and transcription delay. The scripted demos use simulated timings.

Read the [design system](DESIGN_SYSTEM.md) and [listening study](LISTENING_STUDY.md) for the design assumptions, replay results and human checks.

## Verification

```bash
npx tsc --noEmit
npm test
npm run build
```

The tests use synthetic speech, scripted playback and mocked service responses. The optional `npm run verify:model` downloads GlossTrigger-v2 for model parity and polysemy checks.
