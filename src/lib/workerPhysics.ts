export type WorkerPhase = "in_wall" | "entering" | "working" | "traveling" | "exiting";

export interface PaneBounds {
  width: number;
  height: number;
}

export interface PhysicalWorker {
  id: string;
  role: "scanner" | "scribe";
  /** Coordinates are local to the worker's clipped pane (0..bounds.width, 0..bounds.height) */
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  exitWallX: number;
  phase: WorkerPhase;
  assignedId: string | null;
  /** Optional queued job to warp straight to once the worker enters the side wall (Pac-Man portal) */
  warpTarget: WorkerTarget | null;
  holdUntilMs: number;
  workSpanWidth: number;
  workStartedAtMs: number;
  facing: 1 | -1;
  tiltDeg: number;
}

export interface WorkerTarget {
  id: string;
  x: number;
  y: number;
  spanWidth?: number;
  /** Urgent targets (e.g. Scout dashing to bonk/launch a caught phrase) preempt current patrol */
  urgent?: boolean;
}

const LEFT_WALL_OFFSET = -28;
const RIGHT_WALL_OFFSET = 10;
const WALL_WARP_DY_THRESHOLD = 230;

export function nearestWallX(
  x: number,
  boundsWidth: number,
  preferRight = false,
): { wall: "left" | "right"; x: number } {
  if (preferRight) {
    return { wall: "right", x: boundsWidth + RIGHT_WALL_OFFSET };
  }
  if (x <= boundsWidth * 0.48) {
    return { wall: "left", x: LEFT_WALL_OFFSET };
  }
  return { wall: "right", x: boundsWidth + RIGHT_WALL_OFFSET };
}

export function createPhysicalWorker(id: string, role: "scanner" | "scribe"): PhysicalWorker {
  return {
    id,
    role,
    x: LEFT_WALL_OFFSET,
    y: 40,
    vx: 0,
    vy: 0,
    targetX: LEFT_WALL_OFFSET,
    targetY: 40,
    exitWallX: LEFT_WALL_OFFSET,
    phase: "in_wall",
    assignedId: null,
    warpTarget: null,
    holdUntilMs: 0,
    workSpanWidth: 0,
    workStartedAtMs: 0,
    facing: role === "scanner" ? 1 : -1,
    tiltDeg: 0,
  };
}

function launchFromWall(
  w: PhysicalWorker,
  target: WorkerTarget,
  bounds: PaneBounds,
  nowMs: number,
  minDwellMs: number,
): void {
  const preferRight = w.role === "scribe";
  const portal = nearestWallX(target.x, bounds.width, preferRight);
  w.x = portal.x;
  w.y = Math.max(8, Math.min(bounds.height - 24, target.y));
  w.vx = portal.wall === "left" ? 320 : -320;
  w.vy = 0;
  w.targetX = target.x;
  w.targetY = target.y;
  w.assignedId = target.id;
  w.warpTarget = null;
  w.workSpanWidth = target.spanWidth ?? 0;
  w.holdUntilMs = nowMs + minDwellMs;
  w.workStartedAtMs = nowMs;
  w.facing = portal.wall === "left" ? 1 : -1;
  w.phase = "entering";
}

function sendIntoNearestWall(w: PhysicalWorker, bounds: PaneBounds): void {
  const preferRight = w.role === "scribe";
  const portal = nearestWallX(w.x, bounds.width, preferRight);
  w.assignedId = null;
  w.workSpanWidth = 0;
  w.exitWallX = portal.x;
  w.targetX = portal.x;
  w.targetY = Math.max(8, Math.min(bounds.height - 24, w.y));
  w.phase = "exiting";
}

/**
 * Assigns persistent workers using Pac-Man side-wall portals:
 * - Idle workers live inside the left/right pane walls (`in_wall`) and emerge immediately
 *   at the exact target height `y` so they arrive on-site in ~100ms (fast enough to be the causal agent).
 * - Nearby jobs trigger a direct high-speed dash across the pane.
 * - Far-away vertical jobs trigger a Pac-Man wall warp: zip into the nearest side wall and
 *   emerge immediately out of the wall at the new target's `y`.
 */
