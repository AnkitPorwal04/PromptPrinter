"use client";

import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { useT } from "@/shared/i18n/provider";

/**
 * The question before the first dictation: the browser sends the recording to Google or Microsoft for recognition (Chrome, Edge) or
 * keeps it on the device (Safari). Declining changes nothing, the chat keeps working by keyboard.
 */
export function VoiceConsentDialog({
  open,
  onAccept,
  onCancel,
}: {
  open: boolean;
  onAccept: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <ConfirmDialog
      open={open}
      tone="neutral"
      title={t.voice.consentTitle}
      description={
        <>
          {t.voice.consentBody}{" "}
          <a
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent-text underline underline-offset-2"
          >
            {t.voice.privacyLink}
          </a>
        </>
      }
      confirmLabel={t.voice.consentAccept}
      busyLabel={t.voice.consentAccept}
      onConfirm={onAccept}
      onCancel={onCancel}
    />
  );
}
