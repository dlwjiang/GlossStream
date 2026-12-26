interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [idx: number]: {
      isFinal: boolean;
      [alt: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

export function isWebSpeechSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export class WebSpeechStreamer {
  private rec: SpeechRecognitionLike | null = null;
  private active = false;

  start(options: {
    lang: string;
    onInterim: (text: string) => void;
    onFinal: (text: string) => void;
    onError: (msg: string) => void;
  }): void {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      options.onError("Browser Web Speech API is not supported in this browser (try Chrome/Edge or OpenAI/Gemini Audio).");
      return;
    }

    this.stop();
    const rec = new Ctor();
    rec.lang = options.lang || "zh-CN";
    rec.continuous = true;
    rec.interimResults = true;
    this.active = true;

    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const txt = res[0]?.transcript?.trim() ?? "";
        if (!txt) continue;
        if (res.isFinal) {
          options.onFinal(txt);
        } else {
          interim += (interim ? " " : "") + txt;
        }
      }
      if (interim) options.onInterim(interim);
    };

    rec.onerror = (ev) => {
      if (ev.error === "no-speech" || ev.error === "aborted") return;
      options.onError(`Web Speech error: ${ev.error}`);
    };

    rec.onend = () => {
      if (this.active) {
        try {
          rec.start();
        } catch {
          this.active = false;
          options.onError("Could not restart speech recognition. Try starting the mic again.");
        }
      }
    };

    this.rec = rec;
    try {
      rec.start();
    } catch {
      this.stop();
      options.onError("Could not start speech recognition. Check the microphone permission.");
    }
  }

  stop(): void {
    this.active = false;
    if (this.rec) {
      try {
        this.rec.stop();
      } catch {
        // ignore stop races
      }
      this.rec = null;
    }
  }
}
