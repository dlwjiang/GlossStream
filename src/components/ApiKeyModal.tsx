import { useState } from "react";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { DEFAULT_API_KEYS } from "../lib/storage";
import type { ApiKeys } from "../types";
import { Button, ModalShell, PillBadge } from "./ui/DesignPrimitives";

interface ApiKeyModalProps {
  isOpen: boolean;
  keys: ApiKeys;
  envProxy?: { openai: boolean; gemini: boolean };
  onSave: (next: ApiKeys) => void;
  onClose: () => void;
}

export function ApiKeyModal({ isOpen, keys, envProxy, onSave, onClose }: ApiKeyModalProps) {
  const [draft, setDraft] = useState<ApiKeys>(keys);
  const [showOai, setShowOai] = useState(false);
  const [showGem, setShowGem] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(
    keys.openaiBaseUrl !== DEFAULT_API_KEYS.openaiBaseUrl ||
      keys.geminiBaseUrl !== DEFAULT_API_KEYS.geminiBaseUrl,
  );

  const handleSave = () => {
    onSave({
      openaiApiKey: draft.openaiApiKey.trim(),
      geminiApiKey: draft.geminiApiKey.trim(),
      openaiBaseUrl: draft.openaiBaseUrl.trim() || DEFAULT_API_KEYS.openaiBaseUrl,
      geminiBaseUrl: draft.geminiBaseUrl.trim() || DEFAULT_API_KEYS.geminiBaseUrl,
    });
    onClose();
  };

  const handleClear = () => {
    const empty = { ...DEFAULT_API_KEYS };
    setDraft(empty);
    onSave(empty);
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      titleId="api-keys-title"
      eyebrow="Providers · Bring Your Own Key"
      title="API Keys & Endpoints"
      subtitle="Connect OpenAI and/or Google Gemini to A/B any live pipeline combination."
      maxWidthClass="max-w-lg"
      footer={
        <>
          <button
            type="button"
            onClick={handleClear}
            className="cursor-pointer text-[12px] font-medium text-[var(--gs-ink-3)] transition hover:text-[var(--gs-live)]"
          >
            Clear saved keys
          </button>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleSave}>
              Save Keys
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-4">
        {/* OpenAI */}
        <div>
          <label className="flex items-center justify-between gap-2 text-[12px] font-medium text-[var(--gs-ink-1)]">
            <span>
              OpenAI API Key{" "}
              <span className="font-normal text-[var(--gs-ink-3)]">
                (GPT-6 Luna / 5.4 Nano / Live Transcribe)
              </span>
            </span>
            {envProxy?.openai && !draft.openaiApiKey.trim() && (
              <PillBadge tone="ok" className="text-[10px]">
                Loaded from .env
              </PillBadge>
            )}
          </label>
          <div className="mt-1.5 flex gap-1.5">
            <input
              type={showOai ? "text" : "password"}
              value={draft.openaiApiKey}
              onChange={(e) => setDraft({ ...draft, openaiApiKey: e.target.value })}
              placeholder="sk-..."
              className="flex-1 rounded-[var(--gs-radius-md)] border border-[var(--gs-border)] bg-[var(--gs-surface)] px-3 py-2 font-mono-tabular text-[12px] text-[var(--gs-ink-1)] placeholder:text-[var(--gs-ink-4)] focus:border-[var(--gs-border-strong)] focus:outline-none"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowOai((v) => !v)}
              aria-label="Toggle OpenAI key visibility"
              className="h-auto px-2.5"
            >
              {showOai ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </Button>
          </div>
        </div>

        {/* Gemini */}
        <div>
          <label className="flex items-center justify-between gap-2 text-[12px] font-medium text-[var(--gs-ink-1)]">
            <span>
              Google Gemini API Key{" "}
              <span className="font-normal text-[var(--gs-ink-3)]">
                (Gemini 3.5 Flash-Lite / 3.6 / 3.8 Flash)
              </span>
            </span>
            {envProxy?.gemini && !draft.geminiApiKey.trim() && (
              <PillBadge tone="ok" className="text-[10px]">
                Loaded from .env
              </PillBadge>
            )}
          </label>
          <div className="mt-1.5 flex gap-1.5">
            <input
              type={showGem ? "text" : "password"}
              value={draft.geminiApiKey}
              onChange={(e) => setDraft({ ...draft, geminiApiKey: e.target.value })}
              placeholder="AIza..."
              className="flex-1 rounded-[var(--gs-radius-md)] border border-[var(--gs-border)] bg-[var(--gs-surface)] px-3 py-2 font-mono-tabular text-[12px] text-[var(--gs-ink-1)] placeholder:text-[var(--gs-ink-4)] focus:border-[var(--gs-border-strong)] focus:outline-none"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowGem((v) => !v)}
              aria-label="Toggle Gemini key visibility"
              className="h-auto px-2.5"
            >
              {showGem ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </Button>
          </div>
        </div>

        {/* Optional Local Proxy Base URLs */}
        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="cursor-pointer text-[12px] font-medium text-[var(--gs-ink-3)] underline-offset-2 transition hover:text-[var(--gs-ink-1)] hover:underline"
          >
            {showAdvanced ? "Hide" : "Show"} custom base URLs (for optional gateway / proxy)
          </button>
          {showAdvanced && (
            <div className="mt-2.5 space-y-2.5 rounded-[var(--gs-radius-md)] border border-[var(--gs-border-subtle)] bg-[var(--gs-surface-subtle)] p-3">
              <div>
                <label className="block text-[11px] font-medium text-[var(--gs-ink-2)]">
                  OpenAI Base URL
                </label>
                <input
                  type="text"
                  value={draft.openaiBaseUrl}
                  onChange={(e) => setDraft({ ...draft, openaiBaseUrl: e.target.value })}
                  className="mt-1 w-full rounded-[var(--gs-radius-sm)] border border-[var(--gs-border)] bg-[var(--gs-surface)] px-2.5 py-1.5 font-mono-tabular text-[12px] text-[var(--gs-ink-1)] focus:border-[var(--gs-border-strong)] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[var(--gs-ink-2)]">
                  Gemini Base URL
                </label>
                <input
                  type="text"
                  value={draft.geminiBaseUrl}
                  onChange={(e) => setDraft({ ...draft, geminiBaseUrl: e.target.value })}
                  className="mt-1 w-full rounded-[var(--gs-radius-sm)] border border-[var(--gs-border)] bg-[var(--gs-surface)] px-2.5 py-1.5 font-mono-tabular text-[12px] text-[var(--gs-ink-1)] focus:border-[var(--gs-border-strong)] focus:outline-none"
                />
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--gs-ink-3)]">
                In local dev, keys in{" "}
                <code className="rounded bg-[var(--gs-surface)] px-1 font-mono-tabular">.env</code>{" "}
                are automatically proxied by{" "}
                <code className="rounded bg-[var(--gs-surface)] px-1 font-mono-tabular">
                  npm run dev
                </code>
                . Only override these URLs behind a custom gateway.
              </p>
            </div>
          )}
        </div>

        <div className="flex items-start gap-2.5 rounded-[var(--gs-radius-md)] border border-[var(--gs-border-subtle)] bg-[var(--gs-surface)] p-3 text-[11.5px] leading-relaxed text-[var(--gs-ink-2)]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gs-ok)]" />
          <span>
            Keys entered here are stored in this browser&apos;s{" "}
            <code className="font-mono-tabular text-[11px] text-[var(--gs-ink-1)]">
              localStorage
            </code>{" "}
            and sent to the configured endpoints. Cloud providers can receive audio, transcript
            excerpts and requests for explanations. Their data policies apply.
          </span>
        </div>
      </div>
    </ModalShell>
  );
}