export function assignWorkersToTargets(params: {
  workers: PhysicalWorker[];
  targets: WorkerTarget[];
  bounds: PaneBounds;
  nowMs: number;
  minDwellMs: number;
}): void {
  const { workers, targets, bounds, nowMs, minDwellMs } = params;
  if (bounds.width < 40 || bounds.height < 40) return;

  const targetById = new Map<string, WorkerTarget>();
  for (const t of targets) {
    targetById.set(t.id, t);
  }
  const claimedIds = new Set<string>();

  // 0) Urgent targets (e.g. Scout catching & launching a phrase) preempt non-urgent patrol
  const urgentTargets = targets.filter((t) => t.urgent);
  for (const ut of urgentTargets) {
    const alreadyOnIt = workers.find(
      (w) => w.assignedId === ut.id || w.warpTarget?.id === ut.id,
    );
    if (alreadyOnIt) {
      claimedIds.add(ut.id);
      if (alreadyOnIt.warpTarget?.id === ut.id) {
        alreadyOnIt.warpTarget = ut;
      } else {
        alreadyOnIt.targetX = ut.x;
        alreadyOnIt.targetY = ut.y;
        alreadyOnIt.workSpanWidth = 0;
        alreadyOnIt.holdUntilMs = Math.max(alreadyOnIt.holdUntilMs, nowMs + 280);
      }
      continue;
    }
    const chosen = workers[0];
    if (!chosen) continue;
    claimedIds.add(ut.id);
    if (chosen.phase === "in_wall") {
      launchFromWall(chosen, ut, bounds, nowMs, 320);
    } else if (Math.abs(ut.y - chosen.y) > WALL_WARP_DY_THRESHOLD) {
      chosen.warpTarget = ut;
      sendIntoNearestWall(chosen, bounds);
    } else {
      chosen.assignedId = ut.id;
      chosen.warpTarget = null;
      chosen.targetX = ut.x;
      chosen.targetY = ut.y;
      chosen.workSpanWidth = 0;
      chosen.holdUntilMs = nowMs + 320;
      chosen.workStartedAtMs = nowMs;
      chosen.phase = "traveling";
    }
  }

  // 1) Keep active assignments synced; hold calmly for short dwell, otherwise exit to side wall
  for (const w of workers) {
    if (w.warpTarget) {
      const refreshed = targetById.get(w.warpTarget.id);
      if (refreshed) {
        w.warpTarget = refreshed;
        claimedIds.add(refreshed.id);
      } else {
        w.warpTarget = null;
      }
      continue;
    }

    if (!w.assignedId) continue;
    if (claimedIds.has(w.assignedId)) continue;

    const liveTarget = targetById.get(w.assignedId);
    if (liveTarget) {
      claimedIds.add(liveTarget.id);
      w.targetX = liveTarget.x;
      w.targetY = liveTarget.y;
      w.workSpanWidth = liveTarget.spanWidth ?? 0;
      if (w.phase === "in_wall") {
        launchFromWall(w, liveTarget, bounds, nowMs, minDwellMs);
      } else if (w.phase === "exiting") {
        w.phase = "traveling";
      }
      w.holdUntilMs = Math.max(w.holdUntilMs, nowMs + Math.round(minDwellMs * 0.45));
    } else if (nowMs < w.holdUntilMs) {
      // Short calm beat after job completes so worker never twitches
      continue;
    } else {
      // Release & prepare to either hop to next job or zip cleanly into nearest side wall
      sendIntoNearestWall(w, bounds);
    }
  }

  // 2) Dispatch unclaimed jobs to available workers (in_wall or exiting)
  for (const t of targets) {
    if (claimedIds.has(t.id)) continue;

    let bestWorker: PhysicalWorker | null = null;
    let bestScore = Infinity;
    for (const w of workers) {
      if (w.assignedId !== null || w.warpTarget !== null) continue;
      // Prefer an already-inside-wall worker (instant portal entry at exact y) or a nearby exiting worker
      const score =
        w.phase === "in_wall"
          ? 80
          : Math.hypot(t.x - w.x, t.y - w.y);
      if (score < bestScore) {
        bestScore = score;
        bestWorker = w;
      }
    }
    if (!bestWorker) break;

    claimedIds.add(t.id);
    if (bestWorker.phase === "in_wall") {
      launchFromWall(bestWorker, t, bounds, nowMs, minDwellMs);
    } else if (Math.abs(t.y - bestWorker.y) > WALL_WARP_DY_THRESHOLD) {
      // Far away vertically -> zip into side wall & warp-emerge at exact target height y
      bestWorker.warpTarget = t;
      sendIntoNearestWall(bestWorker, bounds);
    } else {
      // Close enough -> pivot smoothly in mid-air and dash straight to the job
      bestWorker.assignedId = t.id;
      bestWorker.targetX = t.x;
      bestWorker.targetY = t.y;
      bestWorker.workSpanWidth = t.spanWidth ?? 0;
      bestWorker.holdUntilMs = nowMs + minDwellMs;
      bestWorker.workStartedAtMs = nowMs;
      bestWorker.phase = "traveling";
    }
  }
}

