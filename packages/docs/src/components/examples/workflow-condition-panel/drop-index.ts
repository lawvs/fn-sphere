import type { FilterGroup } from "@fn-sphere/filter";

export function isCurrentGap(
  group: FilterGroup,
  gap: number,
  sourceId: string | number,
) {
  return (
    group.conditions[gap]?.id === sourceId ||
    group.conditions[gap - 1]?.id === sourceId
  );
}

// Gaps refer to the visible list. moveRule inserts after removing the source.
export function getDropIndex(
  group: FilterGroup,
  gap: number,
  sourceId: string | number,
): number | null {
  if (!Number.isInteger(gap) || gap < 0 || gap > group.conditions.length) {
    return null;
  }
  if (isCurrentGap(group, gap, sourceId)) return null;
  const from = group.conditions.findIndex(({ id }) => id === sourceId);
  return from !== -1 && gap > from ? gap - 1 : gap;
}
