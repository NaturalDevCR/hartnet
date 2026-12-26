import { t, localizeShell, setLanguage, language, localizeMessage } from "./i18n.js";
import { api, download } from "./api.js";
import { $, escape, maxOf, universes } from "./controls.js";
import { nodeEditor, fixtureEditor, profileEditor, showEditor } from "./editors.js";
import { views, renderPreview } from "./views.js";

let state,
  selected,
  tab = "fixtures",
  preview,
  outputError,
  connectionFailed = false;
let pendingProject = false,
  pendingInspector = false;

function render() {
  if (!state.project.fixtures.some((f) => f.id === selected)) selected = state.project.fixtures[0]?.id;
  views(state, selected).render(tab);
  pendingProject = pendingInspector = false;
}
function renderInspector() {
  if (tab === "fixtures" && selected) views(state, selected).renderInspector();
  pendingInspector = false;
}

function notify(message, error = false) {
  const box = $("#message");
  box.hidden = false;
  box.classList.toggle("error", error);
  box.textContent = localizeMessage(message);
}
async function guarded(action) {
  try {
    await action();
  } catch (error) {
    notify(error.message, true);
  }
}
async function refresh(renderContent = true) {
  const previous = state;
  try {
    state = await api("state");
  } catch (error) {
    connectionFailed = true;
    throw error;
  }
  if (connectionFailed) {
    connectionFailed = false;
    notify(t("Connection restored."));
  }
  renderHeader();

  pendingProject ||= renderContent || JSON.stringify(previous?.project) !== JSON.stringify(state.project);
  pendingInspector ||=
    tab === "fixtures" &&
    selected &&
    JSON.stringify(previous?.states[selected]) !== JSON.stringify(state.states[selected]);
  const editing =
    $("#editor").open ||
    document.activeElement?.matches("#content input, #content textarea, #content select");
  if (editing) return;

  if (pendingProject) render();
  else if (pendingInspector) renderInspector();
}
function renderHeader() {
  $("#stat-nodes").textContent = state.project.nodes.length;
  $("#stat-fixtures").textContent = state.project.fixtures.length;
  $("#nav-count").textContent = state.project.fixtures.length;
  $("#stat-universes").textContent = universes(state.project).length;
  $("#stat-frames").textContent = state.frames_sent.toLocaleString();
  const outputStatus = state.output_status || (state.output_enabled ? "active" : "stopped");
  $("#output-badge").textContent = t(
    {
      active: "Output active · Assumed state",
      stopped: "Output stopped",
      starting: "Starting output",
      retrying: "Reconnecting output",
      waiting: "Waiting for subscriptions",
      error: "Output failed",
    }[outputStatus],
  );
  $("#output-badge").classList.toggle("live", outputStatus === "active");
  $("#output-toggle").textContent =
    (state.output_requested ?? state.output_enabled) ? t("Stop output") : t("Enable output");
  if (state.last_error) {
    outputError = state.last_error;
    notify(outputError, true);
  } else if (outputError) {
    if ($("#message").textContent === localizeMessage(outputError)) $("#message").hidden = true;
    outputError = null;
  }
}
async function previewImport() {
  preview = await api("legacy/preview", "POST", {
    yaml: $("#legacy-yaml").value,
    scalars_as_numbers: $("#scalars").checked,
  });
  renderPreview(preview);
}
async function saveProject(project, fixtureId) {
  state = await api("project", "PUT", project);
  if (fixtureId) selected = fixtureId;
  renderHeader();
  render();
  notify(t("Configuration validated and saved. Output stopped."));
}
async function command(body) {
  state = await api(`fixtures/${encodeURIComponent(selected)}/command`, "POST", body);
  renderHeader();
  renderInspector();
}
$("#open-stage").onclick = () => location.assign("stage");
document.querySelectorAll("[data-tab]").forEach((b) =>
  b.addEventListener("click", () => {
    tab = b.dataset.tab;
    render();
  }),
);
$("#output-toggle").addEventListener("click", () =>
  guarded(async () => {
    state = await api("output", "POST", { enabled: !(state.output_requested ?? state.output_enabled) });
    renderHeader();
    render();
    notify(
      state.output_enabled
        ? t("Output enabled. Values and output will be restored after app restarts.")
        : t("Output stopped and kept stopped after app restarts. The node may hold its last state."),
    );
  }),
);
$("#content").addEventListener("click", (event) =>
  guarded(async () => {
    const b = event.target.closest("button");
    if (!b) return;
    if (b.dataset.fixture) {
      selected = b.dataset.fixture;
      render();
      return;
    }
    if (b.dataset.editNode) {
      nodeEditor(state.project, b.dataset.editNode, saveProject);
      return;
    }
    if (b.dataset.editProfile) {
      profileEditor(state.project, b.dataset.editProfile, saveProject);
      return;
    }
    if (b.dataset.switch) {
      const f = state.project.fixtures.find((f) => f.id === selected),
        c = state.project.profiles
          .find((p) => p.id === f.profile_id)
          .controls.find((c) => c.id === b.dataset.switch);
      await command({
        values: { [c.id]: state.states[selected].values[c.id] === maxOf(c) ? (c.min ?? 0) : maxOf(c) },
      });
      return;
    }
    switch (b.dataset.action) {
      case "add-node":
        nodeEditor(state.project, undefined, saveProject);
        break;
      case "add-fixture":
        fixtureEditor(state.project, undefined, saveProject);
        break;
      case "edit-fixture":
        fixtureEditor(state.project, selected, saveProject);
        break;
      case "add-profile":
        profileEditor(state.project, undefined, saveProject);
        break;
      case "go-import":
        tab = "import";
        render();
        break;
      case "light-toggle":
        await command({ on: !state.states[selected].on });
        break;
      case "preview-import":
        await previewImport();
        break;
      case "apply-import":
        await saveProject(preview.project);
        tab = "fixtures";
        render();
        break;
      case "load-example":
        $("#legacy-yaml").value = await (await fetch("static/example-legacy.yaml")).text();
        break;
      case "export-profiles":
        download(await api("profiles"), "hartnet-profiles.json");
        break;
      case "import-profiles":
        $("#profile-file").click();
        break;
      case "save-json":
        await saveProject(JSON.parse($("#project-json").value));
        break;
      case "backup":
        download(await api("backup"), "hartnet-backup.json");
        break;
      case "restore":
        $("#backup-file").click();
        break;
      case "download-project":
        download(state.project, "hartnet-project.json");
        break;
      case "discover": {
        b.disabled = true;
        try {
          const results = await api("discover", "POST", { target: $("#discovery-target").value });
          $("#discovery-results").innerHTML = results.length
            ? results
                .map(
                  (n) =>
                    `<div class="node-strip"><div><strong>${escape(n.name)}</strong><small>${escape(n.host)} · Bind ${n.bind_index} · ${t("Universes")} ${n.universes.join(", ") || t("no outputs")} · ${t("RDM advertised")}: ${n.rdm ? t("yes") : "no"}</small></div></div>`,
                )
                .join("")
            : `<p class="section-note">${t("No replies received. You can add the node manually.")}</p>`;
        } finally {
          b.disabled = false;
        }
        break;
      }
    }
  }),
);
$("#content").addEventListener("change", (event) =>
  guarded(async () => {
    const input = event.target;
    if (input.dataset.light) await command({ brightness: Number(input.value) });
    if (input.dataset.color !== undefined) {
      const color = [...state.states[selected].color];
      color[Number(input.dataset.color)] = Number(input.value);
      await command({ color });
    }
    if (input.dataset.control) await command({ values: { [input.dataset.control]: Number(input.value) } });
    if (input.id === "backup-file" && input.files[0]) {
      const file = input.files[0];
      input.value = "";
      const backup = JSON.parse(await file.text());
      if (backup?.format !== "hartnet-store" || !Array.isArray(backup.project?.fixtures))
        throw new Error(t("Invalid storage format"));
      showEditor(
        t("Restore backup"),
        `<p><strong>${escape(file.name)}</strong> · ${backup.project.fixtures.length} ${t("fixtures")}</p><p>${t("Saving replaces the current project and values. Output must be stopped and will stay stopped. The previous project is backed up.")}</p>`,
        async () => {
          state = await api("backup", "POST", backup);
          renderHeader();
          render();
          notify(t("Project and values restored. Output stopped."));
        },
      );
    }
    if (input.id === "profile-file" && input.files[0]) {
      state = await api("profiles", "POST", JSON.parse(await input.files[0].text()));
      renderHeader();
      render();
      notify(t("Profiles imported. Assign a profile when adding a fixture."));
    }
  }),
);
localizeShell();
$("#language").value = language();
$("#language").addEventListener("change", (event) => {
  setLanguage(event.target.value);
  localizeShell();
  renderHeader();
  render();
  $("#message").hidden = true;
});
await guarded(() => refresh());
setInterval(() => guarded(() => refresh(false)), 2000);
