import { useState } from "react";
import { Eye, EyeOff, ShieldCheck, X } from "lucide-react";
import { DEFAULT_API_KEYS } from "../lib/storage";
import type { ApiKeys } from "../types";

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

  if (!isOpen) return null;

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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-[#e7e5e0] bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#f0eee9] pb-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-900">API Keys &amp; Endpoints</h2>
            <p className="text-xs text-zinc-500">
              Bring your own OpenAI and/or Google Gemini keys to A/B any pipeline combination.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* OpenAI */}
          <div>
            <label className="flex items-center justify-between text-xs font-medium text-zinc-700">
              <span>
                OpenAI API Key{" "}
                <span className="font-normal text-zinc-400">(GPT-6 Luna / 5.4 Nano / Live Transcribe)</span>
              </span>
              {envProxy?.openai && !draft.openaiApiKey.trim() && (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                  Loaded from .env
                </span>
              )}
            </label>
            <div className="mt-1 flex gap-1.5">
              <input
                type={showOai ? "text" : "password"}
                value={draft.openaiApiKey}
                onChange={(e) => setDraft({ ...draft, openaiApiKey: e.target.value })}
                placeholder="sk-..."
                className="flex-1 rounded-lg border border-[#e2dfd8] bg-[#fcfbf9] px-3 py-2 font-mono-tabular text-xs text-zinc-800 focus:border-zinc-500 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowOai((v) => !v)}
                className="rounded-lg border border-[#e2dfd8] px-2.5 text-zinc-500 hover:bg-zinc-50"
                aria-label="Toggle OpenAI key visibility"
              >
                {showOai ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {/* Gemini */}
          <div>
            <label className="flex items-center justify-between text-xs font-medium text-zinc-700">
              <span>
                Google Gemini API Key{" "}
                <span className="font-normal text-zinc-400">(Gemini 3.5 Flash-Lite / 3.6 / 3.8 Flash)</span>
              </span>
              {envProxy?.gemini && !draft.geminiApiKey.trim() && (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                  Loaded from .env
                </span>
              )}
            </label>
            <div className="mt-1 flex gap-1.5">
              <input
                type={showGem ? "text" : "password"}
                value={draft.geminiApiKey}
                onChange={(e) => setDraft({ ...draft, geminiApiKey: e.target.value })}
                placeholder="AIza..."
                className="flex-1 rounded-lg border border-[#e2dfd8] bg-[#fcfbf9] px-3 py-2 font-mono-tabular text-xs text-zinc-800 focus:border-zinc-500 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowGem((v) => !v)}
                className="rounded-lg border border-[#e2dfd8] px-2.5 text-zinc-500 hover:bg-zinc-50"
                aria-label="Toggle Gemini key visibility"
              >
                {showGem ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {/* Optional Local Proxy Base URLs */}
          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="text-xs font-medium text-zinc-500 underline-offset-2 hover:text-zinc-800 hover:underline"
            >
              {showAdvanced ? "Hide" : "Show"} custom base URLs (for optional server/proxy.mjs)
            </button>
            {showAdvanced && (
              <div className="mt-2.5 space-y-2.5 rounded-lg border border-[#efede8] bg-[#faf9f6] p-3">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600">
                    OpenAI Base URL
                  </label>
                  <input
                    type="text"
                    value={draft.openaiBaseUrl}
                    onChange={(e) => setDraft({ ...draft, openaiBaseUrl: e.target.value })}
                    className="mt-1 w-full rounded-md border border-[#e2dfd8] bg-white px-2.5 py-1.5 font-mono-tabular text-xs text-zinc-700 focus:border-zinc-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600">
                    Gemini Base URL
                  </label>
                  <input
                    type="text"
                    value={draft.geminiBaseUrl}
                    onChange={(e) => setDraft({ ...draft, geminiBaseUrl: e.target.value })}
                    className="mt-1 w-full rounded-md border border-[#e2dfd8] bg-white px-2.5 py-1.5 font-mono-tabular text-xs text-zinc-700 focus:border-zinc-500 focus:outline-none"
                  />
                </div>
                <p className="text-[11px] text-zinc-500">
                  In local dev, keys in <code className="rounded bg-white px-1">.env</code> are automatically proxied by{" "}
                  <code className="rounded bg-white px-1">npm run dev</code> (no second terminal needed). Only override
                  these URLs if you deploy behind a custom gateway.
                </p>
              </div>
            )}
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-[#efede8] bg-[#faf9f6] p-2.5 text-[11px] text-zinc-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              Keys are stored strictly in your browser&apos;s <code className="font-mono-tabular">localStorage</code>{" "}
              and sent directly to OpenAI / Google APIs (or your own local proxy). Nothing is logged or persisted remotely.
            </span>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between border-t border-[#f0eee9] pt-3">
          <button
            type="button"
            onClick={handleClear}
            className="text-xs text-zinc-500 hover:text-rose-600"
          >
            Clear saved keys
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#e2dfd8] px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-lg bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
            >
              Save Keys
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
