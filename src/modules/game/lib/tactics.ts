import type { Box, Vec3 } from '@/modules/game/lib/level';
import { isWalkable, lineWalkable, type NavGrid } from '@/modules/game/lib/navigation';
import { wrapAngle } from '@/modules/game/lib/orbit';
import { clearLine, rayEntersBox } from '@/modules/game/lib/ray';

/**
 * The thinking behind a fight, as pure geometry: where to aim at someone who is moving, where to
 * stand to shoot at them, where to get out of their sight, and where to look once they are out of
 * one's own. Nothing here knows what an enemy is: it is given places, a walkable grid and the
 * blocks, and gives back places. `lib/enemies.ts` decides when to ask.
 */

export const TACTICS = {
  /** Places to stand are tried in this many directions round the target... */
  directions: 16,
  /** ...at these distances, as shares of the way from the nearest allowed to the furthest... */
  rings: [0.25, 0.6, 0.95],
  /** ...and close by, round where the fighter already is: a sidestep, or a longer one. */
  steps: [2.8, 4.5],
  stepDirections: 8,

  /** What a place costs, per unit it is from the distance the fighter likes. */
  range: 0.6,
  /** Per unit of the walk there, and how much longer a walk round something is taken to be. */
  travel: 1,
  detour: 1.6,
  /** For standing within `room` of an ally's place, more the closer. */
  room: 3.5,
  crowd: 4,
  /** For standing within `arc` (radians, seen from the target) of an ally: they come from apart. */
  arc: 0.7,
  flank: 5,
  /** For standing within `laneWidth` of the line an ally shoots along, or it of this one's. */
  laneWidth: 0.9,
  lane: 6,
  /** What staying near the place already chosen is worth, so a fighter does not dither. */
  sticky: 2.5,
  stickyWithin: 1.5,
  /** For a place within `shiftDistance` of where it must move from: as good as ruled out. */
  shiftDistance: 2.5,
  shift: 50,
  /** What a low block just in front (within `coverWithin`, at knee height) is worth. */
  cover: 2,
  coverWithin: 2.2,
  coverHeight: 0.4,
  /** What somewhere to get out of sight within `cornerWithin` is worth: the end of a wall. */
  corner: 3,
  cornerWithin: 2.2,
  cornerDirections: 8,

  /** Getting out of sight: places are tried in this many directions, at these distances. */
  shelterDirections: 12,
  shelterSteps: [1.2, 2, 3, 4],
  /**
   * Going somewhere far off from cover to cover: the next hidden place is at most `bound` away
   * and gets it at least `boundGain` nearer. Places against a block are tried about
   * `boundApart` apart, all round it. What hides a place hides the ground behind it too (its
   * shadow): the way there is across to that, then up along it, aiming `shadowAhead` ahead of
   * where it is.
   */
  bound: 10,
  boundGain: 3,
  boundApart: 1,
  shadowAhead: 2.5,

  /** A shot is never aimed further ahead than the target goes in this many seconds. */
  maxLead: 2,

  /** Looking for someone: how far ahead of where they were going to check... */
  ahead: 7,
  /** ...and the distances round where they were at which hiding places are looked for. */
  searchRings: [5, 9],
  searchDirections: 8,
  /** Places to check are at least this far from each other. */
  searchApart: 4,
} as const;

/** Someone on the fighter's side: where they are, and where they mean to stand. */
export interface Ally {
  position: Vec3;
  spot: Vec3 | null;
}

function flatDistance(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/** How far `point` is from the line from `from` to `to`, on the floor. */
export function distanceToLine(point: Vec3, from: Vec3, to: Vec3): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const lengthSquared = dx * dx + dz * dz;
  const along =
    lengthSquared < 1e-9
      ? 0
      : Math.min(
          1,
          Math.max(0, ((point.x - from.x) * dx + (point.z - from.z) * dz) / lengthSquared),
        );

  return Math.hypot(point.x - (from.x + dx * along), point.z - (from.z + dz * along));
}

export interface LeadAimParams {
  origin: Vec3;
  target: Vec3;
  velocity: Vec3;
  speed: number;
  lead?: number;
}

/**
 * Where to aim a shot of `speed` from `origin` so that it meets a target now at `target` and
 * moving at `velocity`: the target's place when the shot gets there. Only its movement over the
 * floor counts, so a jump is never followed. `lead` is how much of the way ahead to aim: 1 meets
 * a target that keeps going, 0 aims at where it is now.
 */
