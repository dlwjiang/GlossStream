import type { CueFrequency, GlossEntry, LangPref, ListenerCue, PipelineConfig, Utterance } from "../types";
import { normalizePhraseKey } from "../types";
import { parseBilingualGloss } from "./providers/prompts";
import { offlineLabels } from "./termLabels";

// Starting points for listening tests. These are ceilings, never production quotas.
const MIN_INTERVAL_MS = { essential: 20_000, balanced: 12_000, frequent: 5_000 };
const MAX_AGE_MS = 8_000;
export const CUE_LIFETIME_MS = 9_000;

export interface PresentedCue {
  id: string;
  key: string;
  phrase: string;
  cue: ListenerCue;
  shownAt: number;
}

export interface CueStats {
  shown: number;
  skipped: number;
  medianMs: number | null;
  p90Ms: number | null;
}

export const EMPTY_CUE_STATS: CueStats = { shown: 0, skipped: 0, medianMs: null, p90Ms: null };

/** Choosing how to read a definition should never retune the microphone. */
export function speechLocale(config: PipelineConfig, browserLanguage: string) {
  if (config.asrProvider === "webspeech") return config.asrModel;
  return /^zh\b/i.test(browserLanguage) ? "zh-CN" : "en-US";
}

export function inputDestinations(config: PipelineConfig) {
  const audio = config.asrProvider === "openai" ? "OpenAI"
    : config.asrProvider === "gemini" ? "Gemini" : "browser speech recognition";
  const services = ["openai", "gemini"].filter(service =>
    config.triggerProvider.startsWith(service) || config.glosserProvider === service);
  const text = services.map(service => service === "openai" ? "OpenAI" : "Gemini").join(" and ");
  return { audio, text };
}

export function readNote(entry: GlossEntry, language: LangPref) {
  // A partial "EN:" line is never a substitute for a missing Chinese answer.
  if (entry.status !== "done") return { en: "", zh: "" };
  const parsed = parseBilingualGloss(entry.gloss);
  if (!parsed.isBilingual && entry.gloss) {
    const isZh = /[\u3400-\u9fff]/.test(entry.gloss);
    if (isZh) parsed.zh = entry.gloss;
    else parsed.en = entry.gloss;
  }
  return {
    en: language === "ZH" ? "" : parsed.en,
    zh: language === "EN" ? "" : parsed.zh,
  };
}

/** The term itself is bilingual even when only one definition language is requested. */
export function translatedTitle(entry: GlossEntry, language: LangPref): string {
  const en = entry.canonicalEn || entry.canonicalPhrase || entry.phrase;
  const zh = entry.canonicalZh;
  if (!zh || en === zh) return en;
  return language === "ZH" ? zh + " · " + en : en + " · " + zh;
}

function explainedBySpeaker(text: string, end: number): boolean {
  const after = text.slice(end).trimStart();
  return /^[,，:：\s—-]*(?:也就是|也称为|即[是指]|意思是|指的是|which (?:means|is to say)\b|in other words\b|meaning\b|that is to say\b)/i.test(after);
}

export function supportedSpan(utterance: Utterance, note: GlossEntry) {
  return utterance.spans.find(s =>
    (s.conceptKey ?? normalizePhraseKey(s.phrase)) === note.key &&
    s.start >= 0 && s.end > s.start && s.end <= utterance.text.length &&
    utterance.text.slice(s.start, s.end) === s.phrase);
}

/** Speech may revise away the first mention and recognize it again in a later turn.
 * Only fixed local definitions are safe to reuse with a different source sentence. */
export function anchoredNotes(speech: Utterance[], glosses: GlossEntry[], knownKeys: Set<string>, scripted = false) {
  const byId = new Map(speech.map(u => [u.id, u]));
  return glosses.flatMap(note => {
    if (knownKeys.has(note.key)) return [];
    let source = byId.get(note.utteranceId);
    if (!source || !supportedSpan(source, note)) {
      if (note.provider !== "mock" || !offlineLabels(note.phrase)) return [];
      source = speech.find(u => supportedSpan(u, note));
      if (!source) return [];
      note = { ...note, utteranceId: source.id, context: source.text };
    }
    return !scripted && source.isPartial && !note.provisional ? [{ ...note, provisional: true }] : [note];
  });
}

