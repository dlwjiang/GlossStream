# GlossStream (语注流) Design System — *Folio · Ink · Signal*

GlossStream is a live bilingual speech instrument, not a static article reader. Its visual language combines **Edward Tufte marginalia**, **Dieter Rams / Braun acoustic instrumentation**, and **warm East Asian editorial stationery**.

---

## 1. Brand Identity & Mark

- **Wordmark:** `GlossStream` in *Instrument Serif* paired with subtle `语注流` beside a `1px` hairline separator.
- **Brand Mark (`BrandMark.tsx` & `public/favicon.svg`):**
  - Rounded archival-ink frame (`rx="7"` on a `32×32` grid) containing three horizontal speech-stream lines (top receding, middle focal, bottom light).
  - A **cinnabar vermilion (`#B84A27`) focal node** anchors the active middle line, with an S-curve leader thread reaching into the right margin to illuminate a marginalia gloss capsule.
  - Works in full-color light surface, inverted ink badge, and monochrome `16×16` favicon.

---

## 2. Color Tokens (`src/index.css`)

| Role | Token | Value | Usage |
| :--- | :--- | :--- | :--- |
| Canvas | `--gs-canvas` | `#F6F4EE` | Warm archival paper stage (glare-free on laptops & projectors) |
| Surface | `--gs-surface` | `#FFFFFF` | Focal cards, modals, header bar, active segmented thumbs |
| Surface Subtle | `--gs-surface-subtle` | `#FAF8F4` | Receding cards, toolbars, input fields, footer instrument bar |
| Surface Muted | `--gs-surface-muted` | `#EFECE5` | Recessed segmented control tracks, hover fills, keycaps |
| Ink Primary | `--gs-ink-1` | `#181715` | Active focal transcript, card headings, primary actions |
| Ink Secondary | `--gs-ink-2` | `#4A4640` | Definitions, secondary buttons, older paragraphs |
| Ink Muted | `--gs-ink-3` | `#7A746B` | Labels, inactive tabs, captions, telemetry keys |
| Ink Whisper | `--gs-ink-4` | `#A6A096` | Hairline icons, placeholders, step numbers |
| Border Subtle | `--gs-border-subtle` | `#EAE6DE` | Inner card dividers, table rules |
| Border | `--gs-border` | `#DFD9CE` | Standard button, input, and card outlines |
| Border Strong | `--gs-border-strong` | `#C5BEB2` | Hover outlines, focal card borders, registration ticks |
| Brand Accent | `--gs-accent` | `#B84A27` | Editorial cinnabar (logo focal node, active warmth) |
| Live Signal | `--gs-live` | `#C8372D` | Active microphone recording & live waveform head |
| Ready Signal | `--gs-ok` | `#1E7A55` | Connected provider dot, `$0 saved` telemetry, confirmed status |
| Caution Signal | `--gs-warn` | `#B06A14` | Loading state, filtered notice, fallback warnings |

### Concept Highlight Palette (`src/lib/glossColors.ts`)
12 mineral-ink swatches tuned for `#F6F4EE` / `#FFFFFF` paper: translucent `11–14%` phrase washes paired with crisp `1.5px` baseline underlines and matching curved SVG leader threads.

---

## 3. Typography Scale

- **Display / Editorial Serif:** `Instrument Serif` (brand wordmark, hero prompt, modal titles)
- **UI & Bilingual Body:** `Inter` + `"PingFang SC"`, `"Hiragino Sans GB"`, `"Noto Sans SC"`
- **Telemetry & Indices:** `JetBrains Mono` (`font-variant-numeric: tabular-nums`)

| Role | Size / Line-Height | Weight & Tracking |
| :--- | :--- | :--- |
| Hero Prompt | `34–42px / 1.12` | `400` Instrument Serif, `-0.02em` |
| Live Transcript | `18–19.5px / 2.08` | `400` Inter/CJK, `-0.008em` |
| Card Term | `14.5px / 1.32` | `600`, `-0.015em` |
| Card Definition | `13px / 1.54` | `400`, `-0.004em` |
| Control Label | `12px / 1` | `500`, standard `h-8` (`32px`) or compact `h-7` (`28px`) |
| Micro Eyebrow | `10–10.5px / 1.2` | `500–600` Mono, `+0.08em`, uppercase |

---

## 4. Geometry, Elevation & Motion

- **Radii:** `--gs-radius-sm: 6px`, `--gs-radius-md: 9px`, `--gs-radius-lg: 14px`, `--gs-radius-xl: 18px`
- **Shadows:** Warm-charcoal tinted (`rgba(24, 23, 21, α)`): `xs` (active thumb), `sm` (dock/card), `md` (focal card/popover), `lg` (modal/drawer).
- **Live Attention Field:**
  - Newest speech anchors at **mid-center** (`~50%` height) with calm blank paper below.
  - Earlier lines, tethers, and cards crawl smoothly upward (`exp(-dt * 5.2)`), attenuating continuously in opacity, saturation, scale, and stroke width until dissolving cleanly at the top horizon.
  - Hovering or clicking any receding card restores `100%` contrast immediately.

---

## 5. Non-Negotiable UI Rules

1. **Zero colored left-border / accent-stripe cards.** Convey identity through numbered mineral-ink badges, `1.5px` phrase underlines, curved leader threads, and quiet typography.
2. **Single source of truth for controls.** Never duplicate the same toggle or mode pill twice on screen simultaneously (e.g. Mode lives in Header; Depth and Language live together as matching `SegmentedControl` pills in Header).
3. **One SegmentedControl style everywhere.** Recessed `--gs-surface-muted` track + crisp white `--gs-surface` elevated thumb.
4. **Full keyboard & reduced-motion support.** `Escape` dismisses every modal/popover/drawer; `prefers-reduced-motion` disables kinetic waves and springs cleanly.
