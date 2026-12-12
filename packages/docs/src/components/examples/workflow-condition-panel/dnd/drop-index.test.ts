import { createFilterGroup, createSingleFilter } from "@fn-sphere/filter";
import { describe, expect, test } from "vitest";
import { getDropIndex } from "./drop-index";

describe("getDropIndex", () => {
  const first = createSingleFilter();
  const middle = createSingleFilter();
  const last = createSingleFilter();
  const group = createFilterGroup({
    op: "or",
    conditions: [first, middle, last],
  });

  test("indexes the destination after removing the source", () => {
    expect(getDropIndex(group, 0, last.id)).toBe(0);
    expect(getDropIndex(group, 1, last.id)).toBe(1);
    expect(getDropIndex(group, 2, first.id)).toBe(1);
    expect(getDropIndex(group, 3, first.id)).toBe(2);
  });

  test("ignores both gaps around the source", () => {
    expect(getDropIndex(group, 1, middle.id)).toBeNull();
    expect(getDropIndex(group, 2, middle.id)).toBeNull();
  });

  test("keeps cross-group gaps, including either side of a nested group", () => {
    const root = createFilterGroup({ op: "and", conditions: [group] });
    expect(getDropIndex(root, 0, first.id)).toBe(0);
    expect(getDropIndex(root, 1, first.id)).toBe(1);
    expect(getDropIndex(group, 1, createSingleFilter().id)).toBe(1);
    expect(getDropIndex(createFilterGroup(), 0, first.id)).toBe(0);
  });

  test.each([-1, 4, 1.5, NaN])("rejects invalid gap %s", (gap) => {
    expect(getDropIndex(group, gap, first.id)).toBeNull();
  });
});
