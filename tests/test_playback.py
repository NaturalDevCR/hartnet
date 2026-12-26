"""Exercise the HTTP motion API with a fake sender and real atomic storage."""

import asyncio
import json
from unittest.mock import Mock

import pytest
from hartnet.server import ENGINE, STATIC, create_app

TOKEN = "motion-test-token-123456789"
HEADERS = {"Authorization": f"Bearer {TOKEN}"}
PLAY = "/api/motion/play"
STOP = "/api/motion/stop"


@pytest.fixture
def rig(generic):
    profile = json.loads((STATIC / "sentinel.json").read_text())["profiles"][0]
    generic["profiles"].append(profile)
    node = generic["nodes"][0]
    node.update(host="127.0.0.1", port=19999)
    for key, address in [("left", 37), ("right", 51)]:
        generic["fixtures"].append(
            dict(
                id=key,
                name=key,
                node_id=node["id"],
                profile_id=profile["id"],
                universe=2,
                start_channel=address,
            )
        )
    return generic


async def status(client):
    response = await client.get("/api/motion", headers=HEADERS)
    assert response.status == 200
    return await response.json()


async def wait_for(client, **expected):
    async with asyncio.timeout(3):
        while True:
            current = await status(client)
            if expected.items() <= current.items():
                return current
            await asyncio.sleep(0.01)


@pytest.fixture
async def live(aiohttp_client, tmp_path, rig):
    app = create_app(tmp_path / "project.json", TOKEN, project=rig, bind_port=0)
    client = await aiohttp_client(app)
    engine = app[ENGINE]
    engine.transport = Mock()
    response = await client.post("/api/output", headers=HEADERS, json={"enabled": True})
    signature = (await response.json())["motion_signature"]
    assert signature == (await status(client))["signature"]
    return client, engine, signature


def cue(pan, hold=0):
    return {"commands": {"left": {"values": {"pan": pan}}}, "hold": hold}


async def test_requires_auth_active_output_and_current_patch(aiohttp_client, tmp_path, rig):
    app = create_app(tmp_path / "project.json", TOKEN, project=rig, bind_port=0)
    client = await aiohttp_client(app)
    assert (await client.get("/api/motion")).status == 401
    assert (await client.post(PLAY, json={})).status == 401
    assert (await client.post(STOP, json={})).status == 401
    body = {"signature": (await status(client))["signature"], "steps": [cue(13)]}
    assert (await client.post(PLAY, headers=HEADERS, json=body)).status == 400
    engine = app[ENGINE]
    assert engine.transport is None and not engine.output_requested
    rig["fixtures"][-1]["start_channel"] += 1
    assert (await client.put("/api/project", headers=HEADERS, json=rig)).status == 200
    engine.transport = Mock()
    await engine.start()
    assert (await client.post(PLAY, headers=HEADERS, json=body)).status == 400
    assert engine.states["left"]["values"]["pan"] == 32768


async def test_two_heads_in_one_commit_and_no_rewrite(live, tmp_path, monkeypatch):
    import hartnet.storage as storage

    client, engine, signature = live
    assert (await status(client))["compatible"] == ["left", "right"]
    save = Mock(wraps=storage.atomic_save)
    monkeypatch.setattr(storage, "atomic_save", save)
    step = cue(60000)
    step["commands"]["right"] = {"on": True, "values": {"tilt": 649, "blackout": 8}}
    for _ in range(2):
        response = await client.post(PLAY, headers=HEADERS, json={"signature": signature, "steps": [step]})
        assert response.status == 200 and not (await response.json())["playing"]
    save.assert_called_once()
    assert engine.states["left"]["values"]["pan"] == 60000
    assert engine.states["right"]["values"]["tilt"] == 649
    assert json.loads((tmp_path / "project.json").read_text())["runtime"]["states"] == engine.states


