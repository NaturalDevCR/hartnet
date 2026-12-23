export const $ = (selector) => document.querySelector(selector);
export const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
export const option = (value, label, chosen) =>
  `<option value="${escape(value)}" ${value === chosen ? "selected" : ""}>${escape(label)}</option>`;
export const maxOf = (c) => c.max ?? 256 ** c.slots.length - 1;

export function universes(project) {
  const nodes = new Map(project.nodes.map((n) => [n.id, n]));
  const groups = new Map();
  for (const fixture of project.fixtures) {
    const node = nodes.get(fixture.node_id);
    const key = [node.host, node.port ?? 6454, fixture.universe].join(":");
    if (!groups.has(key)) groups.set(key, { names: new Set(), universe: fixture.universe, fixtures: [] });
    const group = groups.get(key);
    group.names.add(node.name);
    group.fixtures.push(fixture);
  }
  return [...groups.values()];
}
