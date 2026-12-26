// Geometry in metres, shared by the drawing preview and the stored building elements.
import { language } from "./i18n.js";
const t = (es, en) => (language() === "es" ? es : en);
export const shapes = {
  wall: [t("Pared", "Wall"), "M3 7h18v10H3zM3 12h18M8 7v5m8-5v5m-4 0v5"],
  rect: [t("Zona", "Zone"), "M3 5h18v14H3zM7 9h10v6H7z"],
  bar: [t("Tramo", "Beam"), "M2 9h20v6H2zM2 15l5-6 5 6 5-6 5 6"],
  frame: [t("Marco", "Frame"), "M3 4h18v16H3zM6 7h12v10H6z"],
  ring: [t("Aro", "Ring"), "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0"],
  triangle: [t("Triángulo", "Triangle"), "M12 2 1 21h22zM12 9l-5 9h10z"],
  tower: [t("Torre", "Tower"), "M5 21h14M9 21V3h6v18M9 3l6 6-6 6 6 6"],
};
const round = (n) => Math.round(100 * n) / 100;
export function normalize(plan) {
  if (!plan.structures) {
    const r = plan.diameter / 2;
    plan.structures = [
      {
        id: "original",
        kind: "ring",
        name: t("Truss circular", "Circular truss"),
        mount: "hanging",
        x: plan.cx - r,
        y: plan.cy - r,
        x2: plan.cx + r,
        y2: plan.cy + r,
        z: plan.trussHeight ?? 4.6,
      },
    ];
  }
  for (const key of ["diameter", "trussHeight", "cx", "cy"]) delete plan[key];
  plan.lights ??= [];
  for (const h of plan.heads) h.mount ??= "ceiling";
  for (const l of [...plan.look, ...plan.positions.flatMap((p) => p.look)]) l.z ??= 0;
  return plan;
}
export function perimeter(w, d, z, id) {
  const pts = [
    [0, 0],
    [w, 0],
    [w, d],
    [0, d],
  ];
  return pts.map(([x, y], i) => ({
    id: id(),
    kind: "wall",
    name: shapes.wall[0] + " " + (i + 1),
    mount: "floor",
    x,
    y,
    x2: pts[(i + 1) % 4][0],
    y2: pts[(i + 1) % 4][1],
    z,
  }));
}
export function snap(plan, pt, origin, enabled) {
  const clamp = (n, max) => Math.max(0, Math.min(max, n));
  let x = clamp(pt.x, plan.width),
    y = clamp(pt.y, plan.depth);
  if (enabled) {
    const threshold = Math.min(0.25, Math.max(plan.width, plan.depth) * 0.015);
    const ends = plan.structures
      .filter((s) => s.kind === "wall" || s.kind === "bar")
      .flatMap((s) => [
        { x: s.x, y: s.y },
        { x: s.x2, y: s.y2 },
      ]);
    const found = ends.find((s) => Math.hypot(x - s.x, y - s.y) < threshold);
    if (found) return found;
    x = clamp(Math.round(x * 10) / 10, plan.width);
    y = clamp(Math.round(y * 10) / 10, plan.depth);
    if (origin) {
      if (Math.abs(x - origin.x) < threshold) x = origin.x;
      if (Math.abs(y - origin.y) < threshold) y = origin.y;
    }
  }
  return { x: clamp(round(x), plan.width), y: clamp(round(y), plan.depth) };
}
export function sketch(kind, a, b, z, mount) {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y),
    w = round(Math.abs(a.x - b.x)),
    h = round(Math.abs(a.y - b.y));
  if (kind === "rect") return { shape: "rect", x, y, w, h };
  const box = { kind, z, mount: kind === "wall" || kind === "tower" ? "floor" : mount };
  if (kind === "tower") return { ...box, ...a, x2: a.x, y2: a.y };
  if (kind === "wall" || kind === "bar") return { ...box, ...a, x2: b.x, y2: b.y };
  const size = Math.min(w, h);
  return {
    ...box,
    x,
    y,
    x2: round(x + (kind === "ring" ? size : w)),
    y2: round(y + (kind === "ring" ? size : h)),
  };
}
export function drawStructure(s, { line, dot, p, top, label, k }, draft = false) {
  const { x, y, x2, y2, z, kind } = s;
  const c = draft ? "#77f2cf" : "#9aafc8";
  const a = [x, y],
    b = [x2, y2],
    dx = x2 - x,
    dy = y2 - y;
  if (kind === "wall") {
    if (!top) {
      line([a, b, [x2, y2, z], [x, y, z], a], "#7baac399", "#6595b32e", 1.2);
      line(
        [
          [x, y, z],
          [x2, y2, z],
        ],
        c,
        null,
        2.5,
      );
    }
    line([a, b], "#080d14", null, top ? 8 : 4);
    line([a, b], c, null, top ? 5 : 2);
    if (top) for (const pt of [a, b]) dot(p(...pt), 3, "#cfdeed", "#6d8fab");
  } else {
    const circle = kind === "ring";
    const ring = (fraction = 1) =>
      Array.from({ length: 65 }, (_, i) => [
        x + (dx / 2) * (1 + fraction * Math.cos((i * Math.PI) / 32)),
        y + (dy / 2) * (1 + fraction * Math.sin((i * Math.PI) / 32)),
      ]);
    const points = circle
      ? ring()
      : kind === "frame"
        ? [a, [x2, y], b, [x, y2], a]
        : kind === "triangle"
          ? [[x + dx / 2, y], b, [x, y2], [x + dx / 2, y]]
          : [a, b];
    const truss = (points, z0, z1, vertical = false) => {
      const edge = (pt, h) => (vertical ? [pt[0] + h, pt[1], pt[2]] : [...pt, h]);
      const rail = (h) => points.map((pt) => edge(pt, h));
      for (const h of [z0, z1]) {
        line(rail(h), "#0a111d", null, 4);
        line(rail(h), c, null, 1.7);
      }
      if (top && !vertical) return;
      for (let i = 1; i < points.length; i++) {
        const one = points[i - 1],
          two = points[i];
        const count = circle
          ? 1
          : Math.min(120, Math.max(1, Math.ceil(Math.hypot(...one.map((v, j) => two[j] - v)) / 0.36)));
        const chain = Array.from({ length: count + 1 }, (_, n) =>
          edge(
            one.map((v, j) => v + ((two[j] - v) * n) / count),
            (n + i) % 2 ? z0 : z1,
          ),
        );
        line(chain, c, null, 1);
      }
    };
    const pole = ([u, v]) => {
      if (!top)
        truss(
          [
            [u, v, 0],
            [u, v, z],
          ],
          -0.105,
          0.105,
          true,
        );
      dot(p(u, v), Math.min(7, Math.max(k * 0.14, 4)), "#263a50", c, 2);
    };
    if (kind === "tower") pole(a);
    else {
      if (!top) line(points, "#657d9666", null, 1, [4, 4]);
      if (s.mount === "floor")
        for (const base of circle
          ? [0, 16, 32, 48].map((i) => points[i])
          : kind === "bar"
            ? points
            : points.slice(0, -1))
          pole(base);
      truss(points, z, Math.max(0, z - 0.24));
      if (circle)
        line(
          ring(0.96).map((pt) => [...pt, z]),
          "#627489",
          null,
          1,
        );
    }
  }
  if (draft) {
    const length = Math.hypot(dx, dy);
    const text =
      kind === "wall" || kind === "bar"
        ? length.toFixed(2)
        : kind === "tower"
          ? z
          : kind === "ring"
            ? "Ø " + dx.toFixed(2)
            : dx.toFixed(2) + " × " + dy.toFixed(2);
    const [u, v] = p((x + x2) / 2, (y + y2) / 2);
    label([u, v - 18], text + " m", "#081519", "#77f2cf");
  }
}

