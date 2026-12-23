"use client";

import { useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { useT } from "@/shared/i18n/provider";
import type { LoadMoreState } from "@/shared/lib/use-load-more";

/** Under a capped list: what is shown (`note`) and the button for the next page (use-load-more.ts). */
export function LoadMore({ more, note }: { more: LoadMoreState; note: string }) {
  const t = useT();
  const doneRef = useRef<HTMLParagraphElement>(null);
  // Only whoever loaded the last page gets the closing line; a list that fits from the start needs none.
  const wasMore = useRef(more.hasMore);
  const finished = wasMore.current && !more.hasMore;

  // The button disappears with the last page, and the focus with it: without this the keyboard would start over at the top.
  useEffect(() => {
    if (finished && document.activeElement === document.body) doneRef.current?.focus();
  }, [finished]);

  if (!more.hasMore && !finished) return null;
  const loading = more.state === "loading";
  return (
    <div className="mt-4 flex flex-col items-center gap-3 text-center text-[12.5px] text-tertiary">
      <p ref={doneRef} role="status" tabIndex={-1} className="focus:outline-hidden">
        {finished ? t.common.allLoaded : more.state === "failed" ? t.common.loadMoreFailed : note}
      </p>
      {more.hasMore && (
        // `aria-disabled` instead of `disabled`: a disabled button would lose the focus while loading.
        <Button size="sm" variant="ghost" aria-disabled={loading} onClick={() => void more.loadMore()}>
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          {loading ? t.common.loading : t.common.loadMore}
        </Button>
      )}
    </div>
  );
}