// Store a timestamp per stable prefix boundary. Rapid interim updates must not
// make an old phrase look new after an arbitrary number of transcript revisions.
type Observation = { text: string; arrivals: { end: number; at: number }[] };

function observe(last: Observation | undefined, text: string, at: number): Observation {
  if (last?.text === text) return last;
  const arrivals = last?.arrivals ?? [];
  let common = 0;
  if (last) {
    while (common < text.length && text[common] === last.text[common]) common++;
  }
  while (arrivals.length && arrivals.at(-1)!.end > common) {
    const suffix = arrivals.pop()!;
    if (common > (arrivals.at(-1)?.end ?? 0)) {
      arrivals.push({ end: common, at: suffix.at });
    }
  }
  if (text.length > common) arrivals.push({ end: text.length, at });
  return { text, arrivals };
}

/** Call once per transcript or note revision, and when a displayed cue expires.
 * The only clock is the local transcript arrival clock. Never infer acoustic latency. */
export class CueScheduler {
  private considered = new Set<string>();
  private current: PresentedCue | null = null;
  private lastShown = -Infinity;
  private observations = new Map<string, Observation>();
  private delays: number[] = [];
  stats: CueStats = EMPTY_CUE_STATS;

  update(
    speech: readonly Utterance[],
    notes: readonly GlossEntry[],
    frequency: CueFrequency,
    paused: boolean,
    now: number,
  ): PresentedCue | null {
    const recent = speech.slice(-2);
    this.observations = new Map(recent.map(u =>
      [u.id, observe(this.observations.get(u.id), u.text, now)]));
    const active = this.current;
    if (active) {
      const note = notes.find(n => n.id === active.id && n.key === active.key);
      const source = note && speech.find(u => u.id === note.utteranceId);
      const span = source && note && supportedSpan(source, note);
      if (frequency === "off" || paused || now - active.shownAt >= CUE_LIFETIME_MS ||
          !note?.cue || note.provisional || !source || !span ||
          (active.cue.kind === "meaning" && explainedBySpeaker(source.text, span.end))) {
        this.current = null;
      }
    }

    let winner: GlossEntry | undefined;
    let bestScore = -Infinity;
    let lag = 0;
    let candidates = 0;
    for (const note of notes) {
      if (!note.cue || note.provisional || this.considered.has(note.id)) continue;
      // Consume even while holding, off or cooling down. Never replay a backlog.
      this.considered.add(note.id);
      candidates++;
      if (paused || frequency === "off" || now - this.lastShown < MIN_INTERVAL_MS[frequency]) continue;
      if (note.salience === "incidental") continue;
      if (frequency === "essential" && note.salience === "supporting" && note.cue.kind === "meaning") continue;

      const utterance = recent.find(u => u.id === note.utteranceId);
      if (!utterance) continue;
      const span = supportedSpan(utterance, note);
      if (!span) continue;
      if (note.cue.kind === "meaning" && explainedBySpeaker(utterance.text, span.end)) continue;

      const observed = this.observations.get(utterance.id)?.arrivals.find(a => a.end >= span.end);
      const age = now - (observed?.at ?? now);
      if (age > MAX_AGE_MS) continue;
      const score = (note.salience === "central" ? 4 : 0) +
        (note.cue.kind === "meaning" ? 0 : 2) + (utterance === recent.at(-1) ? 1 : 0);
      if (score > bestScore) {
        winner = note;
        bestScore = score;
        lag = age;
      }
    }
    if (winner?.cue) {
      const { id, key, cue, phrase } = winner;
      this.current = { id, key, cue, phrase, shownAt: now };
      this.lastShown = now;
      this.delays.push(lag);
    }
    if (candidates) {
      const delays = [...this.delays].sort((a, b) => a - b);
      const percentile = (p: number) => delays[Math.ceil(delays.length * p) - 1] ?? null;
      this.stats = {
        shown: delays.length,
        skipped: this.stats.skipped + candidates - (winner ? 1 : 0),
        medianMs: percentile(0.5),
        p90Ms: percentile(0.9),
      };
    }
    return this.current;
  }
}