async def test_rejects_whole_program_before_any_change(live, rig):
    client, engine, signature = live
    invalid = [
        {"commands": {"right": {"values": {"blackout": 152}}}},
        {"commands": {"left": {"values": {"pan": 65536}}}},
        {"commands": {rig["fixtures"][0]["id"]: {"on": True}}},
        {"commands": {"missing": {"on": True}}},
        cue(2, -1),
        cue(2, True),
        {"commands": {}},
    ]
    for step in invalid:
        result = await client.post(
            PLAY, headers=HEADERS, json={"signature": signature, "steps": [cue(1, 1), step]}
        )
        assert result.status == 400
    for steps in [[], [cue(1, 1)] * 129, [cue(1, 0), cue(2, 4)], [cue(1, 0.3)]]:
        result = await client.post(
            PLAY, headers=HEADERS, json={"signature": signature, "steps": steps, "loop": True}
        )
        assert result.status == 400
    assert engine.states["left"]["values"]["pan"] == 32768
    assert not (await status(client))["playing"]


async def test_modified_reset_control_cannot_impersonate_sentinel(aiohttp_client, tmp_path, rig):
    controls = rig["profiles"][-1]["controls"]
    next(c for c in controls if c["id"] == "blackout").update(kind="number", max=255)
    app = create_app(tmp_path / "project.json", TOKEN, project=rig, bind_port=0)
    client = await aiohttp_client(app)
    app[ENGINE].transport = Mock()
    await app[ENGINE].start()
    step = {"commands": {"left": {"values": {"blackout": 152}}}}
    body = {"signature": (await status(client))["signature"], "steps": [step]}
    assert (await status(client))["compatible"] == []
    assert (await client.post(PLAY, headers=HEADERS, json=body)).status == 400
    assert app[ENGINE].states["left"]["values"]["blackout"] == 0


async def test_advances_after_fade_and_hold_and_merges_partial_commands(live):
    client, engine, signature = live
    first = cue(15000, 0.15)
    first["commands"]["left"]["transition"] = 0.1
    body = {"signature": signature, "steps": [first, {"commands": {"left": {"on": True}}}]}
    response = await client.post(PLAY, headers=HEADERS, json=body)
    assert response.status == 200 and (await response.json())["playing"]
    assert not engine.states["left"]["on"]
    done = await wait_for(client, playing=False, index=1)
    assert done["error"] is None
    assert engine.states["left"]["on"] and engine.states["left"]["values"]["pan"] == 15000


async def test_loop_repeats_and_restart_keeps_only_the_target(live, tmp_path, aiohttp_client):
    client, engine, signature = live
    body = {"signature": signature, "steps": [cue(101, 0.5), cue(202, 1.5)], "loop": True}
    assert (await client.post(PLAY, headers=HEADERS, json=body)).status == 200
    await wait_for(client, playing=True, index=1)
    assert engine.states["left"]["values"]["pan"] == 202
    await wait_for(client, playing=True, index=0)
    assert engine.states["left"]["values"]["pan"] == 101
    await client.close()
    restored = create_app(tmp_path / "project.json", TOKEN, bind_port=0)
    restored[ENGINE].transport = Mock()
    restarted = await aiohttp_client(restored)
    assert not (await status(restarted))["playing"]
    assert restored[ENGINE].states["left"]["values"]["pan"] == 101


@pytest.mark.parametrize("stop", ["motion", "output", "manual", "replace"])
async def test_cancellation_discards_future_cues(live, rig, stop):
    client, engine, signature = live
    body = {"signature": signature, "steps": [cue(76, 0.25), cue(95, 1.75)], "loop": True}
    assert (await client.post(PLAY, headers=HEADERS, json=body)).status == 200
    assert (await status(client))["loop"]
    if stop == "motion":
        response = await client.post(STOP, headers=HEADERS, json={})
    elif stop == "output":
        response = await client.post("/api/output", headers=HEADERS, json={"enabled": False})
    elif stop == "replace":
        response = await client.post(PLAY, headers=HEADERS, json={"signature": signature, "steps": [cue(47)]})
    else:
        key = rig["fixtures"][0]["id"]
        await client.post(f"/api/fixtures/{key}/command", headers=HEADERS, json={"brightness": 80})
        assert (await status(client))["playing"]
        response = await client.post("/api/fixtures/left/command", headers=HEADERS, json={"on": True})
    assert response.status == 200
    assert not (await status(client))["playing"]
    await asyncio.sleep(0.3)
    assert engine.states["left"]["values"]["pan"] == (47 if stop == "replace" else 76)
    assert engine.enabled == (stop != "output")


