# GlossStream 语注流 design system

*Folio · Ink · Signal*

The speaker leads. Keep each explanation connected to the words that prompted it so listeners can look away and find their place again.

## Live listening

**Cards** is the default. [SpatialStage](src/components/SpatialStage.tsx) pairs marked phrases with numbered cards using 12 mineral colors and curved lines. Place cards in the margins when there is room and in a scrollable area below the transcript on narrow screens. Tapping either a phrase or its card opens the explanation.

In **Focus** and **Room display**, [ListeningStage](src/components/ListeningStage.tsx) reserves space for one timed cue directly below the newest speech. The transcript stays in place as cues appear and expire. Give the current phrase a warm wash and a cinnabar underline.

Show recognized text immediately. Keep earlier paragraphs at full opacity. Never substitute or animate letters, numbers or Chinese characters. Underline phrases that have notes and preserve their font weight and spacing. Keep keyboard focus visible and respect reduced motion.

### Timed cues in Focus and Room display

Answer one question that helps listeners follow the next thought. Clarify a reference, cause, comparison, meaning or consequence. Skip repetition, uncertain interpretations and explanations the speaker has already provided.

> **Tail latency**
>
> Averages can hide the slowest requests.
>
> 平均值可能掩盖最慢的请求。

[Discourse cues](src/lib/providers/discourseExtractor.ts) use 5–8 plain English words and the same idea in up to 18 Simplified Chinese characters. Preserve qualifications and negation. Omit overlong cues.

[The scheduler](src/lib/listener.ts) matches exact phrases in the latest two utterances. Skip a new cue if its phrase appeared in the transcript more than eight seconds ago. A cue stays for up to nine seconds. These settings are starting points for listening tests.

| Automatic cues | Minimum gap between appearances |
| --- | --- |
| Off | No timed cues |
| Essential | 20 seconds |
| Balanced, default | 12 seconds |
| More | 5 seconds |

Pause timed cues in Cards and while the listener reads a held note, scrolls back, reviews notes, types or leaves the tab. Discard skipped cues so returning to live speech starts fresh.

### Listener preferences

- **Both** stacks English and Chinese explanations by default. Offer **EN** and **中文** for readers who prefer one language. Preserve the spoken languages in the transcript.
- **Explanation style** controls new AI notes independently of cue frequency. Offer Plain by default, plus Practical and Expert. Live cues stay short.
- Move header preferences into Settings on smaller screens. Remember choices on this device.

## Personal help and review

Tap an underlined phrase or cue to hold its explanation while speech continues. Offer **Simpler** and **Source transcript**. **Catch me up** works even without a flagged phrase. Label verbatim excerpts **Speaker’s words**.

Keep help requests out of the transcript. Show whether help runs on device or sends an excerpt to OpenAI or Gemini. **Save** bookmarks a note for this session. **I know this** hides it for this session and **Known** restores it.

[Notes](src/components/Notebook.tsx) freezes the list order for search and saved filters. **View map** opens a snapshot in the Cards layout with matching completed notes. On narrow screens, tapping a phrase reveals its note below. **Back to live** returns to the newest speech.

## Room display

**Room display** follows speech automatically and highlights only the current cue’s phrase. Hide personal controls, notes and telemetry. Keep **Exit room display** and, during recording, **Stop mic** available. Check size and wrapping from the back row.

## Type and geometry

Use Instrument Serif for the wordmark and headings, Inter with PingFang SC, Hiragino Sans GB or Noto Sans SC for bilingual text, and JetBrains Mono for indices and measurements.

| [Listening layout](src/listening.css) | Column width | Transcript | Explanation |
| --- | --- | --- | --- |
| Cards | Up to 620px | 19–20px | 15px |
| Focus | Up to 690px | 20–25px | 19px |
| Focus on phones | Available width with gutters | 19px | 17px |
| Room | Up to 79vw or 1320px | 26–64px | 24–50px |

Short windows use a more compact personal layout. Allow wrapping and scrolling for long phrases or bilingual text. Use 8px corners on controls, 14px on live explanations and 18px on dialogs. Keep shadows subtle.

## Identity and color

The [mark](src/components/BrandMark.tsx) shows an ink ribbon for speech and a cinnabar branch for context. Preserve the gap between them on the 32 × 32 grid. Use the freestanding 26px mark with a 24px wordmark. Add 语注流 on wide screens. The dark tile uses a paper ribbon and a brighter #DF5F36 branch.

| [CSS tokens](src/index.css) | Values | Use |
| --- | --- | --- |
| `--gs-canvas`, `--gs-surface` | #F6F4EE, #FFFFFF | Paper and white reading surfaces |
| `--gs-surface-subtle`, `--gs-surface-muted` | #FAF8F4, #EFECE5 | Quiet controls, tracks and hover fills |
| `--gs-ink-1`, `--gs-ink-2` | #181715, #4A4640 | Latest speech and earlier paragraphs |
| `--gs-ink-muted` | #625E56 | Labels and supporting text |
| `--gs-ink-3`, `--gs-ink-4` | #6F6A61, #A6A096 | Secondary icons and decoration |
| `--gs-border-subtle`, `--gs-border`, `--gs-border-strong` | #EAE6DE, #DFD9CE, #C5BEB2 | Dividers, outlines and hover borders |
| `--gs-accent`, `--gs-live` | #B84A27, #C8372D | Focus and recording |
| `--gs-ok`, `--gs-warn` | #1E7A55, #B06A14 | Readiness and caution |
