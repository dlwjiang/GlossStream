import { useState } from "react";
import { Bookmark, Map as MapIcon, Search } from "lucide-react";
import { noteTitle, readNote } from "../lib/listener";
import type { GlossEntry, LangPref, Utterance } from "../types";
import { SpatialStage } from "./SpatialStage";
import { Button, ModalShell } from "./ui/DesignPrimitives";

interface Props {
  notes: GlossEntry[];
  utterances: Utterance[];
  phraseColorMap: Map<string, number>;
  saved: Set<string>;
  language: LangPref;
  onOpen: (note: GlossEntry) => void;
  onClose: () => void;
  onBackToLive: () => void;
}

export function Notebook({ notes, utterances, phraseColorMap, saved, language, onOpen, onClose, onBackToLive }: Props) {
  const [search, setSearch] = useState("");
  const [savedOnly, setSavedOnly] = useState(false);
  // New arrivals must never move the list under the reader's finger. Drop withdrawn
  // notes and allow unfinished text to settle without reordering the existing entries.
  const [snapshot] = useState(() => ({ utterances, ids: notes.map(n => n.id), phraseColorMap }));
  const [map, setMap] = useState(false);
  const byId = new Map(notes.map(n => [n.id, n]));
  const query = search.trim().toLowerCase();
  const filtered = snapshot.ids.flatMap(id => {
    const note = byId.get(id);
    if (!note || (savedOnly && !saved.has(id))) return [];
    const haystack = [note.phrase, note.canonicalEn, note.canonicalZh, note.gloss, ...(note.aliases ?? [])];
    return !query || haystack.some(s => s?.toLowerCase().includes(query)) ? [note] : [];
  });
  const complete = filtered.filter(n => n.status === "done");
  return (
    <ModalShell
      isOpen
      onClose={onClose}
      titleId="session-notes"
      title={map ? "Conversation map" : "Session notes"}
      subtitle={map ? "Explore the transcript as it was when you opened Notes." : "Tap a note to keep it open alongside the live transcript."}
      maxWidthClass={map ? "max-w-none" : "max-w-2xl"}
      bodyClassName={map ? "p-0" : "px-5 pb-4"}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" onClick={() => setMap(!map)} disabled={!map && !complete.length}>
            <MapIcon size={15} /> {map ? "Note list" : "View map"}
          </Button>
          <Button onClick={onBackToLive}>Back to live</Button>
        </div>
      }
    >
      {map ? (
        <div className="flex h-[61dvh] flex-col">
          <SpatialStage
            utterances={snapshot.utterances}
            glosses={complete}
            phraseColorMap={snapshot.phraseColorMap}
            displayLang={language}
          />
        </div>
      ) : (
        <>
          <div className="sticky top-0 flex flex-wrap items-center gap-2 bg-white py-3">
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-[var(--gs-border)] px-3 py-2">
              <Search size={15} />
              <input
                type="search"
                className="min-w-0 flex-1 text-sm"
                aria-label="Search notes"
                placeholder="Search notes"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </label>
            <Button active={savedOnly} aria-pressed={savedOnly} onClick={() => setSavedOnly(!savedOnly)}>
              <Bookmark size={14} /> Saved
            </Button>
          </div>
          {!filtered.length && <p className="py-7 text-center text-sm">No matching notes.</p>}
          {filtered.map(note => {
            const text = readNote(note, language);
            return (
              <button
                key={note.id}
                type="button"
                onClick={() => onOpen(note)}
                className="block w-full cursor-pointer border-t border-[var(--gs-border-subtle)] px-2 py-4 text-left break-words hover:bg-[var(--gs-surface-subtle)]"
              >
                <span className="flex items-center gap-2 font-semibold">
                  {saved.has(note.id) && <Bookmark size={15} fill="currentColor" aria-label="Saved" />}
                  {noteTitle(note, language)}
                  {language === "AUTO" && note.canonicalZh && note.canonicalZh !== note.phrase &&
                    <span lang="zh" className="font-normal">{note.canonicalZh}</span>}
                </span>
                <span className="mt-1 block text-[15px] text-[var(--gs-ink-muted)]">
                  {text.en && <span lang="en" className="block">{text.en}</span>}
                  {text.zh && <span lang="zh" className="block">{text.zh}</span>}
                  {!text.en && !text.zh && (note.status === "streaming" ? "Preparing note…" : "View in context")}
                </span>
              </button>
            );
          })}
        </>
      )}
    </ModalShell>
  );
}
