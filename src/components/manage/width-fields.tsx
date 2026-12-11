"use client";

import { FieldDescription, FieldLegend, FieldSet } from "@/components/ui/field";
import { PAGE_WIDTHS, type PageWidth } from "@/db/schema";
import { PAGE_WIDTH_DESCRIPTIONS, PAGE_WIDTH_LABELS } from "@/lib/page-width";
import { Choice } from "./choice";

/** How wide a graph's or collection's pages run, unless a page sets its own. */
export function ContainerWidthField({
  kind,
  value,
  onChange,
}: {
  kind: "graph" | "collection";
  value: PageWidth;
  onChange: (v: PageWidth) => void;
}) {
  return (
    <FieldSet>
      <FieldLegend variant="label">Page width</FieldLegend>
      <FieldDescription>How wide the text runs on this {kind}&apos;s pages on larger screens. Pages can override this.</FieldDescription>
      <Choice
        id={`${kind}-width`}
        value={value}
        options={PAGE_WIDTHS.map((w) => ({ value: w, label: PAGE_WIDTH_LABELS[w], description: PAGE_WIDTH_DESCRIPTIONS[w] }))}
        onChange={onChange}
      />
    </FieldSet>
  );
}