export function leadAim({ origin, target, velocity, speed, lead = 1 }: LeadAimParams): Vec3 {
  const vx = velocity.x;
  const vz = velocity.z;

  if (lead <= 0 || speed <= 0 || Math.hypot(vx, vz) < 1e-6) {
    return target;
  }

  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;
  // The shot and the target meet after `t` seconds where |d + v·t| = speed·t.
  const a = vx * vx + vz * vz - speed * speed;
  const b = 2 * (dx * vx + dz * vz);
  const c = dx * dx + dy * dy + dz * dz;
  let time = Math.sqrt(c) / speed;

  if (Math.abs(a) < 1e-9) {
    time = b < 0 ? -c / b : time;
  } else {
    const root = b * b - 4 * a * c;

    if (root >= 0) {
      const first = (-b - Math.sqrt(root)) / (2 * a);
      const second = (-b + Math.sqrt(root)) / (2 * a);
      const soonest = Math.min(first > 0 ? first : Infinity, second > 0 ? second : Infinity);
      time = Number.isFinite(soonest) ? soonest : time;
    }
  }

  const ahead = Math.min(time, TACTICS.maxLead) * lead;

  return { x: target.x + vx * ahead, y: target.y, z: target.z + vz * ahead };
}

/**
 * A fighter standing at `spot` as its target sees it: its eye, then its two shoulders (half its
 * width to either side, across the line between them), all at eye height.
 */
function bodyPoints(spot: Vec3, { aim, eyeHeight, width }: Battlefield): Vec3[] {
  const dx = spot.x - aim.x;
  const dz = spot.z - aim.z;
  const distance = Math.hypot(dx, dz);
  const y = spot.y + eyeHeight;

  if (distance < 1e-6) {
    return [{ x: spot.x, y, z: spot.z }];
  }

  const side = { x: (-dz / distance) * (width / 2), z: (dx / distance) * (width / 2) };

  return [0, -1, 1].map((shoulder) => ({
    x: spot.x + side.x * shoulder,
    y,
    z: spot.z + side.z * shoulder,
  }));
}

/**
 * Whether a fighter standing at `spot` has a clear line to `aim`, from its eye and from both
 * shoulders: all of it is out from behind whatever is near, so stopping a step short of the place
 * still leaves it a line.
 */
function canFireFrom(spot: Vec3, field: Battlefield): boolean {
  return bodyPoints(spot, field).every((point) => clearLine(point, field.aim, field.blocks));
}

/** Whether a low block stands just in front of `spot` on the way to `target`: something to fight from behind. */
function hasCover(spot: Vec3, target: Vec3, blocks: readonly Box[]): boolean {
  const distance = flatDistance(spot, target);

  if (distance < 1e-6) {
    return false;
  }

  const knee = { x: spot.x, y: spot.y + TACTICS.coverHeight, z: spot.z };
  const direction = { x: (target.x - spot.x) / distance, y: 0, z: (target.z - spot.z) / distance };

  return blocks.some((block) => {
    const hit = rayEntersBox(knee, direction, block);
    return hit !== null && hit > 0 && hit <= TACTICS.coverWithin;
  });
}

/** What a fight is fought over: who is aimed at, from how far, and what is in the way. */
export interface Battlefield {
  /** The target's feet, and the point shots are aimed at. */
  target: Vec3;
  aim: Vec3;
  grid: NavGrid;
  blocks: readonly Box[];
  /** The fighter's eye, above its feet, and how wide it is. */
  eyeHeight: number;
  width: number;
  /** It fights from between these distances of the target. */
  near: number;
  far: number;
}

/**
 * Whether `spot` is still a place to fight from: within the distances it fights at (with `slack`
 * to spare at the far end, so a target strolling off does not send it running at once), and with
 * a clear line of fire.
 */
export function spotHolds(spot: Vec3, field: Battlefield, slack = 1): boolean {
  const distance = flatDistance(spot, field.target);

  return distance >= field.near && distance <= field.far + slack && canFireFrom(spot, field);
}

interface RingRoundParams {
  radius: number;
  count: number;
  phase: number;
}

/** `count` places in a ring of `radius` round `center`, the first of them `phase` radians round. */
function ringRound(center: Vec3, { radius, count, phase }: RingRoundParams): Vec3[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = phase + (i / count) * Math.PI * 2;

    return {
      x: center.x + Math.sin(angle) * radius,
      y: 0,
      z: center.z + Math.cos(angle) * radius,
    };
  });
}

