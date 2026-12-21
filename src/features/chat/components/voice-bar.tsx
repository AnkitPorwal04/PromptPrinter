"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { m, useReducedMotion } from "framer-motion";
import { Check, Loader2, SkipForward, X } from "lucide-react";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import type { MascotState } from "@/shared/brand/mascot-states";
import { VoiceWaveform, type VoiceMode } from "@/features/chat/components/voice-waveform";
import { useMicAnalyser } from "@/features/chat/hooks/use-mic-analyser";
import { useSpeechRecognition } from "@/features/chat/hooks/use-speech-recognition";
import { MAX_USER_MESSAGE_CHARS } from "@/shared/lib/chat-limits";
import { useVisualViewportInset } from "@/features/chat/hooks/use-visual-viewport-inset";
import { useLocale, useT } from "@/shared/i18n/provider";
import { LOCALE_TAGS } from "@/shared/i18n/locales";
import { WordStream } from "@/features/chat/components/word-stream";
import { pickVoice } from "@/features/chat/lib/pick-voice";

/** Silence after a committed phrase before the turn is sent on its own. */
const AUTO_SEND_SILENCE_MS = 1500;

/** The bar knows no pause state (no mute switch), only the loop. "paused" shows the wave only if recognition has failed. */
type SpokenMode = Extract<VoiceMode, "listening" | "thinking" | "speaking">;

const MASCOT_FOR_MODE: Record<SpokenMode, MascotState> = {
  listening: "listening",
  thinking: "thinking",
  speaking: "explaining",
};

/**
 * The voice bar: recording happens inline, right where the composer normally
 * sits. Unlike the fullscreen voice mode this replaces, the transcript above
 * stays visible and scrollable the whole time — this is a mode of the
 * composer, not a separate screen.
 *
 * The three states are a loop — listening → thinking → speaking → listening —
 * and each one owns different hardware:
 *
 *   listening  mic analyser drives the waveform, recogniser builds the
 *              transcript, a pause of AUTO_SEND_SILENCE_MS sends the turn
 *   thinking   recogniser off (it must not transcribe Finn), request in flight
 *   speaking   speech synthesis reads the reply; its word-boundary events push
 *              the waveform, since the API exposes no audio to analyse
 *
 * State is communicated only through Finn's pose and the waveform's motion
 * (see MASCOT_FOR_MODE and VoiceWaveform's per-mode "feel") rather than a
 * status label — STATUS_FOR_MODE exists purely for the sr-only live region.
 */
