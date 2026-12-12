import type { StandardFnSchema } from "@fn-sphere/core";
import type { $ZodTuple, $ZodType } from "zod/v4/core";
import {
  inspectConnections,
  type AddError,
  type ResolvedFnNode,
} from "./connections.js";
import {
  inspectGraph,
  indexUnique,
  orderFnNodes,
  type ActiveFlow,
} from "./graph.js";
import type { FlowFnNodeSpec, FlowSpec } from "../schema.js";
import type { FlowAnalysis, FlowDiagnostic } from "../types.js";

export type FlowOptions = {
  flow: FlowSpec;
  fnList: readonly StandardFnSchema[];
};

const getInputSchemas = (fnSchema: Pick<StandardFnSchema, "define">) => {
  const input = fnSchema.define._zod.def.input;
  if (input._zod.def.type !== "tuple") {
    return undefined;
  }
  const tuple = input as $ZodTuple;
  if (tuple._zod.def.rest) {
    return undefined;
  }
  return tuple._zod.def.items as $ZodType[];
};

const validateGraphStructure = (active: ActiveFlow, addError: AddError) => {
  for (const nodeId of active.duplicateNodeIds) {
    addError({
      code: "duplicate-node-id",
      message: `Duplicate node id: ${nodeId}`,
      nodeId,
    });
  }
  for (const edgeId of active.duplicateEdgeIds) {
    addError({
      code: "duplicate-edge-id",
      message: `Duplicate edge id: ${edgeId}`,
      edgeId,
    });
  }

  const requireOne = (kind: "input" | "output", count: number) => {
    if (count === 0) {
      addError({
        code: `missing-${kind}-node`,
        message: `Flow requires one ${kind} node.`,
      });
    } else if (count > 1) {
      addError({
        code: `multiple-${kind}-nodes`,
        message: `Flow requires exactly one ${kind} node.`,
      });
    }
  };
  requireOne("input", active.inputCount);
  requireOne("output", active.outputCount);
};

const resolveFnNodes = (
  nodes: readonly FlowFnNodeSpec[],
  fnList: readonly StandardFnSchema[],
  addError: AddError,
) => {
  const { byKey: fnByName, duplicates } = indexUnique(
    fnList,
    (fnSchema) => fnSchema.name,
  );
  const duplicateFnNames = new Set(duplicates);

  const fnByNodeId = new Map<string, ResolvedFnNode>();
  for (const node of nodes) {
    if (duplicateFnNames.has(node.fnName)) {
      addError({
        code: "duplicate-function-name",
        message: `Duplicate function name: ${node.fnName}`,
        nodeId: node.id,
      });
      continue;
    }
    const fnSchema = fnByName.get(node.fnName);
    if (!fnSchema) {
      addError({
        code: "unknown-function",
        message: `Unknown function: ${node.fnName}`,
        nodeId: node.id,
      });
      continue;
    }
    const inputSchemas = getInputSchemas(fnSchema);
    if (!inputSchemas) {
      addError({
        code: "unsupported-function-input",
        message: `Function ${node.fnName} must use a fixed tuple input schema.`,
        nodeId: node.id,
      });
      continue;
    }
    fnByNodeId.set(node.id, {
      fn: fnSchema,
      inputSchemas,
      outputSchema: fnSchema.define._zod.def.output,
    });
  }

  return fnByNodeId;
};

export const inspectFlow = ({ flow, fnList }: FlowOptions) => {
  const diagnostics: FlowDiagnostic[] = [];
  const addError: AddError = (diagnostic) => {
    diagnostics.push({ ...diagnostic, severity: "error" });
  };

  const active = inspectGraph(flow);
  validateGraphStructure(active, addError);
  for (const node of active.unreachable) {
    diagnostics.push({
      severity: "warning",
      code: "unreachable-node",
      message: `Node ${node.id} does not contribute to the flow output.`,
      nodeId: node.id,
    });
  }

  const fnByNodeId = resolveFnNodes(active.fnNodes, fnList, addError);
  const { inputSchemas, outputSchema } = inspectConnections({
    flow: active,
    fnByNodeId,
    addError,
  });

  const orderedNodes = orderFnNodes(active);
  if (orderedNodes.length !== active.fnNodes.length) {
    addError({
      code: "cycle",
      message: "Flow contains a cycle.",
    });
  }

  const inputNode = active.inputNode;
  if (
    diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
    !inputNode ||
    !outputSchema
  ) {
    return { valid: false as const, diagnostics };
  }

  // Only compilation needs value positions. Every source has been validated.
  const plan = () => {
    const slots = new Map<string, number>();
    return orderedNodes.map((id, index) => {
      const { fn, inputSchemas: parameters } = fnByNodeId.get(id)!;
      const inputs = parameters.map((_, handle) => {
        const edge = active.getIncomingEdges(id, handle)[0]!;
        return edge.source === inputNode.id
          ? edge.sourceHandle
          : slots.get(edge.source)!;
      });
      slots.set(id, inputSchemas.length + index);
      return { fn, inputs };
    });
  };

  return {
    valid: true as const,
    diagnostics,
    inputSchemas,
    outputSchema,
    plan,
  };
};

export const analyzeFlow = (options: FlowOptions): FlowAnalysis => {
  const { valid, diagnostics } = inspectFlow(options);
  return { valid, diagnostics };
};
