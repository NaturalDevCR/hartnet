// Sentinel 14CH, level or wall-mounted base, unrestricted 540° pan / 225° tilt.
// Floor coordinates in metres, +X right and +Y down the map. Height is the
// pivot's distance above the floor. At center pan, positive tilt points at
// "yaw" degrees clockwise from map up. "trim" adds physical degrees of tilt
// after reversal. Z is up. Floor mount flips the pan axis. Wall mount
// faces the chosen bearing at zero tilt, with positive tilt pointing down at zero pan.
const RAD = Math.PI / 180;
const PAN = 270,
  TILT = 112.5,
  CENTER = 32768;
const MAX_TRIM = TILT - 90; // Both tilt branches can still reach the entire floor.
const wrap = (degrees) => (((degrees % 360) + 540) % 360) - 180;
const sign = (reversed) => (reversed ? -1 : 1);

// Account for the extra count on the negative side of the exact center.
const angle = (value, limit) => ((value - CENTER) * limit) / (value < CENTER ? 32768 : 32767);
const dmx = (degrees, limit) => Math.round(CENTER + (degrees / limit) * (degrees < 0 ? 32768 : 32767));

function checkHead({ x, y, height, yaw = 0, trim = 0 }) {
  if (![x, y, height, yaw, trim].every(Number.isFinite) || height <= 0 || Math.abs(trim) > MAX_TRIM)
    throw new RangeError("Invalid head geometry");
}

function offsets(head, position) {
  const { pan, tilt } = position;
  if (![pan, tilt].every((v) => Number.isInteger(v) && v >= 0 && v <= 65535))
    throw new RangeError("Invalid DMX position");
  return {
    pan: angle(pan, PAN) * panSign(head),
    tilt: angle(tilt, TILT) * sign(head.reverseTilt),
  };
}

const panSign = (head) => sign(head.reversePan) * sign(head.mount === "floor");

// Local frame coordinates are right, forward and axial. Wall bases are
// perpendicular to the floor, with their center beam facing map north.
function direction(head, target) {
  checkHead(head);
  const dx = target.x - head.x,
    dy = target.y - head.y;
  const dz = (target.z ?? 0) - head.height;
  const wall = head.mount === "wall";
  const ahead = wall ? -dz : -dy;
  const az = (head.facing ?? 0) * RAD;
  const right = wall ? dx * Math.cos(az) + dy * Math.sin(az) : dx;
  const axial = wall ? dx * Math.sin(az) - dy * Math.cos(az) : head.mount === "floor" ? dz : -dz;
  const radius = Math.hypot(right, ahead);
  if (!Number.isFinite(radius + axial) || (radius === 0 && axial === 0))
    throw new RangeError("Invalid map target");
  return { bearing: Math.atan2(right, ahead) / RAD, inclination: Math.atan2(radius, axial) / RAD };
}

// Both signs of tilt and sometimes two pan rotations can hit one point.
// Choose the shortest move in fractions of axis travel from the prior DMX pair.
export function aim(head, target, previous) {
  const { bearing, inclination } = direction(head, target);
  const prior = previous ?? { pan: CENTER, tilt: CENTER };
  offsets(head, prior);
  const tiltDMX = (degrees) => dmx((degrees - (head.trim ?? 0)) * sign(head.reverseTilt), TILT);
  // Pan is undefined at the pivot. Keep it still within half a tilt step.
  if (inclination < TILT / 65536) return { pan: prior.pan, tilt: tiltDMX(0) };
  let best,
    cost = Infinity;
  for (const side of [1, -1]) {
    const tilt = tiltDMX(side * inclination);
    if (tilt < 0 || tilt > 65535) continue;
    const base = wrap(bearing - (head.yaw ?? 0) + (side === 1 ? 0 : 180));
    for (const rotation of [0, -360, 360]) {
      const degrees = (base + rotation) * panSign(head);
      if (Math.abs(degrees) > PAN) continue;
      const pan = dmx(degrees, PAN);
      const distance = (pan - prior.pan) ** 2 + (tilt - prior.tilt) ** 2;
      if (distance < cost) {
        best = { pan, tilt };
        cost = distance;
      }
    }
  }
  if (!best) throw new RangeError("Unreachable target");
  return best;
}

export function ray(head, position) {
  checkHead(head);
  const axes = offsets(head, position);
  const tilt = (axes.tilt + (head.trim ?? 0)) * RAD;
  const bearing = (axes.pan + wrap(head.yaw ?? 0)) * RAD;
  const x = Math.sin(tilt) * Math.sin(bearing),
    y = -Math.sin(tilt) * Math.cos(bearing);
  const axial = Math.cos(tilt);
  if (head.mount === "wall") {
    const az = (head.facing ?? 0) * RAD;
    return { x: x * Math.cos(az) + axial * Math.sin(az), y: x * Math.sin(az) - axial * Math.cos(az), z: y };
  }
  return { x, y, z: head.mount === "floor" ? axial : -axial };
}

export function project(head, position, z = 0) {
  const dir = ray(head, position);
  const length = (z - head.height) / dir.z;
  if (Math.abs(dir.z) < 1e-8 || length <= 0) return null;
  return { x: head.x + length * dir.x, y: head.y + length * dir.y };
}

// Linear estimate between Chauvet's wide and narrow optical endpoints.
export const zoomAngle = (zoom) => 27 - (22 * zoom) / 255;
export const beamRadius = (zoom, length) => length * Math.tan((zoomAngle(zoom) * RAD) / 2);

// Given the measured spot at a known DMX pair, solve base yaw and tilt trim.
// A reference at least half the height away horizontally avoids ambiguity.
export function calibrate(head, target, position) {
  const { bearing, inclination } = direction(head, target);
  const axes = offsets(head, position);
  const solutions = [];
  for (const side of [1, -1]) {
    const trim = side * inclination - axes.tilt;
    if (Math.abs(trim) <= MAX_TRIM)
      solutions.push({ yaw: wrap(bearing - axes.pan + (side === 1 ? 0 : 180)), trim });
  }
  if (!solutions.length) throw new RangeError("Check the target, height and tilt");
  if (solutions.length !== 1 || inclination < TILT / 65536)
    throw new RangeError("Choose a more distant calibration point");
  return solutions[0];
}