/** How far `point` is from a block's footprint on the floor (0 inside it). */
function distanceToBox(point: Vec3, box: Box): number {
  return Math.hypot(
    Math.max(box.min.x - point.x, 0, point.x - box.max.x),
    Math.max(box.min.z - point.z, 0, point.z - box.max.z),
  );
}

/** Whether something tall enough to hide a fighter stands within `within` of `point`. */
function nearTallBlock(point: Vec3, field: Battlefield, within: number): boolean {
  return field.blocks.some(
    (block) =>
      block.min.y <= 0 && block.max.y > field.eyeHeight && distanceToBox(point, block) <= within,
  );
}

/**
 * Whether a fighter standing at `spot` is out of its target's sight: something stands between the
 * point the target is aimed at (which is also where its own shots come from) and the fighter's
 * eye, and both its shoulders. So nothing of it shows, and it cannot shoot from there either.
 */
export function isHidden(spot: Vec3, field: Battlefield): boolean {
  // The eye first: in the open, that is all it takes to know.
  return bodyPoints(spot, field).every((point) => !clearLine(field.aim, point, field.blocks));
}

/** Whether there is somewhere to get out of sight a step from `spot`: it is by the end of a wall. */
function hasShelter(spot: Vec3, field: Battlefield): boolean {
  if (!nearTallBlock(spot, field, TACTICS.cornerWithin)) {
    return false;
  }

  return [TACTICS.cornerWithin / 2, TACTICS.cornerWithin].some((radius) =>
    ringRound(spot, { radius, count: TACTICS.cornerDirections, phase: 0 }).some(
      (place) =>
        isWalkable(field.grid, place) &&
        lineWalkable(field.grid, spot, place) &&
        isHidden(place, field),
    ),
  );
}

export interface PickShelterParams {
  from: Vec3;
  field: Battlefield;
  allies?: readonly Ally[];
  phase?: number;
}

/**
 * The nearest place for a fighter at `from` to get out of its target's sight, or `null` when
 * there is none a short dash away: behind a wall, the far side of a pillar. It must be able to go
 * straight there. Of two as near, the one apart from its allies. `phase` turns the directions
 * tried, as in `pickSpot`.
 */
export function pickShelter({
  from,
  field,
  allies = [],
  phase = 0,
}: PickShelterParams): Vec3 | null {
  const { grid } = field;
  const origin = { x: from.x, y: 0, z: from.z };
  const reach = Math.max(...TACTICS.shelterSteps);

  if (!nearTallBlock(origin, field, reach)) {
    return null;
  }

  const candidates = [
    origin,
    ...TACTICS.shelterSteps.flatMap((radius) =>
      ringRound(origin, { radius, count: TACTICS.shelterDirections, phase }),
    ),
  ];
  let best: Vec3 | null = null;
  let bestScore = -Infinity;

  for (const spot of candidates) {
    const walk = flatDistance(origin, spot);

    if (
      !isWalkable(grid, spot) ||
      (walk > 1e-6 && !lineWalkable(grid, origin, spot)) ||
      !isHidden(spot, field)
    ) {
      continue;
    }

    let score = -TACTICS.travel * walk;

    for (const ally of allies) {
      const gap = flatDistance(spot, ally.spot ?? ally.position);

      if (gap < TACTICS.room) {
        score -= TACTICS.crowd * (1 - gap / TACTICS.room);
      }
    }

    if (score > bestScore) {
      best = spot;
      bestScore = score;
    }
  }

  return best;
}

/** Places to stand close against `block`, `clearance` from its sides, all the way round it. */
function placesRound(block: Box, clearance: number): Vec3[] {
  const along = (from: number, to: number) => {
    const steps = Math.max(1, Math.round((to - from) / TACTICS.boundApart));

    return Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);
  };
  const xs = along(block.min.x - clearance, block.max.x + clearance);
  const zs = along(block.min.z - clearance, block.max.z + clearance);
  const [west, east] = [xs[0], xs[xs.length - 1]];
  const [north, south] = [zs[0], zs[zs.length - 1]];

  return [
    ...xs.flatMap((x) => [
      { x, y: 0, z: north },
      { x, y: 0, z: south },
    ]),
    ...zs.slice(1, -1).flatMap((z) => [
      { x: west, y: 0, z },
      { x: east, y: 0, z },
    ]),
  ];
}

/**
 * Where a fighter at `from` heads to reach the hidden `place` while showing itself as little as
 * it can. What hides the place hides the ground behind it too, on the line from the target
 * through the place and on (its shadow): so it heads for a point on that line, `shadowAhead`
 * ahead of where it is abreast of. It crosses over to the shadow first and then comes up along
 * it, instead of running at the place in plain view. The place itself, when it is nearly
 * there, beside it or in front of it, or when that point cannot be stood on.
 */
