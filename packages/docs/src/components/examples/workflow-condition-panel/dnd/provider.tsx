import { Accessibility, AutoScroller, defaultPreset } from "@dnd-kit/dom";
import {
  DragDropProvider,
  DragOverlay,
  type DragDropEventHandlers,
} from "@dnd-kit/react";
import type { FilterGroup } from "@fn-sphere/filter";
import type { ReactNode } from "react";
import { renderConditionSummary, type ConditionSource } from "./condition-drag";
import { getDropIndex, isCurrentGap } from "./drop-index";
import { isInsideGroup, type DragData, type GroupTarget } from "./group-drop";

export function ConditionDragProvider({ children }: { children: ReactNode }) {
  return (
    <DragDropProvider<DragData, ConditionSource, GroupTarget>
      onDragEnd={(event) => {
        const move = getMove(event);
        if (move) move.condition.moveRule(move.group, move.index);
      }}
      onDragMove={moveByKeyboard}
      plugins={plugins}
    >
      {children}
      <DragOverlay
        className="pointer-events-none m-0 overflow-visible border-0 bg-transparent p-0"
        dropAnimation={{ duration: 0 }}
      >
        {renderConditionSummary}
      </DragOverlay>
    </DragDropProvider>
  );
}

type ConditionEvent = {
  operation: { source: ConditionSource | null; target: GroupTarget | null };
  canceled?: boolean;
  nativeEvent?: Event;
};

function getMove({ operation, canceled, nativeEvent }: ConditionEvent) {
  const { source, target } = operation;
  if (canceled || !source || !target) return;

  // A pointer can leave the panel between the last collision and pointerup.
  if (
    nativeEvent instanceof PointerEvent &&
    !isInsideGroup(target.element, nativeEvent.clientX, nativeEvent.clientY)
  ) {
    return;
  }

  const { group, gap } = target.data;
  const index = getDropIndex(group, gap, source.id);
  return index === null ? undefined : { condition: source.data, group, index };
}

type Handlers = DragDropEventHandlers<DragData, ConditionSource, GroupTarget>;

// Step between real gaps, including adjacent parent and child gaps only 12px apart.
const moveByKeyboard: Handlers["onDragMove"] = (event, manager) => {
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

function describePosition(group: FilterGroup, index: number) {
  return `position ${index + 1} in the ${group.op.toUpperCase()} group`;
}

const accessibility = Accessibility.configure({
  announcements: {
    dragstart({ operation: { source } }: ConditionEvent) {
      return source ? `Picked up ${source.data.field}.` : undefined;
    },
    dragover(event: ConditionEvent) {
      // Clearing the target on drop must not replace the final announcement.
      const move = getMove(event);
      return move
        ? `${move.condition.field}, ${describePosition(move.group, move.index)}.`
        : undefined;
    },
    dragend(event: ConditionEvent) {
      const move = getMove(event);
      return move
        ? `Dropped ${move.condition.field} at ${describePosition(move.group, move.index)}.`
        : "Condition unchanged.";
    },
  },
});

const scrollNearEdge = AutoScroller.configure({ threshold: { x: 0, y: 0.07 } });
const plugins = defaultPreset.plugins.map((plugin) => {
  if (plugin === Accessibility) return accessibility;
  if (plugin === AutoScroller) return scrollNearEdge;
  return plugin;
});
