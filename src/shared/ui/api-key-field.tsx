"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { useToast } from "@/shared/ui/toast";
import { ToolLogo } from "@/shared/brand/tool-logos";
import {
  detectProviderFromKey,
  NAMED_PROVIDER_META,
  type NamedByokProvider,
} from "@/shared/lib/byok-detect";
import { useT } from "@/shared/i18n/provider";
import { fmt } from "@/shared/i18n/format";
import { UserError, failureText, readProblem } from "@/shared/lib/read-problem";
import { isConfirmKey } from "@/shared/lib/confirm-key";

/**
 * The key field without provider choice: paste a key, the server recognises the provider by the format (byok-detect.ts) and tests
 * the key before it is saved.
 *
 * It lives in shared/ because two features need it and may not know each other: the settings (card "Own API keys") and the chat
 * (key hint in the empty chat, with instructions for a free Gemini key).
 */
export function ApiKeyField({
  configured,
  onUnrecognized,
  onConnected,
}: {
  /** Named providers already connected, to flag a paste that would replace one. */
  configured: NamedByokProvider[];
  /** The server doesn't recognise the provider (e.g. a Z.ai key). */
  onUnrecognized: () => void;
  /** After the successful save, before the page reloads. */
  onConnected?: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [key, setKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);

  // Live, purely informational — the server re-detects from the key itself
  // and never trusts this client-side guess (see route.ts).
  const detected = useMemo(() => (key.trim() ? detectProviderFromKey(key.trim()) : null), [key]);
  const willReplace = detected !== null && configured.includes(detected);

  async function save() {
    const trimmed = key.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/settings/api-key", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ apiKey: trimmed }),
      });
      if (!res.ok) {
        const problem = await readProblem(res, t.settings.keys.saveFailed);
        if (problem.kind === "unknownProvider") onUnrecognized();
        throw problem;
      }
      // An "ok" whose body isn't JSON doesn't come from the route (such as the sign-in page of a Wi-Fi): don't report it as saved.
      if (!(await res.json().catch(() => null))) throw new UserError(t.settings.keys.saveFailed);
      const name = detected ? NAMED_PROVIDER_META[detected].name : t.settings.keys.fallbackName;
      toast({ title: fmt(t.settings.keys.connected, { name }), variant: "success" });
      setKey("");
      onConnected?.();
      router.refresh();
    } catch (err) {
      toast({
        title: t.settings.saveFailed,
        description: failureText(err, { network: t.common.networkError, fallback: t.settings.keys.saveFailed }),
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Input
            type={showKey ? "text" : "password"}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => {
              if (isConfirmKey(e)) void save();
            }}
            placeholder={t.settings.keys.placeholder}
            aria-label={t.settings.keys.label}
            autoComplete="off"
            className="pr-9"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            aria-label={showKey ? t.settings.keys.hide : t.settings.keys.show}
            className="touch-hit absolute right-[5px] top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center text-tertiary transition-colors hover:text-foreground/70"
          >
            {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        </div>
        <Button size="sm" onClick={() => void save()} disabled={busy || !key.trim()}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t.settings.keys.add}
        </Button>
      </div>
      {detected && (
        <div className="mt-2 flex items-center gap-1.5 text-[12px] text-tertiary">
          <ToolLogo name={NAMED_PROVIDER_META[detected].logo} size={13} />
          <span>
            {fmt(t.settings.keys.detected, { name: NAMED_PROVIDER_META[detected].name })}
            {willReplace && t.settings.keys.replaces}
          </span>
        </div>
      )}
    </div>
  );
}