export function wayInShadow(from: Vec3, place: Vec3, field: Battlefield): Vec3 {
  const dx = place.x - field.aim.x;
  const dz = place.z - field.aim.z;
  const length = Math.hypot(dx, dz) || 1;
  const away = { x: dx / length, z: dz / length };
  const abreast = (from.x - place.x) * away.x + (from.z - place.z) * away.z;
  const along = abreast - TACTICS.shadowAhead;
  const point = { x: place.x + away.x * along, y: 0, z: place.z + away.z * along };

  return along > 0 && isWalkable(field.grid, point) ? point : place;
}

export interface PickBoundParams {
  from: Vec3;
  goal: Vec3;
  field: Battlefield;
  allies?: readonly Ally[];
}

/**
 * The next place to make for, for a fighter at `from` on its way to `goal` that would rather not
 * cross the open in its target's sight: a place against a wall or a pillar where nothing of it
 * shows, no further than `TACTICS.bound` and at least `boundGain` nearer the goal. Of those, the
 * one that takes it least out of its way, and where no ally stands. `null` when there is none:
 * nothing to get behind on the way, so the rest is done in one go.
 */
export function pickBound({ from, goal, field, allies = [] }: PickBoundParams): Vec3 | null {
  const { grid } = field;
  const origin = { x: from.x, y: 0, z: from.z };
  const left = flatDistance(origin, goal);
  // Half a body from the block, and room for the cell of the grid it stands in.
  const clearance = field.width / 2 + grid.cellSize / 2 + 0.2;
  let best: Vec3 | null = null;
  let bestScore = -Infinity;

  for (const block of field.blocks) {
    for (const place of placesRound(block, clearance)) {
      const walk = flatDistance(origin, place);
      const beyond = flatDistance(place, goal);

      if (
        walk > TACTICS.bound ||
        left - beyond < TACTICS.boundGain ||
        !isWalkable(grid, place) ||
        // No room for two: an ally standing there, or right beside it, has it.
        allies.some((ally) => flatDistance(place, ally.position) < field.width * 2) ||
        !isHidden(place, field)
      ) {
        continue;
      }

      const score = -(walk * (lineWalkable(grid, origin, place) ? 1 : TACTICS.detour) + beyond);

      if (score > bestScore) {
        best = place;
        bestScore = score;
      }
    }
  }

  return best;
}

export interface PickSpotParams {
  from: Vec3;
  field: Battlefield;
  allies?: readonly Ally[];
  ideal: number;
  current?: Vec3 | null;
  avoid?: Vec3 | null;
  phase?: number;
}

/**
 * The best place for a fighter at `from` to shoot at the target from, or `null` when nowhere near
 * has a line of fire. Places round the target and close to the fighter are each given a score:
 * near the distance it likes (`ideal`), a short walk, apart from its allies and from the lines
 * they shoot along (so a group spreads round its target instead of queueing), behind a low block
 * if there is one, by the end of a wall it can step behind. `current` is the place it already
 * chose (staying near it is worth a little, so it does not dither); `avoid` is a place it must
 * get away from (it just fired from there, or was hit). `phase` turns the directions tried, so
 * two fighters do not weigh the very same places.
 */
