import json
from importlib.resources import files

import pytest
from hartnet.engine import Engine
from hartnet.model import ValidationError, export_profiles


@pytest.fixture
def sentinel(sample_patch):
    bundle = json.loads(files("hartnet").joinpath("static/sentinel.json").read_text(encoding="utf-8"))
    (profile,) = bundle["profiles"]
    sample_patch["profiles"] = [profile]
    sample_patch["fixtures"] = [
        {
            "id": f"head-{i}",
            "name": f"Sentinel {i}",
            "node_id": sample_patch["nodes"][0]["id"],
            "profile_id": profile["id"],
            "universe": 2,
            "start_channel": start,
        }
        for i, start in enumerate((37, 51), 1)
    ]
    engine = Engine(sample_patch)
    assert export_profiles(engine.project) == bundle
    return engine


def test_sentinel_renders_adjacent_heads_and_preserves_motion_when_dark(sentinel):
    def frame():
        (data,) = sentinel.frames().values()
        return data

    centered = bytes([128, 0, 128, 0]) + bytes(10)
    assert frame() == bytes(36) + centered * 2 + bytes(448)
    values = {
        "pan": 0x1234,
        "tilt": 0xABCD,
        "speed": 32,
        "strobe": 6,
        "zoom": 213,
        "blackout": 8,
        "macro": 248,
    }
    sentinel.command("head-2", {"on": True, "brightness": 113, "color": [51, 7, 255, 28], "values": values})
    axes = bytes([0x12, 0x34, 0xAB, 0xCD, 32])
    effects = bytes([6, 213, 8, 248])
    second = axes + bytes([113, 51, 7, 255, 28]) + effects
    assert frame() == bytes(36) + centered + second + bytes(448)
    sentinel.command("head-2", {"on": False})
    assert frame()[50:64] == axes + bytes(5) + effects
    assert sentinel.transport is None


def test_sentinel_macro_ranges_and_reset_protection(sentinel):
    controls = {control["id"]: control for control in sentinel.controls(sentinel.fixtures["head-1"])}
    assert [item["value"] for item in controls["macro"]["options"]] == [0, *range(8, 256, 16)]
    assert controls["blackout"]["kind"] == "switch"
    for value in (1, 96, 104, 144, 152):
        with pytest.raises(ValidationError):
            sentinel.command("head-1", {"values": {"blackout": value}})


def test_chauvet_universe():
    from pathlib import Path

    demo = json.loads((Path(__file__).resolve().parents[1] / "examples/motion.json").read_text())
    bundle = json.loads(files("hartnet").joinpath("static/chauvet-ils.json").read_text())
    assert demo["profiles"] == bundle["profiles"]
    assert (
        demo["profiles"][1]
        == json.loads(files("hartnet").joinpath("static/sentinel.json").read_text())["profiles"][0]
    )
    engine = Engine(demo)
    engine.command("par1", {"on": True, "brightness": 120, "color": [255, 12, 0], "values": {"amber": 64}})
    engine.command("kinta1", {"values": {"program": 150}})
    (frame,) = engine.frames().values()
    assert frame[:9] == bytes([255, 12, 0, 64, 0, 0, 0, 120, 0])
    assert frame[36:40] == frame[50:54] == bytes([128, 0, 128, 0])
    assert frame[64:] == bytes([150]) + bytes(447)
    assert engine.transport is None
