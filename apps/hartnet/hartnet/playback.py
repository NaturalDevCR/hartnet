"""Server-side moving-head cues sharing the engine's transaction lock.

Stop discards future cues. A committed transition still finishes and keeps
its target. Only targets are durable, so restart never restarts a program.
"""

import asyncio
import hashlib
import json
import logging
from pathlib import Path

from .model import keys, require
from .storage import document, durable_save

_LOGGER = logging.getLogger(__name__)


def _mapping(profile):
    """Compare DMX semantics, allowing cosmetic edits and explicit defaults."""
    return {
        c["id"]: (
            c["slots"],
            c["kind"],
            c.get("min", 0),
            c.get("max", 256 ** len(c["slots"]) - 1),
            c.get("curve", "linear"),
            c.get("off_value", 0),
            c.get("scale_by_brightness", True),
            sorted(option["value"] for option in c.get("options", [])),
        )
        for c in profile["controls"]
    }


# CH13 is a switch between 0 and 8. Never interpolate or expose reset ranges.
_SENTINEL = _mapping(json.loads((Path(__file__).parent / "static/sentinel.json").read_text())["profiles"][0])


class Playback:
    def __init__(self, engine, lock, path):
        self.engine = engine
        self.lock = lock
        self.path = path
        self.task = None
        self.heads = set()
        self.index = 0
        self.loop = False
        self.error = None

    @property
    def signature(self):
        patch = json.dumps(self.engine.project, sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(patch.encode()).hexdigest()

    def _compatible(self):
        profiles = {key for key, profile in self.engine.profiles.items() if _mapping(profile) == _SENTINEL}
        return [key for key, fixture in self.engine.fixtures.items() if fixture["profile_id"] in profiles]

    def status(self):
        return {
            "playing": self.task is not None,
            "index": self.index,
            "loop": self.loop,
            "error": self.error,
            "signature": self.signature,
            "compatible": self._compatible(),
        }

    def check_output(self, heads):
        engine = self.engine
        require(
            engine.output_requested
            and engine.enabled
            and engine.transport is not None
            and not engine.last_error
            and engine.socket_error is None,
            "Motion requires active output",
        )
        for key in heads:
            fixture = engine.fixtures[key]
            node = engine.nodes[fixture["node_id"]]
            require(
                node.get("output_mode") != "subscribed" or engine.subscribed(node, fixture["universe"]),
                "Motion destination is not subscribed",
            )

    def _validate(self, body, extra_ids):
        keys(body, "steps loop signature", "motion")
        require(body.get("signature") == self.signature, "Patch changed. Reload before moving heads.")
        steps, loop = body.get("steps"), body.get("loop", False)
        require(type(loop) is bool, "Invalid loop setting")
        require(isinstance(steps, list) and 1 <= len(steps) <= 128, "Motion requires 1–128 steps")
        compatible = set(self._compatible())
        heads, times = set(), []
        for i, step in enumerate(steps):
            keys(step, "commands hold", "motion step")
            hold, commands = step.get("hold", 0), step.get("commands")
            require(
                type(hold) in (int, float) and 0 <= hold <= (1998 if extra_ids else 999),
                "Hold must be 0–999 seconds",
            )
            require(
                isinstance(commands, dict) and 1 <= len(commands) <= 32, "Expected 1–32 fixtures per step"
            )
            duration = 0
            for key, command in commands.items():
                require(
                    key in compatible or key in extra_ids, "Expected a Sentinel Wash Q7Z ILS 14CH profile"
                )
                _, transition = self.engine.prepare_command(key, command)
                heads.add(key)
                duration = max(duration, transition)
            times.append(duration + hold)
            require(
                (not loop and i == len(steps) - 1) or times[-1] >= 0.25,
                "Allow at least 0.25 seconds between steps",
            )
        require(not loop or sum(times) >= len(steps), "Loops require an average of one second per step")
        self.check_output(heads)
        return heads, times

    async def _apply(self, index, step):
        # Re-prepare to merge partial cues with the preceding cue's accepted values.
        prepared = {
            key: self.engine.prepare_command(key, command) for key, command in step["commands"].items()
        }
        states = {**self.engine.states, **{key: state for key, (state, _) in prepared.items()}}
        if states != self.engine.states:
            await durable_save(self.path, document(self.engine.project, states, True))
        # No await between heads: the sender cannot observe a partially applied cue.
        for key, (state, transition) in prepared.items():
            self.engine.apply_command(key, state, transition)
        self.index = index

    async def stop(self):
        # Caller holds the transaction lock: the worker is never cancelled mid-save.
        if self.task is not None:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
        self.task, self.loop, self.error = None, False, None
        self.heads.clear()

    async def recall(self, body, stage):
        """Resolve a saved pair of looks by stable ID, never by its display name."""
        keys(body, "signature position transition" if "position" in body else "signature program", "recall")
        require(stage is not None, "Save a stage before recalling a cue")
        fixtures = [head["fixture"] for head in stage["heads"]]
        require(all(fixtures), "Link the heads before recalling a cue")
        require(body.get("signature") == stage["signature"], "Patch changed. Check stage bindings.")
        positions = {item["id"]: item for item in stage["positions"]}
        extra_ids = set()

        def step(position, fade, hold):
            require(isinstance(position, str) and position in positions, "Unknown position")
            commands = {}
            for key, look in zip(fixtures, positions[position]["look"], strict=True):
                light = {field: look[field] for field in ("on", "brightness", "color")}
                values = {k: v for k, v in look.items() if k not in light and k != "z"}
                commands[key] = {**light, "values": values, "transition": fade}
            if not fixtures:
                require(type(fade) in (int, float) and 0 <= fade <= 999, "Invalid fade")
                # Non-moving profiles use discrete controls. Preserve the step duration.
                hold += fade
            for extra in positions[position].get("extras", []):
                key = extra["id"]
                require(key in self.engine.fixtures and key not in fixtures, "Unknown or duplicate fixture")
                extra_ids.add(key)
                # Raw effects and program ranges are discrete. Never fade through intermediate modes.
                commands[key] = extra["command"]
            return {"commands": commands, "hold": hold}

        if "position" in body:
            steps = [step(body["position"], body.get("transition", 1), 0)]
            loop = False
        else:
            program = next((p for p in stage["programs"] if p["id"] == body.get("program")), None)
            require(program is not None, "Unknown program")
            steps = [step(s["position"], s["fade"], s["hold"]) for s in program["steps"]]
            loop = program["loop"]
        await self.play({"signature": body["signature"], "steps": steps, "loop": loop}, extra_ids)

    async def play(self, body, extra_ids=frozenset()):
        # Validate every command before displacing an active sequence.
        heads, times = self._validate(body, extra_ids)
        steps = body["steps"]
        await self.stop()
        try:
            await self._apply(0, steps[0])
        except OSError as err:
            self.error = str(err)
            raise
        if len(steps) > 1 or body.get("loop") or steps[0].get("hold"):
            self.heads = heads
            self.loop = body.get("loop", False)
            self.task = asyncio.create_task(self._advance(steps, times))

    async def _advance(self, steps, times):
        try:
            while True:
                await asyncio.sleep(times[self.index])
                index = self.index + 1
                if index == len(steps) and not self.loop:
                    return
                index %= len(steps)
                async with self.lock:
                    self.check_output(self.heads)
                    await self._apply(index, steps[index])
        except Exception as err:
            _LOGGER.exception("Moving-head playback stopped")
            self.error = str(err)
        finally:
            self.task, self.loop = None, False
            self.heads.clear()
