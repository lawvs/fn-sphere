import { pointerDistance } from "@dnd-kit/collision";
import type { Droppable } from "@dnd-kit/dom";
import { useDragOperation, useDroppable } from "@dnd-kit/react";
import type { FilterGroup } from "@fn-sphere/filter";
import { Children, useRef, type ReactNode } from "react";
import type { ConditionDrag, ConditionSource } from "./condition-drag";
import { isCurrentGap } from "./drop-index";

type Destination = { group: FilterGroup; gap: number };
export type GroupTarget = Droppable<Destination>;
export type DragData = ConditionDrag | Destination;

export function useGroupDrag(group: FilterGroup) {
  const { source, target } = useDragOperation<
    DragData,
    ConditionSource,
    GroupTarget
  >();
  const activeGap =
    source &&
    target?.data.group.id === group.id &&
    !isCurrentGap(group, target.data.gap, source.id)
      ? target.data.gap
      : undefined;
  return { activeGap, isDragging: !!source };
}

type GroupProps = {
  group: FilterGroup;
  depth: number;
  drag: ReturnType<typeof useGroupDrag>;
  children: ReactNode;
};

export function GroupConditions({ group, depth, drag, children }: GroupProps) {
  const items = Children.toArray(children);
  const empty = depth > 0 && items.length === 0;
  const showHint = empty && drag.isDragging && drag.activeGap === undefined;

  // Keep each gap keyed by position, independent of the moving rules.
  const slot = (gap: number) => (
    <Gap
      key={`gap-${gap}`}
      data={{ group, gap }}
      depth={depth}
      active={gap === drag.activeGap}
      empty={empty}
      showHint={showHint}
    />
  );
  return [
    ...items.flatMap((child, gap) => [slot(gap), child]),
    slot(items.length),
  ];
}

type GapProps = {
  data: Destination;
  depth: number;
  active: boolean;
  empty: boolean;
  showHint: boolean;
};

function Gap({ data, depth, active, empty, showHint }: GapProps) {
  const element = useRef<HTMLDivElement>(null);
  useDroppable<Destination>({
    id: `${data.group.id}:${data.gap}`,
    data,
    element,
    collisionPriority: depth,
    collisionDetector(input) {
      // Prefer the deepest group under the pointer, then its nearest gap.
      const { x, y } = input.dragOperation.position.current;
      return isInsideGroup(element.current, x, y)
        ? pointerDistance(input)
        : null;
    },
  });

  return (
    <div
      ref={element}
      data-drop-active={active || undefined}
      className={empty ? "relative ml-1.5 h-6" : "relative h-3"}
    >
      {showHint && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-md border border-dashed border-slate-300 text-xs text-slate-500">
          Drop condition here
        </span>
      )}
      {active && (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-violet-600">
          <span className="absolute -left-1 top-1/2 size-2 -translate-y-1/2 rounded-full border-2 border-violet-600 bg-white" />
        </div>
      )}
    </div>
  );
}

export function isInsideGroup(
  element: Element | null | undefined,
  x: number,
  y: number,
) {
  const bounds = element?.parentElement?.getBoundingClientRect();
  if (!bounds) return false;
  const { left, right, top, bottom } = bounds;
  return x >= left && x <= right && y >= top && y <= bottom;
}
