"""Local-only lighting demo. Keep the stage editable and the patch offline."""

import json
from pathlib import Path

from aiohttp import web
from hartnet.server import ENGINE, create_app
from hartnet.storage import atomic_save

ROOT = Path(__file__).resolve().parents[1]


def demo_app(directory):
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / "demo.json"
    project = json.loads((ROOT / "examples/motion.json").read_text())
    app = create_app(path, "", project=project, dev=True, bind_port=0)
    engine = app[ENGINE]
    if engine.output_requested:
        raise ValueError("Cannot start demo with output enabled")
    stage = path.with_suffix(".stage.json")
    if not stage.exists():
        main = json.loads((ROOT / "examples/motion.stage.json").read_text())
        terrace = json.loads((ROOT / "examples/terrace.stage.json").read_text())
        atomic_save(stage, {"plans": {"main": main, "terrace": terrace}})
    colors = [[255, 81, 126], [27, 191, 255], [132, 74, 255], [255, 141, 35]]
    for i, color in enumerate(colors, 1):
        engine.command(f"par{i}", {"on": True, "brightness": 159, "color": color})

    @web.middleware
    async def offline(request, handler):
        if request.method not in {"HEAD", "GET"} and not (
            (request.method in {"PUT", "DELETE"} and request.path == "/api/stage")
            or (request.method == "POST" and request.path == "/api/plans")
        ):
            return web.json_response({"error": "Demo local · DMX desactivado"}, status=403)
        return await handler(request)

    app.middlewares.insert(0, offline)
    return app


if __name__ == "__main__":
    web.run_app(demo_app(ROOT / "data/motion-demo"), host="127.0.0.1", port=8188)
