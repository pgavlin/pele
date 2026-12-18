// Both hosts preserve the original synchronous operation and record identities.
export function createNativeLayered(run) {
  return function layered(nodes, edges, options) {
    return run(nodes, edges, options);
  };
}
export function createWasmLayered(run) {
  return function layered(nodes, edges, options) {
    const payload = JSON.stringify({ nodes, edges, options: {
      ...options,
      groups: options.groups ? { of: Array.from(options.groups.of), parent: Array.from(options.groups.parent) } : undefined,
    } });
    const output = JSON.parse(run(payload));
    if (output.nodes.length !== nodes.length || output.edges.length !== edges.length) throw new Error('Rust layout changed graph cardinality');
    for (let i = 0; i < nodes.length; i++) {
      Object.assign(nodes[i], output.nodes[i]);
      if (nodes[i].hint === null) nodes[i].hint = NaN;
      if (nodes[i].key === null) nodes[i].key = NaN;
    }
    for (let i = 0; i < edges.length; i++) Object.assign(edges[i], output.edges[i]);
    return output.result;
  };
}
