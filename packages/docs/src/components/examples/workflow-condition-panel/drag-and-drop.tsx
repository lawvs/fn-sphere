import { pointerDistance } from "@dnd-kit/collision";
import {
  Accessibility,
  AutoScroller,
  type Draggable,
  type Droppable,
} from "@dnd-kit/dom";
import {
  DragDropProvider,
  DragOverlay,
  useDragOperation,
  useDroppable,
  type DragDropEventHandlers,
} from "@dnd-kit/react";
import type { FilterGroup } from "@fn-sphere/filter";
import { Children, useRef, type ReactNode } from "react";
import { getDropIndex, isCurrentGap } from "./drop-index";

export type ConditionDrag = {
  field: string;
  operator: string;
  values: string;
  moveRule: (group: FilterGroup, index: number) => void;
};

type Destination = { group: FilterGroup; gap: number };
type Source = Draggable<ConditionDrag>;
type Target = Droppable<Destination>;
type DragData = ConditionDrag | Destination;
type Events = DragDropEventHandlers<DragData, Source, Target>;
type EndEvent = Parameters<Events["onDragEnd"]>[0];

export function Grip() {
  return (
    <svg
      aria-hidden="true"
      className="size-[18px] shrink-0 fill-current"
      viewBox="0 0 18 18"
    >
      <circle cx="6.5" cy="4" r="1.35" />
      <circle cx="11.5" cy="4" r="1.35" />
      <circle cx="6.5" cy="9" r="1.35" />
      <circle cx="11.5" cy="9" r="1.35" />
      <circle cx="6.5" cy="14" r="1.35" />
      <circle cx="11.5" cy="14" r="1.35" />
    </svg>
  );
}

function Summary({ field, operator, values }: ConditionDrag) {
  // DragOverlay tracks the handle's box. Center the grip in that same box.
  return (
    <div
      aria-hidden="true"
      className="absolute inset-y-0 left-0 my-auto flex h-fit w-max max-w-xs items-center rounded-lg bg-white py-2 pr-3 text-sm font-medium text-slate-900 shadow-lg ring-1 ring-violet-300 max-sm:max-w-[min(50vw,12rem)] max-sm:pr-2 max-sm:text-[13px]"
    >
      <span className="flex w-7 shrink-0 justify-center text-violet-600">
        <Grip />
      </span>
      <div className="flex min-w-0 gap-x-2 max-sm:flex-col">
        <span className="truncate sm:shrink-0">
          <strong className="font-semibold">{field}</strong>{" "}
          <span className="text-slate-500">{operator}</span>
        </span>
        {values && <span className="truncate">{values}</span>}
      </div>
    </div>
  );
}

function isInsideGroup(
  element: Element | null | undefined,
  x: number,
  y: number,
) {
  const bounds = element?.parentElement?.getBoundingClientRect();
  return (
    bounds &&
    x >= bounds.left &&
    x <= bounds.right &&
    y >= bounds.top &&
    y <= bounds.bottom
  );
}

// Step between real gaps, including adjacent parent and child gaps only 12px apart.
const moveByKeyboard: Events["onDragMove"] = (event, manager) => {
  if (!(event.nativeEvent instanceof KeyboardEvent) || !event.by) return;
  event.preventDefault();
  const { position, source } = event.operation;
  if (!source) return;
  const direction = Math.sign(event.by.y || event.by.x);
  let next: { x: number; y: number } | undefined;
  for (const slot of manager.registry.droppables) {
    const center = slot.shape?.center;
    if (!center || (center.y - position.current.y) * direction <= 1) continue;
    if (isCurrentGap(slot.data.group, slot.data.gap, source.id)) continue;
    if (!next || (center.y - next.y) * direction < 0) next = center;
  }
  if (next) manager.actions.move({ to: next, propagate: false });
};

function getMove({
  canceled,
  nativeEvent,
  operation: { source, target },
}: EndEvent) {
  if (canceled || !source || !target) return;
  // A pointer can leave the panel between the last collision and pointerup.
  if (
    nativeEvent instanceof PointerEvent &&
    !isInsideGroup(target.element, nativeEvent.clientX, nativeEvent.clientY)
  )
    return;
  const { group, gap } = target.data;
  const index = getDropIndex(group, gap, source.id);
  return index === null ? undefined : { condition: source.data, group, index };
}

function describePosition(group: FilterGroup, index: number) {
  return `position ${index + 1} in the ${group.op.toUpperCase()} group`;
}

const accessibility = Accessibility.configure({
  announcements: {
    dragstart({ operation: { source } }: Parameters<Events["onDragStart"]>[0]) {
      return source ? `Picked up ${source.data.field}.` : undefined;
    },
    dragover({
      operation: { source, target },
    }: Parameters<Events["onDragOver"]>[0]) {
      // Clearing the target on drop must not replace the final announcement.
      if (!source || !target) return undefined;
      const { group, gap } = target.data;
      const index = getDropIndex(group, gap, source.id);
      return index === null
        ? undefined
        : `${source.data.field}, ${describePosition(group, index)}.`;
    },
    dragend(event: EndEvent) {
      const move = getMove(event);
      return move
        ? `Dropped ${move.condition.field} at ${describePosition(move.group, move.index)}.`
        : "Condition unchanged.";
    },
  },
});
const scrollNearEdge = AutoScroller.configure({ threshold: { x: 0, y: 0.07 } });

export function ConditionDragProvider({ children }: { children: ReactNode }) {
  return (
    <DragDropProvider<DragData, Source, Target>
      plugins={(defaults) =>
        defaults.map((plugin) => {
          if (plugin === Accessibility) return accessibility;
          if (plugin === AutoScroller) return scrollNearEdge;
          return plugin;
        })
      }
      onDragMove={moveByKeyboard}
      onDragEnd={(event) => {
        const move = getMove(event);
        if (move) move.condition.moveRule(move.group, move.index);
      }}
    >
      {children}
      <DragOverlay<ConditionDrag, Source>
        className="pointer-events-none m-0 overflow-visible border-0 bg-transparent p-0"
        dropAnimation={{ duration: 0 }}
      >
        {({ data }) => <Summary {...data} />}
      </DragOverlay>
    </DragDropProvider>
  );
}

export function useGroupDrag(group: FilterGroup) {
  const { source, target } = useDragOperation<DragData, Source, Target>();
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
  activeGap: number | undefined;
  isDragging: boolean;
};

function Gap({
  group,
  gap,
  depth,
  activeGap,
  isDragging,
}: GroupProps & { gap: number }) {
  const element = useRef<HTMLDivElement>(null);
  useDroppable<Destination>({
    id: `${group.id}:${gap}`,
    data: { group, gap },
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
  const active = activeGap === gap;
  const empty = !group.conditions.length && depth > 0;
  return (
    <div
      ref={element}
      data-drop-active={active || undefined}
      className={empty ? "relative ml-1.5 h-6" : "relative h-3"}
    >
      {empty && isDragging && !active && (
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

export function GroupConditions({
  children,
  ...props
}: GroupProps & { children: ReactNode }) {
  // Keep each droppable keyed by its position, independent of the moving rules.
  const items = Children.toArray(children);
  const slot = (gap: number) => <Gap key={`gap-${gap}`} {...props} gap={gap} />;
  return [
    ...items.flatMap((child, gap) => [slot(gap), child]),
    slot(items.length),
  ];
}
