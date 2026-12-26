"""A versioned floor plan independent of the running Art-Net patch."""

import asyncio
import json
from uuid import uuid4

from aiohttp import web

from .model import integer, keys, name, require, unique
from .storage import durable_save


def _number(value, low, high, field):
    require(type(value) in (int, float) and low <= value <= high, f"{field}: {low}–{high}")


def _items(items, low, high, field):
    require(isinstance(items, list) and low <= len(items) <= high, f"Invalid {field}")
    unique(items, field)
    for item in items:
        name(item.get("name"), field)
    return items


def _pair(values):
    require(isinstance(values, list) and len(values) == 2, "Expected two Sentinel heads")
    return values


def _look(look):
    for head in _pair(look):
        keys(head, "pan tilt speed strobe zoom macro blackout on brightness color z", "look")
        _number(head.get("z", 0), 0, 100, "target height")
        for axis in ("pan", "tilt"):
            integer(head.get(axis), 0, 65535, axis)
        for key in ("speed", "strobe", "zoom", "brightness", "blackout", "macro"):
            integer(head.get(key), 0, 255, key)
        require(head["blackout"] in (0, 8), "Invalid movement blackout")
        require(head["macro"] in (0, *range(8, 256, 16)), "Invalid movement macro")
        require(type(head.get("on")) is bool, "Invalid power")
        color = head.get("color")
        require(isinstance(color, list) and len(color) == 4, "Expected RGBW")
        for value in color:
            integer(value, 0, 255, "color")


def validate_stage(stage):
    keys(
        stage,
        "version name width depth diameter cx cy trussHeight heads zones look "
        "positions programs signature lights",
        "stage",
    )
    signature = stage.get("signature")
    require(isinstance(signature, str) and len(signature) in (0, 64), "Invalid patch signature")
    integer(stage.get("version"), 1, 1, "version")
    name(stage.get("name"), "stage.name")
    for key in ("width", "depth"):
        _number(stage.get(key), 1, 100, key)
    w, d = stage["width"], stage["depth"]
    _number(stage.get("diameter"), 0.1, min(w, d), "diameter")
    r = stage["diameter"] / 2
    _number(stage.get("cx"), r, w - r, "cx")
    _number(stage.get("cy"), r, d - r, "cy")
    _number(stage.get("trussHeight", 4.5), 0.1, 100, "trussHeight")
    bindings = set()
    for head in _pair(stage.get("heads")):
        keys(head, "x y height yaw trim reversePan reverseTilt fixture mount facing", "head")
        _number(head.get("x"), 0, w, "x")
        _number(head.get("y"), 0, d, "y")
        require(head.get("mount", "ceiling") in ("ceiling", "floor", "wall"), "Invalid mounting")
        _number(head.get("facing", 0), -180, 180, "facing")
        _number(head.get("height"), 0.1, 100, "height")
        _number(head.get("yaw"), -180, 180, "yaw")
        _number(head.get("trim"), -22.5, 22.5, "trim")
        for key in ("reversePan", "reverseTilt"):
            require(type(head.get(key)) is bool, "Invalid axis reversal")
        fixture = head.get("fixture")
        require(isinstance(fixture, str) and len(fixture) <= 160, "Invalid fixture ID")
        if fixture:
            require(fixture not in bindings, "Choose distinct fixtures")
            bindings.add(fixture)
    for zone in _items(stage.get("zones"), 0, 64, "zones"):
        keys(zone, "id name shape x y w h", "zone")
        require(zone.get("shape") in ("rect", "ellipse"), "Invalid shape")
        for axis, length, limit in (("x", "w", w), ("y", "h", d)):
            _number(zone.get(length), 0.01, limit, length)
            _number(zone.get(axis), 0, limit - zone[length] + 1e-8, axis)
    lights = stage.get("lights", [])
    require(isinstance(lights, list) and len(lights) <= 1000, "Invalid fixture markers")
    unique(lights, "lights")
    for light in lights:
        keys(light, "id x y z", "marker")
        for key, high in (("x", w), ("y", d), ("z", 100)):
            _number(light.get(key), 0, high, key)
    _look(stage.get("look"))
    positions = _items(stage.get("positions"), 0, 128, "positions")
    ids = {p["id"] for p in positions}
    for position in positions:
        keys(position, "id name look extras", "position")
        extras = position.get("extras", [])
        require(isinstance(extras, list) and len(extras) <= 30, "Expected up to 30 additional fixtures")
        unique(extras, "extras")
        for extra in extras:
            keys(extra, "id command", "extra")
            require(extra["id"] not in bindings, "Duplicate head in position")
            cmd = extra.get("command")
            keys(cmd, "on brightness color values", "extra command")
            if "color" in cmd:
                colors = cmd["color"]
                require(isinstance(colors, list) and len(colors) <= 5, "Invalid color")
                for c in colors:
                    integer(c, 0, 255, "color")
            if "on" in cmd:
                require(type(cmd["on"]) is bool, "Invalid power")
            if "brightness" in cmd:
                integer(cmd["brightness"], 0, 255, "brightness")
            values = cmd.get("values", {})
            require(isinstance(values, dict) and len(values) <= 512, "Invalid controls")
            for v in values.values():
                integer(v, 0, 4294967295, "value")
        _look(position.get("look"))
    for program in _items(stage.get("programs"), 0, 64, "programs"):
        keys(program, "id name loop steps", "program")
        require(type(program.get("loop")) is bool, "Invalid loop")
        steps = program.get("steps")
        require(isinstance(steps, list) and 1 <= len(steps) <= 128, "Expected 1–128 steps")
        duration = 0
        for step in steps:
            keys(step, "position fade hold", "step")
            ref = step.get("position")
            require(isinstance(ref, str) and ref in ids, "Unknown position")
            for key in ("fade", "hold"):
                _number(step.get(key), 0, 999, key)
            seconds = step["fade"] + step["hold"]
            require(seconds >= 0.25, "Allow at least 0.25 seconds between steps")
            duration += seconds
        require(
            not program["loop"] or duration >= len(steps), "Loops require an average of one second per step"
        )


def setup_stage(app, path):
    """Use a separate lock and store so editing never interrupts DMX or enables playback."""
    path = path.with_suffix(".stage.json")
    lock = asyncio.Lock()

    def read():
        if not path.exists():
            return {"revision": "", "stage": None}
        data = json.loads(path.read_text())
        validate_stage(data["stage"])
        return data

    async def get_stage(request):
        return web.json_response(await asyncio.to_thread(read))

    async def save_stage(request):
        data = await request.json()
        keys(data, "revision stage", "stage document")
        validate_stage(data.get("stage"))
        async with lock:
            current = await asyncio.to_thread(read)
            if data.get("revision") != current["revision"]:
                return web.json_response({"error": "Stage changed in another window"}, status=409)
            new = {"revision": str(uuid4()), "stage": data["stage"]}
            await durable_save(path, new, backup=True)
        return web.json_response({"revision": new["revision"]})

    app.router.add_get("/api/stage", get_stage)
    app.router.add_put("/api/stage", save_stage)
    return read
