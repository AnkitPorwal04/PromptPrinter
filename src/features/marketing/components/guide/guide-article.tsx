import type { ReactNode } from "react";

// The page of a prompting guide beside the sidebar: a wide, centred text column.
//
// The spacing at the top lies IN the article. That way the page's first element begins at the very top of the column, and after a
// chapter change Next scrolls back up to it instead of leaving the chapter head under the site's fixed header (64 px plus the 18 px
// water edge). From `lg` it brings the head below that, with visible air; below that the "Contents" bar sits above the column, where
// less is enough. The scroll margin (scroll-mt) lets Next and the skip link aim all the way up there too: without it 31 px would
// remain and the head would stick to the bar.
export function GuideArticle({ children }: { children: ReactNode }) {
  return (
    <article
      id="main-content"
      tabIndex={-1}
      className="scroll-mt-14 px-6 pb-24 pt-10 focus:outline-hidden md:px-8 lg:px-10 lg:pt-36"
    >
      <div className="mx-auto max-w-4xl">{children}</div>
    </article>
  );
}
