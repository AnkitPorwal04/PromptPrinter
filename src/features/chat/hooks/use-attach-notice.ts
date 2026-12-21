"use client";

import "client-only";

import { useState, useEffect } from "react";
import { useAttachments } from "@/features/chat/hooks/use-attachments";
import { ATTACH_NOTICE_MS, describeRejection } from "@/features/chat/lib/chat-wire";
import { useLocale, useT } from "@/shared/i18n/provider";
import { LOCALE_TAGS } from "@/shared/i18n/locales";

// The composer's attachments with the notice why one wasn't added.
export function useAttachNotice() {
  const t = useT();
  const locale = useLocale();
  // Why an attachment wasn't added. Inline above the composer like the chat's other notices, and no toast: so the chat needs no toast
  // provider around it.
  const [attachNotice, setAttachNotice] = useState<string | null>(null);
  const attachments = useAttachments({
    onReject: (rejection) => {
      const text = describeRejection(rejection, t.chat, LOCALE_TAGS[locale].intl);
      setAttachNotice((previous) => (previous ? `${previous} ${text}` : text));
    },
  });
  useEffect(() => {
    if (!attachNotice) return;
    const timer = setTimeout(() => setAttachNotice(null), ATTACH_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [attachNotice]);
  function addFiles(files: File[]) {
    setAttachNotice(null);
    void attachments.add(files);
  }
  const clearAttachNotice = () => setAttachNotice(null);
  return { attachments, attachNotice, clearAttachNotice, addFiles };
}
