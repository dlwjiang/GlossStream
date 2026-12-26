import {
  Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type ReactNode,
} from "react";
import {
  ArrowDown, ArrowRight, Bookmark, BookOpen, Check, ChevronRight,
  CornerDownRight, Keyboard, Play, RotateCcw, Square, X,
} from "lucide-react";
import {
  type ListeningView, normalizePhraseKey, type ApiKeys, type CueFrequency,
  type GlossEntry, type LangPref, type MetaPromptConfig, type PipelineConfig,
  type TelemetryEvent, type Utterance,
} from "../types";
import { groupUtterancesIntoParagraphs } from "../lib/spatialCallouts";
import type { DemoScript } from "../lib/demoFixtures";
import { getGlossColor } from "../lib/glossColors";
import {
  anchoredNotes, CueScheduler, CUE_LIFETIME_MS, inputDestinations, translatedTitle, readNote, speechLocale,
  type CueStats, type PresentedCue,
} from "../lib/listener";
import { buildHelpContext, requestListenerHelp, shorterExplanation, type ListenerHelp } from "../lib/listenerHelp";
import { SampleControls } from "./SampleControls";
import { SpatialStage } from "./SpatialStage";
import { Notebook } from "./Notebook";
import { Button, IconButton } from "./ui/DesignPrimitives";

interface Props {
  utterances: Utterance[];
  glosses: GlossEntry[];
  knownKeys: Set<string>;
  phraseColorMap: Map<string, number>;
  metaPrompt: MetaPromptConfig;
  frequency: CueFrequency;
  language: LangPref;
  room: boolean;
  obscured: boolean;
  demo: boolean;
  config: PipelineConfig;
  apiKeys: ApiKeys;
  onTelemetry: (event: Omit<TelemetryEvent, "timestamp">) => void;
  onCueStats: (stats: CueStats) => void;
  onKnown: (key: string) => void;
  isMicActive: boolean;
  isUploading: boolean;
  isDemoStreaming: boolean;
  isSimulating: boolean;
  view: ListeningView;
  onSample: (text: string) => void;
  onLoadFullTranscript: () => void;
  onOpenPipeline: () => void;
  onToggleSimulate: () => void;
  onDemo: (script?: DemoScript) => void;
  onSubmitText: (text: string) => void;
}

function Bilingual({ text, lang }: { text: ListenerHelp; lang: LangPref }) {
  return (
    <>
      {lang !== "ZH" && text.en && <span lang="en" className="block">{text.en}</span>}
      {lang !== "EN" && text.zh && <span lang="zh" className="block">{text.zh}</span>}
    </>
  );
}

function EntryForm({ submit }: { submit: Props["onSubmitText"] }) {
  const [draft, setDraft] = useState("");
  return (
    <form className="listen-form" onSubmit={e => {
      e.preventDefault();
      if (!draft.trim()) return;
      submit(draft.trim());
      setDraft("");
    }}>
      <Keyboard size={16} aria-hidden />
      <input
        type="text" aria-label="Add a sentence to the transcript"
        placeholder="Type a sentence in English or 中文"
        className="min-w-0 flex-1"
        value={draft} onChange={e => setDraft(e.target.value)}
      />
      <IconButton type="submit" size="sm" label="Add to transcript" disabled={!draft.trim()}>
        <ArrowRight size={16} />
      </IconButton>
    </form>
  );
}

