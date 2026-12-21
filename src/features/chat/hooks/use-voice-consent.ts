"use client";

import "client-only";
import { useCallback, useEffect, useState } from "react";

/**
 * The consent to voice mode, per browser in localStorage.
 *
 * Why at all: Chrome and Edge don't recognise speech on the device, they send the recording to Google or Microsoft (privacy policy
 * item 4). We never receive it, but whoever opens voice mode triggers that transfer. So the chat asks before the first dictation and
 * remembers the yes.
 *
 * The value is the version of the notice, not a boolean: if the text changes materially, raise the constant here and it asks again.
 *
 * It is stored in the browser deliberately, not on the account: the transfer concerns this browser's speech recognition, a yes on
 * the laptop says nothing about the phone. The key is in cookie-inventory.ts.
 */
export const VOICE_CONSENT_VERSION = "2026-10-17";

function read(): boolean {
  try {
    return window.localStorage.getItem("pp-voice-consent") === VOICE_CONSENT_VERSION;
  } catch {
    // Private window or blocked storage: then the yes holds only for this session.
    return false;
  }
}

export function useVoiceConsent(): { granted: boolean; grant: () => void; revoke: () => void } {
  // Read only after mounting: there is no localStorage on the server, and a different initial value than in the browser would give a
  // hydration warning.
  const [granted, setGranted] = useState(false);
  useEffect(() => setGranted(read()), []);

  const grant = useCallback(() => {
    try {
      window.localStorage.setItem("pp-voice-consent", VOICE_CONSENT_VERSION);
    } catch {
      /* blocked: holds only until reload */
    }
    setGranted(true);
  }, []);

  const revoke = useCallback(() => {
    try {
      window.localStorage.removeItem("pp-voice-consent");
    } catch {
      /* nothing to delete */
    }
    setGranted(false);
  }, []);

  return { granted, grant, revoke };
}
