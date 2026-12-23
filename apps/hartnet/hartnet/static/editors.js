import { t, localizeMessage } from "./i18n.js";
import { $, escape, option, maxOf } from "./controls.js";
let editorSave;
const kinds = [
  "dimmer",
  "red",
  "green",
  "blue",
  "white",
  "cold_white",
  "warm_white",
  "number",
  "switch",
  "select",
  "constant",
];
export function showEditor(title, markup, save) {
  $("#editor-title").textContent = title;
  $("#editor-body").innerHTML = markup;
  $("#editor-error").textContent = "";
  editorSave = save;
  $("#editor").showModal();
}
$("#close-editor").addEventListener("click", () => $("#editor").close());
$("#editor-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await editorSave(event.currentTarget);
    $("#editor").close();
  } catch (error) {
    $("#editor-error").textContent = localizeMessage(error.message);
  }
});
$("#editor-body").addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-channel]");
  if (button) button.closest("[data-channel-row]").remove();
});
// Track the full-scale default as the channel width changes. Keep custom limits.
$("#editor-body").addEventListener("change", (event) => {
  const slots = event.target;
  if (slots.dataset.field !== "slots") return;
  const row = slots.closest("[data-channel-row]");
  const maximum = row.querySelector('[data-field="max"]');
  const oldWidth = Number(slots.dataset.width) || slots.defaultValue.split(",").length;
  const width = slots.value.split(",").length;
  if (width > 4) return;
  if (Number(maximum.value) === 256 ** oldWidth - 1) maximum.value = 256 ** width - 1;
  slots.dataset.width = String(width);
});
export function nodeEditor(project, id, saveProject) {
  const existing = project.nodes.find((n) => n.id === id),
    node = existing || {
      id: crypto.randomUUID(),
      name: t("Art-Net node"),
      host: "",
      port: 6454,
      max_fps: 25,
      refresh_every: 1,
      full_universe: true,
    };
  showEditor(
    existing ? t("Configure node") : t("Add node"),
    `<div class="form-grid"><label>${t("Name")}<input name="name" required value="${escape(node.name)}"></label><label>${t("IPv4 address")}<input name="host" required value="${escape(node.host)}" placeholder="192.0.2.30"></label><label>${t("Output mode")}<select name="output_mode">${option("manual", t("Manual unicast"), node.output_mode || "manual")}${option("subscribed", t("Subscribed unicast"), node.output_mode || "manual")}</select></label><p class="wide section-note">${t("Subscribed mode polls this destination every 2.75 seconds and sends only advertised universes. Subscriptions expire after 5.75 seconds without a reply. Manual mode sends without discovery.")}</p><label>${t("UDP port")}<input name="port" type="number" min="1" max="65535" value="${node.port ?? 6454}"></label><label>${t("Maximum FPS")}<input name="max_fps" type="number" min="1" max="44" value="${node.max_fps ?? 25}"></label><label>${t("Refresh (seconds, 0 disables)")}<input name="refresh_every" type="number" step="0.1" min="0" max="120" value="${node.refresh_every ?? 1}"></label><label class="check"><input name="full_universe" type="checkbox" ${node.full_universe !== false ? "checked" : ""}>${t("Send 512 channels")}</label></div>`,
    async (form) => {
      const data = new FormData(form),
        candidate = structuredClone(project);
      const changed = {
        id: node.id,
        name: data.get("name"),
        host: data.get("host"),
        port: Number(data.get("port")),
        output_mode: data.get("output_mode"),
        max_fps: Number(data.get("max_fps")),
        refresh_every: Number(data.get("refresh_every")),
        full_universe: data.has("full_universe"),
      };
      candidate.nodes = existing
        ? candidate.nodes.map((n) => (n.id === id ? changed : n))
        : [...candidate.nodes, changed];
      await saveProject(candidate);
    },
  );
}
export function fixtureEditor(project, id, saveProject) {
  if (!project.nodes.length || !project.profiles.length)
    throw new Error(t("Add at least one node and one profile before creating a fixture."));
  const existing = project.fixtures.find((f) => f.id === id),
    f = existing || {
      id: crypto.randomUUID(),
      name: t("Fixture"),
      node_id: project.nodes[0].id,
      profile_id: project.profiles[0].id,
      universe: 1,
      start_channel: 1,
    };
  showEditor(
    existing ? t("Edit fixture and patch") : t("Add fixture"),
    `<div class="form-grid"><label class="wide">${t("Name")}<input name="name" required value="${escape(f.name)}"></label><label>${t("Node")}<select name="node_id">${project.nodes.map((n) => option(n.id, n.name, f.node_id)).join("")}</select></label><label>${t("Profile")}<select name="profile_id">${project.profiles.map((p) => option(p.id, p.name, f.profile_id)).join("")}</select></label><label>${t("Art-Net universe (no renumbering)")}<input name="universe" type="number" min="0" max="32767" value="${f.universe}"></label><label>${t("DMX start channel")}<input name="start_channel" type="number" min="1" max="512" value="${f.start_channel}"></label></div>`,
    async (form) => {
      const data = new FormData(form),
        candidate = structuredClone(project),
        changed = {
          id: f.id,
          name: data.get("name"),
          node_id: data.get("node_id"),
          profile_id: data.get("profile_id"),
          universe: Number(data.get("universe")),
          start_channel: Number(data.get("start_channel")),
        };
      candidate.fixtures = existing
        ? candidate.fixtures.map((item) => (item.id === f.id ? changed : item))
        : [...candidate.fixtures, changed];
      await saveProject(candidate, f.id);
    },
  );
}
function channelRow(c, index) {
  return `<div class="channel-row" data-channel-row data-id="${escape(c.id)}"><label>${t("Name")}<input data-field="name" required value="${escape(c.name)}"></label><label>${t("Function")}<select data-field="kind">${kinds.map((k) => option(k, k, c.kind)).join("")}</select></label><label>Slots MSB → LSB<input data-field="slots" required value="${c.slots.join(",")}" placeholder="1,8"></label><label>Default<input data-field="default" type="number" min="0" value="${c.default ?? 0}"></label><button type="button" data-remove-channel="${index}" aria-label="${t("Remove channel")}">×</button><details class="wide"><summary>${t("Ranges and options")}</summary><div class="channel-details"><label>${t("Minimum")}<input data-field="min" type="number" value="${c.min ?? 0}"></label><label>${t("Maximum")}<input data-field="max" type="number" value="${maxOf(c)}"></label><label>${t("Off value")}<input data-field="off_value" type="number" value="${c.off_value ?? 0}"></label><label>${t("Curve")}<select data-field="curve">${["linear", "quadratic", "cubic", "quadruple"].map((v) => option(v, v, c.curve || "linear")).join("")}</select></label><label class="check"><input data-field="scale_by_brightness" type="checkbox" ${c.scale_by_brightness !== false ? "checked" : ""}>${t("Color scaled by brightness")}</label><label class="wide">${t("Select options (JSON with label/value)")}<textarea data-field="options">${escape(JSON.stringify(c.options || [{ label: "Manual", value: 0 }], null, 2))}</textarea></label></div></details></div>`;
}
export function profileEditor(project, id, saveProject) {
  const existing = project.profiles.find((p) => p.id === id),
    p = structuredClone(
      existing || {
        id: crypto.randomUUID(),
        name: t("Custom profile"),
        manufacturer: "",
        model: "",
        mode: "",
        controls: [{ id: crypto.randomUUID(), name: "Control", kind: "number", slots: [1], default: 0 }],
      },
    );
  showEditor(
    existing ? t("Edit shared profile") : t("Create profile"),
    `<p class="section-note">${t("This profile can be shared by several fixtures. Slots are relative to the start channel; use separate pairs such as 1,8 for 16 bits. Number, select and switch functions create independent entities within the same HA device.")}</p><div class="form-grid"><label>${t("Name")}<input name="name" required value="${escape(p.name)}"></label><label>${t("Manufacturer")}<input name="manufacturer" value="${escape(p.manufacturer)}"></label><label>${t("Model")}<input name="model" value="${escape(p.model)}"></label><label>${t("Mode")}<input name="mode" value="${escape(p.mode)}" placeholder="15ch"></label></div><div class="channel-editor" id="channel-rows">${p.controls.map(channelRow).join("")}</div><button type="button" id="add-channel">${t("＋ Function")}</button>`,
    async (form) => {
      const data = new FormData(form),
        candidate = structuredClone(project);
      const changed = {
        ...p,
        name: data.get("name"),
        manufacturer: data.get("manufacturer"),
        model: data.get("model"),
        mode: data.get("mode"),
        controls: readChannels(p.controls),
      };
      candidate.profiles = existing
        ? candidate.profiles.map((item) => (item.id === p.id ? changed : item))
        : [...candidate.profiles, changed];
      await saveProject(candidate);
    },
  );
  $("#add-channel").addEventListener("click", () => {
    const index = document.querySelectorAll("[data-channel-row]").length;
    $("#channel-rows").insertAdjacentHTML(
      "beforeend",
      channelRow(
        { id: crypto.randomUUID(), name: "Control", kind: "number", slots: [index + 1], default: 0 },
        index,
      ),
    );
  });
}
function readChannels(previous) {
  return [...document.querySelectorAll("[data-channel-row]")].map((row) => {
    const val = (key) => row.querySelector(`[data-field="${key}"]`).value;
    const c = {
      id: row.dataset.id,
      name: val("name"),
      kind: val("kind"),
      slots: val("slots")
        .split(",")
        .map((n) => Number(n.trim())),
      default: Number(val("default")),
      min: Number(val("min")),
      max: Number(val("max")),
      off_value: Number(val("off_value")),
      curve: val("curve"),
      scale_by_brightness: row.querySelector('[data-field="scale_by_brightness"]').checked,
    };
    const original = previous.find((item) => item.id === c.id);
    if (original?.unit !== undefined) c.unit = original.unit;
    if (c.kind === "select") c.options = JSON.parse(val("options"));
    return c;
  });
}