function Welcome({ onDemo, onSubmitText, onSample, metaPrompt, language, config, onLoadFullTranscript, onOpenPipeline }: Props) {
  const { audio, text } = inputDestinations(config);
  const browserMic = config.asrProvider === "webspeech" || config.asrProvider === "simulator";
  const chinese = language === "ZH";
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="editorial-scroll flex h-full flex-col items-center overflow-y-auto px-5">
      <div className="my-auto flex w-full max-w-[590px] flex-col items-center py-5 text-center sm:py-7">
        <h1 className="font-editorial text-[clamp(40px,5.2vw,64px)] leading-[1.06] tracking-[-0.025em]">
          Follow the conversation.
        </h1>
        <p className="mt-3 max-w-[410px] text-[16px] leading-relaxed text-[var(--gs-ink-muted)]">
          See terms explained as you listen. Tap a highlighted phrase for more.
        </p>
        <div className="my-4 w-full max-w-[492px] text-left sm:my-6">
          <p lang={chinese ? "zh" : "en"} className="text-[19px] leading-[1.65] sm:text-[21px]">
            {chinese ? "“我们的营收翻了一番，" : "“Our revenue doubled, but "}
            <button type="button" className="listen-term is-current" aria-expanded={expanded}
              onClick={() => setExpanded(v => !v)}>{chinese ? "实际增幅" : "in real terms"}</button>
            {chinese ? "却很小。”" : " we barely grew.”"}
          </p>
          <button type="button" className="listen-cue mt-4" aria-expanded={expanded}
            onClick={() => setExpanded(v => !v)}>
            <span>
              <span className="listen-caption"><CornerDownRight size={14} /> {chinese ? "实际增幅" : "In real terms"}</span>
              <Bilingual lang={language} text={expanded
                ? { en: "Prices rose too. After accounting for that, the business grew very little.",
                    zh: "物价也涨了。扣除这部分影响后，营收其实只增加了一点。" }
                : { en: "Growth after adjusting for price changes.", zh: "扣除物价变动后的增长。" }} />
            </span>
            {expanded ? <X size={16} /> : <ChevronRight size={17} />}
          </button>
        </div>
        <SampleControls onDemo={onDemo} onSubmitText={onSample} language={language}
          metaPrompt={metaPrompt} textDestination={text} onLoadFullTranscript={onLoadFullTranscript} />
        <div className="mt-4 w-full max-w-[460px]">
          <EntryForm submit={onSubmitText} />
          <p className="mt-3 text-[13px] leading-relaxed text-[var(--gs-ink-muted)]">
            The mic uses {audio}{browserMic && ` (${speechLocale(config, globalThis.navigator?.language ?? "")})`}. {text
              ? "Live transcripts and typed text go to " + text + "."
              : "Notes use a limited on-device glossary."}{" "}
            <button type="button" className="cursor-pointer underline underline-offset-2" onClick={onOpenPipeline}>Change providers</button>
          </p>
        </div>
      </div>
    </div>
  );
}

function joinSpeech(previous: string, next: string) {
  if (!previous || /\s$/.test(previous) || /^[\s,;.!?，。；：！？、]/.test(next)) return "";
  if (/[\u3000-\u9fff\uff00-\uffef]$/.test(previous) && /^[\u3000-\u9fff\uff00-\uffef]/.test(next)) return "";
  return " ";
}

/** Never substitute glyphs or change font metrics while someone is reading. */
export function speechNodes(
  u: Utterance, byKey: Map<string, GlossEntry>, activeKey: string | undefined,
  room: boolean, select: (note: GlossEntry) => void,
): ReactNode {
  const nodes: ReactNode[] = [];
  let end = 0;
  for (const span of [...u.spans].sort((a, b) => a.start - b.start)) {
    const key = span.conceptKey ?? normalizePhraseKey(span.phrase);
    const entry = byKey.get(key);
    if (!entry || (room && key !== activeKey) || span.start < end || span.end <= span.start || span.end > u.text.length ||
        u.text.slice(span.start, span.end) !== span.phrase) continue;
    nodes.push(u.text.slice(end, span.start));
    const current = activeKey === key;
    nodes.push(room
      ? <span key={span.start} className="listen-term is-current">{span.phrase}</span>
      : <button
          key={span.start}
          type="button"
          className={current ? "listen-term is-current" : "listen-term"}
          data-phrase-key={key}
          onClick={() => select(entry)}
          title="Open explanation"
        >{span.phrase}</button>);
    end = span.end;
  }
  nodes.push(u.text.slice(end));
  return nodes;
}

interface HelpState {
  context: string;
  entry?: GlossEntry;
  answer?: ListenerHelp;
  error?: boolean;
}

