import type { StandardFnSchema } from "@fn-sphere/core";
import { z } from "zod";
import type { $ZodFunction, $ZodTuple, $ZodType } from "zod/v4/core";
import { inspectFlow, type FlowOptions } from "./inspection/inspect.js";
import type { FlowDiagnostic } from "./types.js";

type RuntimeFn = (...args: unknown[]) => unknown;
type CompiledFlowFunction = $ZodFunction<$ZodTuple, $ZodType>;

export type FlowCompilation =
  | { valid: false; diagnostics: FlowDiagnostic[] }
  | {
      valid: true;
      diagnostics: FlowDiagnostic[];
      compiled: StandardFnSchema<CompiledFlowFunction>;
    };

const implementFn = (fnSchema: StandardFnSchema): RuntimeFn =>
  fnSchema.skipValidate
    ? (fnSchema.implement as RuntimeFn)
    : (fnSchema.define.implement(fnSchema.implement) as RuntimeFn);

export function compileFlow(options: FlowOptions): FlowCompilation {
  const inspected = inspectFlow(options);
  if (!inspected.valid) return inspected;

  const { inputSchemas, outputSchema, diagnostics } = inspected;
  const inputCount = inputSchemas.length;
  const steps = inspected.plan().map(({ fn, inputs }) => ({
    run: implementFn(fn),
    inputs,
  }));

  const implement = (...values: unknown[]) => {
    // Reserve input positions; node results follow in topological order.
    values.length = inputCount;
    for (const { run, inputs } of steps) {
      values.push(run(...inputs.map((index) => values[index])));
    }
    // Every active function feeds the sole output, so its source runs last.
    return values.at(-1);
  };

  return {
    valid: true,
    diagnostics,
    compiled: {
      name: options.flow.name,
      define: z.function({ input: inputSchemas, output: outputSchema }),
      implement,
    },
  };
}
