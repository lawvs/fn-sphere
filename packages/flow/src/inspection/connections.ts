import type { StandardFnSchema } from "@fn-sphere/core";
import { isCompatibleType } from "zod-compare";
import type { $ZodType } from "zod/v4/core";
import type { FlowEdgeSpec } from "../schema.js";
import type { FlowDiagnostic } from "../types.js";
import type { ActiveFlow } from "./graph.js";

export type ResolvedFnNode = {
  fn: StandardFnSchema;
  inputSchemas: $ZodType[];
  outputSchema: $ZodType;
};

type InspectConnectionsOptions = {
  flow: ActiveFlow;
  fnByNodeId: Map<string, ResolvedFnNode>;
  addError: (diagnostic: Omit<FlowDiagnostic, "severity">) => void;
};

const isHandleIndex = (handle: number) =>
  Number.isInteger(handle) && handle >= 0;

type ResolvedSource =
  { type: "input"; handle: number } | { type: "fn"; schema: $ZodType };

export const inspectConnections = ({
  flow,
  fnByNodeId,
  addError,
}: InspectConnectionsOptions) => {
  const { edges, nodeById, inputNode, outputNode, getIncomingEdges } = flow;

  // Presence records a consumer even when its schema cannot be resolved.
  const inputBindings = new Map<number, $ZodType | undefined>();

  const invalidHandle = (
    edge: FlowEdgeSpec,
    side: "source" | "target",
    message: string,
  ) => {
    addError({
      code: `invalid-${side}-handle`,
      message,
      edgeId: edge.id,
      nodeId: edge[side],
      handle: edge[`${side}Handle`],
    });
    return undefined;
  };

  const inspectSource = (edge: FlowEdgeSpec): ResolvedSource | undefined => {
    const { source, sourceHandle: handle } = edge;
    const node = nodeById.get(source);
    if (!node) {
      addError({
        code: "unknown-source-node",
        message: `Unknown source node: ${source}`,
        edgeId: edge.id,
        nodeId: source,
      });
      return undefined;
    }
    if (node.type === "input") {
      if (!isHandleIndex(handle)) {
        return invalidHandle(edge, "source", `Invalid input handle: ${handle}`);
      }
      if (inputBindings.has(handle)) {
        addError({
          code: "multiple-input-consumers",
          message: `Flow input handle ${handle} can only connect to one node.`,
          edgeId: edge.id,
          nodeId: source,
          handle,
        });
      }
      return { type: "input", handle };
    }
    if (node.type === "output") {
      return invalidHandle(
        edge,
        "source",
        "Output nodes cannot be edge sources.",
      );
    }
    if (handle !== 0) {
      return invalidHandle(
        edge,
        "source",
        `Invalid function output handle: ${handle}`,
      );
    }
    const schema = fnByNodeId.get(source)?.outputSchema;
    return schema && { type: "fn", schema };
  };

  const inspectTarget = (edge: FlowEdgeSpec) => {
    const { target, targetHandle: handle } = edge;
    // The output slice contains only edges targeting an existing node.
    const node = nodeById.get(target)!;
    if (node.type === "input") {
      return invalidHandle(
        edge,
        "target",
        "Input nodes cannot be edge targets.",
      );
    }
    if (node.type === "output") {
      if (handle !== 0) {
        return invalidHandle(
          edge,
          "target",
          `Invalid flow output handle: ${handle}`,
        );
      }
      return undefined;
    }
    const fn = fnByNodeId.get(target);
    const schema = fn?.inputSchemas[handle];
    if (!isHandleIndex(handle) || (fn && !schema)) {
      return invalidHandle(
        edge,
        "target",
        `Invalid function input handle: ${handle}`,
      );
    }
    return schema;
  };

  for (const edge of edges) {
    const source = inspectSource(edge);
    const targetSchema = inspectTarget(edge);
    if (source?.type === "input") {
      inputBindings.set(
        source.handle,
        inputBindings.get(source.handle) ?? targetSchema,
      );
    }

    if (
      source?.type === "fn" &&
      targetSchema &&
      !isCompatibleType(targetSchema, source.schema)
    ) {
      addError({
        code: "incompatible-edge",
        message: `Incompatible edge: ${edge.id}`,
        edgeId: edge.id,
      });
    }

    const portEdges = getIncomingEdges(edge.target, edge.targetHandle);
    if (portEdges.length > 1 && portEdges[0] === edge) {
      addError({
        code: "multiple-input-edges",
        message: `Multiple edges target ${edge.target}.${edge.targetHandle}.`,
        edgeId: edge.id,
        nodeId: edge.target,
        handle: edge.targetHandle,
      });
    }
  }

  const inputSchemas: $ZodType[] = [];
  const lastInputHandle = Math.max(-1, ...inputBindings.keys());
  for (let handle = 0; handle <= lastInputHandle; handle += 1) {
    const inputSchema = inputBindings.get(handle);
    if (inputSchema) {
      inputSchemas.push(inputSchema);
      continue;
    }
    addError({
      code: "unresolved-input-schema",
      message: `Cannot infer schema for flow input handle ${handle}.`,
      ...(inputNode ? { nodeId: inputNode.id } : {}),
      handle,
    });
  }

  for (const [nodeId, fnNode] of fnByNodeId) {
    for (const handle of fnNode.inputSchemas.keys()) {
      if (getIncomingEdges(nodeId, handle).length === 0) {
        addError({
          code: "missing-input-edge",
          message: `Missing edge for ${nodeId}.${handle}.`,
          nodeId,
          handle,
        });
      }
    }
  }

  const outputEdge = outputNode
    ? getIncomingEdges(outputNode.id, 0)[0]
    : undefined;
  if (outputNode && !outputEdge) {
    addError({
      code: "missing-input-edge",
      message: `Missing edge for ${outputNode.id}.input.`,
      nodeId: outputNode.id,
      handle: 0,
    });
  }

  const outputSchema = outputEdge
    ? fnByNodeId.get(outputEdge.source)?.outputSchema
    : undefined;

  return { inputSchemas, outputSchema };
};
