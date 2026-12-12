import { arithmeticFns } from "@fn-sphere/core";
import { describe, expect, test, vi } from "vitest";
import { z } from "zod";
import {
  analyzeFlow,
  compileFlow,
  type FlowEdgeSpec,
  type FlowSpec,
} from "./index.js";

const add = arithmeticFns.find((fn) => fn.name === "add")!;
const multiply = arithmeticFns.find((fn) => fn.name === "multiply")!;

const connect = (
  source: string,
  target: string,
  targetHandle = 0,
  sourceHandle = 0,
): FlowEdgeSpec => ({
  id: `${source}-${sourceHandle}-${target}-${targetHandle}`,
  source,
  sourceHandle,
  target,
  targetHandle,
});

const fromInput = (handle: number, target: string, targetHandle = 0) =>
  connect("input", target, targetHandle, handle);

const createFormula = (factor = fromInput(2, "product", 1)): FlowSpec => ({
  version: 1,
  name: "formula",
  nodes: [
    { id: "input", type: "input" },
    { id: "sum", type: "fn", fnName: "add" },
    { id: "product", type: "fn", fnName: "multiply" },
    { id: "output", type: "output" },
  ],
  edges: [
    fromInput(0, "sum"),
    fromInput(1, "sum", 1),
    connect("sum", "product"),
    factor,
    connect("product", "output"),
  ],
});

const compileValid = (options: Parameters<typeof compileFlow>[0]) => {
  const result = compileFlow(options);
  if (!result.valid) throw new Error("Expected a compiled flow");
  return result;
};

describe("analyzeFlow", () => {
  test("reports the same missing input during analysis and compilation", () => {
    const flow = createFormula();
    flow.edges = flow.edges.filter((edge) => edge.sourceHandle !== 1);
    const options = { flow, fnList: arithmeticFns };

    const analysis = analyzeFlow(options);
    expect(analysis).toMatchObject({
      valid: false,
      diagnostics: [
        { code: "unresolved-input-schema", handle: 1 },
        {
          severity: "error",
          code: "missing-input-edge",
          nodeId: "sum",
          handle: 1,
        },
      ],
    });
    expect(compileFlow(options)).toEqual(analysis);
  });

  test("rejects multiple edges targeting the same input", () => {
    const flow = createFormula();
    flow.edges.push(fromInput(3, "sum", 1));

    expect(analyzeFlow({ flow, fnList: arithmeticFns })).toMatchObject({
      valid: false,
      diagnostics: [{ code: "multiple-input-edges", nodeId: "sum", handle: 1 }],
    });
  });

  test("rejects multiple consumers of one flow input", () => {
    const flow = createFormula(fromInput(0, "product", 1));

    expect(analyzeFlow({ flow, fnList: arithmeticFns })).toMatchObject({
      valid: false,
      diagnostics: [
        { code: "multiple-input-consumers", nodeId: "input", handle: 0 },
      ],
    });
  });

  test("cannot infer an input schema from a direct edge to the output", () => {
    const flow: FlowSpec = {
      version: 1,
      name: "passthrough",
      nodes: [
        { id: "input", type: "input" },
        { id: "output", type: "output" },
      ],
      edges: [fromInput(0, "output")],
    };

    expect(analyzeFlow({ flow, fnList: [] })).toMatchObject({
      valid: false,
      diagnostics: [{ code: "unresolved-input-schema", handle: 0 }],
    });
  });

  test("rejects functions without fixed tuple inputs", () => {
    const variadicAdd = {
      name: "add",
      define: z.function({ input: z.array(z.number()), output: z.number() }),
      implement: (...values: number[]) => values.reduce((a, b) => a + b, 0),
    };
    const analysis = analyzeFlow({
      flow: createFormula(),
      fnList: [variadicAdd, multiply],
    });

    expect(analysis.valid).toBe(false);
    expect(analysis.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "unsupported-function-input",
        nodeId: "sum",
      }),
    );
  });

  test("ignores cycles and extra input consumers outside the output path", () => {
    const flow = createFormula();
    flow.nodes.push(
      { id: "a", type: "fn", fnName: "add" },
      { id: "b", type: "fn", fnName: "add" },
    );
    flow.edges.push(
      connect("a", "b"),
      connect("b", "a"),
      fromInput(0, "a", 1),
      fromInput(1, "b", 1),
    );

    expect(analyzeFlow({ flow, fnList: arithmeticFns })).toMatchObject({
      valid: true,
      diagnostics: [
        { severity: "warning", code: "unreachable-node", nodeId: "a" },
        { severity: "warning", code: "unreachable-node", nodeId: "b" },
      ],
    });
  });

  test("rejects a cycle that contributes to the output", () => {
    const flow = createFormula();
    flow.edges = [
      fromInput(0, "sum", 1),
      connect("product", "sum"),
      connect("sum", "product"),
      fromInput(1, "product", 1),
      connect("product", "output"),
    ];

    expect(analyzeFlow({ flow, fnList: arithmeticFns })).toMatchObject({
      valid: false,
      diagnostics: [{ severity: "error", code: "cycle" }],
    });
  });

  test("does not report reachability without an output", () => {
    const flow = createFormula();
    flow.nodes = flow.nodes.filter((node) => node.type !== "output");

    expect(analyzeFlow({ flow, fnList: arithmeticFns })).toMatchObject({
      valid: false,
      diagnostics: [{ code: "missing-output-node" }],
    });
  });

  test("ignores an edge to a missing target outside the output path", () => {
    const flow = createFormula();
    flow.edges.push(connect("product", "missing"));

    expect(analyzeFlow({ flow, fnList: arithmeticFns })).toEqual({
      valid: true,
      diagnostics: [],
    });
  });

  test("ignores duplicate function names unused by the flow", () => {
    const subtract = arithmeticFns.find((fn) => fn.name === "subtract")!;
    const fnList = [...arithmeticFns, subtract];

    expect(analyzeFlow({ flow: createFormula(), fnList })).toEqual({
      valid: true,
      diagnostics: [],
    });
  });

  test("rejects a duplicate function name used by the flow", () => {
    const analysis = analyzeFlow({
      flow: createFormula(),
      fnList: [...arithmeticFns, add],
    });

    expect(analysis.valid).toBe(false);
    expect(analysis.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: "error",
        code: "duplicate-function-name",
        nodeId: "sum",
      }),
    );
  });
});

