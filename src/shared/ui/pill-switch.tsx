import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils";

// The pill switch between two views: in the app as links (shell/components/tab-switcher.tsx), in the landing page's preview as
// buttons (product-showcase.tsx). Look and state for assistive technology stand here.

type PillProps = { active: boolean; Icon: LucideIcon; label: string };

/** The bar around the pills. `className` sets only the outer spacing. */
export function PillSwitch({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn(className, "flex items-center gap-1 rounded-lg border border-border bg-surface p-1")}>
      {children}
    </div>
  );
}

/** A pill that leads to a page; the active one carries `aria-current`. */
export function PillLink({ href, active, Icon, label }: PillProps & { href: string }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={pillClass(active)}>
      <Icon className="h-3.5 w-3.5" strokeWidth={2} />
      {label}
    </Link>
  );
}

/** A pill that only switches the view; it says with `aria-pressed` whether it is chosen. */
export function PillButton({ onClick, active, Icon, label }: PillProps & { onClick: () => void }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={pillClass(active)}>
      <Icon className="h-3.5 w-3.5" strokeWidth={2} />
      {label}
    </button>
  );
}

// The inactive state uses `text-secondary`, the step calibrated for it: an alpha step on muted-foreground lies below the AA threshold.
function pillClass(active: boolean) {
  return cn(
    "flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-[12.5px] font-medium transition-colors",
    active ? "bg-surface-raised text-foreground shadow-xs" : "text-secondary hover:text-foreground"
  );
}