export function VoiceBar({
  onClose,
  onSubmit,
  onRevokeConsent,
  lang: langOverride,
}: {
  onClose: () => void;
  /** Withdraws the consent to speech recognition and closes voice mode. */
  onRevokeConsent?: () => void;
  /** Sends the spoken turn and resolves with Finn's reply (null if it failed). */
  onSubmit: (text: string) => Promise<string | null>;
  /** Recognition and speech-output language; without it the app's language. */
  lang?: string;
}) {
  const t = useT();
  const locale = useLocale();
  const lang = langOverride ?? LOCALE_TAGS[locale].speech;
  /** Screen-reader-only equivalent of what the mascot pose + waveform motion show sighted users. */
  const statusForMode: Record<SpokenMode, string> = {
    listening: t.voice.statusListening,
    thinking: t.voice.statusThinking,
    speaking: t.voice.statusSpeaking,
  };
  const [mode, setMode] = useState<SpokenMode>("listening");
  const [reply, setReply] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const reducedMotion = useReducedMotion() ?? false;
  // QA finding K-1 (chat-composer.tsx): keeps the bar pinned above an
  // on-screen keyboard rather than floating mid-screen, same as the composer
  // it replaces.
  const keyboardInset = useVisualViewportInset();

  const listening = mode === "listening";
  const { final, interim, supported, error: sttError, reset } = useSpeechRecognition({
    active: listening,
    lang,
  });
  // A failed recognition doesn't restart (use-speech-recognition.ts), listening is over: the microphone goes off (otherwise the
  // recording indicator keeps glowing), the wave stands still, Finn is dejected, and the message appears in the bar. What was already
  // spoken can still be sent; the next listening tries again.
  const recognitionFailed = sttError !== null;
  const ended = listening && recognitionFailed;
  const mic = useMicAnalyser(!recognitionFailed);

  // Drive for the synthetic waveform states. Mutated from an animation frame
  // rather than React state: it changes every frame and nothing re-renders on it.
  const energyRef = useRef(0);
  const speechPulseRef = useRef(0);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  // Maintains `energyRef`: a decaying impulse per spoken word while Finn talks,
  // a low steady hum while he thinks, nothing otherwise.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      const currentMode = modeRef.current;
      if (currentMode === "speaking") {
        // Each word boundary tops this up; between words it falls back towards
        // a floor so the row keeps moving through a long sentence.
        const decayed = energyRef.current - dt * 1.9;
        energyRef.current = Math.max(0.42, Math.min(1, Math.max(decayed, speechPulseRef.current)));
        speechPulseRef.current = Math.max(0, speechPulseRef.current - dt * 3.2);
      } else if (currentMode === "thinking") {
        energyRef.current = 0.62;
      } else {
        energyRef.current = 0;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const spokenText = useMemo(() => `${final} ${interim}`.trim(), [final, interim]);

  // ── sending ─────────────────────────────────────────────────────────────
  // Held in a ref so the silence timer can call the latest version without
  // being torn down and restarted every time a word arrives.
  const submitRef = useRef<(text: string) => void>(() => {});

  const speak = useCallback(
    (text: string) => {
      const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
      if (!synth || !text.trim()) {
        setMode("listening");
        return;
      }
      // Reading a full prompt aloud, code block and all, is unbearable; voice
      // mode answers with the prose and leaves the artefact on screen.
      const spoken = text.replace(/```[\s\S]*?```/g, ` … ${t.voice.promptWrittenDown} `);
      const utterance = new SpeechSynthesisUtterance(spoken.slice(0, 4000));
      utterance.lang = lang;
      const voice = pickVoice(synth.getVoices(), lang);
      if (voice) utterance.voice = voice;
      utterance.rate = 1.02;
      utterance.pitch = 1.02;
      // The only real signal the API gives about its own output. One impulse
      // per word is enough to make the waveform track the rhythm of the speech.
      utterance.onboundary = () => {
        speechPulseRef.current = 1;
      };
      utterance.onend = () => setMode("listening");
      utterance.onerror = () => setMode("listening");
      synth.cancel();
      synth.speak(utterance);
      setMode("speaking");
    },
    [lang, t.voice.promptWrittenDown]
  );

  const submit = useCallback(
    (text: string) => {
      const trimmed = text.trim().slice(0, MAX_USER_MESSAGE_CHARS);
      if (!trimmed) return;
      setMode("thinking");
      setSendError(null);
      setReply("");
      void onSubmit(trimmed).then(
        (answer) => {
          reset();
          if (answer && answer.trim()) {
            setReply(answer);
            speak(answer);
          } else {
            setSendError(t.voice.emptyReply);
            setMode("listening");
          }
        },
        () => {
          reset();
          setSendError(t.voice.sendFailed);
          setMode("listening");
        }
      );
    },
    [onSubmit, reset, speak, t.voice.emptyReply, t.voice.sendFailed]
  );
  useEffect(() => {
    submitRef.current = submit;
  }, [submit]);

  // Auto-send after a pause. Keyed on the transcript itself, so every new word
  // restarts the clock and the turn only goes out once the user has actually
  // stopped talking. `interim` being non-empty means a phrase is still forming,
  // so the timer only runs on settled text.
  useEffect(() => {
    if (mode !== "listening") return;
    if (!final.trim() || interim.trim()) return;
    const t = window.setTimeout(() => submitRef.current(final), AUTO_SEND_SILENCE_MS);
    return () => window.clearTimeout(t);
  }, [final, interim, mode]);

  // ── lifecycle ───────────────────────────────────────────────────────────
  const stopSpeaking = useCallback(() => {
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, []);

  const close = useCallback(() => {
    stopSpeaking();
    onClose();
  }, [onClose, stopSpeaking]);

  // The bar is only ever mounted while voice mode is on (chat.tsx swaps it in
  // for the composer), so mount/unmount stands in for open/close: nothing to
  // reset on the way in, but speechSynthesis is global and outlives the
  // component, so it must be told to stop on the way out or Finn keeps
  // talking to a composer that has already gone back to text.
  useEffect(() => stopSpeaking, [stopSpeaking]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const transcriptRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = transcriptRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [spokenText, reply]);

  const hardwareError = mic.error ?? sttError;
  const blocker = !supported
    ? t.voice.unsupported
    : hardwareError
      ? t.voice.errors[hardwareError]
      : sendError;

  const primaryDisabled = mode === "thinking" || (mode === "listening" && !spokenText.trim());
  const primaryLabel = mode === "speaking" ? t.voice.skip : t.voice.submit;
  function primaryAction() {
    if (mode === "speaking") {
      stopSpeaking();
      setMode("listening");
    } else if (mode === "listening") {
      submit(spokenText);
    }
  }

  return (
    <m.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      style={keyboardInset > 0 ? { bottom: keyboardInset } : undefined}
      className="sticky bottom-0 z-10 -mb-4 bg-linear-to-t from-background via-background to-background/0 pb-4 pt-5"
    >
      {/* The accessible announcement of the state machine. Sighted users read
          the state off Finn's pose and the waveform instead (see module doc). */}
      <div aria-live="polite" className="sr-only">
        {ended && blocker ? blocker : statusForMode[mode]}
      </div>

      {/* Live transcript, directly above the bar. Final words are solid, the
          phrase still being recognised stays muted until the engine commits
          it, so you can see it firming up rather than watching text rewrite
          itself. Capped and scrollable rather than growing the sticky footer
          without bound, so a long turn never crowds out the thread above it. */}
      <div ref={transcriptRef} className="mb-2.5 max-h-24 overflow-y-auto px-3 text-center">
        {blocker ? (
          <p className="text-balance text-[13px] leading-relaxed text-warning">{blocker}</p>
        ) : mode === "speaking" && reply ? (
          <p className="text-balance text-[14px] leading-relaxed text-foreground/90">{reply}</p>
        ) : spokenText ? (
          <p className="text-balance text-[16px] leading-normal tracking-[-0.01em] text-foreground">
            <WordStream text={final} className="text-foreground" reduced={reducedMotion} />
            {interim && (
              <>
                {" "}
                <WordStream text={interim} className="text-secondary" reduced={reducedMotion} />
              </>
            )}
          </p>
        ) : (
          <p className="text-[13px] text-secondary">
            {mode === "thinking" ? t.voice.oneMoment : t.voice.prompt}
          </p>
        )}
      </div>

      <div className="flex items-center gap-2 rounded-full border border-border-strong bg-surface-raised py-1.5 pl-1.5 pr-2">
        <button
          type="button"
          onClick={close}
          aria-label={t.voice.close}
          className="touch-hit-y focus-glow relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-secondary transition-colors hover:bg-surface-hover hover:text-foreground"
        >
          <X className="h-4 w-4" strokeWidth={1.8} />
        </button>

        {/* Finn's pose is the state indicator, no text label beside it. */}
        <AnimatedMascot state={ended ? "sad" : MASCOT_FOR_MODE[mode]} size={34} alt="" className="shrink-0" />

        <VoiceWaveform
          mode={ended ? "paused" : mode}
          readHalf={mic.readHalf}
          energyRef={energyRef}
          reducedMotion={reducedMotion}
          heightPx={32}
          className="min-w-0 flex-1"
        />

        <button
          type="button"
          onClick={primaryAction}
          disabled={primaryDisabled}
          aria-label={primaryLabel}
          title={primaryLabel}
          className="touch-hit-y focus-glow relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-40"
        >
          {mode === "thinking" ? (
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.8} />
          ) : mode === "speaking" ? (
            <SkipForward className="h-4 w-4" strokeWidth={1.8} />
          ) : (
            <Check className="h-4 w-4" strokeWidth={2.2} />
          )}
        </button>
      </div>

      {/* Notice at the moment of collection, not only in the privacy policy: Chrome and Edge don't recognise speech on the device but stream the microphone to their vendor's service. Only if recognition runs at all; without support the notice above already says nothing happens. New tab, so the open voice mode isn't lost. */}
      {supported && (
        <p className="mt-2 px-3 text-center text-[12px] leading-snug text-tertiary">
          {t.voice.privacyNotice}{" "}
          <a
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent-text underline underline-offset-2"
          >
            {t.voice.privacyLink}
          </a>
          {onRevokeConsent && (
            <>
              {" · "}
              <button
                type="button"
                onClick={onRevokeConsent}
                className="text-accent-text underline underline-offset-2"
              >
                {t.voice.consentWithdraw}
              </button>
            </>
          )}
        </p>
      )}
    </m.div>
  );
}
