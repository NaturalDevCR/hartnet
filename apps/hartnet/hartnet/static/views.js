import { t, localizeMessage } from "./i18n.js";
import { $, escape, option, maxOf, universes } from "./controls.js";
const titles = () => ({
  fixtures: [t("Fixtures"), t("A workspace to connect, map and control.")],
  patch: [t("Universe patch"), t("Every function's address, with the whole picture in view.")],
  profiles: [t("Profile library"), t("Create once. Reuse, adapt and share.")],
  import: [t("Bring your configuration"), t("From YAML to a visual workspace. Keep every address.")],
  settings: [t("Settings"), t("Connections, discovery and project tools.")],
});
export function renderPreview(preview) {
  $("#import-preview").innerHTML =
    `<div class="preview"><h3>${preview.project.fixtures.length} ${t("fixtures ready for review")}</h3><div class="table-scroll"><table class="preview-table"><thead><tr><th>${t("Fixture")}</th><th>${t("Universe")}</th><th>${t("Start")}</th><th>${t("Entities")}</th></tr></thead><tbody>${preview.project.fixtures
      .map((f) => {
        const p = preview.project.profiles.find((p) => p.id === f.profile_id),
          scalar = p.controls.every((c) => ["number", "constant"].includes(c.kind));
        return `<tr><td>${escape(f.name)}</td><td>${f.universe}</td><td>${f.start_channel}</td><td>${scalar ? "number" : "light"}</td></tr>`;
      })
      .join(
        "",
      )}</tbody></table></div><ul>${preview.warnings.map((w) => `<li>${escape(localizeMessage(w))}</li>`).join("")}</ul><button class="primary" data-action="apply-import">${t("Replace patch with this import")}</button></div>`;
}
export function views(state, selected) {
  const profileOf = (f) => state.project.profiles.find((p) => p.id === f.profile_id);
  const controlsOf = (f) => profileOf(f).controls;
  const colorControls = (f) =>
    ["red", "green", "blue", "white", "cold_white", "warm_white"]
      .map((k) => controlsOf(f).find((c) => c.kind === k))
      .filter(Boolean);
  const maxOf = (c) => c.max ?? 256 ** c.slots.length - 1;
  function lightType(f) {
    const c = controlsOf(f).map((c) => c.kind);
    return c.includes("red")
      ? c.includes("cold_white")
        ? "RGBWW"
        : c.includes("white")
          ? "RGBW"
          : "RGB"
      : c.includes("cold_white")
        ? t("Dual white")
        : c.includes("dimmer")
          ? "Dimmer"
          : t("Controls");
  }
  function render(tab) {
    $("#page-title").textContent = titles()[tab][0];
    $("#page-description").textContent = titles()[tab][1];
    document
      .querySelectorAll("[data-tab]")
      .forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    ({
      fixtures: renderFixtures,
      patch: renderPatch,
      profiles: renderProfiles,
      import: renderImport,
      settings: renderSettings,
    })[tab]();
  }
  function renderFixtures() {
    const fixtures = state.project.fixtures;
    $("#content").innerHTML =
      `<div class="toolbar"><div><h2>${t("Your installation")} <span class="badge">${fixtures.length} ${t("fixtures")}</span></h2><p>${t("Real functions. Native entities in Home Assistant.")}</p></div><div class="actions"><button data-action="add-node">${t("＋ Node")}</button><button class="primary" data-action="add-fixture">${t("＋ Add fixture")}</button></div></div>${!fixtures.length ? `<div class="panel empty"><div class="empty-symbol">⌘</div><h2>${t("Every fixture starts with a profile.")}</h2><p>${t("Import your configuration or create a node and a mapping. Review everything before sending DMX.")}</p><button class="primary" data-action="go-import">${t("Import YAML")}</button> <button data-action="add-profile">${t("Create profile")}</button></div>` : `<div class="equipment-layout"><div class="panel">${fixtures.map((f) => `<button class="equipment-row ${f.id === selected ? "selected" : ""}" data-fixture="${escape(f.id)}"><span class="equipment-icon">${lightType(f) === t("Controls") ? "≋" : "◈"}</span><span><strong>${escape(f.name)}</strong><small>${escape(lightType(f))} · ${controlsOf(f).reduce((n, c) => n + c.slots.length, 0)} ${t("mapped channels")}</small></span><span class="address">U${f.universe}<br>CH ${String(f.start_channel).padStart(3, "0")}</span><span class="chevron">›</span></button>`).join("")}</div><div class="panel inspector" id="inspector"></div></div>`}
  ${state.project.nodes.map((n) => `<div class="node-strip"><div class="node-name"><span class="node-symbol">⌘</span><div><strong>${escape(n.name)}</strong><small>${escape(n.host)}:${n.port ?? 6454} · ${n.max_fps ?? 25} ${t("max fps")} · Refresh ${n.refresh_every ?? 1}s</small></div></div><div class="actions"><span class="badge">${t(n.output_mode === "subscribed" ? "Subscribed unicast" : "Manual unicast")}</span><button data-edit-node="${escape(n.id)}">${t("Configure")}</button></div></div>`).join("")}`;
    if (selected) renderInspector();
  }
  function renderInspector() {
    const f = state.project.fixtures.find((f) => f.id === selected),
      s = state.states[f.id],
      colors = colorControls(f);
    const isLight = controlsOf(f).some((c) => ["dimmer", ...colors.map((c) => c.kind)].includes(c.kind));
    $("#inspector").innerHTML =
      `<div class="label">${t("FIXTURE CONTROL")}</div><h2>${escape(f.name)}</h2><p>${escape(profileOf(f).name)} · U${f.universe} / CH ${f.start_channel}</p>
    ${isLight ? `<div class="control"><label>${t("Power")} <button data-action="light-toggle">${s.on ? t("Turn off") : t("Turn on")}</button></label><label for="brightness">${t("Brightness")}<output>${Math.round((s.brightness / 255) * 100)}%</output></label><input id="brightness" aria-label="${t("Brightness")}" type="range" min="0" max="255" value="${s.brightness}" data-light="brightness"></div>` : ""}
    ${colors.map((c, i) => `<div class="control"><label for="color-${i}">${escape(c.name)}<output>${s.color[i]}</output></label><input id="color-${i}" type="range" min="0" max="255" value="${s.color[i]}" data-color="${i}"></div>`).join("")}
    ${controlsOf(f)
      .filter((c) => ["number", "select", "switch"].includes(c.kind))
      .map(
        (c) =>
          `<div class="control"><label for="control-${escape(c.id)}">${escape(c.name)} <output>${s.values[c.id]} ${escape(c.unit || "")}</output></label>${c.kind === "select" ? `<select id="control-${escape(c.id)}" data-control="${escape(c.id)}">${c.options.map((o) => option(o.value, o.label, s.values[c.id])).join("")}</select>` : c.kind === "switch" ? `<button id="control-${escape(c.id)}" data-switch="${escape(c.id)}">${s.values[c.id] === maxOf(c) ? t("Deactivate") : t("Activate")}</button>` : `<input id="control-${escape(c.id)}" type="number" min="${c.min ?? 0}" max="${maxOf(c)}" step="1" value="${s.values[c.id]}" data-control="${escape(c.id)}">`}</div>`,
      )
      .join("")}
    <div class="actions"><button data-action="edit-fixture">${t("Edit patch")}</button><button data-edit-profile="${escape(f.profile_id)}">${t("Edit profile")}</button></div><div class="tip">${state.output_enabled ? t("Changes send DMX. The protocol does not confirm physical state.") : t("Preview: changes do not send DMX while output is stopped.")}</div>`;
  }
  function renderPatch() {
    const groups = universes(state.project);
    $("#content").innerHTML =
      `<div class="toolbar"><h2>${t("Channel map")}</h2><span class="badge">${t("DMX addresses 1–512")}</span></div><p class="section-note">${t("Unassigned slots have no function. This version sends them as 0 when the universe is enabled.")}</p>${groups
        .map(({ names, universe: u, fixtures }) => {
          const used = {};
          fixtures.forEach((f) =>
            controlsOf(f).forEach((c) =>
              c.slots.forEach((slot) => (used[f.start_channel + slot - 1] = `${f.name} · ${c.name}`)),
            ),
          );
          return `<h3 class="patch-header">${escape([...names].join(" / "))} <span class="divider">/</span> ${t("Universe")} ${u}</h3><div class="patch-grid">${Array.from({ length: 512 }, (_, i) => `<span class="slot ${used[i + 1] ? "used" : ""}" title="CH ${i + 1}: ${escape(used[i + 1] || t("Unassigned"))}">${i + 1}</span>`).join("")}</div>`;
        })
        .join(
          "",
        )}<div class="patch-legend"><span><i></i>${t("Mapped")}</span><span><i class="free"></i>${t("Unassigned")}</span></div>`;
  }
  function renderProfiles() {
    $("#content").innerHTML =
      `<div class="toolbar"><div><h2>${t("Reusable profiles")}</h2><p>${t("Relative offsets. No IP or installation addresses.")}</p></div><div class="actions"><button data-action="import-profiles">${t("Import JSON")}</button><button data-action="export-profiles">${t("Export profiles ↗")}</button><button class="primary" data-action="add-profile">${t("＋ Create profile")}</button></div></div><input type="file" id="profile-file" class="hidden-file" accept="application/json,.json"><div class="profile-grid">${state.project.profiles.map((p) => `<article class="panel profile-card"><div class="profile-symbol">◇</div><h3>${escape(p.name)}</h3><p>${escape(p.manufacturer || t("Custom"))} · ${escape(p.mode || t("Custom mode"))}</p><div class="profile-footer"><small>${p.controls.length} ${t("functions")} · ${Math.max(...p.controls.flatMap((c) => c.slots))} slots</small><button data-edit-profile="${escape(p.id)}">${t("Edit")}</button></div></article>`).join("")}</div>`;
  }
  function renderImport() {
    $("#content").innerHTML =
      `<div class="panel import-panel"><span class="badge">ha-artnet-led → HartNet</span><h2>${t("Keep your patch. Improve your controls.")}</h2><p>${t("Paste the")} <code>light:</code> ${t("block from artnet_led. The preview preserves host, universe, addresses, channel order and constants. Importing sends no packets.")}</p><label for="legacy-yaml">${t("YAML configuration")}</label><textarea id="legacy-yaml" spellcheck="false" placeholder="light:&#10;  - platform: artnet_led&#10;    host: 192.0.2.30"></textarea><label class="check"><input type="checkbox" id="scalars" checked>${t("Convert standalone dimmers to number entities (e.g. Macro and Speed)")}</label><div class="actions"><button class="primary" data-action="preview-import">${t("Review import →")}</button><button data-action="load-example">${t("Load example configuration")}</button></div><div id="import-preview"></div></div>`;
  }
  function renderSettings() {
    $("#content").innerHTML =
      `<div class="settings-panel panel"><h2>${t("Restart recovery")}</h2><p>${t("Values are saved before each change is confirmed. App restarts restore the last accepted values and resume output only if it was enabled. A manual stop stays stopped. Interrupted transitions resume at their target values.")}</p>
<div class="actions">
<button data-action="backup">${t("Back up project and values")}</button>
<button data-action="restore">${t("Restore backup")}</button>
<input type="file" id="backup-file" class="hidden-file" accept="application/json,.json">
</div></div><div class="settings-panel panel"><div class="toolbar"><h2>${t("Nodes and connections")}</h2><button data-action="add-node">${t("＋ Add node")}</button></div>${state.project.nodes.map((n) => `<div class="node-strip"><div>${escape(n.name)}<small>${escape(n.host)}:${n.port ?? 6454} · ${n.full_universe !== false ? t("512 channels") : t("Partial frames")}</small></div><button data-edit-node="${escape(n.id)}">${t("Edit")}</button></div>`).join("")}</div><div class="settings-panel panel"><h2>${t("Art-Net discovery")}</h2><p>${t("ArtPoll discovers nodes and universes. It cannot automatically identify DMX fixture functions. Enter a node IP or your network's directed broadcast address.")}</p><div class="form-grid"><label>${t("IPv4 target")}<input id="discovery-target" placeholder="192.0.2.30"></label><div class="actions"><button data-action="discover">${t("Find nodes")}</button></div></div><div id="discovery-results"></div></div><div class="settings-panel panel"><h2>${t("Advanced project editor")}</h2><p>${t("Includes installation addresses. Changes require stopped output and are checked for overlaps. The previous configuration is backed up. New entities appear automatically in HA; reload the integration after removing or changing types.")}</p><label for="project-json">${t("Project JSON")}</label><textarea id="project-json" spellcheck="false">${escape(JSON.stringify(state.project, null, 2))}</textarea><div class="actions"><button class="primary" data-action="save-json">${t("Validate and save project")}</button><button data-action="download-project">${t("Download project backup")}</button></div></div>`;
  }
  return { render, renderInspector };
}