export function ListeningStage(props: Props) {
  const {
    utterances, glosses, knownKeys, phraseColorMap, language, frequency, room, config, apiKeys,
    isMicActive, isUploading, isDemoStreaming, isSimulating, demo, onKnown, onTelemetry, onCueStats,
  } = props;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [help, setHelp] = useState<HelpState | null>(null);
  const [saved, setSaved] = useState<Set<string>>(() => new Set());
  const [review, setReview] = useState(false);
  const [composer, setComposer] = useState(false);
  const [following, setFollowing] = useState(true);
  const [cue, setCue] = useState<PresentedCue | null>(null);
  const [scheduler] = useState(() => new CueScheduler());
  const request = useRef<AbortController | null>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const details = useRef<HTMLDivElement>(null);
  const catchButton = useRef<HTMLButtonElement>(null);
  const [background, setBackground] = useState(false);
  const populated = utterances.length > 0;

  const cards = props.view === "cards" && !room;
  const grounded = useMemo(() => anchoredNotes(utterances, glosses, knownKeys, demo),
    [utterances, glosses, knownKeys, demo]);
  const notes = useMemo(() => grounded.filter(n => !n.provisional), [grounded]);
  const cardNotes = useMemo(() => cards
    ? grounded.filter(n => !n.provisional || (n.canonicalEn && n.canonicalZh))
    : notes, [cards, grounded, notes]);
  const byKey = useMemo(() => new Map(notes.map(n => [n.key, n])), [notes]);
  const selected = cardNotes.find(n => n.id === selectedId);
  const holding = !room && (!!selected || !!help);
  const paused = cards || holding || !following || background || review || composer || props.obscured;
  const active = !paused && frequency !== "off" && cue ? byKey.get(cue.key) : undefined;
  const activeKey = room ? active?.key : selected?.key ?? active?.key;
  const blocks = useMemo(() => groupUtterancesIntoParagraphs(utterances), [utterances]);
  const provider = demo ? "mock" : config.glosserProvider;
  const providerLabel = provider === "mock" ? "On device" : provider === "openai" ? "OpenAI" : "Gemini";

  useEffect(() => {
    const changed = () => setBackground(document.hidden);
    changed();
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, []);

  useLayoutEffect(() => {
    const now = Date.now();
    const current = scheduler.update(utterances, notes, frequency, paused || document.hidden, now);
    setCue(current);
    onCueStats(scheduler.stats);
    if (!current) return;
    const timer = setTimeout(() => setCue(null), Math.max(0, current.shownAt + CUE_LIFETIME_MS - now));
    return () => clearTimeout(timer);
  }, [scheduler, utterances, notes, frequency, paused, onCueStats]);

  useLayoutEffect(() => {
    const el = transcript.current;
    if (!el || !following) return;
    el.scrollTop = el.scrollHeight;
  }, [utterances, following, room, holding, composer, cards]);

  useEffect(() => {
    const el = transcript.current;
    if (!el || !following) return;
    const resize = new ResizeObserver(() => { el.scrollTop = el.scrollHeight; });
    resize.observe(el);
    if (el.firstElementChild) resize.observe(el.firstElementChild);
    return () => resize.disconnect();
  }, [following, populated, cards]);

  const closeHelp = useCallback(() => {
    request.current?.abort();
    setHelp(null);
    setSelectedId(null);
  }, []);

  function live() {
    closeHelp();
    setFollowing(true);
    setReview(false);
    setComposer(false);
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
    catchButton.current?.focus({ preventScroll: true });
  }

  const select = useCallback((note: GlossEntry) => {
    closeHelp();
    setComposer(false);
    setReview(false);
    setSelectedId(note.id);
  }, [closeHelp]);

  function ask(context: string, entry?: GlossEntry) {
    if (!context) return;
    request.current?.abort();
    const ac = new AbortController();
    request.current = ac;
    setComposer(false);
    if (!entry) setSelectedId(null);
    setHelp({ context, entry });
    const timeout = setTimeout(() => {
      ac.abort();
      setHelp({ context, entry, error: true });
    }, 12_000);
    ac.signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
    void requestListenerHelp({
      entry, context, lang: language, apiKeys, onTelemetry,
      config: demo ? { ...config, glosserProvider: "mock" } : config,
      signal: ac.signal,
    }).then(answer => {
      if (!ac.signal.aborted) setHelp({ context, entry, answer });
    }).catch(() => {
      if (!ac.signal.aborted) setHelp({ context, entry, error: true });
    }).finally(() => clearTimeout(timeout));
  }

  useEffect(() => {
    closeHelp();
    setReview(false);
    setComposer(false);
    if (room) setFollowing(true);
    return () => request.current?.abort();
  }, [room, config, demo, closeHelp]);

  useEffect(() => {
    // Re-render a held definition in place when the listener switches languages.
    request.current?.abort();
    setHelp(null);
  }, [language]);

  useLayoutEffect(() => setFollowing(true), [cards]);

  useEffect(() => {
    if (selectedId && !selected) closeHelp();
  }, [selectedId, selected]);

  useLayoutEffect(() => {
    if (holding && !review) {
      details.current?.focus({ preventScroll: true });
      if (details.current) details.current.scrollTop = 0;
    }
  }, [holding, selectedId, help?.context, review]);

  useEffect(() => {
    if (!holding || review) return;
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && details.current?.contains(e.target as Node)) live();
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [holding, review]);

  // Microphone level updates should not re-render the entire transcript.
  const paragraphs = useMemo(() => cards ? null : blocks.map(group => (
    <p key={group[0].id}>
      {group.map((u, i) => (
        <Fragment key={u.id}>
          {i > 0 && joinSpeech(group[i - 1].text, u.text)}
          <span data-utt-clause={u.id}>
            {speechNodes(u, byKey, activeKey, room, select)}
          </span>
        </Fragment>
      ))}
    </p>
  )), [blocks, byKey, activeKey, room, select, cards]);

  if (!populated && !room && !isMicActive && !isDemoStreaming && !isSimulating && !isUploading) return <Welcome {...props} />;
  if (!populated) {
    return (
      <div className="m-auto w-full max-w-lg px-6 text-center">
        <h1 className="font-editorial text-4xl">{isMicActive ? "Listening…" : room ? "Ready to listen" : "Starting…"}</h1>
      </div>
    );
  }

  const noteText = selected && readNote(selected, language);
  const quoteOnly = selected && provider === "mock" && !shorterExplanation(selected, language);
  const isSaved = !!selected && saved.has(selected.id);
  const helpText = help?.answer;
  const helpHint = provider === "mock"
    ? "Uses a local explanation or the speaker’s words"
    : "Sends a short excerpt to " + providerLabel + ". Your request stays out of the transcript.";
  return (
    <section className="gs-stage-paper listen-stage" data-room={room} data-holding={holding} data-frequency={cards ? "off" : frequency}>
      {cards ? (
        <SpatialStage utterances={utterances} glosses={cardNotes} phraseColorMap={phraseColorMap}
          displayLang={language}
          live={{ following, onFollowingChange: setFollowing, onOpen: select, activeKey, holding }} />
      ) : (
      <div className="relative min-h-0">
        <div
          ref={transcript}
          tabIndex={room ? -1 : 0}
          role="region"
          aria-label="Transcript"
          data-transcript-stage
          onScroll={e => {
            const { scrollTop, clientHeight, scrollHeight } = e.currentTarget;
            setFollowing(room || scrollHeight - scrollTop - clientHeight <= 10);
          }}
          className="listen-transcript editorial-scroll"
        >
          <div className="listen-copy">{paragraphs}</div>
        </div>
      </div>
      )}

      <div className="listen-slot editorial-scroll">
        <div className="listen-width">
          {holding ? (
            <div ref={details} tabIndex={-1} role="region" aria-label="Held explanation" className="listen-details editorial-scroll">
              <div className="listen-detail-header flex items-center justify-between gap-2">
                <h2 className="min-w-0 break-words text-[17px] font-semibold">
                  {selected ? translatedTitle(selected, language) : "Catch me up"}
                </h2>
                <Button size="sm" variant="secondary" onClick={live}>Back to live <ArrowDown size={13} /></Button>
              </div>
              <div className="my-2 space-y-1 text-[16px] leading-relaxed" role="status" aria-atomic="true">
                {help ? (
                  help.error ? (
                    <div>Couldn’t load an explanation.{" "}
                      <button className="cursor-pointer underline" onClick={() => ask(help.context, help.entry)}>Try again</button>
                    </div>
                  ) : helpText?.excerpt ? (
                    <>
                      <div className="listen-caption">Speaker’s words</div>
                      <blockquote>{helpText.excerpt}</blockquote>
                    </>
                  ) : helpText ? <Bilingual lang={language} text={helpText} />
                    : <p>Preparing a short explanation…</p>
                ) : selected && noteText && (noteText.en || noteText.zh) ? (
                  <Bilingual lang={language} text={noteText} />
                ) : selected?.cue ? (
                  <>
                    <Bilingual lang={language} text={selected.cue} />
                    {selected.status === "streaming" &&
                      <p className="text-[13px] text-[var(--gs-ink-muted)]">Preparing full note…</p>}
                  </>
                ) : (
                  <p>{selected?.status === "streaming" ? "Preparing note…" :
                    selected?.status === "error" ? "Couldn’t load the note. Check your provider settings." :
                    "No explanation available in this language."}</p>
                )}
              </div>
              {selected?.provisional && <p className="text-sm text-[var(--gs-ink-muted)]">Checking speech…</p>}
              {selected && !selected.provisional && (
                <div className="flex flex-wrap items-center gap-1">
                  <Button size="sm" variant="secondary" title={helpHint}
                    onClick={() => {
                      if (!help) return ask(selected.context, selected);
                      request.current?.abort();
                      setHelp(null);
                    }}>
                    {help ? "Full note" : quoteOnly ? "In context" : "Simpler"}
                  </Button>
                  <Button size="sm" variant="ghost" active={isSaved} aria-pressed={isSaved}
                    title="Save in this session" onClick={() => setSaved(previous => {
                      const next = new Set(previous);
                      if (isSaved) next.delete(selected.id);
                      else next.add(selected.id);
                      return next;
                    })}>
                    <Bookmark size={14} fill={isSaved ? "currentColor" : "none"} />
                    {isSaved ? "Saved" : "Save"}
                  </Button>
                  <Button size="sm" variant="ghost" title="Hide for this session. Restore from Known."
                    onClick={() => { onKnown(selected.key); live(); }}>
                    <Check size={14} /> I know this
                  </Button>
                </div>
              )}
              <details className="mt-2 text-[13px] leading-relaxed text-[var(--gs-ink-muted)]" key={selected?.id ?? help?.context}>
                <summary className="cursor-pointer">Source transcript</summary>
                <p className="mt-1 whitespace-pre-wrap">{help?.context ?? selected?.context}</p>
              </details>
            </div>
          ) : active && cue ? (
            room ? (
              <div className="listen-cue">
                <div><div className="listen-caption">{translatedTitle(active, language)}</div>
                  <Bilingual lang={language} text={cue.cue} />
                </div>
              </div>
            ) : (
              <button type="button" className="listen-cue" onClick={() => select(active)}>
                <span>
                  <span className="listen-caption">
                    <CornerDownRight size={15} style={{ color: getGlossColor(phraseColorMap.get(active.key) ?? 0).dot }} />
                    {translatedTitle(active, language)}
                  </span>
                  <Bilingual lang={language} text={cue.cue} />
                </span>
                <ChevronRight size={17} />
              </button>
            )
          ) : null}
        </div>
      </div>

      {!room && (
        <div className="listen-tools listen-width">
          {!following && !holding && (
            <Button size="sm" variant="primary" onClick={live}>
              <ArrowDown size={14} /> Jump to live
            </Button>
          )}
          <Button ref={catchButton} title={helpHint} aria-describedby="help-disclosure"
            onClick={() => ask(buildHelpContext(utterances))}>
            <RotateCcw size={15} /> Catch me up
          </Button>
          <Button variant="ghost" disabled={!notes.length} onClick={() => setReview(true)}>
            <BookOpen size={15} /> Notes {notes.length || ""}
          </Button>
          <div className="ml-auto flex flex-wrap items-center gap-1">
            {isDemoStreaming ? (
              <>
                <Button variant="ghost" onClick={props.onLoadFullTranscript}>Full transcript</Button>
                <Button variant="danger-soft" onClick={() => props.onDemo()}><Square size={12} /> Stop demo</Button>
              </>
            ) : isSimulating ? (
              <Button variant="danger-soft" onClick={props.onToggleSimulate}><Square size={12} /> Stop simulation</Button>
            ) : !isMicActive && !isUploading && (
              <>
                <IconButton label="Add a sentence" active={composer}
                  onClick={() => { closeHelp(); setComposer(!composer); }}><Keyboard size={16} /></IconButton>
                <SampleControls compact language={language} metaPrompt={props.metaPrompt}
                  onDemo={props.onDemo} onLoadFullTranscript={props.onLoadFullTranscript}
                  onSubmitText={props.onSample} textDestination={inputDestinations(config).text} />
                {demo && <Button variant="ghost" title="Start a fresh sample session" onClick={() => props.onDemo()}>
                  <Play size={13} /> Replay
                </Button>}
              </>
            )}
          </div>
          <p id="help-disclosure" className="w-full text-[12px] leading-snug text-[var(--gs-ink-muted)]">
            {demo ? "Demo transcript and notes run on this device." :
              provider === "mock" ? "Notes use a limited on-device glossary." :
              "Catch me up and Simpler send a short excerpt to " + providerLabel + "."}
            {!demo && <>{" "}<button type="button" className="cursor-pointer underline underline-offset-2"
              onClick={props.onOpenPipeline}>Change providers</button></>}
          </p>
          {composer && (
            <>
              {demo && <p className="w-full text-xs">Adding a sentence starts a new session.</p>}
              {inputDestinations(config).text && <p className="w-full text-xs">
                Typed text goes to {inputDestinations(config).text}.
              </p>}
              <EntryForm submit={text => { props.onSubmitText(text); setComposer(false); }} />
            </>
          )}
        </div>
      )}
      {review && !room && <Notebook
        notes={notes} utterances={utterances} phraseColorMap={phraseColorMap}
        saved={saved} language={language} onOpen={select} onClose={() => setReview(false)} onBackToLive={live}
      />}
    </section>
  );
}