async def test_loop_failure_does_not_apply_unsaved_target(live, monkeypatch, tmp_path):
    client, engine, signature = live
    body = {"signature": signature, "steps": [cue(100, 0.25), cue(200, 1.75)], "loop": True}
    assert (await client.post(PLAY, headers=HEADERS, json=body)).status == 200
    monkeypatch.setattr("hartnet.storage.atomic_save", Mock(side_effect=OSError("disk full")))
    failed = await wait_for(client, playing=False)
    assert failed["error"] == "disk full"
    assert engine.states["left"]["values"]["pan"] == 100
    assert json.loads((tmp_path / "project.json").read_text())["runtime"]["states"] == engine.states


async def test_subscription_required_for_every_step(live, monkeypatch):
    client, engine, _ = live
    engine.transport.get_extra_info.return_value = ("127.0.0.1", 19999)
    node = engine.nodes[engine.fixtures["left"]["node_id"]]
    node["output_mode"] = "subscribed"
    subscribed = Mock(return_value=False)
    monkeypatch.setattr(engine, "subscribed", subscribed)
    body = {"signature": (await status(client))["signature"], "steps": [cue(100, 0.25), cue(200)]}
    assert (await client.post(PLAY, headers=HEADERS, json=body)).status == 400
    subscribed.return_value = True
    assert (await client.post(PLAY, headers=HEADERS, json=body)).status == 200
    subscribed.return_value = False
    failed = await wait_for(client, playing=False)
    assert "subscribed" in failed["error"]
    assert engine.states["left"]["values"]["pan"] == 100


def stage_data(signature):
    left = dict(x=2, y=3, height=4, yaw=0, trim=0, reversePan=False, reverseTilt=False, fixture="left")
    right = dict(left, x=4, fixture="right")
    first = dict(
        pan=1001,
        tilt=23456,
        speed=12,
        strobe=0,
        zoom=93,
        macro=0,
        blackout=8,
        on=True,
        brightness=106,
        color=[255, 7, 45, 15],
    )
    second = dict(first, pan=3002, brightness=43)
    return dict(
        signature=signature,
        version=1,
        name="Floor",
        width=6,
        depth=6,
        diameter=2,
        cx=3,
        cy=3,
        heads=[left, right],
        zones=[],
        look=[first, second],
        positions=[
            dict(id="a", name="Front", look=[first, second]),
            dict(id="b", name="Back", look=[second, first]),
        ],
        programs=[
            dict(
                id="ab",
                name="Front then back",
                loop=False,
                steps=[dict(position=i, fade=0, hold=0.25) for i in "ab"],
            )
        ],
    )


async def test_recall_saved_position_and_program(live):
    client, engine, signature = live
    source = stage_data(signature)

    async def recall(**body):
        return await client.post("/api/motion/recall", headers=HEADERS, json={"signature": signature, **body})

    assert (await recall(position="a")).status == 400
    saved = await client.put("/api/stage", headers=HEADERS, json={"stage": source, "revision": ""})
    assert saved.status == 200
    for bad in [
        {},
        {"position": "Front"},
        {"position": "a", "program": "ab"},
        {"program": "missing"},
        {"signature": "wrong", "position": "a"},
        {"position": "a", "transition": 1000},
        {"program": "ab", "transition": 1},
    ]:
        assert (await recall(**bad)).status == 400
    assert engine.states["left"]["values"]["pan"] == 32768
    assert (await recall(position="a", transition=0)).status == 200
    for key, look in zip(["left", "right"], source["look"], strict=True):
        state = engine.states[key]
        assert all(state.get(k, state["values"].get(k)) == v for k, v in look.items())
    assert (await recall(program="ab")).status == 200
    done = await wait_for(client, playing=False, index=1)
    assert done["error"] is None
    assert engine.states["left"]["values"]["pan"] == 3002
    assert engine.states["right"]["values"]["pan"] == 1001
    await client.post("/api/output", headers=HEADERS, json={"enabled": False})
    assert (await recall(position="a")).status == 400