/**
 * Advances one worker through pane-local 2D spacetime using a snappy critically-damped spring
 * so it emerges quickly from the left/right walls (~100ms), works briskly, and slips cleanly
 * back into the wall (or warps out at a queued target height like Pac-Man).
 */
export function stepPhysicalWorker(
  w: PhysicalWorker,
  dtSec: number,
  nowMs: number,
  bounds: PaneBounds,
  minDwellMs = 460,
): void {
  if (w.phase === "in_wall") return;
  const dt = Math.min(0.033, Math.max(0.001, dtSec));

  let goalX = w.targetX;
  let goalY = w.targetY;
  if (w.phase === "working" && w.role === "scanner" && w.workSpanWidth > 18) {
    const elapsedSec = Math.max(0, (nowMs - w.workStartedAtMs) / 1000);
    const sweepRatio = 0.5 - 0.5 * Math.cos(elapsedSec * 4.0);
    goalX = w.targetX + sweepRatio * Math.min(120, w.workSpanWidth);
    goalY = w.targetY + Math.sin(elapsedSec * 6.5) * 1.4;
  }

  // Snappy athletic arrival so the critter gets there IN TIME to be the causal agent
  const omega =
    w.phase === "entering" || w.phase === "traveling"
      ? 17.5
      : w.phase === "exiting"
        ? 15.0
        : 11.5;

  const dx = goalX - w.x;
  const dy = goalY - w.y;

  const ax = omega * omega * dx - 2 * omega * w.vx;
  const ay = omega * omega * dy - 2 * omega * w.vy;

  w.vx += ax * dt;
  w.vy += ay * dt;

  const maxSpeed = w.phase === "exiting" ? 1350 : 1750;
  const speed = Math.hypot(w.vx, w.vy);
  if (speed > maxSpeed) {
    const scale = maxSpeed / speed;
    w.vx *= scale;
    w.vy *= scale;
  }

  w.x += w.vx * dt;
  w.y += w.vy * dt;

  if (Math.abs(w.vx) > 26) {
    w.facing = w.vx < 0 ? -1 : 1;
  }

  const targetTilt = Math.max(-14, Math.min(14, w.vx * 0.012));
  w.tiltDeg += (targetTilt - w.tiltDeg) * Math.min(1, dt * 16);

  const distToTarget = Math.hypot(w.targetX - w.x, w.targetY - w.y);
  if ((w.phase === "entering" || w.phase === "traveling") && distToTarget < 14) {
    w.phase = "working";
    w.workStartedAtMs = nowMs;
  } else if (w.phase === "exiting") {
    const pastLeft = w.exitWallX < 0 && w.x <= LEFT_WALL_OFFSET + 4;
    const pastRight = w.exitWallX > 0 && w.x >= bounds.width + RIGHT_WALL_OFFSET - 4;
    if (pastLeft || pastRight || distToTarget < 5) {
      w.vx = 0;
      w.vy = 0;
      if (w.warpTarget) {
        // Pac-Man warp: immediately re-emerge out of the side wall at the queued target's height y!
        const nextTarget = w.warpTarget;
        launchFromWall(w, nextTarget, bounds, nowMs, minDwellMs);
      } else {
        w.phase = "in_wall";
      }
    }
  }
}
