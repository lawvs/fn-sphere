import type { FlowEdgeSpec, FlowFnNodeSpec, FlowSpec } from "../schema.js";

// Keeps the first item per key and reports every later repeat.
export const indexUnique = <T>(
  items: readonly T[],
  getKey: (item: T) => string,
) => {
  const byKey = new Map<string, T>();
  const duplicates: string[] = [];
  for (const item of items) {
    const key = getKey(item);
    if (byKey.has(key)) {
      duplicates.push(key);
      continue;
    }
    byKey.set(key, item);
  }
  return { byKey, duplicates };
};

export const inspectGraph = (flow: FlowSpec) => {
  const { byKey: nodeById, duplicates: duplicateNodeIds } = indexUnique(
    flow.nodes,
    (node) => node.id,
  );
  const { duplicates: duplicateEdgeIds } = indexUnique(
    flow.edges,
    (edge) => edge.id,
  );

  const inputNodes = flow.nodes.filter((node) => node.type === "input");
  const outputNodes = flow.nodes.filter((node) => node.type === "output");
  const outputNode = outputNodes.length === 1 ? outputNodes[0] : undefined;

  const incomingEdges = new Map<string, Map<number, FlowEdgeSpec[]>>();
  for (const edge of flow.edges) {
    const edgesByHandle =
      incomingEdges.get(edge.target) ?? new Map<number, FlowEdgeSpec[]>();
    const edges = edgesByHandle.get(edge.targetHandle) ?? [];
    edges.push(edge);
    edgesByHandle.set(edge.targetHandle, edges);
    incomingEdges.set(edge.target, edgesByHandle);
  }

  // Each new source joins the same worklist, including nodes on invalid edges.
  const reachable = new Set<string>();
  if (outputNode) reachable.add(outputNode.id);
  for (const id of reachable) {
    for (const edges of incomingEdges.get(id)?.values() ?? []) {
      for (const edge of edges) {
        if (nodeById.has(edge.source)) reachable.add(edge.source);
      }
    }
  }

  const fnNodes: FlowFnNodeSpec[] = [];
  const unreachable: FlowFnNodeSpec[] = [];
  if (outputNode) {
    for (const node of flow.nodes) {
      if (node.type !== "fn") continue;
      if (reachable.has(node.id)) fnNodes.push(node);
      else unreachable.push(node);
    }
  }

  return {
    duplicateNodeIds,
    duplicateEdgeIds,
    inputCount: inputNodes.length,
    outputCount: outputNodes.length,
    inputNode: inputNodes[0],
    outputNode,
    nodeById,
    fnNodes,
    unreachable,
    edges: flow.edges.filter((edge) => reachable.has(edge.target)),
    getIncomingEdges: (id: string, handle: number): FlowEdgeSpec[] =>
      incomingEdges.get(id)?.get(handle) ?? [],
  };
};

export type ActiveFlow = ReturnType<typeof inspectGraph>;

export const orderFnNodes = ({ fnNodes, edges }: ActiveFlow) => {
  const dependencies = new Map<
    string,
    { pending: number; consumers: string[] }
  >();
  for (const { id } of fnNodes) {
    dependencies.set(id, { pending: 0, consumers: [] });
  }
  for (const { source, target } of edges) {
    const upstream = dependencies.get(source);
    const downstream = dependencies.get(target);
    if (!upstream || !downstream) continue;
    upstream.consumers.push(target);
    downstream.pending++;
  }

  // Keep declaration order for ready nodes and edge order for their consumers.
  const order = fnNodes
    .map((node) => node.id)
    .filter((id) => dependencies.get(id)!.pending === 0);
  for (const id of order) {
    for (const target of dependencies.get(id)!.consumers) {
      const downstream = dependencies.get(target)!;
      downstream.pending--;
      if (downstream.pending === 0) order.push(target);
    }
  }
  return order;
};