@pytest.mark.parametrize("problem", ["stale", "incomplete", "incompatible"])
async def test_recall_refuses_stale_or_invalid_binding(live, problem, rig):
    client, engine, signature = live
    source = stage_data(signature)
    if problem == "stale":
        source["signature"] = "a" * 64 if signature != "a" * 64 else "b" * 64
    else:
        source["heads"][0]["fixture"] = "" if problem == "incomplete" else rig["fixtures"][0]["id"]
    saved = await client.put("/api/stage", headers=HEADERS, json={"stage": source, "revision": ""})
    assert saved.status == 200
    for sig in (source["signature"], signature):
        result = await client.post(
            "/api/motion/recall", headers=HEADERS, json={"signature": sig, "position": "a"}
        )
        assert result.status == 400
    assert engine.states["right"]["values"]["pan"] == 32768


async def test_stage_storage(aiohttp_client, tmp_path, rig):
    path = tmp_path / "project.json"
    app = create_app(path, TOKEN, project=rig, bind_port=0)
    client = await aiohttp_client(app)
    assert (await client.get("/api/stage")).status == 401
    assert (await client.get("/api/stage", headers=HEADERS)).status == 200
    source = stage_data((await status(client))["signature"])
    source["heads"][0].update(mount="floor", height=0.3)
    source["look"][0].update(z=3.5)
    source.update(trussHeight=5, zones=[dict(id="dj", name="DJ", x=2, y=2, w=3, h=1, shape="ellipse")])
    payload = dict(stage=source, revision="")
    assert (await client.put("/api/stage", json=payload)).status == 401
    original = path.read_bytes()
    result = await client.put("/api/stage", headers=HEADERS, json=payload)
    assert result.status == 200
    assert (await client.put("/api/stage", headers=HEADERS, json=payload)).status == 409
    payload.update(await result.json())
    for key, value in (("mount", "other"), ("height", 0), ("fixture", "right"), ("trim", 23)):
        broken = json.loads(json.dumps(payload))
        broken["stage"]["heads"][0][key] = value
        assert (await client.put("/api/stage", headers=HEADERS, json=broken)).status == 400
    for key, value in (("zoom", 256), ("z", -1), ("macro", 1), ("pan", 65536), ("blackout", 152)):
        broken = json.loads(json.dumps(payload))
        broken["stage"]["positions"][0]["look"][1][key] = value
        assert (await client.put("/api/stage", headers=HEADERS, json=broken)).status == 400
    assert original == path.read_bytes()
    assert app[ENGINE].transport is None
    await client.close()
    reopened = await aiohttp_client(create_app(path, TOKEN, bind_port=0))
    assert await (await reopened.get("/api/stage", headers=HEADERS)).json() == payload


async def test_other_fixtures_in_saved_cues(live, rig):
    client, engine, signature = live
    source = stage_data(signature)
    key = rig["fixtures"][0]["id"]
    source["lights"] = [dict(id=key, x=1, y=1, z=2)]
    for position, mode in zip(source["positions"], [150, 123], strict=True):
        position["extras"] = [dict(id=key, command={"values": {"mode": mode}})]
    saved = await client.put("/api/stage", headers=HEADERS, json={"stage": source, "revision": ""})
    assert saved.status == 200
    revision = (await saved.json())["revision"]

    async def recall(**body):
        return await client.post("/api/motion/recall", headers=HEADERS, json={"signature": signature, **body})

    assert (await recall(position="a", revision="stale")).status == 400
    assert (await recall(program="ab", revision=revision)).status == 400
    assert engine.states["left"]["values"]["pan"] == 32768
    assert engine.states[key]["values"]["mode"] == 0
    assert (await recall(position="a", revision=revision)).status == 200
    assert engine.states[key]["values"]["mode"] == 150


async def test_visual_map_guard(live, rig):
    client, engine, signature = live
    key = rig["fixtures"][0]["id"]

    async def send(sig):
        return await client.post(
            f"/api/fixtures/{key}/command",
            headers={**HEADERS, "X-HartNet-Patch": sig},
            json={"values": {"mode": 150}},
        )

    assert (await send("stale")).status == 400
    await client.post("/api/output", headers=HEADERS, json={"enabled": False})
    assert (await send(signature)).status == 400
    assert engine.states[key]["values"]["mode"] == 0


