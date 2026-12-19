# GlossStream (语注流) Design System — *Folio · Ink · Signal*

GlossStream is a live bilingual speech instrument, not a static article reader. Its visual language combines **Edward Tufte marginalia**, **Swiss acoustic instrumentation**, and **warm East Asian editorial stationery**.

---

## 1. Brand Identity & Mark

- **Brand Mark (`BrandMark.tsx` & `public/favicon.svg`):**
  - A bold **two-path Swiss bifurcating stream ribbon** on a `32×32` optical grid:
    - **Primary obsidian ribbon (`#181715`)** rising diagonally upward from lower-left to upper-right — the live speech stream advancing upward through time.
    - **Cinnabar vermilion branch (`#B84A27` on paper / `#DF5F36` on dark tile)** peeling smoothly off the stream into the right margin — a bilingual concept branching out into a marginal note.
  - Zero tiny hairlines, zero inset boxes, zero drop shadows; optically tuned negative-space cleft so the silhouette remains crisp down to `16×16` favicon size.
  - Variants: `mark` (freestanding on light paper, default), `ink` (dark `#181715` app tile), and `paper` (light tile).
- **Wordmark (`BrandLockup`):**
  - `26px` freestanding mark + `24px` *Instrument Serif* `GlossStream` + subtle `12px` `语注流` on `xl+` viewports (no dividing pipe).

---

## 2. Color Tokens (`src/index.css`)

| Role | Token | Value | Usage |
| :--- | :--- | :--- | :--- |
| Canvas | `--gs-canvas` | `#F6F4EE` | Warm archival paper stage (glare-free on laptops & projectors) |
| Surface | `--gs-surface` | `#FFFFFF` | Focal cards, modals, header bar, active segmented thumbs |
| Surface Subtle | `--gs-surface-subtle` | `#FAF8F4` | Receding surfaces, toolbars, quiet status bar |
| Surface Muted | `--gs-surface-muted` | `#EFECE5` | Recessed segmented control tracks, neutral active toggles, hover fills |
| Ink Primary | `--gs-ink-1` | `#181715` | Active focal transcript, card headings, sole primary CTA |
| Ink Secondary | `--gs-ink-2` | `#4A4640` | Definitions, secondary controls, older paragraphs |
| Ink Muted (AA) | `--gs-ink-muted` | `#625E56` | Accessible muted labels, subtitles, telemetry captions (`≥ 4.5:1` on paper) |
| Ink Soft | `--gs-ink-3` | `#7A746B` | Non-essential secondary dividers, placeholders |
| Ink Whisper | `--gs-ink-4` | `#A6A096` | Hairline decorative icons, faint step counters |
| Border Subtle | `--gs-border-subtle` | `#EAE6DE` | Inner card dividers, hairline rules |
| Border | `--gs-border` | `#DFD9CE` | Standard button, input, and card outlines |
| Border Strong | `--gs-border-strong` | `#C5BEB2` | Hover outlines, focal card borders, registration ticks |
| Brand Accent | `--gs-accent` | `#B84A27` | Editorial cinnabar (logo gloss branch, focus ring, interactive highlights) |
| Live Signal | `--gs-live` | `#C8372D` | Active microphone recording & live waveform head |
| Ready Signal | `--gs-ok` | `#1E7A55` | Provider readiness indicator, confirmed status |
| Caution Signal | `--gs-warn` | `#B06A14` | Loading state, filtered notice, fallback warnings |

### Concept Highlight Palette (`src/lib/glossColors.ts`)
12 mineral-ink swatches tuned for `#F6F4EE` / `#FFFFFF` paper: translucent `11–14%` phrase washes paired with crisp `1.5px` baseline underlines, zero-padded mineral number pills (`01`..`12`), and matching curved SVG leader lines.

---

## 3. Typography & Layout Scale

- **Display / Editorial Serif:** `Instrument Serif` (brand wordmark, hero headline, modal titles)
- **UI & Bilingual Body:** `Inter` + `"PingFang SC"`, `"Hiragino Sans GB"`, `"Noto Sans SC"`
- **Telemetry & Indices:** `JetBrains Mono` (`font-variant-numeric: tabular-nums`)

| Role | Size / Line-Height | Weight & Tracking |
| :--- | :--- | :--- |
| Hero Headline | `40–46px / 1.08` | `400` Instrument Serif, `-0.02em` |
| Live Transcript | `18–19.5px / 2.08` | `400` Inter/CJK, `-0.008em` |
| Card Term | `15px / 1.3` | `600`, `-0.015em` |
| Card Definition | `13.5px / 1.54` | `400`, `-0.004em` |
| Control Label | `12.5–13px / 1` | `500`, `h-[34px]` primary/header controls, `h-7` compact |
| Micro Eyebrow | `11px / 1.2` | `500–600` Mono, `+0.10em`, uppercase |

