import { elementAt, shapes, normalize, snap, sketch, perimeter } from "./structures.js";
import { api, download } from "./api.js";
import { fixtures, markers, lightPanel, lightChanges, snapshot } from "./lights.js";
import { $, escape as esc, option, maxOf } from "./controls.js";
import { language, setLanguage } from "./i18n.js";
import { draw, rgb } from "./scene.js";
import { aim, project, calibrate, zoomAngle, beamRadius } from "./aim.js";

const url = new URL(location.href);
if (url.searchParams.has("lang")) {
  setLanguage(url.searchParams.get("lang"));
  url.searchParams.delete("lang");
  history.replaceState(null, "", url);
}
const t = (es, en) => (language() === "es" ? es : en);
const id = () => "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const round = (n) => Math.round(n * 100) / 100;
const pct = (n) => Math.round((n * 100) / 255) + "%";
const iconPaths = {
  back: "M20 12H4m7-7-7 7 7 7",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M6 18 18 6",
  target:
    "M12 2v4m0 12v4M2 12h4m12 0h4M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
  stage: "M3 3h18v18H3zM3 9h9v12m4-18v5h5",
  play: "M6 4l13 8-13 8z",
  stop: "M5 5h14v14H5z",
  edit: "m4 16 12-12 4 4-12 12-5 1zM14 6l4 4",
  link: "M10 13a5 5 0 0 1 0-7l3-3a5 5 0 0 1 7 7l-3 3m-3-2a5 5 0 0 1 0 7l-3 3a5 5 0 0 1-7-7l3-3",
  tune: "M4 6h6m4 0h6M4 12h11m4 0h1M4 18h2m4 0h10M12 4v4m5 2v4m-9 2v4",
  rotate: "M3 9a9 9 0 1 1 0 6M3 3v6h6",
  minus: "M5 12h14",
  cube: "M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10",
  save: "M5 3h12l4 4v14H3V3zM8 3v6h8V3M7 21v-8h10v8",
  power: "M12 2v10M7 5a9 9 0 1 0 10 0",
  check: "M4 12l5 5L20 6",
  up: "m6 15 6-6 6 6",
  down: "m6 9 6 6 6-6",
  home: "M4 10 12 3l8 7v11h-5v-7H9v7H4z",
  expand: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  send: "m3 3 18 9-18 9 4-9zM7 12h14",
};
const icon = (k) =>
  k ? `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${iconPaths[k]}"/></svg>` : "";
const btn = (key, name, ico = "", cls = "", extra = "") =>
  `<button type="button" data-do="${key}" class="${cls}" ${extra}>${icon(ico)}${name}</button>`;
const tool = (action, ico, name, cls = "") =>
  btn(action, "", ico, cls, `title="${name}" aria-label="${name}"`);
const field = (key, label, val, min = 0, max = 100, step = "any") =>
  `<label>${label}<input required type="number" name="${key}" step="${step}" min="${min}" max="${max}" value="${val}"></label>`;
const titleField = (name) =>
  `<label>${t("Nombre", "Name")}<input required name="name" maxlength="55" value="${esc(name)}" pattern=".*[^ ].*"></label>`;
const check = (key, label, on) =>
  `<label class="check"><input type="checkbox" name="${key}" ${on ? "checked" : ""}>${label}</label>`;
const tabs = (items, on) =>
  items.map(([key, label, i]) => btn(key, label, i, on === key ? "selected" : "")).join("");
const defaultView = () => ({
  index: 0,
  both: false,
  azimuth: -0.24,
  elevation: 0.58,
  scale: 1,
  dx: 0,
  dy: 0,
  top: false,
  mode: "aim",
});
let view = defaultView(),
  stage,
  revision,
  state,
  motion,
  inverse,
  noticeTimer,
  playing,
  selectedProgram,
  pending,
  submitForm;
let all = [],
  lightId = null;
const drafts = new Map(),
  originals = new Map();
let page = "beam",
  shelf = "positions",
  activePosition,
  drag;
const canvas = $("#map"),
  dialog = $("dialog");
function example() {
  const heads = [3, 9].map((x) => ({
    x,
    y: 4,
    height: 4,
    yaw: 0,
    trim: 0,
    mount: "ceiling",
    fixture: "",
    reversePan: false,
    reverseTilt: false,
  }));
  const scene = (a, b, zoom) =>
    heads.map((h, i) => ({
      ...aim(h, { x: i ? b : a, y: 5.7 }),
      z: 0,
      on: true,
      brightness: 190,
      color: i ? [177, 69, 255, 0] : [15, 189, 255, 0],
      speed: 0,
      zoom,
      macro: 0,
      strobe: 0,
      blackout: 0,
    }));
  const positions = [
    { id: "open", name: t("Apertura", "Wide"), look: scene(2, 10, 20) },
    { id: "center", name: t("Centro", "Center"), look: scene(6, 6, 145) },
    { id: "cross", name: t("Cruce", "Cross"), look: scene(8, 4, 90) },
  ];
  return {
    version: 1,
    signature: "",
    name: t("Pista principal", "Main floor"),
    width: 12,
    depth: 8,
    cx: 6,
    cy: 4,
    diameter: 6,
    trussHeight: 4.6,
    heads,
    look: scene(4.5, 7.5, 67),
    positions,
    zones: [{ id: "dj", name: "DJ", shape: "rect", x: 4.5, y: 0.35, w: 3, h: 1.1 }],
    programs: [
      {
        name: t("Barrido doble", "Double sweep"),
        id: "sweep",
        loop: false,
        steps: positions.map((p) => ({ position: p.id, fade: 2, hold: 0.6 })),
      },
    ],
  };
}
function toast(msg, error = false) {
  const el = $("#notice");
  el.hidden = false;
  el.classList.toggle("error", error);
  el.textContent = msg;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (el.hidden = true), error ? 7000 : 3000);
}
const errors = {
  "Stage changed in another window": t(
    "Otro dispositivo cambió el mapa. Recarga antes de editar.",
    "Another device changed the stage. Reload before editing.",
  ),
  "Unreachable target": t(
    "Fuera de alcance. Revisa el montaje y la altura del objetivo.",
    "Out of reach. Check mounting and target height.",
  ),
  "Invalid map target": t("El objetivo coincide con el cabezal.", "The target coincides with the pivot."),
  "Choose a more distant calibration point": t(
    "Elige una referencia más alejada del eje.",
    "Choose a more distant calibration point.",
  ),
  "Check the target, height and tilt": t(
    "Comprueba altura, punto medido e inclinación.",
    "Check height, reference point and tilt.",
  ),
  "Choose distinct fixtures": t("Vincula equipos diferentes.", "Choose distinct fixtures."),
  "Loops require an average of one second per step": t(
    "El bucle requiere al menos un segundo por paso en promedio.",
    "Loops require an average of one second per step.",
  ),
  "Allow at least 0.25 seconds between steps": t(
    "Cada paso requiere al menos 0,25 s.",
    "Allow at least 0.25 s per step.",
  ),
};
const message = (e) => errors[e.message] || e.message;
function renderMap() {
  view.markers = markers(stage, all, state.states, playing?.drafts || drafts, lightId);
  inverse = draw(canvas, stage, playing?.look || stage.look, view);
}
function redraw() {
  document.documentElement.lang = language();
  renderHeader();
  renderPlans();
  renderTools();
  renderPanel();
  renderLibrary();
  renderMap();
}
const head = () => stage.heads[view.index],
  current = () => stage.look[view.index];
const selection = () => (view.both ? [0, 1] : [view.index]);
function change(key, val) {
  for (const i of selection()) {
    const l = stage.look[i];
    l[key] = val;
    if (["pan", "tilt"].includes(key)) l.macro = 0;
  }
  activePosition = null;
}
const position = (k) => stage.positions.find((p) => p.id === k);
const program = () => stage.programs.find((p) => p.id === selectedProgram) || stage.programs[0];

async function save(next) {
  const data = await api(stagePath(), "PUT", { revision, stage: next });
  revision = data.revision;
  stage = next;
  all = scoped(stage);
  if (lightId && !activeLight()) lightId = null;
  if (view.index >= stage.heads.length) {
    view.index = 0;
    view.both = false;
  }
  const item = plans.find((p) => p.id === planId);
  if (item) item.name = stage.name;
  else plans.push({ id: planId, name: stage.name });
  redraw();
}
function modal(title, body, ok, callback) {
  $("#form").innerHTML = `<h2>${title}</h2>${body}`;
  $("footer").innerHTML =
    btn("cancel", t("Cancelar", "Cancel")) + (callback ? `<button class="main">${ok}</button>` : "");
  $("dialog p[role]").textContent = "";
  submitForm = callback;
  dialog.showModal();
}
$("form").onsubmit = async (e) => {
  e.preventDefault();
  if (pending || !submitForm) return;
  const data = Object.fromEntries(new FormData(e.target));
  pending = true;
  try {
    await submitForm(data);
    dialog.close();
  } catch (err) {
    $("dialog p[role]").textContent = message(err);
  } finally {
    pending = false;
  }
};
const linked = () =>
  stage.signature === motion.signature &&
  stage.signature === state.motion_signature &&
  stage.heads.every((h) => motion.compatible.includes(h.fixture));