async def test_example_show_offline_and_mixed_recall(aiohttp_client, tmp_path):
    examples = STATIC.parents[3] / "examples"
    demo = json.loads((examples / "motion.json").read_text())
    stage = json.loads((examples / "motion.stage.json").read_text())
    app = create_app(tmp_path / "demo.json", TOKEN, project=demo, bind_port=0)
    client = await aiohttp_client(app)
    engine = app[ENGINE]
    assert engine.transport is None
    signature = (await status(client))["signature"]
    assert signature == stage["stage"]["signature"]
    stage["revision"] = ""
    assert (await client.put("/api/stage", headers=HEADERS, json=stage)).status == 200
    body = {"program": "sweep", "signature": signature}
    recall = "/api/motion/recall"
    assert (await client.post(recall, headers=HEADERS, json=body)).status == 400
    engine.transport = Mock()
    await engine.start()
    assert (await client.post(recall, headers=HEADERS, json=body)).status == 200
    assert engine.states["par1"]["color"] == [255, 64, 88]
    assert engine.states["kinta1"]["values"]["effect_color"] == 6
    assert engine.states["kinta2"]["values"]["laser"] == 0
    assert engine.states["sentinel2"]["values"]["zoom"] == 20
    assert (await client.post(STOP, headers=HEADERS, json={})).status == 200


async def test_plan_isolation_legacy_migration_and_headless_playback(live, rig, tmp_path):
    client, engine, signature = live
    legacy = dict(stage=stage_data(signature), revision="original")
    path = tmp_path / "project.stage.json"
    await asyncio.to_thread(path.write_text, json.dumps(legacy))
    key = rig["fixtures"][0]["id"]
    plan = dict(
        version=1,
        name="Terrace",
        width=9,
        depth=4,
        heads=[],
        look=[],
        members=[key],
        lights=[dict(id=key, x=0, y=3, z=0)],
        zones=[],
        programs=[],
        signature=signature,
        structures=[dict(id="wall", kind="wall", mount="floor", name="North", x=0, y=0, x2=9, y2=0, z=3)],
        positions=[
            dict(id="a", name="Scene", look=[], extras=[dict(id=key, command={"values": {"mode": 150}})])
        ],
    )
    assert (await client.post("/api/plans", json=dict(stage=plan))).status == 401
    created = await client.post("/api/plans", headers=HEADERS, json=dict(stage=plan))
    assert created.status == 200
    result = await created.json()
    pid = result["id"]
    route = "/api/stage?plan=" + pid
    listing = await (await client.get("/api/plans", headers=HEADERS)).json()
    assert [p["id"] for p in listing["plans"]] == ["main", pid]
    assert await (await client.get("/api/stage", headers=HEADERS)).json() == legacy
    payload = await (await client.get(route, headers=HEADERS)).json()
    assert payload["stage"] == plan
    for mutate in [
        lambda p: p.update(members=["left"]),
        lambda p: p["structures"][0].update(x2=12),
        lambda p: p["structures"][0].update(x2=0),
        lambda p: p["structures"][0].update(kind="invalid"),
        lambda p: p["positions"][0]["extras"][0].update(id="left"),
    ]:
        invalid = json.loads(json.dumps(payload))
        mutate(invalid["stage"])
        assert (await client.put(route, headers=HEADERS, json=invalid)).status == 400
    body = dict(signature=signature, position="a", plan=pid, transition=0)
    assert (await client.post("/api/motion/recall", headers=HEADERS, json=body)).status == 200
    assert engine.states[key]["values"]["mode"] == 150
    assert engine.states["left"]["values"]["pan"] == 32768
    assert (await client.delete(route, headers=HEADERS, json=dict(revision="original"))).status == 409
    assert (await client.delete(route, headers=HEADERS, json=dict(revision=result["revision"]))).status == 200
    assert (await client.post("/api/motion/recall", headers=HEADERS, json=body)).status == 400
    assert await (await client.get("/api/stage", headers=HEADERS)).json() == legacy