export function pickSpot({
  from,
  field,
  allies = [],
  ideal,
  current = null,
  avoid = null,
  phase = 0,
}: PickSpotParams): Vec3 | null {
  const { target, grid, blocks, near, far } = field;
  const candidates: Vec3[] = [{ x: from.x, y: 0, z: from.z }];

  if (current) {
    candidates.push({ x: current.x, y: 0, z: current.z });
  }

  for (const share of TACTICS.rings) {
    const radius = near + (far - near) * share;
    candidates.push(...ringRound(target, { radius, count: TACTICS.directions, phase }));
  }

  for (const radius of TACTICS.steps) {
    candidates.push(...ringRound(from, { radius, count: TACTICS.stepDirections, phase }));
  }

  let best: Vec3 | null = null;
  let bestScore = -Infinity;

  for (const spot of candidates) {
    if (!isWalkable(grid, spot) || !spotHolds(spot, field, 0)) {
      continue;
    }

    const walk = flatDistance(from, spot);
    const straight = walk < 1e-6 || lineWalkable(grid, from, spot);
    let score =
      -TACTICS.range * Math.abs(flatDistance(spot, target) - ideal) -
      TACTICS.travel * walk * (straight ? 1 : TACTICS.detour);

    const bearing = Math.atan2(spot.x - target.x, spot.z - target.z);

    for (const ally of allies) {
      const place = ally.spot ?? ally.position;
      const gap = flatDistance(spot, place);

      if (gap < TACTICS.room) {
        score -= TACTICS.crowd * (1 - gap / TACTICS.room);
      }

      const apart = Math.abs(
        wrapAngle(bearing - Math.atan2(place.x - target.x, place.z - target.z)),
      );

      if (apart < TACTICS.arc) {
        score -= TACTICS.flank * (1 - apart / TACTICS.arc);
      }

      // In the way of its shots, or it in the way of these.
      if (
        distanceToLine(spot, place, target) < TACTICS.laneWidth ||
        distanceToLine(place, spot, target) < TACTICS.laneWidth
      ) {
        score -= TACTICS.lane;
      }
    }

    if (current) {
      const moved = flatDistance(spot, current);

      if (moved < TACTICS.stickyWithin) {
        score += TACTICS.sticky * (1 - moved / TACTICS.stickyWithin);
      }
    }

    if (avoid && flatDistance(spot, avoid) < TACTICS.shiftDistance) {
      score -= TACTICS.shift;
    }

    if (hasCover(spot, target, blocks)) {
      score += TACTICS.cover;
    }

    if (hasShelter(spot, field)) {
      score += TACTICS.corner;
    }

    if (score > bestScore) {
      best = spot;
      bestScore = score;
    }
  }

  return best;
}

export interface SearchPointsParams {
  from: Vec3;
  heading: Vec3 | null;
  grid: NavGrid;
  blocks: readonly Box[];
  eyeHeight: number;
  count?: number;
}

/**
 * Where to look for someone last known to be at `from`, going `heading` (their velocity, or
 * `null` if nobody saw): up to `count` places, the likeliest first. Where they were heading comes
 * first; then places round about, better if they can't be seen from `from` (somewhere to hide)
 * and if they lie the way the target was going. The places are kept apart, so checking them
 * sweeps the area rather than one corner of it.
 */
export function searchPoints({
  from,
  heading,
  grid,
  blocks,
  eyeHeight,
  count = 3,
}: SearchPointsParams): Vec3[] {
  const origin = { x: from.x, y: 0, z: from.z };
  const speed = heading ? Math.hypot(heading.x, heading.z) : 0;
  const way = heading && speed > 1 ? { x: heading.x / speed, z: heading.z / speed } : null;
  const places: Vec3[] = [];
  const farEnough = (spot: Vec3) =>
    flatDistance(spot, origin) >= TACTICS.searchApart * 0.6 &&
    places.every((place) => flatDistance(place, spot) >= TACTICS.searchApart);

  // As far the way they were going as can be walked in a straight line.
  if (way) {
    let reached: Vec3 | null = null;

    for (let distance = 1; distance <= TACTICS.ahead; distance += 0.5) {
      const spot = { x: origin.x + way.x * distance, y: 0, z: origin.z + way.z * distance };

      if (!lineWalkable(grid, origin, spot)) {
        break;
      }
      reached = spot;
    }

    if (reached && farEnough(reached)) {
      places.push(reached);
    }
  }

  const eye = { x: origin.x, y: eyeHeight, z: origin.z };
  const start = way ? Math.atan2(way.x, way.z) : 0;
  const ranked: { spot: Vec3; score: number }[] = [];

  for (const [ring, radius] of TACTICS.searchRings.entries()) {
    for (let i = 0; i < TACTICS.searchDirections; i++) {
      const angle = start + (i / TACTICS.searchDirections) * Math.PI * 2;
      const spot = {
        x: origin.x + Math.sin(angle) * radius,
        y: 0,
        z: origin.z + Math.cos(angle) * radius,
      };

      if (!isWalkable(grid, spot)) {
        continue;
      }

      const hidden = !clearLine(eye, { x: spot.x, y: eyeHeight, z: spot.z }, blocks);
      const onTheWay = way ? Math.cos(angle - start) : 0;

      ranked.push({ spot, score: (hidden ? 3 : 0) + onTheWay * 2 - ring * 0.5 });
    }
  }

  // Best first; a stable sort, so equals keep the order they were tried in.
  ranked.sort((a, b) => b.score - a.score);

  for (const { spot } of ranked) {
    if (places.length >= count) {
      break;
    }
    if (farEnough(spot)) {
      places.push(spot);
    }
  }

  return places.slice(0, count);
}
