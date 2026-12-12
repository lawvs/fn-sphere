import type { Draggable } from "@dnd-kit/dom";
import { useDraggable } from "@dnd-kit/react";
import {
  useRootRule,
  type SingleFilter,
  type useFilterRule,
} from "@fn-sphere/filter";
import type { Ref } from "react";

type DragFields = Pick<
  ReturnType<typeof useFilterRule>,
  "selectedField" | "selectedFilter" | "moveRule"
>;

export type ConditionDrag = {
  field: string;
  operator: string;
  values: string;
  moveRule: DragFields["moveRule"];
};

export type ConditionSource = Draggable<ConditionDrag>;

export function useConditionDrag(
  rule: SingleFilter,
  { selectedField, selectedFilter, moveRule }: DragFields,
) {
  const { mapFieldName, mapFilterName } = useRootRule();
  const field = selectedField ? mapFieldName(selectedField) : "condition";
  const { ref, isDragSource } = useDraggable<ConditionDrag>({
    id: rule.id,
    data: {
      field,
      operator:
        selectedField && selectedFilter
          ? mapFilterName(selectedFilter, selectedField)
          : "",
      values: rule.args.flat().join(", "),
      moveRule,
    },
  });

  return { field, isDragSource, buttonRef: ref };
}

const gripClassName = "flex w-7 shrink-0 justify-center";

function Grip() {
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

export function ConditionDragHandle({
  field,
  buttonRef,
}: {
  field: string;
  buttonRef: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={buttonRef}
      aria-label={`Move ${field}`}
      className={`${gripClassName} mx-1 h-8 cursor-grab touch-none select-none items-center self-center rounded-md border-0 bg-transparent text-slate-400 transition-colors hover:bg-violet-50 hover:text-violet-600 focus-visible:bg-violet-50 focus-visible:text-violet-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 active:cursor-grabbing`}
      type="button"
    >
      <Grip />
    </button>
  );
}

export function renderConditionSummary({ data }: ConditionSource) {
  const { field, operator, values } = data;
  // DragOverlay tracks the handle's box. Center the grip in that same box.
  return (
    <div
      aria-hidden="true"
      className="absolute inset-y-0 left-0 my-auto flex h-fit w-max max-w-xs items-center rounded-lg bg-white py-2 pr-3 text-sm font-medium text-slate-900 shadow-lg ring-1 ring-violet-300 max-sm:max-w-[min(50vw,12rem)] max-sm:pr-2 max-sm:text-[13px]"
    >
      <span className={`${gripClassName} text-violet-600`}>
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
