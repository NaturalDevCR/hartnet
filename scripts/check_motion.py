"""Exercise the real Motion UI and storage against an offline, temporary patch."""

import asyncio
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from aiohttp.test_utils import TestServer
from hartnet.server import ENGINE, create_app
from playwright.sync_api import expect, sync_playwright

OUTPUT = Path(__file__).resolve().parents[1] / "test-results"


def exercise(base):
    OUTPUT.mkdir(exist_ok=True)
    with sync_playwright() as pw:
        chrome = Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
        browser = pw.chromium.launch(executable_path=str(chrome) if chrome.exists() else None)
        page = browser.new_page(locale="es-ES", viewport={"width": 1400, "height": 935})
        page.set_default_timeout(4000)
        errors, posts = [], []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("request", lambda r: posts.append(r.url) if r.method == "POST" else None)
        page.on("console", lambda msg: print(msg.text) if msg.type == "error" else None)
        page.goto(base)
        page.locator("#open-stage").click()

        def button(key):
            return page.locator(f'[data-do="{key}"]').first

        def field(key):
            return page.locator(f'dialog [name="{key}"]').first

        def save():
            page.locator("footer .main").click()
            try:
                expect(page.locator("dialog")).not_to_be_visible(timeout=1500)
            except AssertionError:
                print(page.locator("dialog").inner_text(), errors)
                raise

        def stage():
            return page.request.get(base + "/api/stage").json()["stage"]

        button("example").click()
        expect(button("calibrate")).to_be_visible()
        assert stage() is None
        for width in [320, 390, 810, 850, 1100, 1400]:
            page.set_viewport_size({"width": width, "height": 935})
            page.wait_for_timeout(90)
            assert page.evaluate("document.documentElement.scrollWidth<=window.innerWidth")
            if width in (390, 1400):
                page.screenshot(path=OUTPUT / f"motion-{width}.png", full_page=True)
        button("2d").click()
        button("both").click()
        page.locator("#map").click()
        expect(page.locator("#coords")).to_contain_text("X 6.00")
        page.locator('[data-key="zoom"]').press("End")
        expect(page.locator("#out-zoom")).to_contain_text("5.0°")
        button("capture").click()
        field("name").fill("Centro 5°")
        save()
        data = stage()
        assert len(data["positions"]) == 4 and all(head["zoom"] == 255 for head in data["look"])
        button("draw").click()
        button("pen:rect").click()
        bounds = page.locator("#map").bounding_box()
        x, y = bounds["x"] + bounds["width"] / 2, bounds["y"] + bounds["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 110, y + 50, steps=6)
        page.mouse.up()
        field("name").fill("Zona 1")
        field("shape").select_option("ellipse")
        save()
        assert stage()["zones"][-1]["shape"] == "ellipse"
        button("done").click()
        button("s0").click()
        button("calibrate").click()
        page.locator("summary").click()
        button("solve").click()
        field("mount").select_option("floor")
        field("height").fill("0.3")
        button("place").click()
        page.locator("#map").click()
        expect(field("x")).to_have_value("6")
        expect(field("height")).to_have_value("0.3")
        save()
        assert stage()["heads"][0]["mount"] == "floor"
        button("target").click()
        field("z").fill("3")
        save()
        button("calibrate").click()
        field("mount").select_option("wall")
        field("facing").fill("90")
        save()
        assert stage()["heads"][0]["facing"] == 90
        button("programs").click()
        button("newProgram").click()
        field("name").fill("Ida y vuelta")
        button("addStep").click()
        field("fade").fill("2.5")
        button("down").click()
        save()
        assert stage()["programs"][-1]["steps"][1]["fade"] == 2.5
        button("preview").click()
        expect(page.locator(".steps .chosen")).to_be_visible()
        button("preview").click()
        button("room").click()
        with page.expect_download() as download:
            button("export").click()
        file = download.value.path()
        field("file").set_input_files(file)
        page.once("dialog", lambda d: d.accept())
        with page.expect_event("load"):
            page.locator("footer .main").click()
        expect(page.locator("article")).to_have_count(4)
        button("send").click()
        expect(page.locator("dialog")).to_contain_text("Vincular equipos")
        button("cancel").click()
        button("language").click()
        expect(button("calibrate")).to_contain_text("Calibrate")
        example = json.loads((OUTPUT.parent / "examples/motion.json").read_text())
        example["fixtures"][-1]["universe"] = 9
        assert page.request.put(base + "/api/project", data=example).ok
        page.reload()
        button("bind").click()
        for i in (0, 1):
            field(f"fixture{i}").select_option(f"sentinel{i + 1}")
        save()
        button("lights").click()
        expect(page.locator("#fixture")).to_have_value("par1")
        button("locate").click()
        field("z").fill("1.25")
        save()
        assert stage()["lights"][0]["z"] == 1.25
        button("paint:ff355e").click()
        button("applyLight").click()
        page.locator("#fixture").select_option("kinta1")
        page.locator('select[data-aux="0"]').select_option("150")
        button("capture").click()
        field("name").fill("Pink")
        field("extras").check()
        save()
        extras = stage()["positions"][-1]["extras"]
        assert extras[0]["command"]["color"] == [255, 53, 94]
        assert extras[1]["command"]["values"]["program"] == 150
        button("lights").click()
        page.locator("#fixture").select_option("kinta1")
        page.locator('select[data-aux="0"]').select_option("0")
        button("capture").click()
        field("name").fill("Manual")
        field("extras").check()
        save()
        assert stage()["positions"][-1]["extras"][-1]["command"]["values"]["program"] == 0
        assert not posts, posts
        original = stage()
        button("newPlan").click()
        field("name").fill("Terrace")
        field("template").select_option("room")
        button("universe:2").click()
        expect(field("member0")).to_be_checked()
        expect(field("member7")).not_to_be_checked()
        button("universe:9").click()
        expect(field("member7")).to_be_checked()
        button("none").click()
        field("member0").check()
        with page.expect_event("load"):
            page.locator("footer .main").click()
        pid = page.locator("#plan").input_value()
        assert pid != "main"

        def area():
            return page.request.get(base + "/api/stage?plan=" + pid).json()["stage"]

        assert area()["members"] == ["par1"]
        assert len(area()["structures"]) == 4 and area()["heads"] == []
        button("draw").click()
        for width in [320, 390, 810, 1400]:
            page.set_viewport_size({"width": width, "height": 930})
            assert page.evaluate("document.documentElement.scrollWidth<=window.innerWidth")
        for kind in ("wall", "frame", "bar", "ring", "triangle", "tower"):
            button("pen:" + kind).click()
            page.locator("#map").click(position={"x": 370, "y": 220})
            if kind != "tower":
                page.locator("#map").click(position={"x": 540, "y": 360})
            if kind == "frame":
                field("mount").select_option("floor")
            save()
            assert area()["structures"][-1]["kind"] == kind
        button("pen:edit").click()
        page.locator("#map").click(position={"x": 370, "y": 220})
        field("name").fill("Renamed")
        save()
        assert any(item["name"] == "Renamed" for item in area()["structures"])
        ring = area()["structures"][-3]
        page.once("dialog", lambda d: d.accept())
        button("deleteObject:" + ring["id"]).click()
        expect(button("object:" + ring["id"])).to_have_count(0)
        assert len(area()["structures"]) == 9
        button("3d").click()
        button("lights").click()
        expect(page.locator("#fixture option")).to_have_count(1)
        button("paint:ff355e").click()
        button("capture").click()
        field("name").fill("Beach")
        save()
        assert area()["positions"][0]["extras"][0]["id"] == "par1"
        assert stage() == original
        with page.expect_event("load"):
            page.locator("#plan").select_option("main")
        expect(button("calibrate")).to_be_visible()
        button("newPlan").click()
        field("name").fill("Booth")
        field("member4").check()
        field("member7").check()
        with page.expect_event("load"):
            page.locator("footer .main").click()
        expect(button("calibrate")).to_be_visible()
        expect(button("both")).to_have_count(0)
        expect(page.locator("#plans small")).to_contain_text("U2 · U9")
        single = page.locator("#plan").input_value()
        blank = page.request.get(base + "/api/stage?plan=" + single).json()["stage"]
        assert not blank["structures"] and len(blank["heads"]) == 1
        button("room").click()
        page.once("dialog", lambda d: d.accept())
        with page.expect_event("load"):
            button("deletePlan").click()
        expect(page.locator("#plan")).to_have_value("main")
        assert stage() == original
        assert posts == [base + "/api/plans"] * 2
        assert not errors, errors
        browser.close()


async def main():
    with TemporaryDirectory() as tmp:
        app = create_app(Path(tmp) / "project.json", "", dev=True, bind_port=0)
        async with TestServer(app, host="127.0.0.1") as server:
            await asyncio.to_thread(exercise, str(server.make_url("/")).rstrip("/"))
            assert app[ENGINE].transport is None
    print("Motion UI passed. No DMX output.")


if __name__ == "__main__":
    asyncio.run(main())