// Hit testing uses the same floor coordinates in the top view, including diagonal walls.
export function elementAt(plan, point, tolerance) {
  const distance = (x, y, x2, y2) => {
    const dx = x2 - x,
      dy = y2 - y;
    const u = Math.max(0, Math.min(1, ((point.x - x) * dx + (point.y - y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(point.x - x - u * dx, point.y - y - u * dy);
  };
  for (const item of [...plan.zones, ...plan.structures].reverse()) {
    const { x, y, kind } = item,
      x2 = item.x2 ?? x + item.w,
      y2 = item.y2 ?? y + item.h;
    const mid = (x + x2) / 2;
    if (kind === "ring" || item.shape === "ellipse") {
      const r = (x2 - x) / 2,
        h = (y2 - y) / 2;
      if (Math.abs(Math.hypot((point.x - mid) / r, (point.y - y - h) / h) - 1) * Math.min(r, h) < tolerance)
        return item;
      continue;
    }
    const pts =
      kind === "triangle"
        ? [
            [mid, y],
            [x2, y2],
            [x, y2],
            [mid, y],
          ]
        : !kind || kind === "frame"
          ? [
              [x, y],
              [x2, y],
              [x2, y2],
              [x, y2],
              [x, y],
            ]
          : [
              [x, y],
              [x2, y2],
            ];
    if (pts.some((pt, i) => i && distance(...pts[i - 1], ...pt) < tolerance)) return item;
  }
}
