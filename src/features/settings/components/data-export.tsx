"use client";

import { Download } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { useT } from "@/shared/i18n/provider";

/**
 * The data export: an ordinary link with `download` to /api/account/export, no fetch logic. The browser stores the file itself and
 * shows progress, cancellation and a failed download; a page that first loads the file into memory couldn't do that for large
 * accounts, and an error in the middle of the stream would stay hidden from it.
 */
export function DataExport() {
  const t = useT();
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-[13px] leading-relaxed text-secondary">{t.settings.dataExport.body}</p>
      <Button asChild variant="ghost" className="shrink-0">
        <a href="/api/account/export" download>
          <Download className="h-4 w-4" />
          {t.settings.dataExport.button}
        </a>
      </Button>
    </div>
  );
}
