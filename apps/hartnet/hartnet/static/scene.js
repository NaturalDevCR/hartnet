import { ray, beamRadius } from "./aim.js";

export const accents = ["#46e2fe", "#ca91ff"];
export function rgb({ color: [r, g, b, w] }) {
  const scale = 255 / (Math.max(r, g, b, w) || 255);
  return [r, g, b].map((c) => Math.min(255, Math.round((c + w) * scale)));
}
const tau = Math.PI * 2;
const circle = (fn, n = 80) =>
  Array.from({ length: n + 1 }, (_, i) => fn(Math.cos((i * tau) / n), Math.sin((i * tau) / n)));
const corners = (x, y, w, h) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
  [x, y],
];
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// Orthographic camera. Invert the same transform on the active target plane.
export function draw(canvas, stage, look, view) {
  const ctx = canvas.getContext("2d");
  const W = canvas.clientWidth,
    H = canvas.clientHeight,
    ratio = Math.min(devicePixelRatio, 2);
  if (!W || !H) return;
  if (canvas.width !== Math.round(W * ratio) || canvas.height !== Math.round(H * ratio)) {
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const { width: w, depth: d, diameter, cx, cy, trussHeight: truss } = stage;
  const top = view.top,
    a = top ? 0 : view.azimuth,
    b = top ? Math.PI / 2 : view.elevation;
  const ca = Math.cos(a),
    sa = Math.sin(a),
    sb = Math.sin(b),
    cb = Math.cos(b);
  const maxZ = Math.max(
    truss,
    ...stage.heads.map((h) => h.height),
    ...look.map((l) => l.z),
    ...view.markers.map((l) => l.z),
  );
  const spanX = w * Math.abs(ca) + d * Math.abs(sa),
    spanY = (d * Math.abs(ca) + w * Math.abs(sa)) * sb + maxZ * cb;
  const k = Math.min((W - 40) / spanX, (H - 122) / spanY) * view.scale;
  const midX = W / 2 + view.dx,
    midY = H / 2 + 6 + (maxZ * cb * k) / 2 + view.dy;
  const p = (x, y, z = 0) => [
    midX + ((x - w / 2) * ca - (y - d / 2) * sa) * k,
    midY + (((x - w / 2) * sa + (y - d / 2) * ca) * sb - z * cb) * k,
  ];
  const path = (pts, stroke, fill, width = 1, dash = []) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.setLineDash(dash);
      ctx.lineWidth = width;
      ctx.strokeStyle = stroke;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  };
  const line = (points, ...rest) =>
    path(
      points.map((x) => p(...x)),
      ...rest,
    );
  const dot = ([x, y], radius, fill, stroke, weight = 1) => {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, tau);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.lineWidth = weight;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  };
  function label([x, y], s, color, fill = null, size = 11, marker = null) {
    ctx.font = "600 " + size + "px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const width = ctx.measureText(s).width + 16;
    if (marker) {
      x = clamp(x, width / 2 + 4, W - width / 2 - 4);
      view.hit.push({ ...marker, x, y, half: width / 2 });
    }
    if (fill) {
      ctx.beginPath();
      ctx.roundRect(x - width / 2, y - 10, width, 20, 5);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  }
  const floor = corners(0, 0, w, d);
  if (!top)
    line(
      [
        ...floor.slice(1, 4),
        ...floor
          .slice(1, 4)
          .reverse()
          .map((x) => [...x, -0.12]),
      ],
      "#405268",
      "#192635",
    );
  line(floor, "#465770", "#152131", 1.4);
  const spacing = Math.max(0.25, 2 ** Math.ceil(Math.log2(Math.max(w, d) / 26)));
  for (let x = spacing; x < w; x += spacing)
    line(
      [
        [x, 0],
        [x, d],
      ],
      x % 1 ? "#213044" : "#304055",
    );
  for (let y = spacing; y < d; y += spacing)
    line(
      [
        [0, y],
        [w, y],
      ],
      y % 1 ? "#213044" : "#304055",
    );
  for (const zone of [...stage.zones, ...(view.draft ? [view.draft] : [])]) {
    const { x, y, w, h, shape } = zone;
    line(
      shape === "rect"
        ? corners(x, y, w, h)
        : circle((u, v) => [x + (w * (u + 1)) / 2, y + (h * (v + 1)) / 2]),
      "#7c9ab4",
      "#7999bd16",
      1.2,
      [5, 4],
    );
    if (zone.name) label(p(x + w / 2, y + h / 2), zone.name.slice(0, 24), "#a9bed2", "#142031cf", 10);
  }
  // Mark the horizontal plane used for clicking at an elevated Z.
  const targetZ = look[view.index].z;
  if (!top && targetZ > 0) {
    line(
      floor.map((pt) => [...pt, targetZ]),
      "#78e5ff75",
      "#8cdef308",
      1,
      [6, 5],
    );
    label(p(0, 0, targetZ), "Z " + targetZ + " m", "#b6e9ff", "#101c2c");
  }
  if (top) {
    const step = Math.max(1, Math.ceil(50 / k));
    for (let x = 0; x <= w; x += step) label(p(x, 0), String(x), "#9aafc9", "#111d2b", 10);
    for (let y = step; y <= d; y += step) label(p(0, y), String(y), "#9aafc9", "#111d2b", 10);
  }
  const ring = (r, z, n) => circle((u, v) => [cx + r * u, cy + r * v, z], n);
  const r = diameter / 2,
    tube = Math.min(0.14, r * 0.08);
  line(ring(r, 0), "#657d964d", null, 1, [4, 4]);
  if (!top) {
    const n = 48;
    const upper = ring(r, truss, n),
      lower = ring(r, truss - tube * 1.9, n);
    for (let i = 0; i < n; i++) {
      line([upper[i], lower[i], upper[i + 1]], "#627489", null, 1.1);
      line([lower[i], upper[i], lower[i + 1]], "#425368", null, 0.8);
    }
    line(ring(r - tube, truss), "#586d85", null, 1.5);
    for (const z of [truss, truss - tube * 1.9]) {
      line(ring(r, z), "#080e17", null, 4);
      line(ring(r, z), "#7e92ac", null, 2);
      line(ring(r, z + 0.018), "#becfe1", null, 0.6);
    }
  }
  for (const [i, h] of stage.heads.entries()) {
    const l = look[i],
      dir = ray(h, l),
      color = rgb(l).join(","),
      c = accents[i],
      focus = view.index === i || view.both;
    const start = p(h.x, h.y, h.height);
    let length = (l.z - h.height) / dir.z;
    // Extend free rays to the bounds of the virtual room.
    let hit = Number.isFinite(length) && length > 0;
    if (!hit) length = Infinity;
    for (const [v, coord, limit] of [
      [dir.x, h.x, w],
      [dir.y, h.y, d],
      [dir.z, h.height, maxZ + 0.5],
    ]) {
      const stop = ((v > 0 ? limit : 0) - coord) / v;
      if (stop >= 0 && stop < length - 1e-6) {
        length = stop;
        hit = false;
      }
    }
    const tx = h.x + length * dir.x,
      ty = h.y + length * dir.y,
      tz = h.height + length * dir.z;
    const end = p(tx, ty, tz),
      radius = beamRadius(l.zoom, length);
    const alpha = l.on && !l.macro && rgb(l).some(Boolean) ? l.brightness / 255 : 0;
    const tint = (o) => "rgba(" + color + "," + o * alpha + ")";
    const base = p(h.x, h.y);
    if (!top) path([start, base], "#cce6ff44", null, 1, [3, 4]);
    if (tz > 0.02 && !top) path([end, p(tx, ty)], c + "90", null, 1, [3, 3]);
    // Intersect a circular cone with the horizontal target plane.
    const horizontal = Math.hypot(dir.x, dir.y);
    const ux = horizontal ? dir.x / horizontal : 1,
      uy = horizontal ? dir.y / horizontal : 0;
    const slope = beamRadius(l.zoom, 1);
    const footprint = circle((u, v) => {
      const dz = dir.z - slope * u * horizontal;
      const t = dz * dir.z <= 0 ? length * 12 : Math.min(length * 12, (tz - h.height) / dz);
      const forward = horizontal + slope * u * dir.z;
      return p(h.x + t * (forward * ux - slope * v * uy), h.y + t * (forward * uy + slope * v * ux), tz);
    });
    if (hit && alpha) {
      ctx.save();
      line(floor.map((pt) => [...pt, tz]));
      ctx.clip();
      const halo = ctx.createRadialGradient(...end, 0, ...end, Math.max(1, radius * k * 1.8));
      halo.addColorStop(0, tint(0.95));
      halo.addColorStop(0.5, tint(0.5));
      halo.addColorStop(1, tint(0));
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, W, H);
      path(footprint, tint(0.85), tint(0.27), 1.3);
      ctx.restore();
    }
    if (!top && alpha) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const dx = end[0] - start[0],
        dy = end[1] - start[1],
        dist = Math.hypot(dx, dy) || 1;
      const normal = [-dy / dist, dx / dist];
      const edge = (pt, v) => pt.map((x, j) => x + normal[j] * v);
      for (let j = 1; j <= 16; j++) {
        const m = j / 16;
        const gradient = ctx.createLinearGradient(...start, ...end);
        gradient.addColorStop(0, tint(0.11));
        gradient.addColorStop(0.4, tint(0.032));
        gradient.addColorStop(1, tint(0.014));
        path(
          [edge(start, -6 * m), edge(start, 6 * m), edge(end, radius * k * m), edge(end, -radius * k * m)],
          null,
          gradient,
        );
      }
      ctx.restore();
    }
    if (top || !alpha) path([start, end], c + "9a", null, 1, [4, 4]);
    if (hit) {
      dot(end, focus ? 9 : 6, "#0b172450", focus ? "#fff" : c, 1.4);
      dot(end, 2.3, "#fff");
      if (focus)
        for (const sign of [-1, 1])
          for (let j = 0; j < 2; j++)
            path(
              [11, 15].map((r) => end.map((v, t) => (t === j ? v + sign * r : v))),
              "#fff",
            );
    }
  }
  view.hit = [];
  for (const [i, h] of stage.heads.entries()) {
    const [x, y] = p(h.x, h.y, h.height),
      c = accents[i],
      selected = view.index === i || view.both;
    view.hit.push({ x, y, head: i });
    const l = look[i],
      flip = h.mount === "floor" ? -1 : 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, flip);
    if (!top) {
      if (h.mount === "wall") {
        const az = ((h.facing ?? 0) * Math.PI) / 180;
        const [u, v] = p(h.x + Math.sin(az), h.y - Math.cos(az), h.height);
        ctx.rotate(Math.atan2(v - y, u - x) - Math.PI / 2);
      }
      if (h.mount === "ceiling")
        path(
          [
            [0, -10],
            [0, p(h.x, h.y, truss)[1] - y],
          ],
          "#8797ad",
          null,
          3,
        );
      path(
        [
          [-12, -11],
          [-12, 0],
          [12, 0],
          [12, -11],
        ],
        "#060a11",
        "#101721",
        4,
      );
      ctx.fillStyle = "#0b1018";
      ctx.fillRect(-15, -17, 30, 7);
      ctx.fillStyle = "#6c7f95";
      ctx.fillRect(-15, -17, 30, 1);
    }
    dot([0, 0], 11, "#080d14", selected ? c : "#8496ac", 1.8);
    dot([0, 0], 7, "#223247", "#465668");
    dot([0, 0], 4, l.on ? "rgb(" + rgb(l).join(",") + ")" : "#425061");
    ctx.restore();
    label(
      [clamp(x, 34, W - 34), y - (top ? 27 : 31 * flip)],
      "S" + (i + 1),
      selected ? "#0b1420" : c,
      selected ? c : "#162333",
      11,
      { head: i },
    );
  }
  for (const l of [...view.markers].sort((a, b) => Number(a.selected) - Number(b.selected))) {
    const pt = p(l.x, l.y, l.z),
      [x, y] = pt;
    view.hit.push({ x, y, id: l.id });
    if (!top && l.z) path([pt, p(l.x, l.y)], "#95a9c2a0", null, 1, [2, 4]);
    if (l.brightness) {
      const glow = ctx.createRadialGradient(x, y, 4, x, y, 38);
      glow.addColorStop(0, l.color + "cd");
      glow.addColorStop(1, l.color + "00");
      ctx.save();
      ctx.globalAlpha = l.brightness / 255;
      dot(pt, 38, glow);
      ctx.restore();
    }
    dot(pt, 10, "#111b2a", l.selected ? "#77f2cf" : "#647889", l.selected ? 3 : 1);
    dot(pt, 6, l.brightness ? l.color : "#243144", l.color);
    if (l.selected || view.markers.length < 10 || view.scale > 1.6) {
      const blocksHead = view.hit.some(
        (m) => m.head !== undefined && Math.abs(m.x - x) < 52 && Math.abs(m.y - y - 23) < 22,
      );
      label(
        [x, y + (blocksHead ? -23 : 23)],
        l.selected ? l.name.slice(0, 22) : l.tag,
        l.selected ? "#0b1824" : "#b5c8e2",
        l.selected ? "#77f2cf" : "#101928dd",
        10,
        { id: l.id },
      );
    }
  }
  return (x, y, z) => {
    const u = (x - midX) / k,
      v = ((y - midY) / k + z * cb) / sb;
    return { x: u * ca + v * sa + w / 2, y: v * ca - u * sa + d / 2, z };
  };
}
