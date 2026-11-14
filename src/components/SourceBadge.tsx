import type { Source } from "@shared/types";
import { sourceClass, sourceLabel } from "../lib/format";

export function SourceBadge({ source }: { source: Source }) {
  return (
    <span className={sourceClass(source)}>
      <span className="source-badge__dot" aria-hidden="true" />
      {sourceLabel(source)}
    </span>
  );
}
