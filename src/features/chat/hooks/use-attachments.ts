"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  prepareAttachment,
  type DraftAttachment,
  type PrepareDeps,
  type RejectReason,
} from "@/features/chat/lib/prepare-attachment";
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_ATTACHMENTS_REQUEST_BYTES,
} from "@/shared/lib/chat-limits";

// The attachments waiting in the composer for their message.
//
// An own hook instead of more state in chat.tsx: the orchestrator is the longest part of the chat anyway, and "process files, count
// limits, report rejections" is a self-contained thing.

/** Why an attachment wasn't added. Beyond processing, the hook knows two reasons of its own. */
export type AttachRejection =
  | { reason: RejectReason; name: string; maxBytes?: number }
  | { reason: "limit"; name: string }
  | { reason: "totalTooLarge"; name: string };

export function useAttachments(opts: {
  onReject: (rejection: AttachRejection) => void;
  /** Tests only: other browser capabilities (no canvas in jsdom). */
  deps?: PrepareDeps;
}) {
  const [items, setItems] = useState<DraftAttachment[]>([]);
  // How many files are being scaled down right now. They count too, so two selections made in quick succession don't jump the limit
  // together.
  const [pending, setPending] = useState(0);

  // Synchronous mirror for `add`: two calls in the same tick would otherwise both see the state from before the first.
  const itemsRef = useRef<DraftAttachment[]>([]);
  const pendingRef = useRef(0);
  const mountedRef = useRef(true);
  const onRejectRef = useRef(opts.onReject);
  useEffect(() => {
    onRejectRef.current = opts.onReject;
  });
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const commit = useCallback((next: DraftAttachment[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);

  const add = useCallback(
    async (files: readonly File[]) => {
      if (files.length === 0) return;

      const room = Math.max(0, MAX_ATTACHMENTS_PER_MESSAGE - itemsRef.current.length - pendingRef.current);
      const accepted = files.slice(0, room);
      // One message is enough: "at most 4", however many came beyond that.
      if (files.length > room) onRejectRef.current({ reason: "limit", name: files[room].name });
      if (accepted.length === 0) return;

      pendingRef.current += accepted.length;
      setPending(pendingRef.current);

      const results = await Promise.all(accepted.map((file) => prepareAttachment(file, opts.deps)));

      pendingRef.current -= accepted.length;
      if (!mountedRef.current) return;
      setPending(pendingRef.current);

      // Adopt in selection order. The total limit counts here, not earlier: only now are the sizes after scaling known.
      const next = [...itemsRef.current];
      let total = next.reduce((sum, a) => sum + a.sizeBytes, 0);
      accepted.forEach((file, i) => {
        const result = results[i];
        if (!result.ok) {
          onRejectRef.current({ reason: result.reason, name: file.name, maxBytes: result.maxBytes });
          return;
        }
        if (total + result.attachment.sizeBytes > MAX_ATTACHMENTS_REQUEST_BYTES) {
          onRejectRef.current({ reason: "totalTooLarge", name: file.name });
          return;
        }
        total += result.attachment.sizeBytes;
        next.push(result.attachment);
      });
      commit(next);
    },
    [commit, opts.deps]
  );

  const remove = useCallback(
    (id: string) => commit(itemsRef.current.filter((a) => a.id !== id)),
    [commit]
  );

  const clear = useCallback(() => commit([]), [commit]);

  /** Restores attachments, for example after a failed send. */
  const restore = useCallback((list: DraftAttachment[]) => commit(list), [commit]);

  return { items, pending, add, remove, clear, restore };
}
