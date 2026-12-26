// node --test tests/aim.test.mjs (Node 22.7+)
import assert from "node:assert/strict";
import test from "node:test";
import { aim, project, calibrate } from "../apps/hartnet/hartnet/static/aim.js";

const rig = { x: 6, y: 4, height: 4, yaw: 0, trim: 0, reversePan: false, reverseTilt: false };
const center = { pan: 32768, tilt: 32768 };
const near = (a, b, tolerance) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);

test("map up is zero pan, clockwise is positive, and 32768 is straight down", () => {
  assert.deepEqual(project(rig, center), { x: 6, y: 4 });
  const north = aim(rig, { x: 6, y: 0 });
  assert.deepEqual(north, { pan: 32768, tilt: 45875 });
  const right = aim(rig, { x: 10, y: 4 }, north);
  assert.equal(right.pan, 43690);
  assert.equal(right.tilt, north.tilt);
  const spot = project({ ...rig, yaw: 90 }, north);
  near(spot.x, 10, 0.001);
  near(spot.y, 4, 0.001);
});

test("floor projection is accurate for both mount directions, offsets, and previous extremes", () => {
  for (const reversePan of [false, true]) {
    for (const reverseTilt of [false, true]) {
      const head = { ...rig, yaw: 163, trim: -12, reversePan, reverseTilt };
      for (const prior of [undefined, { pan: 65535, tilt: 0 }, { pan: 0, tilt: 65535 }]) {
        for (let x = 0; x <= 12; x++) {
          for (let y = 0; y <= 8; y++) {
            const position = aim(head, { x, y }, prior);
            const floor = project(head, position);
            near(floor.x, x, 0.001);
            near(floor.y, y, 0.001);
          }
        }
      }
    }
  }
});

test("holds pan at nadir and crosses the pivot by changing the sign of tilt", () => {
  const north = aim(rig, { x: 6, y: 3.9 });
  const middle = aim(rig, rig, { ...north, pan: 50937 });
  assert.deepEqual(middle, { pan: 50937, tilt: 32768 });
  const south = aim(rig, { x: 6, y: 4.1 }, north);
  assert.equal(south.pan, north.pan);
  assert.ok(south.tilt < 32768);
});

test("keeps the closest pan rotation across the ±180° discontinuity", () => {
  const start = aim(rig, { x: 6.01, y: 8 }, { pan: 54613, tilt: 45875 });
  const end = aim(rig, { x: 5.99, y: 8 }, start);
  near(start.pan, 54613, 20);
  near(start.pan, end.pan, 36);
  assert.equal(end.tilt, start.tilt);
});

test("one measured spot calibrates yaw and trim on both tilt branches", () => {
  const setup = { ...rig, reversePan: true, reverseTilt: true };
  const actual = { ...setup, yaw: -179.75, trim: 3.2 };
  for (const tilt of [18120, 44000]) {
    const position = { pan: 65535, tilt };
    const floor = project(actual, position);
    const result = calibrate(setup, floor, position);
    near(result.yaw, actual.yaw, 1e-8);
    near(result.trim, actual.trim, 1e-8);
    assert.deepEqual(aim({ ...setup, ...result }, floor, position), position);
  }
});

test("rejects degenerate input, ambiguous observations and implausible tilt trims", () => {
  assert.equal(project(rig, { pan: 0, tilt: 0 }), null);
  assert.equal(project(rig, { pan: 65535, tilt: 65535 }), null);
  assert.throws(() => calibrate(rig, rig, center), /more distant/);
  assert.throws(() => calibrate(rig, { x: 6, y: 5 }, center), /more distant/);
  assert.throws(() => calibrate(rig, { x: 6, y: 0 }, center), /height and tilt/);
  assert.throws(() => aim({ ...rig, height: 0 }, rig), /geometry/);
  assert.throws(() => aim({ ...rig, trim: 28 }, rig), /geometry/);
  assert.throws(() => aim(rig, { x: Infinity, y: 0 }), /target/);
  assert.throws(() => project(rig, { pan: -1, tilt: 0 }), /DMX/);
  assert.throws(() => aim(rig, rig, { pan: 12.5, tilt: 0 }), /DMX/);
});

import { ray, zoomAngle, beamRadius } from "../apps/hartnet/hartnet/static/aim.js";
test("3D targets, calibration and limits on floor, truss and wall", () => {
  for (const [mount, z] of [
    ["ceiling", 1],
    ["floor", 7],
    ["wall", 0],
  ]) {
    for (const reversePan of [false, true]) {
      const actual = { ...rig, mount, reversePan, yaw: -32, trim: 3 };
      const target = { x: 9, y: 1, z };
      const axes = aim(actual, target);
      const result = project(actual, axes, z);
      near(result.x, target.x, 0.002);
      near(result.y, target.y, 0.002);
      const solve = calibrate({ ...actual, yaw: 0, trim: 0 }, target, axes);
      near(solve.yaw, actual.yaw, 0.01);
      near(solve.trim, actual.trim, 0.01);
    }
  }
  assert.equal(ray({ ...rig, mount: "floor" }, center).z, 1);
  assert.throws(() => aim({ ...rig, mount: "floor" }, { x: 6, y: 4, z: 0 }), /Unreachable/);
  assert.throws(() => aim(rig, { x: 6, y: 4, z: 4 }), /Invalid/);
});
test("zoom endpoints and diameter at five metres", () => {
  assert.equal(zoomAngle(0), 27);
  assert.equal(zoomAngle(255), 5);
  near(2 * beamRadius(255, 5), 0.43661, 0.0001);
  assert.ok(beamRadius(20, 3) > beamRadius(120, 3));
});
test("wall mount facing east with a nonzero tilt offset", () => {
  const head = { ...rig, mount: "wall", facing: 90, trim: -1.4, yaw: 44 };
  const goal = { x: 10, y: 7, z: 2 };
  const axes = aim(head, goal);
  const pt = project(head, axes, 2);
  near(pt.x, goal.x, 0.002);
  near(pt.y, goal.y, 0.002);
  near(calibrate(head, goal, axes).yaw, 44, 0.012);
});
