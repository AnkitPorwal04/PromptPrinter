import { cn } from "@/shared/lib/utils";

// A box whose content may be wider or taller than the box itself. Chrome and Firefox let the keyboard into such a box by themselves,
// Safari does not: there the rest of a command or a prompt would stay out of reach without a mouse. So every one of them takes the
// focus, says what it is and shows the project's focus ring.

const RING = "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/50";

type Props = { label: string; className?: string; children: React.ReactNode };

/** Preformatted text: a command, a prompt. */
export function ScrollPre({ label, className, children }: Props) {
  return (
    <pre role="group" aria-label={label} tabIndex={0} className={cn(RING, className)}>
      {children}
    </pre>
  );
}

/** Anything else that scrolls sideways, for example a table. */
export function ScrollBox({ label, className, children }: Props) {
  return (
    <div role="group" aria-label={label} tabIndex={0} className={cn(RING, className)}>
      {children}
    </div>
  );
}
