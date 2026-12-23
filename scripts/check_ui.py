"""Local UI smoke check. Never activates DMX or sends discovery packets."""

import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory

from aiohttp.test_utils import TestServer
from hartnet.server import create_app
from playwright.sync_api import expect, sync_playwright

OUTPUT = Path(__file__).resolve().parents[1] / "test-results"
OUTPUT.mkdir(exist_ok=True)


def check_ui(playwright, base):
    chrome = Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
    browser = playwright.chromium.launch(executable_path=str(chrome) if chrome.exists() else None)
    page = browser.new_page(viewport={"width": 1440, "height": 1100}, device_scale_factor=1)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.goto(base)
    page.locator("#language").select_option("en")
    page.get_by_role("button", name="Import configuration").click()
    page.get_by_role("button", name="Load example configuration").click()
    page.get_by_role("button", name="Review import").click()
    page.get_by_role("heading", name="8 fixtures ready for review").wait_for()
    page.get_by_role("button", name="Replace patch with this import").click()
    page.get_by_role("heading", name="Fixtures", exact=True).wait_for()
    assert page.locator(".equipment-row").count() == 8
    assert page.locator("#stat-frames").inner_text() == "0"
    assert page.locator("#output-badge").inner_text() == "Output stopped"
    page.screenshot(path=str(OUTPUT / "hartnet-desktop.png"), full_page=True)
    page.locator(".equipment-row").nth(3).click()
    assert page.locator("#inspector input[type=number]").count() == 1
    control = page.locator("#inspector input[type=number]")
    control.fill("87")
    control.press("Tab")
    page.wait_for_function("document.querySelector('#inspector input[type=number]').value === '87'")
    # External HA/API changes appear in the open inspector on the next poll.
    snapshot = page.request.get(f"{base}/api/state").json()
    speed = next(f for f in snapshot["project"]["fixtures"] if f["name"] == "Example Derby 1 Speed")
    response = page.request.post(
        f"{base}/api/fixtures/{speed['id']}/command", data={"values": {"number_1": 93}}
    )
    assert response.ok
    expect(page.locator("#inspector input[type=number]")).to_have_value("93", timeout=7000)
    # A poll while editing must defer the update until focus leaves the field.
    control.focus()
    with page.expect_response(lambda response: response.url.endswith("/api/state")):
        response = page.request.post(
            f"{base}/api/fixtures/{speed['id']}/command", data={"values": {"number_1": 94}}
        )
        assert response.ok
    expect(control).to_have_value("93")
    control.blur()
    expect(control).to_have_value("94", timeout=7000)
    page.locator('[data-tab="settings"]').click()
    with page.expect_download() as download:
        page.get_by_role("button", name="Back up project and values").click()
    backup = download.value.path()
    page.locator('[data-tab="fixtures"]').click()
    page.locator(".equipment-row").nth(3).click()
    page.locator("#inspector [data-edit-profile]").click()
    page.locator('#editor input[name="name"]').fill("Renamed speed")
    page.get_by_role("button", name="Save changes").click()
    page.locator("#editor").wait_for(state="hidden")
    expect(control).to_have_value("94")
    with page.expect_response(lambda response: response.url.endswith("/command")):
        control.fill("0")
        control.press("Tab")
    page.locator('[data-tab="settings"]').click()
    page.locator("#backup-file").set_input_files(backup)
    page.get_by_role("button", name="Save changes").click()
    page.locator("#editor").wait_for(state="hidden")
    restored = page.request.get(f"{base}/api/state").json()
    assert restored["states"][speed["id"]]["values"]["number_1"] == 94
    assert restored["project"] == snapshot["project"] and not restored["output_requested"]

    page.get_by_role("button", name="Universe patch").click()
    assert page.locator(".slot").count() == 512
    assert page.locator(".slot.used").count() == 26
    page.get_by_role("button", name="Profile library").click()
    page.get_by_role("button", name="Create profile").click()
    page.locator('#editor input[name="name"]').fill("Generic pan 16 bit")
    page.locator('[data-field="slots"]').fill("1,8")
    page.locator("#editor summary").click()
    expect(page.locator('[data-field="max"]')).to_have_value("65535", timeout=1500)
    page.get_by_role("button", name="Save changes").click()
    page.locator("#editor").wait_for(state="hidden")
    page.get_by_role("heading", name="Generic pan 16 bit").wait_for()
    # Language switching preserves user data, supports editors and survives a reload.
    page.locator("#language").select_option("es")
    page.get_by_role("heading", name="Biblioteca de perfiles", exact=True).wait_for()
    page.get_by_role("heading", name="Generic pan 16 bit").wait_for()
    page.get_by_role("button", name="＋ Crear perfil").click()
    assert page.locator("#editor-title").inner_text() == "Crear perfil"
    page.get_by_role("button", name="Cerrar", exact=True).click()
    page.reload()
    page.get_by_role("heading", name="Equipos", exact=True).wait_for()
    assert page.locator("html").get_attribute("lang") == "es"
    page.locator('[data-tab="settings"]').click()
    page.get_by_role("heading", name="Nodos y conexiones").wait_for()
    page.get_by_role("heading", name="Recuperación tras reinicios").wait_for()
    page.get_by_role("button", name="＋ Agregar nodo").click()
    page.locator('#editor input[name="host"]').fill("invalid")
    page.get_by_role("button", name="Guardar cambios").click()
    expect(page.locator("#editor-error")).to_contain_text("IPv4 requerida")
    page.get_by_role("button", name="Cerrar", exact=True).click()
    page.locator("#language").select_option("en")
    page.get_by_role("heading", name="Nodes and connections").wait_for()
    page.get_by_role("heading", name="Restart recovery").wait_for()
    page.get_by_role("button", name="＋ Add node").click()
    page.locator('#editor input[name="host"]').fill("invalid")
    page.get_by_role("button", name="Save changes").click()
    expect(page.locator("#editor-error")).to_contain_text("IPv4 address required")
    page.get_by_role("button", name="Close", exact=True).click()
    # Subscription mode can be saved offline, translated and recovered on reload.
    page.get_by_role("button", name="Edit", exact=True).first.click()
    page.locator('#editor select[name="output_mode"]').select_option("subscribed")
    page.get_by_role("button", name="Save changes").click()
    page.locator("#editor").wait_for(state="hidden")
    snapshot = page.request.get(f"{base}/api/state").json()
    assert snapshot["project"]["nodes"][0]["output_mode"] == "subscribed"
    assert not snapshot["output_requested"] and snapshot["frames_sent"] == 0
    page.reload()
    page.get_by_text("Subscribed unicast", exact=True).wait_for()
    page.locator("#language").select_option("es")
    page.get_by_text("Unicast con suscripciones", exact=True).wait_for()
    page.locator("#language").select_option("en")
    # Re-import the unchanged public mapping; retained values remain offline.
    page.get_by_role("button", name="Import configuration").click()
    page.get_by_role("button", name="Load example configuration").click()
    page.get_by_role("button", name="Review import").click()
    page.get_by_role("button", name="Replace patch with this import").click()
    page.get_by_role("heading", name="Fixtures", exact=True).wait_for()
    for width in (390, 320):
        page.set_viewport_size({"width": width, "height": 1000})
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        page.get_by_role("button", name="Universe patch").click()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        page.get_by_role("button", name="Fixtures", exact=False).first.click()
    page.screenshot(path=str(OUTPUT / "hartnet-mobile.png"), full_page=True)
    assert not errors, errors
    assert page.locator("#stat-frames").inner_text() == "0"
    browser.close()


def run_browser(base):
    with sync_playwright() as playwright:
        check_ui(playwright, base)


async def main():
    with TemporaryDirectory() as tmp:
        app = create_app(Path(tmp) / "project.json", "", dev=True, bind_port=0)
        async with TestServer(app, host="127.0.0.1") as server:
            await asyncio.to_thread(run_browser, str(server.make_url("/")).rstrip("/"))
    print(
        "UI passed: EN/ES, persistence, imports, patch, controls, profiles, backup and restore, "
        "1440/390/320px, zero DMX packets."
    )


if __name__ == "__main__":
    asyncio.run(main())