describe("compileFlow", () => {
  test("runs ready functions in declaration order and binds arguments by port", () => {
    const calls: string[] = [];
    const constant = (name: string, value: number) => ({
      name,
      define: z.function({ input: [], output: z.number() }),
      implement: () => {
        calls.push(name);
        return value;
      },
    });
    const { compiled } = compileValid({
      flow: {
        version: 1,
        name: "difference",
        nodes: [
          { id: "input", type: "input" },
          { id: "right", type: "fn", fnName: "two" },
          { id: "left", type: "fn", fnName: "five" },
          { id: "diff", type: "fn", fnName: "subtract" },
          { id: "output", type: "output" },
        ],
        edges: [
          connect("left", "diff"),
          connect("right", "diff", 1),
          connect("diff", "output"),
        ],
      },
      fnList: [...arithmeticFns, constant("two", 2), constant("five", 5)],
    });
    expect(compiled.implement()).toBe(3);
    expect(calls).toEqual(["two", "five"]);
  });

  test("handles a deep chain without exhausting the call stack", () => {
    const chain = Array.from({ length: 12_000 }, (_, index) => ({
      id: String(index),
      type: "fn" as const,
      fnName: "increment",
    }));
    const { compiled } = compileValid({
      flow: {
        version: 1,
        name: "chain",
        nodes: [
          { id: "input", type: "input" },
          ...chain,
          { id: "output", type: "output" },
        ],
        edges: [
          ...chain.map(({ id }, i) => connect(chain[i - 1]?.id ?? "input", id)),
          connect(chain.at(-1)!.id, "output"),
        ],
      },
      fnList: [
        {
          name: "increment",
          define: z.function({ input: [z.number()], output: z.number() }),
          implement: (value: number) => value + 1,
        },
      ],
    });
    expect(compiled.implement(1)).toBe(chain.length + 1);
  });

  test("warns about an invalid draft without adding its input to the compiled flow", () => {
    const flow = createFormula();
    flow.nodes.push({ id: "draft", type: "fn", fnName: "missing" });
    flow.edges.push(fromInput(3, "draft"));
    const options = { flow, fnList: arithmeticFns };

    const { compiled, diagnostics } = compileValid(options);
    expect(diagnostics).toMatchObject([
      { severity: "warning", code: "unreachable-node", nodeId: "draft" },
    ]);
    expect(analyzeFlow(options)).toEqual({ valid: true, diagnostics });

    const run = compiled.define.implement(compiled.implement);
    expect(run(3, 4, 5)).toBe(35);
    expect(() => run(3, 4, 5, 6)).toThrow();
  });

  test("evaluates shared dependencies once per run regardless of graph ordering", () => {
    const flow = createFormula(connect("sum", "product", 1));
    flow.nodes.reverse();
    flow.edges.reverse();
    const implement = vi.fn(add.implement);
    const { compiled } = compileValid({
      flow,
      fnList: [{ ...add, implement }, multiply],
    });
    const run = compiled.define.implement(compiled.implement);

    expect(run(1, 2)).toBe(9);
    expect(run(2, 3)).toBe(25);
    expect(implement).toHaveBeenCalledTimes(2);
  });

  test("keeps downstream results stable with omitted or extra raw arguments", () => {
    const optionalAdd = {
      name: "add",
      define: z.function({
        input: [z.number(), z.number().optional()],
        output: z.number(),
      }),
      implement: (a: number, b?: number) => a + (b ?? 0),
    };
    const { compiled } = compileValid({
      flow: createFormula(connect("sum", "product", 1)),
      fnList: [optionalAdd, multiply],
    });

    expect(compiled.implement(3)).toBe(9);
    expect(compiled.implement(3, 4, 999)).toBe(49);
    expect(() => compiled.implement("3", 4)).toThrow();
  });

  test("allows a compiled flow to be used as a function node", () => {
    const { compiled: formula } = compileValid({
      flow: createFormula(),
      fnList: arithmeticFns,
    });
    const { compiled } = compileValid({
      flow: {
        version: 1,
        name: "nestedFormula",
        nodes: [
          { id: "input", type: "input" },
          { id: "formula", type: "fn", fnName: "formula" },
          { id: "add", type: "fn", fnName: "add" },
          { id: "output", type: "output" },
        ],
        edges: [
          fromInput(0, "formula"),
          fromInput(1, "formula", 1),
          fromInput(2, "formula", 2),
          connect("formula", "add"),
          fromInput(3, "add", 1),
          connect("add", "output"),
        ],
      },
      fnList: [formula, add],
    });
    const run = compiled.define.implement(compiled.implement);

    expect(run(1, 2, 3, 4)).toBe(13);
  });
});
