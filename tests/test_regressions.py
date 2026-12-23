"""Output, recovery and backup regressions. No external network traffic."""

import asyncio
import os
import stat
from copy import deepcopy
from unittest.mock import Mock

import pytest
from hartnet.engine import Engine
from hartnet.model import ValidationError
from hartnet.server import ENGINE, create_app


def test_one_frame_per_destination_universe(sample_patch):
    patch = sample_patch
    patch["fixtures"] = patch["fixtures"][2:4]
    patch["nodes"].append(dict(patch["nodes"][0], id="alias"))
    patch["fixtures"][1]["node_id"] = "alias"
    engine = Engine(patch)
    for fixture, value in zip(patch["fixtures"], (200, 83), strict=True):
        engine.command(fixture["id"], {"values": {"number_1": value}})
    assert [frame[22:24] for frame in engine.frames().values()] == [bytes([200, 83])]
    patch["nodes"][1]["output_mode"] = "subscribed"
    with pytest.raises(ValidationError, match="output settings"):
        Engine(patch)
    patch["fixtures"][1]["universe"] = 1
    assert len(Engine(patch).frames()) == 2


def test_light_range_and_explicit_off(sample_patch):
    fixture = sample_patch["fixtures"][0]
    controls = next(p["controls"] for p in sample_patch["profiles"] if p["id"] == fixture["profile_id"])
    for c in controls[:2]:
        c.update(min=20, max=150, off_value=3)
    engine = Engine(sample_patch)
    assert next(iter(engine.frames().values()))[:2] == bytes([3, 3])
    for brightness, expected in [(255, 150), (0, 20), (128, 85)]:
        engine.command(fixture["id"], {"on": True, "brightness": brightness})
        assert next(iter(engine.frames().values()))[:2] == bytes([expected, expected])


def test_independent_transitions(generic, monkeypatch):
    controls = generic["profiles"][0]["controls"]
    controls.append({"name": "Intensity", "id": "d", "kind": "dimmer", "slots": [5]})
    engine = Engine(generic)
    fixture = generic["fixtures"][0]
    now = 0
    monkeypatch.setattr("hartnet.engine.time.monotonic", lambda: now)
    engine.command(fixture["id"], {"on": True, "transition": 10})
    now = 2
    engine.command(fixture["id"], {"values": {"relay": 255}})
    assert engine.render_fixture(fixture)["d"] == 51
    engine.command(fixture["id"], {"values": {"pan": 1000}, "transition": 4})
    now = 4
    assert engine.render_fixture(fixture)["pan"] == 500
    assert engine.render_fixture(fixture)["d"] == 102
    now = 10
    assert engine.render_fixture(fixture)["d"] == 255
    assert not engine.fades


def test_cache_invalidates_only_changed_universe(sample_patch, monkeypatch):
    sample_patch["fixtures"][0]["universe"] = 1
    engine = Engine(sample_patch)
    engine.frames()
    render = Mock(wraps=engine.render_fixture)
    monkeypatch.setattr(engine, "render_fixture", render)
    engine.frames()
    assert not render.called
    engine.command(sample_patch["fixtures"][0]["id"], {"on": True})
    render.reset_mock()
    assert next(iter(engine.frames().values()))[0] == 255
    assert render.call_count == 1


def test_equivalent_defaults_preserve_values(generic):
    old = Engine(generic)
    key = generic["fixtures"][0]["id"]
    old.command(key, {"values": {"pan": 200}})
    generic["profiles"][0]["controls"][0].update(
        name="Position", min=0, max=65535, curve="linear", scale_by_brightness=True, off_value=0
    )
    new = Engine(generic)
    new.carry_states_from(old)
    assert new.states == old.states


async def test_failed_directory_sync_does_not_arm_restart(aiohttp_client, tmp_path, generic, monkeypatch):
    path = tmp_path / "project.json"
    app = create_app(path, "", dev=True, project=generic, bind_port=0)
    client = await aiohttp_client(app)
    previous = path.read_bytes()
    sync = os.fsync

    def fail_dir(fd):
        if stat.S_ISDIR(os.fstat(fd).st_mode):
            raise OSError("directory sync failed")
        sync(fd)

    with monkeypatch.context() as m:
        m.setattr(os, "fsync", fail_dir)
        assert (await client.post("/api/output", json={"enabled": True})).status == 503
    assert path.read_bytes() == previous
    assert (await client.post("/api/output", json={"enabled": False})).status == 200
    assert not create_app(path, "", dev=True)[ENGINE].output_requested
    assert not list(tmp_path.glob(".hartnet-*"))


async def test_stop_during_discovery(aiohttp_client, tmp_path, generic):
    app = create_app(tmp_path / "project.json", "", dev=True, project=generic, bind_port=0)
    client = await aiohttp_client(app)
    engine = app[ENGINE]
    engine.transport = Mock()
    polled = asyncio.Event()

    def send(packet, addr):
        if packet[8:10] == b"\x00\x20":
            polled.set()

    engine.transport.sendto.side_effect = send
    await engine.start()
    query = asyncio.create_task(client.post("/api/discover", json={"target": "127.0.0.1"}))
    try:
        async with asyncio.timeout(1):
            await polled.wait()
            result = await client.post("/api/output", json={"enabled": False})
            assert result.status == 200 and not engine.enabled and not query.done()
    finally:
        query.cancel()
        await asyncio.gather(query, return_exceptions=True)


async def test_backup_restore_offline_only(aiohttp_client, tmp_path, generic):
    path = tmp_path / "project.json"
    app = create_app(path, "", dev=True, project=generic, bind_port=0)
    client = await aiohttp_client(app)
    engine = app[ENGINE]
    engine.transport = Mock()
    key = generic["fixtures"][0]["id"]
    engine.command(key, {"values": {"pan": 321, "mode": 150, "relay": 255}})
    await engine.start()
    response = await client.get("/api/backup")
    assert response.status == 200
    backup = await response.json()
    assert backup["runtime"]["output_enabled"] is False
    assert (await client.post("/api/backup", json=backup)).status == 400
    await engine.stop()
    engine.command(key, {"values": {"pan": 0}})
    backup["project"]["id"] = "another-app"
    bad = deepcopy(backup)
    bad["runtime"]["states"][key]["values"]["mode"] = 13
    assert (await client.post("/api/backup", json=bad)).status == 400
    assert engine.states[key]["values"]["pan"] == 0
    backup["runtime"]["output_enabled"] = True
    assert (await client.post("/api/backup", json=backup)).status == 200
    restored = create_app(path, "", dev=True)[ENGINE]
    assert restored.project["id"] == generic["id"]
    assert restored.states == engine.states == backup["runtime"]["states"]
    assert not restored.output_requested and not engine.enabled
    assert path.with_suffix(".previous.json").exists()
