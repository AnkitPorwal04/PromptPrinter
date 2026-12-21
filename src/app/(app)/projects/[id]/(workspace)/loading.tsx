import { Skeleton } from "@/shared/ui/skeleton";

// Fallback for the workspace's main column; header + rail come from the layout and already stand, only the respective room state
// (overview, chat or results) loads here.
export default function ProjectWorkspaceLoading() {
  return (
    <div>
      <Skeleton className="h-12 w-full rounded-xl" />
      <div className="mt-4 overflow-hidden rounded-xl border border-border bg-surface">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="border-b border-border px-4 py-3 last:border-0">
            <Skeleton className="h-4 w-2/5 max-w-full" />
            <Skeleton className="mt-2 h-3 w-1/4 max-w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