### Shell Geometry
- **Header (`--gs-header-height: 60px`):** Strict 3-zone grid — Left (brand + Listening Mode), Center (Depth + Notes `SegmentedControl`s), Right (`How it works`, `Settings` popover, single filled primary `Start Mic` CTA).
- **Stage (`flex-1`):** Unified measured focal horizon at **52%** (`FOCAL_HORIZON_RATIO = 0.52`) shared across transcript bottom padding, registration ticks, spatial callout bottom inset, `.transcript-top-fade` mask (applied **only** when utterances exist), and both `computeLiveAttention` passes.
- **Status Bar (`--gs-footer-height: 36px`):** Quiet operational line (`Ready / Listening / Streaming`, live latency, session cost, `Known N` restore popover, and on-demand `Stats ↑` 3-column popover).

---

## 4. Visual Interactive *How It Works* (`HowItWorksModal.tsx` & `howItWorksDemo.ts`)

Instead of prose walls or static tables, *How It Works* is a working miniature warm-paper live stage driven by a deterministic 4-step state machine (`01 Listen` → `02 Context` → `03 Merge & repair` → `04 Focus`):
1. Live English + 中文 speech streams in with a simulated waveform.
2. Overlapping context windows catch cross-clause phrases (`instrumental conversion` + `工具性趋同`).
3. In-place ASR repair corrects `conversion` → `convergence` while merging English & Chinese into a single bilingual note (`01`) with a measured curved SVG leader line.
4. Older lines and notes recede upward as new concepts (`mechanistic interpretability`, `02`) anchor at mid-center; hovering or clicking any note restores `100%` contrast.

---

## 5. Geometry, Elevation & Motion Budget

- **Radii:** `--gs-radius-sm: 6px`, `--gs-radius-control: 8px`, `--gs-radius-card: 12px`, `--gs-radius-modal: 18px`
- **Shadows:** Warm-charcoal tinted (`rgba(24, 23, 21, α)`): `xs` (active thumb/primary CTA), `sm` (dock/card), `md` (focal card/popover), `lg` (modal/drawer).
- **Real-Time Motion Budget (No Blur Delays):**
  - Paragraph rise: `200ms` (`translateY(8px) → 0`, no blur)
  - Phrase underline sweep: `180ms`
  - Curved leader draw: `240ms`
  - Callout emergence: `200ms` with `80ms` delay (no blur, no per-card `backdrop-blur`)
  - Live attention crawl: continuous `exp(-dt * 5.2)` attenuation upward from the 52% horizon; hover/click/focus restores `100%` contrast immediately.

---

## 6. Ten Non-Negotiable UI Rules

1. **Zero colored left-border / accent-stripe rounded cards.** Convey identity through zero-padded mineral-ink badges (`01`), `1.5px` phrase underlines, curved leader threads, and crisp typography.
2. **One primary filled action per context.** Reserve solid `--gs-ink-1` strictly for `Start Mic` (and primary modal confirmation); open popovers/toggles use neutral recessed `--gs-surface-muted`.
3. **Never duplicate controls across the viewport.** Mode, Depth, Notes Language, and `Start Mic` each appear in strictly one place at any breakpoint.
4. **Never mask the empty state.** `.transcript-top-fade` applies only when live utterances are present; the empty stage showcases a real bilingual annotation specimen on crisp paper.
5. **One unified focal horizon (`52%`).** Registration ticks, transcript bottom spacer, spatial solver bottom inset, top-fade gradient, and live-attention falloff all derive from the same measured horizon.
6. **Zero debug walls in the live workspace.** Operational telemetry stays hidden behind the quiet 36px footer's `Stats ↑` popover; hide meaningless metrics (like `$0 skipped` or `0% saved`).
7. **One SegmentedControl recipe everywhere.** Recessed `--gs-surface-muted` track (`34px` / `30px`) + crisp white `--gs-surface` elevated thumb (`28px` / `24px`).
8. **Accessible contrast & readable minimums.** Essential UI labels use `--gs-ink-muted` (`#625E56`) or darker at `≥ 12px`; every card, badge, and popover is keyboard-focusable with a `2px` `--gs-accent` `focus-visible` ring.
9. **Full keyboard & focus management.** Modals trap `Tab` focus and restore focus to their opener on close; `Escape` dismisses every modal, popover, and drawer.
10. **First-class `prefers-reduced-motion`.** Disable animations, pulses, and auto-play walkthrough motion while jumping directly to clear, legible states.
