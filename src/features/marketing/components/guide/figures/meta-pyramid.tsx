import type { CSSProperties } from "react";
import { GuideScene } from "@/features/marketing/components/guide/guide-art";
import { Figure } from "@/features/marketing/components/guide/guide-blocks";
import { guideChapter } from "@/features/marketing/lib/guide-nav";
import { cn } from "@/shared/lib/utils";

// The meta-prompting pyramid: read from bottom to top, in the list as in the picture (flex-col-reverse). The levels are HTML so the
// labels stay sharp, readable in both colour schemes and a list for screen readers. Below `sm` they stand as a stack of equally wide
// blocks, otherwise the text in the top would be too tight.

// width: width of the level, inset: how far the upper edge is indented on each side (in % of the level). Together the values form a
// continuous slope.
const LEVELS = [
  { name: "Goal", text: "What a good result does", width: 100, inset: 8, tone: "bg-accent/10" },
  { name: "Draft", text: "Your own first prompt", width: 82, inset: 9.8, tone: "bg-accent/15" },
  { name: "Meta-prompt", text: "A model critiques it", width: 64, inset: 12.5, tone: "bg-accent/30" },
  { name: "Test", text: "Real inputs decide", width: 46, inset: 17.4, tone: "bg-accent text-accent-foreground" },
];

export function MetaPyramid() {
  return (
    <Figure caption="Read it from the bottom. Each level rests on the one below it.">
      <div className="mx-auto max-w-2xl">
        <div className="flex justify-center">
          <GuideScene art={guideChapter("meta-prompting").art} size={160} className="w-40" />
        </div>
        <ol className="m-0 flex list-none flex-col-reverse items-center gap-1.5 p-0">
          {LEVELS.map((level, index) => (
            <li
              key={level.name}
              style={{ "--w": `${level.width}%`, "--i": `${level.inset}%` } as CSSProperties}
              className={cn(
                "m-0 flex w-full flex-col items-center justify-center rounded-lg px-4 py-4 text-center",
                "sm:w-(--w) sm:[clip-path:polygon(var(--i)_0,calc(100%_-_var(--i))_0,100%_100%,0_100%)]",
                level.tone,
                index < LEVELS.length - 1 && "text-foreground"
              )}
            >
              <span className="text-[15px] font-semibold leading-tight">
                <span className="mr-1 font-mono text-[11px] font-normal">{index + 1}</span>
                {level.name}
              </span>
              <span className="mt-0.5 text-[13px] leading-snug">{level.text}</span>
            </li>
          ))}
        </ol>
      </div>
    </Figure>
  );
}
