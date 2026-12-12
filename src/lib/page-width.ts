import type { PageWidth, PlaceWidth } from "@/db/schema";

/**
 * How wide a published page's text runs. Standard is the reading column pages always had; Wide and
 * Full give code blocks, tables and deep outlines more room. Phones show the whole screen either way,
 * and Download PDF lays the page out for paper whatever the width.
 */
export const PAGE_WIDTH_LABELS: Record<PageWidth, string> = { standard: "Standard", wide: "Wide", full: "Full" };

export const PAGE_WIDTH_DESCRIPTIONS: Record<PageWidth, string> = {
  standard: "The usual reading column.",
  wide: "More room for code blocks and tables.",
  full: "The whole window.",
};

/** The article's classes for each width (components/publication-view.tsx). */
export const PAGE_WIDTH_CLASSES: Record<PageWidth, string> = {
  standard: "max-w-[700px]",
  wide: "max-w-[1100px]",
  full: "max-w-none sm:px-8",
};

/** The width a page shows at in one place: its own, or its graph's or collection's. */
export const pageWidthOf = (c: { pageWidth: PageWidth }, p: { pageWidth: PlaceWidth }): PageWidth =>
  p.pageWidth === "inherit" ? c.pageWidth : p.pageWidth;