function renderHeader() {
  $("header").innerHTML =
    `<a href="./" title="HartNet">${icon("back")}<b>h·</b><strong>HartNet</strong></a><i></i><h1>Motion</h1>
 <span class="badge ${motion.playing ? "live" : ""}">${motion.playing ? `DMX · ${t("Paso", "Step")} ${motion.index + 1}` : t("Simulación", "Preview")}</span>
 <div class="push"></div>${btn("language", language().toUpperCase(), "", "flat")}
 ${btn("bind", `<span>${linked() ? t("Vinculadas", "Linked") : t("Vincular", "Link")}</span>`, "link", "", "aria-label='DMX'")}
 ${motion.playing ? btn("halt", t("Detener", "Stop"), "stop", "danger") : ""}</header>`;
}
function renderTools() {
  $("#tools").innerHTML = `<div class="group">${tabs(
    [
      ["3d", "3D", "cube"],
      ["2d", "2D", "stage"],
    ],
    view.top ? "2d" : "3d",
  )}</div>
 <div class="group">${tabs(
   [
     ["aim", stage.heads.length ? t("Apuntar", "Aim") : t("Ver", "View"), "target"],
     ["draw", t("Dibujar", "Draw"), "edit"],
   ],
   view.mode,
 )}</div>
 ${btn("lights", "<span>" + t("Luces", "Lights") + " · " + all.length + "</span>", "power", lightId ? "on" : "", "aria-label='" + t("Luces", "Lights") + "'")}
 ${btn("room", "<span>" + t("Espacio", "Room") + "</span>", "tune", "", "aria-label='" + t("Configurar espacio", "Room settings") + "'")}`;
  $("#camera").innerHTML =
    tool("in", "plus", t("Acercar", "Zoom in")) +
    tool("out", "minus", t("Alejar", "Zoom out")) +
    tool("fit", "expand", t("Centrar", "Fit"));
  $("#space").textContent =
    stage.name +
    " · " +
    stage.width +
    " × " +
    stage.depth +
    " m" +
    (!revision ? t(" · Sin guardar", " · Unsaved") : "");
  $("#guide").textContent =
    view.mode === "placeLight"
      ? t("Toca el plano para ubicar el equipo", "Tap the map to place the fixture")
      : lightId && view.mode === "aim"
        ? t("Toca otra luz para seleccionarla", "Tap a light to select it")
        : view.mode === "place"
          ? t("Toca el plano para situar la base S", "Tap to place S") + (view.index + 1)
          : view.mode === "draw"
            ? pen === "edit"
              ? t("Toca un elemento", "Tap an element")
              : shapes[pen][0] +
                " · " +
                (view.anchor
                  ? t("Marca el final", "Tap end")
                  : pen === "tower"
                    ? t("Toca el plano", "Tap the map")
                    : t("Dos puntos o arrastra", "Tap twice or drag"))
            : !stage.heads.length
              ? t("Elige una luz o dibuja", "Pick a light or draw")
              : view.top
                ? t("Toca o arrastra para apuntar.", "Tap or drag to aim.")
                : t("Toca para apuntar · Arrastra para girar", "Tap to aim · Drag to orbit");
}
function range(key, label, value, max = 255, out = value) {
  return `<label class="range">${label}<output id="out-${key}">${out}</output><input type="range" data-key="${key}" min="0" max="${max}" value="${value}"></label>`;
}
function zoomLabel(l) {
  return `${zoomAngle(l.zoom).toFixed(1)}° <small>· DMX ${l.zoom}</small>`;
}
const where = (h, l) => project(h, l, l.z);
function info() {
  const h = head(),
    l = current(),
    spot = where(h, l);
  if (l.macro)
    return t("Macro activa · apunta para volver a manual", "Macro active · aim to return to manual");
  if (!spot || spot.x < -0.01 || spot.y < -0.01 || spot.x > stage.width + 0.01 || spot.y > stage.depth + 0.01)
    return t("Fuera del plano objetivo", "Outside target plane");
  const diameter = 2 * beamRadius(l.zoom, Math.hypot(h.x - spot.x, h.y - spot.y, h.height - l.z));
  return `X ${spot.x.toFixed(2)} · Y ${spot.y.toFixed(2)} · Z ${l.z} m <br>${t("Haz estimado", "Estimated beam")} Ø ${diameter.toFixed(2)} m`;
}
function renderPanel() {
  if (view.mode === "draw") {
    $("aside").innerHTML = designPanel();
    return;
  }
  if (!revision && !lightId && !stage.heads.length) {
    $("aside").innerHTML = `<h2>${t("Crea tu primer plano", "Create your first plan")}</h2>
    <p>${t("Empieza con las medidas del área y elige un universo o luces individuales. Puedes añadir paredes y estructuras después.", "Enter the size of the area and pick a universe or individual lights. Add walls and structures when ready.")}</p>
    ${btn("newPlan", t("Nuevo plano", "New plan"), "plus", "main")}
    ${btn("example", t("Probar con un ejemplo", "Try an example"), "cube")}`;
    return;
  }
  if (!stage.heads.length && !lightId) {
    $("aside").innerHTML = `<h2>${esc(stage.name)}</h2>
    <p>${t("Dibuja las paredes y las estructuras en 2D. Cambia a 3D para comprobar las alturas.", "Draw walls and trusses in 2D. Switch to 3D to check heights.")}</p>
    ${btn("draw", t("Dibujar paredes y truss", "Draw walls and truss"), "edit", "main")}
    ${btn("members", t("Elegir equipos", "Select fixtures"), "tune")}
    ${activePosition && position(activePosition) ? btn("send", t("Enviar posición", "Send position"), "send") : ""}
    <div class="objects">${all.map((f, i) => btn("pick:" + i, esc(fixtureName(f)), "power", "flat")).join("")}</div>`;
    return;
  }
  if (lightId) {
    $("aside").innerHTML = lightPanel(
      activeLight(),
      all,
      drafts.get(lightId),
      btn,
      range,
      stage.heads.length,
    );
    return;
  }
  const l = current();
  const beam = `${range("brightness", t("Intensidad", "Brightness"), l.brightness, 255, pct(l.brightness))}
 ${range("zoom", "Zoom", l.zoom, 255, zoomLabel(l))}
 <div class="row"><h3>Color RGBW</h3>${tool("color", "tune", t("Mezclar color", "Mix color"), "flat")}</div>
 <div class="swatches">${[
   [0, 0, 0, 255],
   [255, 170, 64, 0],
   [255, 61, 87, 0],
   [255, 53, 179, 0],
   [177, 69, 255, 0],
   [15, 189, 255, 0],
   [36, 255, 174, 0],
 ]
   .map(
     (col, i) =>
       `<button data-do="swatch:${col}" aria-label="${t("Color", "Color")} ${i + 1}" aria-pressed="${String(l.color) === String(col)}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="rgb(${rgb({ color: col })})"/></svg></button>`,
   )
   .join("")}</div>
 ${range("strobe", t("Estrobo", "Strobe"), l.strobe, 255, l.strobe < 6 ? "Off" : l.strobe)}`;
  const movement = `${range("pan", "Pan · 540°", l.pan, 65535)}${range("tilt", "Tilt · 225°", l.tilt, 65535)}
 ${range("speed", t("Velocidad · rápida a lenta", "Speed · fast to slow"), l.speed)}
 <label>${t("Macro de movimiento", "Movement macro")}<select data-key="macro">${option(0, "Manual", l.macro)}${Array.from({ length: 16 }, (_, i) => option(8 + 16 * i, (i < 8 ? "Macro " : t("Sonido ", "Sound ")) + ((i % 8) + 1), l.macro)).join("")}</select></label>
 <label class="check"><input type="checkbox" data-key="blackout" ${l.blackout ? "checked" : ""}>${t("Apagar haz al mover", "Blackout during movement")}</label>`;
  $("aside").innerHTML =
    `<div class="row"><h2>Sentinel Wash <small>Q7Z ILS</small></h2>${tool("power", "power", t("Encendido", "Power"), l.on ? "on" : "")}</div>
 <div class="group heads">${tabs(
   stage.heads.length === 1
     ? [["s0", "Sentinel 1"]]
     : [
         ["s0", "Sentinel 1"],
         ["s1", "Sentinel 2"],
         ["both", t("Ambas", "Both")],
       ],
   view.both ? "both" : "s" + view.index,
 )}</div>
 <div class="row">${btn("target", `<span id="coords">${info()}</span>`, "target", "flat coords")}${btn("calibrate", t("Calibrar", "Calibrate"), "tune")}</div>
 <div class="sections">${tabs(
   [
     ["beam", t("Luz", "Light")],
     ["motion", t("Movimiento", "Movement")],
   ],
   page,
 )}</div>
 ${page === "beam" ? beam : movement}
 <div class="end">${btn("capture", t("Guardar posición", "Save position"), "plus", "main")}
 ${btn("send", position(activePosition) ? t("Enviar posición", "Send position") : t("Enviar a equipos", "Send to fixtures"), "send")}</div>`;
}
function renderLibrary() {
  const p = program();
  $("#library").innerHTML = `<div class="row"><div class="sections">${tabs(
    [
      ["positions", t("Posiciones", "Positions")],
      ["programs", t("Programas", "Programs")],
    ],
    shelf,
  )}</div>
 ${shelf === "positions" ? btn("capture", t("Nueva", "New"), "plus", "flat") : btn("newProgram", t("Nuevo programa", "New program"), "plus", "flat")}</div>
 ${
   shelf === "positions"
     ? `<div class="cards">${stage.positions.map((pos, i) => `<article class="${activePosition === pos.id ? "chosen" : ""}"><button data-do="load:${pos.id}"><canvas width="150" height="98" aria-hidden="true"></canvas><span>${esc(pos.name)}<small>${pos.look.length ? pos.look.map((l) => Math.round(zoomAngle(l.zoom)) + "°").join(" / ") + (pos.extras?.length ? " · +" + pos.extras.length : "") : t("Luces", "Lights") + " · " + pos.extras.length}</small></span></button>${tool("edit:" + pos.id, "edit", t("Editar", "Edit"), "flat")}</article>`).join("")}</div>`
     : p
       ? `<div class="program"><select id="program" aria-label="${t("Programa", "Program")}">${stage.programs.map((pg) => option(pg.id, pg.name, p.id)).join("")}</select>
 ${tool("editProgram", "edit", t("Editar", "Edit"))}${btn("preview", playing ? t("Parar", "Stop") : t("Simular", "Preview"), playing ? "stop" : "play", "main")}
 ${btn("run", "DMX", "send")}</div><div class="steps">${p.steps.map((s, i) => `<span>${i + 1} · ${esc(position(s.position).name)} <small>${round(s.fade + s.hold)} s</small></span>`).join("")}</div>`
       : `<p>${t("Combina posiciones en un programa.", "Combine positions in a program.")}</p>`
 }`;
  document.querySelectorAll("article canvas").forEach((c, i) => {
    const ctx = c.getContext("2d");
    const cues = stage.positions[i];
    if (!cues.look.length) {
      const states = new Map();
      for (const { id, command } of cues.extras) {
        const base = state.states[id];
        if (base) states.set(id, { ...base, ...command, values: { ...base.values, ...command.values } });
      }
      for (const light of markers(stage, all, state.states, states, null)) {
        if (!states.has(light.id)) continue;
        ctx.fillStyle = light.brightness ? light.color : "#354559";
        ctx.beginPath();
        ctx.arc((light.x * 150) / stage.width, (light.y * 98) / stage.depth, 9, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
    stage.positions[i].look.forEach((l, j) => {
      const pt = where(stage.heads[j], l);
      if (!pt || l.macro) return;
      const x = (pt.x * 150) / stage.width,
        y = (pt.y * 98) / stage.depth;
      const g = ctx.createRadialGradient(x, y, 0, x, y, 5 + zoomAngle(l.zoom) * 1.2);
      g.addColorStop(0, "rgb(" + rgb(l) + ")");
      g.addColorStop(1, "transparent");
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 150, 98);
    });
  });
}
const copy = () => structuredClone(stage);
const numbers = (obj, keys) => Object.fromEntries(keys.split(" ").map((k) => [k, Number(obj[k])]));
const apply = t("Guardar", "Save");
let planId,
  plans = [],
  patch = [],
  pen = "wall",
  magnet = true;
const stagePath = () => "stage?plan=" + encodeURIComponent(planId);
function scoped(s) {
  return s.members ? patch.filter((f) => s.members.includes(f.id)) : patch;
}
function renderPlans() {
  const universes = [...new Set(all.map((f) => f.universe))].sort((a, b) => a - b).map((n) => "U" + n);
  $("#plans").innerHTML =
    `<label>${icon("stage")}<select id="plan" aria-label="${t("Plano", "Plan")}">${plans.length ? plans.map((p) => option(p.id, p.name, planId)).join("") : option("main", stage.name, "main")}</select></label>
 <small>${universes.length ? universes.join(" · ") : t("Sin equipos", "No fixtures")}</small>
 ${btn("members", t("Equipos", "Fixtures") + " · " + all.length, "tune")}
 ${btn("newPlan", t("Nuevo plano", "New plan"), "plus", "main")}`;
  const bar = $("#palette");
  bar.hidden = view.mode !== "draw";
  bar.innerHTML = bar.hidden
    ? ""
    : btn("pen:edit", t("Editar", "Edit"), "edit", pen === "edit" ? "on" : "") +
      Object.entries(shapes)
        .map(([key, [name, path]]) =>
          btn(
            "pen:" + key,
            `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>` + name,
            "",
            pen === key ? "on" : "",
          ),
        )
        .join("") +
      btn("done", t("Listo", "Done"), "check", "main");
}
function gotoPlan(key) {
  const dest = new URL(location.href);
  dest.searchParams.set("plan", key);
  location.assign(dest.href);
}
$("#plans").onchange = (e) => {
  if (e.target.id === "plan") {
    endPreview();
    gotoPlan(e.target.value);
  }
};
function membersForm(existing) {
  const chosen = new Set(existing ? scoped(stage).map((f) => f.id) : []);
  const universes = [...new Set(patch.map((f) => f.universe))].sort((a, b) => a - b);
  return `<div class="pick"><div class="row"><h3>${t("Luces del plano", "Plan fixtures")}</h3><small id="count"></small></div>
 <div class="chips">${universes.map((u) => btn("universe:" + u, "U" + u)).join("")}${patch.length ? btn("none", t("Ninguna", "None"), "", "flat") : ""}</div>
 <p>${patch.length ? t("Toca un universo para marcar o quitar sus luces. Puedes combinar equipos de distintas áreas.", "Tap a universe to toggle its lights or pick individual fixtures.") : t("Puedes añadir luces después de configurar los equipos en HartNet.", "Add lights later after patching fixtures in HartNet.")}</p>
 <div class="fixture-list">${patch.map((f, i) => check("member" + i, esc(fixtureName(f)), chosen.has(f.id))).join("")}</div>
 </div>`;
}
function countMembers() {
  const form = $("form");
  const selected = patch.filter((f, i) => form.elements["member" + i].checked);
  $("#count").textContent = selected.length + " / " + patch.length;
  for (const b of document.querySelectorAll(".pick [data-do^='universe:']")) {
    const u = +b.dataset.do.split(":")[1];
    b.classList.toggle(
      "on",
      patch.every((f, i) => f.universe !== u || form.elements["member" + i].checked),
    );
  }
}
function toggleGroup(arg) {
  const rows = patch.flatMap((f, i) =>
    arg === undefined || f.universe === +arg ? [$("form").elements["member" + i]] : [],
  );
  const on = arg !== undefined && rows.some((el) => !el.checked);
  for (const el of rows) el.checked = on;
  countMembers();
}
function planForm(existing = false) {
  const w = existing ? stage.width : 12,
    d = existing ? stage.depth : 8;
  modal(
    existing ? t("Equipos del plano", "Plan fixtures") : t("Nuevo plano", "New plan"),
    (existing
      ? ""
      : titleField("") +
        `<div class="grid">${field("width", t("Ancho (m)", "Width (m)"), w, 1)}${field("depth", t("Fondo (m)", "Depth (m)"), d, 1)}</div>
 <label>${t("Punto de partida", "Start with")}<select name="template">${option("empty", t("Plano en blanco", "Blank plan"), true)}${option("room", t("Sala con cuatro paredes", "Room with four walls"))}</select></label>
 <div id="wallHeight" hidden>${field("height", t("Altura de paredes (m)", "Wall height (m)"), 3, 0.1)}</div>`) +
      membersForm(existing) +
      `<p>${t("Las Sentinel compatibles se pueden calibrar en 3D. El resto de los equipos se controla desde sus marcadores.", "Calibrate compatible Sentinel heads in 3D and control other fixtures using their markers.")}</p>`,
    existing ? apply : t("Crear plano", "Create plan"),
    async (data) => {
      const chosen = patch.filter((f, i) => data["member" + i]);
      const members = chosen.map((f) => f.id);
      const next = existing
        ? copy()
        : {
            version: 1,
            signature: "",
            name: data.name.trim(),
            width: +data.width,
            depth: +data.depth,
            heads: [],
            look: [],
            positions: [],
            programs: [],
            zones: [],
            lights: [],
            structures: data.template === "room" ? perimeter(+data.width, +data.depth, +data.height, id) : [],
          };
      if (existing && next.positions.some((p) => p.extras?.some((e) => !members.includes(e.id))))
        throw Error(
          t(
            "Hay posiciones que usan esas luces. Edita las posiciones antes de quitarlas.",
            "Edit positions using those fixtures before removing them.",
          ),
        );
      next.members = members;
      next.lights = next.lights.filter((l) => members.includes(l.id));
      const targets = chosen.filter((f) => motion.compatible.includes(f.id)).slice(0, 2);
      const remains = next.heads.filter((h) => members.includes(h.fixture));
      if (
        existing &&
        next.positions.length &&
        next.heads.some((h) => h.fixture && !members.includes(h.fixture))
      )
        throw Error(
          t(
            "Hay posiciones que usan estas cabezas. Desvincúlalas o crea otro plano.",
            "Saved positions use these heads. Unlink them or create another plan.",
          ),
        );
      if (!next.positions.length) {
        const base = example();
        const old = next.heads;
        const oldLook = next.look;
        next.heads = [];
        next.look = [];
        const ordered = [
          ...remains.map((h) => h.fixture),
          ...targets.map((f) => f.id).filter((k) => !remains.some((h) => h.fixture === k)),
        ].slice(0, 2);
        for (const [i, key] of ordered.entries()) {
          const idx = old.findIndex((h) => h.fixture === key);
          const h =
            idx >= 0
              ? old[idx]
              : { ...base.heads[i], x: next.width * (i ? 0.75 : 0.25), y: next.depth / 2, fixture: key };
          next.heads.push(h);
          next.look.push(idx >= 0 ? oldLook[idx] : { ...base.look[i], pan: 32768, tilt: 32768, on: false });
        }
      }
      if (!existing || JSON.stringify(stage.members) !== JSON.stringify(members)) next.signature = "";
      if (existing) {
        await save(next);
        location.reload();
        return;
      }
      const result = await api("plans", "POST", { stage: next });
      gotoPlan(result.id);
    },
  );
  if (!existing) {
    const template = $('[name="template"]');
    template.onchange = () => ($("#wallHeight").hidden = template.value !== "room");
    $('[name="name"]').placeholder = t("Ej. Terraza", "e.g. Terrace");
  }
  $(".pick").onchange = countMembers;
  countMembers();
}
function room() {
  modal(
    t("Editar plano", "Edit plan"),
    titleField(stage.name) +
      `<div class="grid">${field("width", t("Ancho (m)", "Width (m)"), stage.width, 1)}${field("depth", t("Fondo (m)", "Depth (m)"), stage.depth, 1)}</div>
 ${btn("draw", t("Paredes, truss y zonas", "Walls, truss and zones"), "edit")}
 <code>${t("ID del plano", "Plan ID")} · ${esc(planId)}</code>
 <div class="chips">${btn("export", t("Exportar mapa", "Export map"))}<label>${t("Importar sin vínculos", "Import unlinked")}<input type="file" name="file" accept=".json"></label></div>
 ${revision ? btn("deletePlan", t("Eliminar plano", "Delete plan"), "", "danger") : ""}`,
    apply,
    async (data) => {
      if (data.file?.size) {
        const imported = normalize(JSON.parse(await data.file.text()));
        imported.signature = "";
        imported.heads.forEach((h) => (h.fixture = ""));
        if (!confirm(t("¿Reemplazar el plano y sus programas?", "Replace the plan and its programs?")))
          return;
        await save(imported);
        location.reload();
        return;
      }
      const next = { ...copy(), ...numbers(data, "width depth"), name: data.name.trim() };
      if (
        [...next.lights, ...next.heads, ...next.structures].some(
          (h) => Math.max(h.x, h.x2 ?? 0) > next.width || Math.max(h.y, h.y2 ?? 0) > next.depth,
        ) ||
        next.zones.some((z) => z.x + z.w > next.width || z.y + z.h > next.depth)
      )
        throw Error(
          t("Hay elementos fuera de las nuevas dimensiones.", "Some items would fall outside the plan."),
        );
      await save(next);
    },
  );
}
function designPanel() {
  const rows = [...stage.structures, ...stage.zones];
  const how =
    pen === "edit"
      ? t(
          "Toca una línea o el borde de una forma para moverla, cambiar sus medidas o quitarla.",
          "Tap a line or an outline to reposition, resize or remove it.",
        )
      : pen === "tower"
        ? t("Toca el punto de apoyo de la torre.", "Tap the base of the tower.")
        : pen === "wall" || pen === "bar"
          ? t(
              "Marca dos extremos o arrastra. Las líneas se ajustan a los extremos cercanos.",
              "Tap two endpoints or drag. Lines snap to nearby ends.",
            )
          : t("Marca dos esquinas o arrastra en diagonal.", "Tap two corners or drag diagonally.");
  return `<div class="row"><h2>${pen === "edit" ? t("Editar", "Edit") : shapes[pen][0]}</h2>${btn("done", t("Terminar", "Finish"), "check", "on")}</div><p>${how}</p>
 ${check("snap", t("Ajustar a la cuadrícula (10 cm)", "Snap to grid (10 cm)"), magnet)}
 ${btn("outline", t("Añadir cuatro paredes", "Add four walls"), "plus")}
 <div class="row"><h3>${t("Elementos", "Elements")} · ${rows.length}</h3>${view.anchor ? btn("undo", t("Cancelar punto", "Cancel point"), "close", "flat") : ""}</div>
 <div class="objects">${rows.map((o) => `<div>${btn((o.kind ? "object:" : "zone:") + o.id, esc(o.name), "edit", "flat")}${tool((o.kind ? "deleteObject:" : "deleteZone:") + o.id, "close", t("Eliminar", "Delete"), "danger")}</div>`).join("")}</div>`;
}
function structure(item) {
  const { kind } = item,
    line = kind === "wall" || kind === "bar",
    single = kind === "tower";
  let index = 1;
  while (stage.structures.some((o) => o.name === shapes[kind][0] + " " + index)) index++;
  const name = item.name || shapes[kind][0] + " " + index;
  modal(
    shapes[kind][0],
    titleField(name) +
      `<div class="grid">${field("x", line ? "X₁ (m)" : "X (m)", item.x, 0, stage.width)}${field("y", line ? "Y₁ (m)" : "Y (m)", item.y, 0, stage.depth)}
 ${single ? "" : line ? field("x2", "X₂ (m)", item.x2, 0, stage.width) + field("y2", "Y₂ (m)", item.y2, 0, stage.depth) : field("w", kind === "ring" ? t("Diámetro (m)", "Diameter (m)") : t("Ancho (m)", "Width (m)"), round(item.x2 - item.x), 0.01) + (kind === "ring" ? "" : field("h", t("Fondo (m)", "Depth (m)"), round(item.y2 - item.y), 0.01))}
 ${field("z", t("Altura (m)", "Height (m)"), item.z, 0.1)}
 ${kind === "wall" || single ? "" : `<label>${t("Montaje", "Mount")}<select name="mount">${option("hanging", t("Suspendido", "Suspended"), item.mount)}${option("floor", t("Con apoyos en suelo", "Ground supported"), item.mount)}</select></label>`}</div>
 ${!line && !single ? t("<p>X e Y corresponden a la esquina superior izquierda.</p>", "<p>X and Y mark the top left corner.</p>") : ""}
 ${item.id ? btn("deleteObject:" + item.id, t("Eliminar", "Delete"), "", "danger") : ""}`,
    apply,
    async (data) => {
      const next = copy(),
        { x, y, z } = numbers(data, "x y z");
      const x2 = single ? x : line ? +data.x2 : round(x + Number(data.w));
      const y2 = single ? y : line ? +data.y2 : round(y + Number(data.h ?? data.w));
      if (x2 > stage.width || y2 > stage.depth)
        throw Error(t("El elemento sale del plano.", "Outside the plan."));
      if (line && x === x2 && y === y2) throw Error(t("Separa los extremos.", "Separate the endpoints."));
      const value = {
        id: item.id || id(),
        name: data.name.trim(),
        kind,
        mount: data.mount || "floor",
        x,
        y,
        x2,
        y2,
        z,
      };
      if (item.id)
        Object.assign(
          next.structures.find((s) => s.id === item.id),
          value,
        );
      else next.structures.push(value);
      await save(next);
    },
  );
}
function zone(z) {
  modal(
    t("Zona del plano", "Map zone"),
    `${titleField(z.name)}<label>${t("Forma", "Shape")}<select name="shape">${option("rect", t("Rectángulo", "Rectangle"), z.shape)}${option("ellipse", t("Elipse", "Ellipse"), z.shape)}</select></label>
 <div class="grid">${field("x", "X", z.x)}${field("y", "Y", z.y)}${field("w", t("Ancho", "Width"), z.w, 0.01)}${field("h", t("Fondo", "Depth"), z.h, 0.01)}</div>${z.id ? btn("deleteZone:" + z.id, t("Eliminar zona", "Delete zone"), "", "danger") : ""}`,
    apply,
    async (data) => {
      const next = copy(),
        val = { ...data, ...numbers(data, "x y w h"), id: z.id || id() };
      if (val.x + val.w > next.width + 1e-8 || val.y + val.h > next.depth + 1e-8)
        throw Error(t("La zona sale del plano.", "Zone outside the floor."));
      if (z.id)
        Object.assign(
          next.zones.find((x) => x.id === z.id),
          val,
        );
      else next.zones.push(val);
      await save(next);
    },
  );
}
function target() {
  const l = current(),
    pt = where(head(), l);
  modal(
    t("Punto de destino", "Target point"),
    `<p>${t("Altura Z sobre el suelo. X crece hacia la derecha e Y hacia abajo en 2D.", "Z above floor. In 2D, X increases right and Y down.")}</p>
 <div class="grid">${field("x", "X (m)", round(pt?.x >= 0 && pt.x <= stage.width ? pt.x : stage.width / 2), 0, stage.width)}${field("y", "Y (m)", round(pt?.y >= 0 && pt.y <= stage.depth ? pt.y : stage.depth / 2), 0, stage.depth)}
 ${field("z", "Z (m)", l.z)}${field("fade", t("Transición DMX (s)", "DMX fade (s)"), fade, 0, 999)}</div>`,
    t("Apuntar", "Aim"),
    (data) => {
      point(numbers(data, "x y z"));
      fade = Number(data.fade);
    },
  );
}
let fade = 1;
function point(pt) {
  const paths = selection().map((i) => [i, aim(stage.heads[i], pt, stage.look[i])]);
  for (const [i, axes] of paths) Object.assign(stage.look[i], axes, { macro: 0, z: pt.z });
  activePosition = null;
  renderMap();
  renderPanel();
  document.querySelector(".chosen")?.classList.remove("chosen");
}
function calibration() {
  const h = head(),
    l = current(),
    pt = where(h, l);
  const observed = t("Calcular con punto medido", "Solve from measured point");
  modal(
    t("Calibrar", "Calibrate") + " · Sentinel " + (view.index + 1),
    `
 <p>${t("Mide el centro de giro desde el origen 2D y el piso. En pared, indica hacia dónde apunta el eje. 0° es el norte del plano, 90° el este.", "Measure the pivot from the 2D origin and floor. For wall mounts, set the axis bearing. 0° is map north, 90° east.")}</p>
 <div class="grid"><label>${t("Montaje", "Mount")}<select name="mount">${option("ceiling", t("Suspendido ↓", "Overhead ↓"), h.mount)}${option("floor", t("Suelo ↑", "Floor ↑"), h.mount)}${option("wall", t("Pared", "Wall"), h.mount)}</select></label>
 ${field("height", t("Altura del eje (m)", "Pivot height (m)"), h.height, 0.1)}
 ${field("x", "X (m)", h.x, 0, stage.width)}${field("y", "Y (m)", h.y, 0, stage.depth)}
 <div id="wall" hidden>${field("facing", t("Pared · rumbo (°)", "Wall bearing (°)"), h.facing ?? 0, -180, 180)}</div>
 ${field("yaw", t("Orientación (°)", "Yaw (°)"), h.yaw, -180, 180)}${field("trim", t("Ajuste tilt (°)", "Tilt trim (°)"), h.trim, -22.5, 22.5)}
 ${check("reversePan", t("Invertir pan", "Reverse pan"), h.reversePan)}${check("reverseTilt", t("Invertir tilt", "Reverse tilt"), h.reverseTilt)}</div>
 ${btn("place", t("Ubicar base en el plano 2D", "Place pivot on 2D map"), "stage")}
 <details><summary>${observed}</summary>
 <p>${t("Con la macro desactivada, apunta a una marca alejada del eje. Introduce la posición real del haz y los valores DMX que la producen.", "Disable macros, aim at a mark away from the axis and enter the observed spot and matching DMX values.")}</p>
 <div class="grid">${field("rx", "X (m)", round(Math.max(-200, Math.min(200, pt?.x ?? stage.width / 2))), -200, 200)}${field("ry", "Y (m)", round(Math.max(-200, Math.min(200, pt?.y ?? stage.depth / 2))), -200, 200)}${field("rz", "Z (m)", l.z)}
 ${field("pan", "Pan", l.pan, 0, 65535, 1)}${field("tilt", "Tilt", l.tilt, 0, 65535, 1)}</div>
 ${btn("solve", observed, "target")}</details>
 <p>${t("Los valores DMX guardados se conservan. Revisa las posiciones después de calibrar.", "Saved DMX values stay fixed. Check positions after calibrating.")}</p>`,
    apply,
    async (data) => {
      const next = copy();
      Object.assign(next.heads[view.index], geometry(data));
      if (h.mount !== data.mount) {
        const work = next.look[view.index];
        work.z = data.mount === "floor" ? Math.min(100, Number(data.height) + 2) : 0;
        work.pan = work.tilt = 32768;
        work.macro = 0;
        activePosition = null;
      }
      await save(next);
    },
  );
  const mount = $('[name="mount"]');
  mount.onchange = () => {
    $("#wall").hidden = mount.value !== "wall";
  };
  mount.onchange();
}
function geometry(d) {
  return {
    ...numbers(d, "x y height yaw trim facing"),
    mount: d.mount,
    reversePan: !!d.reversePan,
    reverseTilt: !!d.reverseTilt,
  };
}
function solve() {
  const form = $("form");
  if (!form.reportValidity()) return;
  const data = Object.fromEntries(new FormData(form));
  const values = calibrate(
    geometry(data),
    { x: +data.rx, y: +data.ry, z: +data.rz },
    numbers(data, "pan tilt"),
  );
  for (const k of ["yaw", "trim"]) form.elements[k].value = round(values[k]);
  $("dialog p[role]").textContent = "";
  $("dialog details").open = false;
}
function bind() {
  const options = all.filter((f) => motion.compatible.includes(f.id));
  modal(
    t("Vincular equipos", "Link fixtures"),
    `<p>${stage.heads.length ? t("Vincula las Sentinel de este plano con el perfil de 14 canales.", "Link the 14-channel Sentinel heads in this plan.") : t("Confirma los equipos que podrán usarse en las posiciones de este plano.", "Confirm the fixtures for this plan’s positions.")}</p>
 <p>${all.map((f) => esc(fixtureName(f))).join("<br>")}</p>
 <a download href="static/chauvet-ils.json">SlimPAR + Sentinel + Kinta · JSON</a>
 <a download href="static/sentinel.json">${t("Descargar perfil para importar", "Download profile for import")}</a>
 ${stage.heads.map((h, i) => `<label>Sentinel ${i + 1}<select name="fixture${i}">${option("", t("Sin vínculo", "Unlinked"), h.fixture)}${options.map((f) => option(f.id, fixtureName(f), h.fixture)).join("")}</select></label>`).join("")}
 <p>${t("Una vez vinculadas, las acciones de Home Assistant pueden ejecutar posiciones y programas con la salida activa.", "After linking, Home Assistant actions can recall positions and programs when output is active.")}</p>`,
    apply,
    async (data) => {
      const next = copy();
      next.heads.forEach((h, i) => (h.fixture = data["fixture" + i]));
      lightId = null;
      next.signature = next.heads.every((h) => h.fixture) ? state.motion_signature : "";
      await save(next);
    },
  );
}
const fixtureName = (f) => `${f.name} · U${f.universe} / ${String(f.start_channel).padStart(3, "0")}`;
function mergeExtras(draft, extras) {
  for (const { id, command } of extras || []) {
    const f = all.find((f) => f.id === id);
    if (!f || (command.color && command.color.length !== f.colors.length)) continue;
    const s = draft.get(id) || state.states[id];
    draft.set(id, { ...s, ...structuredClone(command), values: { ...s.values, ...command.values } });
    if (!originals.has(id)) originals.set(id, structuredClone(state.states[id]));
  }
}
function capture(pos) {
  const extras = all
    .filter((f) => !stage.heads.some((h) => h.fixture === f.id) && (f.light || f.controls.length))
    .map((f) => ({
      id: f.id,
      command: snapshot(f, drafts.get(f.id) || state.states[f.id]),
    }));
  const controls = extras.length
    ? check("extras", t("Incluir otras luces", "Include other fixtures"), !stage.heads.length && !pos) +
      `<div class="fixture-list"><p>${t("Se guardarán todos los canales editables de los equipos marcados, incluidos ceros, efectos y láseres.", "Save all editable channels of checked fixtures, including zeros, effects and lasers.")}</p>
 ${extras
   .map(({ id }, i) => {
     const f = all.find((f) => f.id === id);
     const changed = drafts.has(id) && Object.keys(lightChanges(f, drafts.get(id), originals.get(id))).length;
     return check(
       "include" + i,
       esc(fixtureName(f)),
       changed || id === lightId || pos?.extras?.some((e) => e.id === id),
     );
   })
   .join("")}</div>`
    : "";

  modal(
    pos ? t("Editar posición", "Edit position") : t("Guardar posición", "Save position"),
    titleField(pos?.name || "") +
      controls +
      (stage.heads.length
        ? `<p>${t("Incluye los ejes, zoom, color y efectos de las cabezas del plano.", "Includes axes, zoom, color and effects for this plan’s heads.")}</p>`
        : "") +
      (pos
        ? `<code>Home Assistant · ${planId} / ${pos.id}</code>${pos.extras?.length ? check("detach", t("Quitar otras luces", "Detach other lights"), false) : ""}${check("replace", t("Actualizar con los valores actuales", "Replace with current values"), false)}${btn("deletePosition:" + pos.id, t("Eliminar", "Delete"), "", "danger")}`
        : ""),
    apply,
    async (data) => {
      const next = copy(),
        item = pos ? next.positions.find((p) => p.id === pos.id) : { id: id() };
      item.name = data.name.trim();
      if (data.extras) {
        item.extras = extras.filter((e, i) => data["include" + i]);
        if (!item.extras.length || item.extras.length > 30 || data.detach)
          throw Error(t("Revisa la selección de luces.", "Check fixture selection."));
      }
      if (data.detach) delete item.extras;
      if (!stage.heads.length && !item.extras?.length)
        throw Error(t("Elige una luz antes de guardar.", "Pick a fixture before saving."));
      if (!pos || data.replace) item.look = structuredClone(stage.look);
      if (!pos) next.positions.push(item);
      await save(next);
      if (!pos || data.replace) {
        activePosition = item.id;
        lightId = null;
      }
      shelf = "positions";
      redraw();
    },
  );
}
function editProgram(pg) {
  if (!stage.positions.length) throw Error(t("Guarda una posición primero.", "Save a position first."));
  const steps = structuredClone(pg?.steps || []);
  function step() {
    return { position: position(activePosition)?.id || stage.positions[0].id, fade: 1.5, hold: 1 };
  }
  if (!pg) steps.push(step());
  modal(
    t("Programa", "Program"),
    titleField(pg?.name || "") +
      (pg ? `<code>Home Assistant · ${planId} / ${pg.id}</code>` : "") +
      `<div id="list"></div>
 ${btn("addStep", t("Añadir paso", "Add step"), "plus")}${check("loop", t("Repetir en bucle", "Loop"), pg?.loop)}
 ${pg ? btn("deleteProgram:" + pg.id, t("Eliminar", "Delete"), "", "danger") : ""}`,
    apply,
    async (data) => {
      const next = copy(),
        item = { id: pg?.id || id(), name: data.name.trim(), steps, loop: !!data.loop };
      if (pg)
        Object.assign(
          next.programs.find((p) => p.id === pg.id),
          item,
        );
      else next.programs.push(item);
      selectedProgram = item.id;
      await save(next);
    },
  );
  const list = $("#list");
  function render() {
    list.innerHTML = steps
      .map(
        (s, i) => `<div class="step" data-step="${i}">
 <label>${i + 1} · ${t("Posición", "Position")}<select name="position">${stage.positions.map((p) => option(p.id, p.name, s.position)).join("")}</select></label>
 ${field("fade", t("Fundido (s)", "Fade (s)"), s.fade, 0, 999)}${field("hold", t("Espera (s)", "Hold (s)"), s.hold, 0, 999)}
 <div>${i ? tool("up", "up", t("Subir", "Up")) : ""}${i < steps.length - 1 ? tool("down", "down", t("Bajar", "Down")) : ""}${steps.length > 1 ? tool("remove", "close", t("Quitar", "Remove")) : ""}</div></div>`,
      )
      .join("");
  }
  list.oninput = (e) => {
    const f = e.target;
    steps[+f.closest(".step").dataset.step][f.name] = f.name === "position" ? f.value : Number(f.value);
  };
  list.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    e.stopPropagation();
    const i = +b.closest(".step").dataset.step,
      j = i + (b.dataset.do === "up" ? -1 : 1);
    if (b.dataset.do === "remove") steps.splice(i, 1);
    else [steps[i], steps[j]] = [steps[j], steps[i]];
    render();
  };
  $('[data-do="addStep"]').onclick = () => {
    if (steps.length < 128) steps.push(step());
    render();
  };
  render();
}
function color() {
  modal(
    "RGBW",
    `<div class="grid">${current()
      .color.map((v, i) => field("c" + i, "RGBW"[i], v, 0, 255, 1))
      .join("")}</div>
 <p>${t("HartNet normaliza la mezcla al canal más alto. Usa Intensidad para atenuar.", "HartNet normalizes the mix to its strongest channel. Use brightness to dim.")}</p>`,
    apply,
    (data) => {
      change(
        "color",
        Array.from({ length: 4 }, (_, i) => +data["c" + i]),
      );
      redraw();
    },
  );
}
function endPreview() {
  if (!playing) return;
  cancelAnimationFrame(playing.frame);
  playing = null;
  redraw();
}
function preview() {
  const pg = program();
  playing = { look: structuredClone(stage.look), drafts: new Map(drafts) };
  renderLibrary();
  function step(i) {
    const from = playing.look,
      s = pg.steps[i],
      to = position(s.position).look,
      start = performance.now();
    mergeExtras(playing.drafts, position(s.position).extras);
    function tick(now) {
      const elapsed = (now - start) / 1000,
        f = s.fade ? Math.min(1, elapsed / s.fade) : 1;
      playing.look = to.map((target, j) => {
        const src = from[j],
          mix = (a, b) => Math.round(a + (b - a) * f);
        const l = { ...target, color: target.color.map((c, k) => mix(src.color[k], c)) };
        for (const key of ["pan", "tilt", "speed", "strobe", "zoom"]) l[key] = mix(src[key], target[key]);
        l.brightness = mix(src.on ? src.brightness : 0, target.on ? target.brightness : 0);
        l.on =
          l.brightness > 0 && !(l.blackout && f < 1 && (src.pan !== target.pan || src.tilt !== target.tilt));
        return l;
      });
      renderMap();
      if (elapsed < s.fade + s.hold) playing.frame = requestAnimationFrame(tick);
      else if (i + 1 < pg.steps.length || pg.loop) step((i + 1) % pg.steps.length);
      else endPreview();
    }
    document.querySelectorAll(".steps span").forEach((el, j) => el.classList.toggle("chosen", j === i));
    playing.frame = requestAnimationFrame(tick);
  }
  step(0);
}
async function refresh() {
  const [latest, status] = await Promise.all([api("state"), api("motion")]);
  if (state && latest.motion_signature !== state.motion_signature)
    throw Error(t("El patch cambió. Recarga el mapa.", "Patch changed. Reload the map."));
  state = latest;
  motion = status;
  if (state.motion_signature !== motion.signature)
    throw Error(t("El patch cambió. Inténtalo de nuevo.", "Patch changed. Retry."));
}
async function send(run) {
  await refresh();
  if (!linked()) {
    bind();
    return;
  }
  const latest = await api(stagePath());
  if (latest.revision !== revision) throw Error("Stage changed in another window");
  if (!state.output_enabled)
    throw Error(
      t(
        "Salida detenida. Actívala en HartNet después de revisar el patch.",
        "Output stopped. Review the patch and enable output in HartNet.",
      ),
    );
  const pg = program(),
    recall = run || !!position(activePosition),
    indices = recall ? stage.heads.map((_, i) => i) : selection();
  const extras = (run ? pg.steps.map((s) => position(s.position)) : [position(activePosition)]).flatMap(
    (p) => p?.extras || [],
  );
  const other = Array.from(new Set(extras.map((e) => e.id))).map((key) =>
    state.project.fixtures.find((f) => f.id === key),
  );
  if (other.some((f) => !f)) throw Error(t("Faltan equipos en el patch.", "Missing fixtures in patch."));
  const steps = (run ? pg.steps : [{ fade, hold: 0 }]).map((s) => {
    const look = run ? position(s.position).look : stage.look;
    const commands = Object.fromEntries(
      indices.map((i) => {
        const { on, color, brightness, z, ...values } = look[i];
        return [stage.heads[i].fixture, { on, color, brightness, values, transition: s.fade }];
      }),
    );
    return { commands, hold: s.hold };
  });
  const body = { steps, signature: stage.signature, loop: run && pg.loop };
  const fx =
    extras.length ||
    steps.flatMap((s) => Object.values(s.commands)).some((cmd) => cmd.values.macro || cmd.values.strobe >= 6);
  modal(
    t("Enviar DMX real", "Send live DMX"),
    `<p>${indices.map((i) => esc(fixtureName(state.project.fixtures.find((f) => f.id === stage.heads[i].fixture)))).join("<br>")}</p>
 ${other.length ? "<p>" + other.map((f) => esc(fixtureName(f))).join("<br>") + "</p>" : ""}
 <strong>${run ? esc(pg.name) + " · " + steps.length + " " + t("pasos", "steps") + (body.loop ? " · ∞" : "") : fade + " s"}</strong>
 ${fx ? `<p class="warn">${t("Revisa efectos, estrobos, láseres y programas automáticos.", "Check effects, strobes, lasers and automatic programs.")}</p>` : ""}
 <p>${t("Reemplaza la secuencia activa. Los programas continúan al cerrar esta vista. Detener cancela pasos futuros y mantiene el último destino y las macros.", "Replaces the current sequence. Programs continue after closing this view. Stop cancels future steps and keeps the last target and macros.")}</p>`,
    t("Enviar", "Send"),
    async () => {
      motion = recall
        ? await api("motion/recall", "POST", {
            revision,
            plan: planId,
            signature: body.signature,
            ...(run ? { program: pg.id } : { position: activePosition, transition: fade }),
          })
        : await api("motion/play", "POST", body);
      renderHeader();
      toast(t("Orden aceptada por HartNet", "Command accepted by HartNet"));
    },
  );
}
async function action(key) {
  const [cmd, ...rest] = key.split(":"),
    arg = rest.join(":");
  const wasPlaying = !!playing;
  if (!["2d", "3d", "fit", "in", "out", "halt"].includes(cmd)) endPreview();
  switch (cmd) {
    case "cancel":
      dialog.close();
      return;
    case "language":
      setLanguage(t("en", "es"));
      location.reload();
      return;
    case "s0":
    case "s1":
      if (view.mode === "place") view.mode = "aim";
      view.index = +cmd[1];
      view.both = false;
      break;
    case "both":
      if (view.mode === "place") view.mode = "aim";
      view.both = true;
      break;
    case "beam":
    case "motion":
      page = cmd;
      break;
    case "positions":
    case "programs":
      shelf = cmd;
      break;
    case "2d":
    case "3d":
      view.anchor = view.draft = null;
      view.top = cmd === "2d";
      view.mode = "aim";
      Object.assign(view, { scale: 1, dx: 0, dy: 0 });
      break;
    case "example":
      stage = normalize(example());
      all = scoped(stage);
      view = defaultView();
      break;
    case "newPlan":
      return planForm();
    case "members":
      return planForm(true);
    case "universe":
      return toggleGroup(arg);
    case "none":
      return toggleGroup();
    case "deletePlan": {
      if (
        !confirm(
          t(
            "¿Eliminar este plano con sus posiciones y programas?",
            "Delete this plan and its positions and programs?",
          ),
        )
      )
        return;
      await api(stagePath(), "DELETE", { revision });
      gotoPlan(plans.find((p) => p.id !== planId)?.id || "main");
      return;
    }
    case "pick":
      return pickLight(all[+arg].id);
    case "draw":
    case "pen":
      if (dialog.open) dialog.close();
      if (arg) pen = arg;
      lightId = null;
      if (cmd === "pen") view.anchor = view.draft = null;
      else view = { ...defaultView(), mode: "draw", top: true };
      $("aside").scrollTop = 0;
      break;
    case "undo":
      view.anchor = null;
      view.draft = null;
      break;
    case "object":
      return structure(stage.structures.find((s) => s.id === arg));
    case "outline":
      modal(
        t("Paredes del perímetro", "Perimeter walls"),
        field("z", t("Altura (m)", "Height (m)"), 3, 0.1),
        apply,
        async (data) => {
          const next = copy();
          const walls = perimeter(next.width, next.depth, +data.z, id);
          for (const wall of walls) {
            const prior = next.structures.find(
              (o) =>
                o.kind === "wall" && o.x === wall.x && o.y === wall.y && o.x2 === wall.x2 && o.y2 === wall.y2,
            );
            if (prior) prior.z = wall.z;
            else next.structures.push(wall);
          }
          await save(next);
        },
      );
      return;
    case "done":
    case "aim":
      view.mode = "aim";
      view.anchor = null;
      view.draft = null;
      lightId = null;
      break;
    case "in":
    case "out":
      view.scale = Math.min(4, Math.max(0.5, view.scale * (cmd === "in" ? 1.2 : 1 / 1.2)));
      break;
    case "fit":
      Object.assign(view, {
        scale: 1,
        dx: 0,
        dy: 0,
        azimuth: defaultView().azimuth,
        elevation: defaultView().elevation,
      });
      break;
    case "power":
      change("on", !current().on);
      break;
    case "swatch":
      change("color", arg.split(",").map(Number));
      break;
    case "export":
      download(
        { ...stage, signature: "", heads: stage.heads.map((h) => ({ ...h, fixture: "" })) },
        "hartnet-motion.json",
      );
      return;
    case "room":
      return room();
    case "zone":
      return zone(stage.zones.find((z) => z.id === arg));
    case "calibrate":
      return calibration();
    case "place": {
      if (!$("form").reportValidity()) return;
      view.geometry = Object.fromEntries(new FormData($("form")));
      dialog.close();
      Object.assign(view, { mode: "place", top: true, scale: 1, dx: 0, dy: 0, both: false });
      break;
    }
    case "target":
      return target();
    case "solve":
      return solve();
    case "color":
      return color();
    case "bind":
      await refresh();
      return bind();
    case "send":
    case "run":
      return send(cmd === "run");
    case "halt":
      motion = await api("motion/stop", "POST", {});
      toast(
        t(
          "Pasos cancelados. Se mantienen el destino y las macros.",
          "Future steps cancelled. Target and macros retained.",
        ),
      );
      break;
    case "lights": {
      if (!all.length && patch.length) return planForm(true);
      if (!all.length) {
        modal(
          t("Luces del mapa", "Stage fixtures"),
          `<p>${t("Añade equipos al patch de HartNet para verlos aquí. Importa los perfiles desde la biblioteca.", "Add fixtures in HartNet to see them here. Import profiles from the library.")}</p><a download href="static/chauvet-ils.json">Chauvet DJ · SlimPAR + Sentinel + Kinta</a>`,
        );
        return;
      }
      return pickLight(lightId || view.markers[0]?.id || all[0].id);
    }
    case "heads":
      lightId = null;
      view.mode = "aim";
      break;
    case "placeLight":
      dialog.close();
      view.mode = "placeLight";
      view.top = true;
      break;
    case "locate":
      return locate();
    case "paint":
      return mix(arg);
    case "lamp":
      activePosition = null;
      drafts.get(lightId).on = !drafts.get(lightId).on;
      break;
    case "applyLight":
      return applyLight();
    case "revert": {
      const latest = await api("state");
      if (latest.motion_signature !== state.motion_signature)
        throw Error(t("Recarga el mapa.", "Reload the map."));
      state = latest;
      drafts.delete(lightId);
      return pickLight(lightId);
    }
    case "capture":
      if (!stage.heads.length && !all.length) return planForm(true);
      return capture();
    case "edit":
      return capture(position(arg));
    case "load":
      view.mode = "aim";
      view.anchor = view.draft = null;
      lightId = null;
      mergeExtras(drafts, position(arg).extras);
      stage.look = structuredClone(position(arg).look);
      activePosition = arg;
      break;
    case "newProgram":
    case "editProgram":
      return editProgram(cmd === "editProgram" ? program() : null);
    case "preview":
      if (!wasPlaying) preview();
      return;
    case "deleteObject":
    case "deleteZone":
    case "deleteProgram":
    case "deletePosition": {
      if (cmd === "deletePosition" && stage.programs.some((p) => p.steps.some((s) => s.position === arg)))
        throw Error(
          t("Quita esta posición de los programas primero.", "Remove this position from programs first."),
        );
      const next = copy(),
        key = {
          deleteObject: "structures",
          deleteZone: "zones",
          deleteProgram: "programs",
          deletePosition: "positions",
        }[cmd];
      next[key] = next[key].filter((x) => x.id !== arg);
      if (!confirm(t("¿Eliminar este elemento?", "Delete this item?"))) return;
      await save(next);
      dialog.close();
      return;
    }
    default:
      return;
  }
  redraw();
}
function fail(e) {
  if (dialog.open) $("dialog p[role]").textContent = message(e);
  else toast(message(e), true);
}
document.addEventListener("click", (e) => {
  const key = e.target.closest("[data-do]")?.dataset.do;
  if (key && !pending) action(key).catch(fail);
});
$("aside").oninput = (e) => {
  const el = e.target,
    k = el.dataset.key;
  if (el.name === "snap") {
    magnet = el.checked;
    return;
  }
  if (lightId) return editLight(el);
  if (!k) return;
  if (playing) {
    cancelAnimationFrame(playing.frame);
    playing = null;
    renderLibrary();
  }
  change(k, k === "blackout" ? (el.checked ? 8 : 0) : Number(el.value));
  if (el.type === "range") {
    const out = $("#out-" + k),
      v = +el.value;
    out.innerHTML =
      k === "zoom"
        ? zoomLabel(current())
        : k === "brightness"
          ? pct(v)
          : k === "strobe" && v < 6
            ? "Off"
            : String(v);
    if (k === "pan" || k === "tilt") $('[data-key="macro"]').value = 0;
  }
  $("#coords").innerHTML = info();
  document.querySelector(".chosen")?.classList.remove("chosen");
  $('[data-do="send"]').innerHTML = icon("send") + t("Enviar a equipos", "Send to fixtures");
  renderMap();
};
$("aside").onchange = (e) => {
  if (e.target.id === "picker") renderPanel();
};
$("#library").onchange = (e) => {
  if (e.target.id === "program") {
    selectedProgram = e.target.value;
    endPreview();
    renderLibrary();
  }
};
function coords(e, z) {
  const b = canvas.getBoundingClientRect();
  return inverse(e.clientX - b.left, e.clientY - b.top, z);
}
function inside({ x, y }) {
  return x >= 0 && y >= 0 && x <= stage.width && y <= stage.depth;
}
function aimEvent(e) {
  if (!stage.heads.length) return;
  const pt = coords(e, current().z);
  if (inside(pt))
    try {
      point(pt);
    } catch (err) {
      fail(err);
    }
  else
    toast(
      t("Toca dentro del espacio a la altura Z elegida.", "Tap inside the room at the chosen Z height."),
      true,
    );
}
canvas.onpointerdown = (e) => {
  if (!stage || !inverse || drag || !e.isPrimary || pending) return;
  endPreview();
  canvas.setPointerCapture(e.pointerId);
  const b = canvas.getBoundingClientRect();
  const x = e.clientX - b.left,
    y = e.clientY - b.top;
  const marker =
    view.hit.findLast((m) => !m.half && Math.hypot(m.x - x, m.y - y) < 15) ??
    view.hit.findLast((m) => m.half && Math.abs(m.x - x) < m.half && Math.abs(m.y - y) < 11);
  drag = {
    marker,
    x: e.clientX,
    y: e.clientY,
    az: view.azimuth,
    el: view.elevation,
    dx: view.dx,
    dy: view.dy,
    start: coords(e, 0),
    pan: e.shiftKey || e.button === 1,
  };
};
canvas.onpointermove = (e) => {
  if (view.mode === "draw" && pen === "edit") return;
  if (!drag && view.mode === "draw" && view.anchor) {
    view.draft = sketch(
      pen,
      view.anchor,
      snap(stage, coords(e, 0), view.anchor, magnet),
      pen === "wall" ? 3 : 4,
      "hanging",
    );
    renderMap();
    return;
  }
  if (!drag || !e.isPrimary) return;
  const x = e.clientX - drag.x,
    y = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(x, y) < 4) return;
  drag.moved = true;
  if (view.mode === "place" || view.mode === "placeLight") return;
  if (drag.pan) {
    view.dx = drag.dx + x;
    view.dy = drag.dy + y;
  } else if (view.mode === "draw") {
    const a = view.anchor || snap(stage, drag.start, null, magnet);
    const b = snap(stage, coords(e, 0), a, magnet);
    view.draft = sketch(pen, a, b, pen === "wall" ? 3 : 4, "hanging");
  } else if (!view.top) {
    view.azimuth = drag.az + x * 0.008;
    view.elevation = Math.max(0.18, Math.min(1.5, drag.el + y * 0.006));
  } else if (!lightId && !drag.marker) return aimEvent(e);
  renderMap();
};
canvas.onpointerup = (e) => {
  if (!drag || !e.isPrimary) return;
  if (view.mode === "placeLight") {
    const pt = coords(e, 0);
    if (inside(pt)) {
      view.mode = "aim";
      renderTools();
      locate(pt);
    }
  } else if (view.mode === "place") {
    const pt = coords(e, 0);
    if (inside(pt)) {
      view.mode = "aim";
      renderTools();
      calibration();
      const form = $("form");
      for (const [key, value] of Object.entries({ ...view.geometry, x: round(pt.x), y: round(pt.y) })) {
        if (form.elements[key].type !== "checkbox") form.elements[key].value = value;
      }
      for (const k of ["reversePan", "reverseTilt"]) form.elements[k].checked = !!view.geometry[k];
      form.elements.mount.onchange();
    }
  } else if (view.mode === "draw") {
    const point = coords(e, 0);
    if (pen === "edit") {
      const found = elementAt(stage, point, Math.abs(inverse(10, 0, 0).x - inverse(0, 0, 0).x));
      if (found) found.kind ? structure(found) : zone(found);
      else toast(t("Toca el borde o elige el elemento de la lista.", "Tap an edge or choose from the list."));
    } else if (!drag.pan && (inside(point) || drag.moved)) {
      if (!view.anchor && !drag.moved && pen !== "tower") {
        view.anchor = snap(stage, point, null, magnet);
      } else {
        const a = view.anchor || snap(stage, drag.start, null, magnet);
        const b = snap(stage, point, a, magnet);
        const draft = sketch(pen, a, b, pen === "wall" ? 3 : 4, "hanging");
        if (pen === "rect" && draft.w && draft.h) zone({ ...draft, name: "" });
        else if (
          pen === "tower" ||
          (["wall", "bar"].includes(pen)
            ? a.x !== b.x || a.y !== b.y
            : draft.x !== draft.x2 && draft.y !== draft.y2)
        )
          structure(draft);
        else toast(t("Marca dos puntos separados.", "Mark two distinct points."));
        view.anchor = null;
      }
    }
    view.draft = null;
    redraw();
  } else if (!drag.moved && drag.marker) {
    if (drag.marker.head !== undefined) {
      lightId = null;
      view.index = drag.marker.head;
      view.both = false;
      redraw();
    } else pickLight(drag.marker.id);
  } else if (!lightId && !drag.pan && (!drag.moved || view.top)) aimEvent(e);
  drag = null;
};
canvas.onpointercancel = () => {
  drag = null;
  view.draft = null;
  renderMap();
};
canvas.onkeydown = (e) => {
  const vector = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
  if (e.key === "Escape" && view.mode === "draw") {
    view.anchor = view.draft = null;
    redraw();
    return;
  }
  if (!vector || lightId || !stage.heads.length || view.mode !== "aim") return;
  e.preventDefault();
  endPreview();
  const l = current(),
    p = where(head(), l) || { x: stage.width / 2, y: stage.depth / 2 },
    step = e.shiftKey ? 0.5 : 0.05;
  const pt = { x: p.x + vector[0] * step, y: p.y + vector[1] * step, z: l.z };
  if (inside(pt))
    try {
      point(pt);
    } catch (err) {
      fail(err);
    }
};
async function init() {
  await refresh();
  plans = (await api("plans")).plans;
  const desired = new URL(location.href).searchParams.get("plan");
  planId = plans.find((p) => p.id === desired)?.id || plans[0]?.id || "main";
  const data = await api(stagePath());
  revision = data.revision;
  stage = normalize(
    data.stage || {
      version: 1,
      name: t("Mi primer plano", "My first plan"),
      signature: "",
      width: 12,
      depth: 8,
      structures: [],
      zones: [],
      positions: [],
      programs: [],
      members: [],
      look: [],
      heads: [],
    },
  );
  patch = fixtures(state.project);
  all = scoped(stage);
  canvas.setAttribute(
    "aria-label",
    t("Mapa de luces. Usa las flechas para apuntar.", "Light map. Use arrows to aim."),
  );
  redraw();
  new ResizeObserver(renderMap).observe(canvas);
  setInterval(async () => {
    try {
      if (document.hidden) return;
      const status = await api("motion");
      if (status.signature === state.motion_signature && view.markers.length) {
        const latest = await api("state");
        if (
          latest.motion_signature === state.motion_signature &&
          JSON.stringify(latest.states) !== JSON.stringify(state.states)
        ) {
          state = latest;
          for (const f of all) {
            const draft = drafts.get(f.id);
            if (!draft || Object.keys(lightChanges(f, draft, originals.get(f.id))).length) continue;
            if (f.id === lightId && document.activeElement.closest("aside")) continue;
            originals.set(f.id, structuredClone(state.states[f.id]));
            drafts.set(f.id, structuredClone(state.states[f.id]));
            if (f.id === lightId) renderPanel();
          }
          renderMap();
        }
      }
      const changed =
        status.signature !== motion.signature ||
        status.index !== motion.index ||
        status.playing !== motion.playing;
      if (status.error && status.error !== motion.error) toast(status.error, true);
      motion = status;
      if (changed) renderHeader();
    } catch (e) {
      fail(e);
    }
  }, 1600);
}
init().catch(fail);

// Non-moving fixtures are edited locally until the operator confirms a delta.
function activeLight() {
  return all.find((f) => f.id === lightId);
}
function pickLight(key) {
  $("aside").scrollTop = 0;
  if (!all.some((f) => f.id === key)) return;
  const idx = stage.heads.findIndex((h) => h.fixture === key);
  if (idx !== -1) {
    lightId = null;
    view.index = idx;
    view.both = false;
  } else {
    lightId = key;
    if (!drafts.has(key)) {
      originals.set(key, structuredClone(state.states[key]));
      drafts.set(key, structuredClone(state.states[key]));
    }
  }
  view.mode = "aim";
  view.anchor = view.draft = null;
  redraw();
}
function editLight(el) {
  const s = drafts.get(lightId),
    k = el.dataset.key;
  if (el.id === "fixture") return pickLight(el.value);
  activePosition = null;
  if (el.id === "picker") return mix(el.value.slice(1), false);
  if (k) {
    if (k === "brightness") s.brightness = +el.value;
    else if (k.startsWith("ch")) s.color[+k.slice(2)] = +el.value;
    $("#out-" + k).textContent = el.value;
  } else if (el.dataset.aux !== undefined) {
    const c = activeLight().controls[+el.dataset.aux];
    if (c.kind === "switch") s.values[c.id] = el.checked ? maxOf(c) : (c.min ?? 0);
    else if (el.value !== "" && el.validity.valid) s.values[c.id] = Number(el.value);
  }
  renderMap();
}
function mix(hex, rerender = true) {
  activePosition = null;
  const s = drafts.get(lightId);
  s.color = s.color.map((_, i) => (i < 3 ? parseInt(hex.slice(i * 2, i * 2 + 2), 16) : 0));
  s.on = true;
  if (rerender) renderPanel();
  renderMap();
}
function locate(pt) {
  const m = view.markers.find((m) => m.id === lightId);
  if (!m) return;
  modal(
    t("Ubicar", "Place") + " · " + esc(activeLight().name),
    `<div class="grid">
 ${field("x", "X (m)", round(pt?.x ?? m.x), 0, stage.width)}
 ${field("y", "Y (m)", round(pt?.y ?? m.y), 0, stage.depth)}
 ${field("z", "Z (m)", m.z)}</div>
 ${btn("placeLight", t("Marcar en 2D", "Place on 2D map"), "target")}`,
    apply,
    async (data) => {
      const next = copy();
      next.lights = next.lights.filter((l) => l.id !== lightId);
      next.lights.push({ id: lightId, ...numbers(data, "x y z") });
      await save(next);
    },
  );
}
async function applyLight() {
  const f = activeLight();
  for (const el of document.querySelectorAll("aside input[type=number]"))
    if (!el.reportValidity() || el.value === "") throw Error(t("Revisa los valores DMX", "Check DMX values"));
  const delta = lightChanges(f, drafts.get(lightId), originals.get(lightId));
  if (!Object.keys(delta).length) throw Error(t("Aún no hay cambios.", "No changes yet."));
  const latest = await api("state");
  if (
    latest.motion_signature !== state.motion_signature ||
    JSON.stringify(latest.states[f.id]) !== JSON.stringify(originals.get(f.id))
  )
    throw Error(
      t(
        "El equipo cambió. Recarga el mapa y revisa los valores.",
        "The fixture changed. Reload the map and review.",
      ),
    );
  if (!latest.output_enabled)
    throw Error(
      t(
        "Salida detenida. Los cambios solo están en la simulación.",
        "Output stopped. Changes are in preview only.",
      ),
    );
  const values = Object.entries(delta.values || {}).map(([k, v]) => {
    const c = f.controls.find((c) => c.id === k);
    return esc(c.name) + " · " + esc(c.options?.find((o) => o.value === v)?.label ?? v);
  });
  modal(
    t("Enviar DMX real", "Send live DMX"),
    `<strong>${esc(fixtureName(f))}</strong>
 <p>${[delta.on === undefined ? "" : delta.on ? "ON" : "OFF", delta.brightness === undefined ? "" : t("Intensidad ", "Brightness ") + delta.brightness, delta.color?.join(" / "), ...values].filter(Boolean).join("<br>")}</p>
 <p class="warn">${t("Verifica los canales antes de enviar. Los programas pueden activar láseres, motores y estrobos. Apagar el dimmer conserva los efectos independientes.", "Review the channels. Programs can activate lasers, motors and strobes. Dimmer off preserves independent effects.")}</p>`,
    t("Enviar", "Send"),
    async () => {
      state = await api("fixtures/" + encodeURIComponent(f.id) + "/command", "POST", delta, {
        "X-HartNet-Patch": latest.motion_signature,
      });
      drafts.delete(f.id);
      pickLight(f.id);
      toast(t("Orden aceptada por HartNet", "Command accepted by HartNet"));
    },
  );
}
