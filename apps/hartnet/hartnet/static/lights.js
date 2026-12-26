import { escape as esc, option, maxOf } from "./controls.js";
import { language } from "./i18n.js";
const t = (es, en) => (language() === "es" ? es : en);
const kinds = ["red", "green", "blue", "white", "cold_white", "warm_white"];
const effectColors = {
  0: "#596579",
  6: "#ff4f66",
  21: "#35ea97",
  36: "#416fff",
  51: "#ffffff",
  66: "#ffce35",
  81: "#e059ec",
  96: "#ff9e9e",
  111: "#35dbea",
  126: "#95ffda",
  141: "#98b3ff",
  156: "#ffffff",
  171: "#fff9a2",
  186: "#c1f2ff",
  201: "#ffffff",
  216: "#f0b8ff",
  231: "#f0b8ff",
};
const address = (f) => "U" + f.universe + " · " + String(f.start_channel).padStart(3, "0");
const byte = (x) => Math.min(255, Math.round(x)).toString(16).padStart(2, "0");
const describe = (f, profile) => {
  const colors = kinds.filter((k) => profile.controls.some((c) => c.kind === k));
  return {
    ...f,
    profile,
    colors,
    light: colors.length || profile.controls.some((c) => c.kind === "dimmer"),
    controls: profile.controls.filter((c) => ["switch", "number", "select"].includes(c.kind)),
  };
};
function paint(f, s) {
  if (!f.light) return effectColors[s.values.effect_color] || "#95a8c5";
  const values = Object.fromEntries(
    f.colors.map((k, i) => [k, (s.color[i] * 255) / (Math.max(...s.color) || 255)]),
  );
  const {
    red: r = 0,
    green: g = 0,
    blue: b = 0,
    white: w = 0,
    cold_white: c = 0,
    warm_white: a = 0,
  } = values;
  const amber = s.values.amber || 0;
  return (
    "#" +
    (f.colors.length
      ? [r + w + 0.8 * c + a + amber, g + w + 0.9 * c + 0.7 * a + 0.5 * amber, b + w + c + 0.35 * a]
      : [255, 255, 255]
    )
      .map(byte)
      .join("")
  );
}
export function fixtures(project) {
  return project.fixtures.map((f) =>
    describe(
      f,
      project.profiles.find((p) => p.id === f.profile_id),
    ),
  );
}
export function markers(stage, all, states, drafts, selected) {
  const placed = new Map(stage.lights.map((l) => [l.id, l]));
  const list = all.filter((f) => !stage.heads.some((h) => h.fixture === f.id));
  const columns = Math.max(3, Math.ceil(Math.sqrt((list.length * stage.width) / stage.depth)));
  const rows = Math.ceil(list.length / columns);
  return list.map((f, i) => {
    const s = drafts.get(f.id) || states[f.id];
    const slot = placed.get(f.id) || {
      x: (stage.width * ((i % columns) + 0.5)) / columns,
      y: (stage.depth * (Math.floor(i / columns) + 0.5)) / rows,
      z: 0,
    };
    return {
      ...slot,
      id: f.id,
      name: f.name,
      tag: address(f),
      unplaced: !placed.has(f.id),
      color: paint(f, s),
      selected: f.id === selected,
      brightness: f.light ? (s.on ? s.brightness : 0) : s.values.effect_color ? 160 : 0,
    };
  });
}
export function lightPanel(f, all, s, btn, range, heads) {
  const color = paint(f, s);
  const channel = (c, i) => {
    const v = s.values[c.id],
      min = c.min ?? 0,
      max = maxOf(c);
    const control =
      c.kind === "select"
        ? `<select data-aux="${i}">${c.options.map((o) => option(o.value, o.label, v)).join("")}</select>`
        : c.kind === "switch"
          ? `<input type="checkbox" data-aux="${i}" ${v === max ? "checked" : ""}>`
          : `<input type="number" min="${min}" max="${max}" step="1" value="${v}" data-aux="${i}">`;
    return `<label class="${c.kind === "switch" ? "check" : ""}">${esc(c.name)}${control}</label>`;
  };
  return `<div class="row"><h2>${t("Luces", "Lights")} <small>${all.length}</small></h2>${btn("heads", heads ? t("Cabezas", "Heads") : t("Plano", "Plan"), "target")}</div>
 <label>${t("Equipo del patch", "Patched fixture")}<select id="fixture">${all.map((item) => option(item.id, address(item) + " · " + item.name, f.id)).join("")}</select></label>
 <div class="row"><small>${esc(f.profile.name)}</small>${btn("locate", t("Ubicar", "Place"), "stage")}</div>
 ${
   f.light
     ? `<div class="row">${btn("lamp", s.on ? t("Encendida", "On") : t("Apagada", "Off"), "power", s.on ? "on" : "")}
 ${f.colors.includes("red") ? `<input aria-label="RGB" id="picker" type="color" value="${color}">` : ""}</div>
 ${range("brightness", t("Intensidad", "Brightness"), s.brightness)}
 ${f.colors.includes("red") ? `<div class="swatches">${["ffffff", "ffaa33", "ff355e", "ff52bc", "9954ff", "19bfff", "14dfa1"].map((hex) => `<button data-do="paint:${hex}" aria-label="#${hex}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#${hex}"/></svg></button>`).join("")}</div>` : ""}
 ${f.colors.length ? `<details><summary>${t("Canales de color", "Color channels")}</summary>${f.colors.map((k, i) => range("ch" + i, esc(f.profile.controls.find((c) => c.kind === k).name), s.color[i])).join("")}</details>` : ""}`
     : ""
 }
 <div class="aux">${f.controls.map(channel).join("")}</div>
 <div class="end">${btn("applyLight", t("Enviar cambios", "Send changes"), "send", "main")}${btn("capture", t("Guardar en posición", "Save in position"), "plus")}${btn("revert", t("Recuperar valores de HartNet", "Read HartNet values"), "rotate")}</div>`;
}
export function lightChanges(f, s, base) {
  const delta = {};
  if (f.light) {
    for (const key of ["on", "brightness", "color"])
      if (String(s[key]) !== String(base[key])) delta[key] = s[key];
  }
  const values = Object.fromEntries(
    f.controls.filter((c) => s.values[c.id] !== base.values[c.id]).map((c) => [c.id, s.values[c.id]]),
  );
  if (Object.keys(values).length) delta.values = values;
  return delta;
}

// Save explicit values, including zero, so the next cue can leave a built-in
// program or restore a color even if it matched the initial patch state.
export function snapshot(f, s) {
  const values = Object.fromEntries(f.controls.map((c) => [c.id, s.values[c.id]]));
  const command = { values };
  if (f.light) {
    command.on = s.on;
    command.brightness = s.brightness;
    if (f.colors.length) command.color = [...s.color];
  }
  return command;
}
