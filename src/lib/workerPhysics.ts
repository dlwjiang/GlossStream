export type WorkerPhase = "home" | "traveling" | "working" | "returning";

export interface PhysicalWorker {
  id: string;
  role: "scanner" | "scribe";
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  homeX: number;
  homeY: number;
  phase: WorkerPhase;
  assignedId: string | null;
  holdUntilMs: number;
  /** Sweep/patrol bounds while inspecting a clause line */
  workSpanWidth: number;
  workStartedAtMs: number;
  facing: 1 | -1;
  tiltDeg: number;
  initialized: boolean;
}

export interface WorkerTarget {
  id: string;
  x: number;
  y: number;
  spanWidth?: number;
}

export function createPhysicalWorker(id: string, role: "scanner" | "scribe"): PhysicalWorker {
  return {
    id,
    role,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    targetX: 0,
    targetY: 0,
    homeX: 0,
    homeY: 0,
    phase: "home",
    assignedId: null,
    holdUntilMs: 0,
    workSpanWidth: 0,
    workStartedAtMs: 0,
    facing: role === "scanner" ? 1 : -1,
    tiltDeg: 0,
    initialized: false,
  };
}

/**
 * Updates each worker's home perch and assigns persistent workers to active jobs
 * with spatial proximity and minimum physical dwell times (preventing rapid flickering
 * or teleportation when fast cloud API calls complete in 150-300ms).
 */
export function assignWorkersToTargets(params: {
  workers: PhysicalWorker[];
  targets: WorkerTarget[];
  homes: Array<{ x: number; y: number }>;
  nowMs: number;
  minDwellMs: number;
}): void {
  const { workers, targets, homes, nowMs, minDwellMs } = params;

  // 1) Sync home perches & place uninitialized workers smoothly onto home (never fly from 0,0)
  for (let i = 0; i < workers.length; i++) {
    const w = workers[i];
    const h = homes[i] ?? homes[0];
    if (!h) continue;
    w.homeX = h.x;
    w.homeY = h.y;
    if (!w.initialized) {
      w.x = h.x;
      w.y = h.y;
      w.targetX = h.x;
      w.targetY = h.y;
      w.initialized = true;
    } else if (w.phase === "home" || w.phase === "returning") {
      w.targetX = h.x;
      w.targetY = h.y;
    }
  }

  const targetById = new Map<string, WorkerTarget>();
  for (const t of targets) {
    targetById.set(t.id, t);
  }
  const claimedIds = new Set<string>();

  // 2) Keep active assignments updated; hold briefly on recently finished jobs for calm physical rhythm
  for (const w of workers) {
    if (!w.assignedId) continue;
    const liveTarget = targetById.get(w.assignedId);
    if (liveTarget) {
      claimedIds.add(liveTarget.id);
      w.targetX = liveTarget.x;
      w.targetY = liveTarget.y;
      w.workSpanWidth = liveTarget.spanWidth ?? 0;
      if (w.phase === "home" || w.phase === "returning") {
        w.phase = "traveling";
      }
      // Refresh minimum hold while the job is actively running so it never twitches mid-work
      w.holdUntilMs = Math.max(w.holdUntilMs, nowMs + Math.round(minDwellMs * 0.45));
    } else if (nowMs < w.holdUntilMs) {
      // Job finished quickly — let the worker finish its natural physical beat before leaving
      continue;
    } else {
      // Dwell elapsed — release assignment (may immediately pick up another job below!)
      w.assignedId = null;
      w.workSpanWidth = 0;
      w.phase = "returning";
      w.targetX = w.homeX;
      w.targetY = w.homeY;
    }
  }

  // 3) Dispatch unclaimed jobs to the closest available worker (home or returning)
  for (const t of targets) {
    if (claimedIds.has(t.id)) continue;
    let bestWorker: PhysicalWorker | null = null;
    let bestDistSq = Infinity;
    for (const w of workers) {
      if (w.assignedId !== null) continue;
      const dx = t.x - w.x;
      const dy = t.y - w.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestWorker = w;
      }
    }
    if (!bestWorker) break;
    claimedIds.add(t.id);
    bestWorker.assignedId = t.id;
    bestWorker.targetX = t.x;
    bestWorker.targetY = t.y;
    bestWorker.workSpanWidth = t.spanWidth ?? 0;
    bestWorker.holdUntilMs = nowMs + minDwellMs;
    bestWorker.workStartedAtMs = nowMs;
    bestWorker.phase = bestDistSq < 144 ? "working" : "traveling";
  }
}

/**
 * Advances one worker through 2D spacetime using a critically-damped spring (zeta = 1.0)
 * with capped transit velocity so every journey visibly glides across the sheet instead of teleporting.
 */
export function stepPhysicalWorker(
  w: PhysicalWorker,
  dtSec: number,
  nowMs: number,
): void {
  if (!w.initialized) return;
  const dt = Math.min(0.033, Math.max(0.001, dtSec));

  // While actively inspecting a clause, sweep gently across the clause line instead of freezing
  let goalX = w.targetX;
  let goalY = w.targetY;
  if (w.phase === "working" && w.role === "scanner" && w.workSpanWidth > 20) {
    const elapsedSec = Math.max(0, (nowMs - w.workStartedAtMs) / 1000);
    const sweepRatio = 0.5 - 0.5 * Math.cos(elapsedSec * 2.1); // smooth 0 -> 1 -> 0 patrol
    goalX = w.targetX + sweepRatio * Math.min(110, w.workSpanWidth);
    goalY = w.targetY + Math.sin(elapsedSec * 4.2) * 1.5;
  }

  // Brisk smooth transit to work, calm unhurried glide home
  const omega = w.phase === "returning" ? 5.8 : w.phase === "working" ? 7.0 : 8.2;
  const dx = goalX - w.x;
  const dy = goalY - w.y;

  const ax = omega * omega * dx - 2 * omega * w.vx;
  const ay = omega * omega * dy - 2 * omega * w.vy;

  w.vx += ax * dt;
  w.vy += ay * dt;

  // Cap top speed so cross-pane journeys clearly traverse spacetime over ~300-550ms
  const maxSpeed = w.phase === "returning" ? 680 : 920;
  const speed = Math.hypot(w.vx, w.vy);
  if (speed > maxSpeed) {
    const scale = maxSpeed / speed;
    w.vx *= scale;
    w.vy *= scale;
  }

  w.x += w.vx * dt;
  w.y += w.vy * dt;

  // Update physical orientation & banking lean from horizontal velocity
  if (Math.abs(w.vx) > 24) {
    w.facing = w.vx < 0 ? -1 : 1;
  } else if (w.phase === "home") {
    w.facing = w.role === "scanner" ? 1 : -1;
  }

  const targetTilt = Math.max(-11, Math.min(11, w.vx * 0.016));
  w.tiltDeg += (targetTilt - w.tiltDeg) * Math.min(1, dt * 12);

  // Settle phase transitions upon physical arrival
  const distToTarget = Math.hypot(w.targetX - w.x, w.targetY - w.y);
  const currentSpeed = Math.hypot(w.vx, w.vy);
  if (w.phase === "traveling" && distToTarget < 12) {
    w.phase = "working";
    w.workStartedAtMs = nowMs;
  } else if (w.phase === "returning" && distToTarget < 4 && currentSpeed < 22) {
    w.phase = "home";
    w.x = w.homeX;
    w.y = w.homeY;
    w.vx = 0;
    w.vy = 0;
  }
}
