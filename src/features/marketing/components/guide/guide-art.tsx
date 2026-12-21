import Image from "next/image";
import type { GuideArt } from "@/features/marketing/lib/guide-nav";
import { cn } from "@/shared/lib/utils";

/** Edge length of the image files under public/guide/ (guide-art.test.ts checks it). */
export const GUIDE_ART_SIZE = 560;

// A Finn scene of the guide. `size` is the largest display in px, for `sizes`; the class determines how large it stands on small
// screens.
export function GuideScene({
  art,
  size,
  className,
  priority = false,
}: {
  art: GuideArt;
  size: number;
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src={art.src}
      alt={art.alt}
      width={GUIDE_ART_SIZE}
      height={GUIDE_ART_SIZE}
      sizes={`${size}px`}
      priority={priority}
      className={cn("select-none", className)}
    />
  );
}
