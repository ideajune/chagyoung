/**
 * Navigation — 지형 높이 계산, 원형·사각 장애물 충돌 해소, 2D 그리드 A* 길찾기 및 돌계단 경유 경로 생성
 * - worldConfig.js의 단일 원본(SSOT) 수치를 직접 참조합니다.
 */

import {
  MURYANGSUJEON_CONFIG,
  ANYANGRU_CONFIG,
  COURTYARD_CONFIG,
  ANYANGRU_CUSHIONS,
  SPACE_OBSTACLES,
  YEONHWAJI_CONFIG,
  WISH_GARDEN_CONFIG,
  getCheongpungBridgeY,
  getAnyangruCushionByIndex,
  selectPriorityAnyangruCushion
} from '../config/worldConfig.js';
import { SANSA_CORE as C_ENGINE } from '../engine/CoreRuntime.js';

export { getAnyangruCushionByIndex, selectPriorityAnyangruCushion };

export function getGroundHeightAt(x, z) {
  const groundY = COURTYARD_CONFIG.groundY;

  // 1. 청풍사 본전 실내 마루(4면 보행 공간) 및 전면 문턱 경사 보간
  const hallInt = MURYANGSUJEON_CONFIG.interior;
  if (
    hallInt &&
    x >= hallInt.minX - 0.15 &&
    x <= hallInt.maxX + 0.15 &&
    z >= hallInt.thresholdEndZ &&
    z <= hallInt.maxZ + 0.35
  ) {
    return hallInt.floorY;
  }
  if (
    hallInt &&
    x >= -8.4 &&
    x <= 8.4 &&
    z > hallInt.thresholdStartZ &&
    z < hallInt.thresholdEndZ
  ) {
    const t =
      (z - hallInt.thresholdStartZ) / (hallInt.thresholdEndZ - hallInt.thresholdStartZ);
    return MURYANGSUJEON_CONFIG.verandaY + t * (hallInt.floorY - MURYANGSUJEON_CONFIG.verandaY);
  }

  // 1-1. 무량수전 화강암 기단 상면 및 4면 둘레 회랑
  if (
    x >= MURYANGSUJEON_CONFIG.stylobateMinX &&
    x <= MURYANGSUJEON_CONFIG.stylobateMaxX &&
    z >= MURYANGSUJEON_CONFIG.verandaMinZ &&
    z <= MURYANGSUJEON_CONFIG.verandaMaxZ
  ) {
    return MURYANGSUJEON_CONFIG.verandaY;
  }

  // 2. 무량수전 전면 3개 돌계단(어칸·좌우 협칸) 경사 보간
  if (z > MURYANGSUJEON_CONFIG.stepsStartZ && z < MURYANGSUJEON_CONFIG.stepsEndZ) {
    const onFrontStair = MURYANGSUJEON_CONFIG.frontStairXs.some(
      (sx) => Math.abs(x - sx) <= (sx === 0 ? 2.35 : 1.75)
    );
    if (onFrontStair) {
      const t =
        (z - MURYANGSUJEON_CONFIG.stepsStartZ) /
        (MURYANGSUJEON_CONFIG.stepsEndZ - MURYANGSUJEON_CONFIG.stepsStartZ);
      return groundY + t * (MURYANGSUJEON_CONFIG.verandaY - groundY);
    }
  }

  // 2-1. 무량수전 후면 중앙 돌계단 경사 보간
  if (
    z > MURYANGSUJEON_CONFIG.rearStepsEndZ &&
    z < MURYANGSUJEON_CONFIG.rearStepsStartZ &&
    Math.abs(x) <= 2.15
  ) {
    const t =
      (MURYANGSUJEON_CONFIG.rearStepsStartZ - z) /
      (MURYANGSUJEON_CONFIG.rearStepsStartZ - MURYANGSUJEON_CONFIG.rearStepsEndZ);
    return groundY + t * (MURYANGSUJEON_CONFIG.verandaY - groundY);
  }

  // 3. 차경루 우물마루 및 21개 좌선 방석 (z <= -15.55)
  if (z <= ANYANGRU_CONFIG.stepsEndZ) {
    for (const c of ANYANGRU_CUSHIONS) {
      if (Math.hypot(x - c.x, z - c.z) < ANYANGRU_CONFIG.cushionHitRadius) {
        return ANYANGRU_CONFIG.cushionWorldY;
      }
    }
    return ANYANGRU_CONFIG.worldDeckY;
  }

  // 4. 안양루 중앙 돌계단 (-15.55 < z < -13.65, 계단 폭 |x| <= 3.1)
  if (Math.abs(x) <= 3.1 && z < ANYANGRU_CONFIG.stepsStartZ && z > ANYANGRU_CONFIG.stepsEndZ) {
    const t =
      (ANYANGRU_CONFIG.stepsStartZ - z) /
      (ANYANGRU_CONFIG.stepsStartZ - ANYANGRU_CONFIG.stepsEndZ);
    return groundY + t * (ANYANGRU_CONFIG.worldDeckY - groundY);
  }

  // 4-1. 동쪽 연화지 청풍교 아치형 목교 보행 높이
  const br = YEONHWAJI_CONFIG.bridge;
  const deckMinZ = br.deckMinZ ?? br.minZ;
  const deckMaxZ = br.deckMaxZ ?? br.maxZ;
  if (x >= br.minX && x <= br.maxX && z >= deckMinZ && z <= deckMaxZ) {
    return getCheongpungBridgeY(x);
  }

  // 4-2. 서쪽 소원 연등 정원 소원정 기단 및 사방 2단 돌계단 높이
  const wg = WISH_GARDEN_CONFIG;
  const dxWg = Math.abs(x - wg.cx);
  const dzWg = Math.abs(z - wg.cz);
  if (dxWg <= wg.plinthHalfW && dzWg <= wg.plinthHalfD) {
    return wg.plinthY;
  }
  if (
    (dxWg <= wg.plinthHalfW + wg.stairExtend && dzWg <= 1.45) ||
    (dzWg <= wg.plinthHalfD + wg.stairExtend && dxWg <= 1.45)
  ) {
    const over = Math.max(dxWg - wg.plinthHalfW, dzWg - wg.plinthHalfD, 0);
    const t = Math.max(0, Math.min(1, 1 - over / wg.stairExtend));
    return groundY + t * (wg.plinthY - groundY);
  }

  // 5. 앞마당 및 박석길
  return groundY;
}

const CUSHION_AVOID_RADIUS = 0.64;
const HALL_CUSHION_AVOID_RADIUS = 0.56;

function isSeatAllowed(seatIndex, allowedSeats) {
  if (allowedSeats === null || allowedSeats === undefined) return false;
  if (typeof allowedSeats === 'number') return seatIndex === allowedSeats;
  if (allowedSeats instanceof Set) return allowedSeats.has(seatIndex);
  return false;
}

function isHallSeatAllowed(hallSeatIndex, allowedSeats) {
  if (allowedSeats === null || allowedSeats === undefined) return false;
  const key = `hall:${hallSeatIndex}`;
  if (typeof allowedSeats === 'string') return allowedSeats === key;
  if (allowedSeats instanceof Set) return allowedSeats.has(key);
  return false;
}

function isOnPondBridge(pond, x, z, margin = 0) {
  const b = pond.bridge;
  if (!b) return false;
  return x >= b.minX && x <= b.maxX && z >= b.minZ + margin && z <= b.maxZ - margin;
}

export function isPointBlocked(
  x,
  z,
  extraMargin = 0,
  allowedSeats = null,
  dynamicCircles = null
) {
  const { minX, maxX, minZ, maxZ } = COURTYARD_CONFIG.walkBounds.block;
  if (x < minX || x > maxX || z < minZ || z > maxZ) return true;
  if (
    z < COURTYARD_CONFIG.walkBounds.anyangruMaxZ &&
    Math.abs(x) > COURTYARD_CONFIG.walkBounds.anyangruHalfX
  ) {
    return true;
  }

  const obs = SPACE_OBSTACLES.buseoksa;
  for (const c of obs.circles) {
    const r = c.r + extraMargin;
    const dx = x - c.x;
    const dz = z - c.z;
    if (dx * dx + dz * dz < r * r) return true;
  }

  if (dynamicCircles && dynamicCircles.length > 0) {
    for (const c of dynamicCircles) {
      const r = c.r + extraMargin;
      const dx = x - c.x;
      const dz = z - c.z;
      if (dx * dx + dz * dz < r * r) return true;
    }
  }

  for (const b of obs.boxes) {
    if (
      x >= b.minX - extraMargin &&
      x <= b.maxX + extraMargin &&
      z >= b.minZ - extraMargin &&
      z <= b.maxZ + extraMargin
    ) {
      return true;
    }
  }

  if (obs.ponds) {
    for (const p of obs.ponds) {
      if (isOnPondBridge(p, x, z, extraMargin)) continue;
      const rx = p.rx + extraMargin;
      const rz = p.rz + extraMargin;
      const nx = (x - p.cx) / rx;
      const nz = (z - p.cz) / rz;
      if (nx * nx + nz * nz < 1) return true;
    }
  }

  // 차경루 빈 방석 밟기 방지 (목표 착석 방석 및 출발 이탈 방석만 예외 허용)
  if (z <= ANYANGRU_CONFIG.stepsEndZ + 0.5) {
    const cr = CUSHION_AVOID_RADIUS + extraMargin;
    const crSq = cr * cr;
    for (const c of ANYANGRU_CUSHIONS) {
      if (isSeatAllowed(c.index, allowedSeats)) continue;
      const dx = x - c.x;
      const dz = z - c.z;
      if (dx * dx + dz * dz < crSq) return true;
    }
  }

  // 청풍사 실내 빈 방석 밟기 방지 (목표 착석 방석 및 출발 이탈 방석만 예외 허용)
  const hallCushions = MURYANGSUJEON_CONFIG.interior?.cushions;
  if (hallCushions && z >= 7.0 && z <= 30.0) {
    const hr = HALL_CUSHION_AVOID_RADIUS + extraMargin;
    const hrSq = hr * hr;
    for (const c of hallCushions) {
      if (isHallSeatAllowed(c.index, allowedSeats)) continue;
      const dx = x - c.x;
      const dz = z - c.z;
      if (dx * dx + dz * dz < hrSq) return true;
    }
  }

  return false;
}

export function hasLineOfSight(
  x0,
  z0,
  x1,
  z1,
  extraMargin = 0.04,
  allowedSeats = null,
  dynamicCircles = null
) {
  const dist = Math.hypot(x1 - x0, z1 - z0);
  if (dist < 0.05) return true;
  const steps = Math.max(4, Math.ceil(dist / 0.24));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const sx = x0 + (x1 - x0) * t;
    const sz = z0 + (z1 - z0) * t;
    if (isPointBlocked(sx, sz, extraMargin, allowedSeats, dynamicCircles)) return false;
  }
  return true;
}

export function clampWalkableXZ(
  x,
  z,
  prevX = null,
  prevZ = null,
  allowedSeats = null,
  dynamicCircles = null
) {
  const { clamp, anyangruMaxZ, anyangruHalfX } = COURTYARD_CONFIG.walkBounds;
  const { minX, maxX, minZ, maxZ } = clamp;

  let cx = Math.max(minX, Math.min(maxX, x));
  let cz = Math.max(minZ, Math.min(maxZ, z));

  if (cz < anyangruMaxZ) {
    cx = Math.max(-anyangruHalfX, Math.min(anyangruHalfX, cx));
  }

  // 청풍교 상판·난간 영역 클릭 또는 다리 위 보행 시 연못 타원 바깥으로 튕겨나가지 않도록 보행 차선 내부로 안정 정렬
  const br = YEONHWAJI_CONFIG.bridge;
  const brPondMinZ = br.pondPassMinZ ?? br.minZ;
  const brPondMaxZ = br.pondPassMaxZ ?? br.maxZ;
  const prevWasOnBridge =
    prevX !== null &&
    prevZ !== null &&
    prevX >= br.passMinX &&
    prevX <= br.passMaxX &&
    prevZ >= brPondMinZ &&
    prevZ <= brPondMaxZ;

  if (
    prevX === null &&
    cx >= br.passMinX - 0.1 &&
    cx <= br.passMaxX + 0.1 &&
    cz >= (br.deckMinZ ?? -5.75) - 0.15 &&
    cz <= (br.deckMaxZ ?? -3.25) + 0.15
  ) {
    cz = Math.max(br.minZ + 0.08, Math.min(br.maxZ - 0.08, cz));
  } else if (prevWasOnBridge && cx >= br.passMinX - 0.25 && cx <= br.passMaxX + 0.25) {
    // 다리 위 보행 중 난간/연못 틈새로 이탈하여 다리 초입으로 튕겨 되돌아가는 현상 원천 차단
    cz = Math.max(br.minZ + 0.04, Math.min(br.maxZ - 0.04, cz));
  }

  const obs = SPACE_OBSTACLES.buseoksa;

  // prev -> (cx, cz) 선분이 얇은 벽체 박스를 한 프레임에 관통하지 않도록 검사
  const segmentHitsBox = (x0, z0, x1, z1, b) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    let tMin = 0;
    let tMax = 1;
    let hitAxis = null;

    if (Math.abs(dx) < 1e-6) {
      if (x0 <= b.minX || x0 >= b.maxX) return null;
    } else {
      const invDx = 1 / dx;
      let tx1 = (b.minX - x0) * invDx;
      let tx2 = (b.maxX - x0) * invDx;
      if (tx1 > tx2) {
        const tmp = tx1;
        tx1 = tx2;
        tx2 = tmp;
      }
      if (tx1 > tMin) {
        tMin = tx1;
        hitAxis = 'x';
      }
      tMax = Math.min(tMax, tx2);
    }

    if (Math.abs(dz) < 1e-6) {
      if (z0 <= b.minZ || z0 >= b.maxZ) return null;
    } else {
      const invDz = 1 / dz;
      let tz1 = (b.minZ - z0) * invDz;
      let tz2 = (b.maxZ - z0) * invDz;
      if (tz1 > tz2) {
        const tmp = tz1;
        tz1 = tz2;
        tz2 = tmp;
      }
      if (tz1 > tMin) {
        tMin = tz1;
        hitAxis = 'z';
      }
      tMax = Math.min(tMax, tz2);
    }

    if (tMax > tMin && tMin >= 0 && tMin < 1 && tMax > 0) {
      return hitAxis;
    }
    return null;
  };

  const pushOutFromCircle = (ox, oz, radius, pushPad = 0.015, fallbackDirZ = 1) => {
    const dx = cx - ox;
    const dz = cz - oz;
    const distSq = dx * dx + dz * dz;
    if (distSq >= radius * radius) return;
    const dist = Math.sqrt(distSq);
    if (dist > 0.0001) {
      cx = ox + (dx / dist) * (radius + pushPad);
      cz = oz + (dz / dist) * (radius + pushPad);
    } else if (prevX !== null && prevZ !== null) {
      const pdx = prevX - ox;
      const pdz = prevZ - oz;
      const pLen = Math.hypot(pdx, pdz) || 1;
      cx = ox + (pdx / pLen) * (radius + 0.02);
      cz = oz + (pdz / pLen) * (radius + 0.02);
    } else {
      cz = oz + fallbackDirZ * (radius + 0.02);
    }
  };

  // 3회 반복: 앞 2회에서 동적 인물 회피 후 정적 벽·기둥 해소, 마지막 회는 정적 장애물 전용으로 벽 관통 원천 차단
  for (let iter = 0; iter < 3; iter++) {
    if (iter < 2 && dynamicCircles && dynamicCircles.length > 0) {
      for (const c of dynamicCircles) {
        pushOutFromCircle(c.x, c.z, c.r, 0.015, 1);
      }
    }

    for (const b of obs.boxes) {
      const inside = cx > b.minX && cx < b.maxX && cz > b.minZ && cz < b.maxZ;
      const prevOutside =
        prevX !== null &&
        prevZ !== null &&
        !(prevX > b.minX && prevX < b.maxX && prevZ > b.minZ && prevZ < b.maxZ);

      let crossedAxis = null;
      if (!inside && prevOutside && Math.hypot(cx - prevX, cz - prevZ) > 0.04) {
        crossedAxis = segmentHitsBox(prevX, prevZ, cx, cz, b);
      }

      if (inside || crossedAxis !== null) {
        if (prevOutside) {
          const hitAxis = crossedAxis ?? segmentHitsBox(prevX, prevZ, cx, cz, b);
          if (hitAxis === 'x' && prevX <= b.minX) {
            cx = b.minX - 0.01;
            continue;
          }
          if (hitAxis === 'x' && prevX >= b.maxX) {
            cx = b.maxX + 0.01;
            continue;
          }
          if (hitAxis === 'z' && prevZ <= b.minZ) {
            cz = b.minZ - 0.01;
            continue;
          }
          if (hitAxis === 'z' && prevZ >= b.maxZ) {
            cz = b.maxZ + 0.01;
            continue;
          }
          if (prevX <= b.minX) {
            cx = b.minX - 0.01;
            continue;
          }
          if (prevX >= b.maxX) {
            cx = b.maxX + 0.01;
            continue;
          }
          if (prevZ <= b.minZ) {
            cz = b.minZ - 0.01;
            continue;
          }
          if (prevZ >= b.maxZ) {
            cz = b.maxZ + 0.01;
            continue;
          }
        }

        const dLeft = cx - b.minX;
        const dRight = b.maxX - cx;
        const dBottom = cz - b.minZ;
        const dTop = b.maxZ - cz;
        const minPen = Math.min(dLeft, dRight, dBottom, dTop);

        if (minPen === dLeft) cx = b.minX - 0.01;
        else if (minPen === dRight) cx = b.maxX + 0.01;
        else if (minPen === dBottom) cz = b.minZ - 0.01;
        else cz = b.maxZ + 0.01;
      }
    }

    for (const c of obs.circles) {
      pushOutFromCircle(c.x, c.z, c.r, 0.01, -1);
    }

    // 다리 위에서 보행 중 동적 인물 회피에 밀려도 난간·연못 경계 밖으로 튀어나가지 않도록 매 반복마다 보호
    if (prevWasOnBridge && cx >= br.passMinX - 0.15 && cx <= br.passMaxX + 0.15) {
      cz = Math.max(br.minZ + 0.04, Math.min(br.maxZ - 0.04, cz));
    }

    if (obs.ponds) {
      for (const p of obs.ponds) {
        if (isOnPondBridge(p, cx, cz, 0)) continue;
        const nx = (cx - p.cx) / p.rx;
        const nz = (cz - p.cz) / p.rz;
        const ellipSq = nx * nx + nz * nz;
        if (ellipSq < 1.0) {
          if (ellipSq > 0.0001) {
            const scale = 1.015 / Math.sqrt(ellipSq);
            cx = p.cx + (cx - p.cx) * scale;
            cz = p.cz + (cz - p.cz) * scale;
          } else {
            cx = p.cx - (p.rx + 0.08);
          }
        }
      }
    }

    // 차경루 빈 방석 밟기 방지 밀어내기
    if (cz <= ANYANGRU_CONFIG.stepsEndZ + 0.5) {
      for (const c of ANYANGRU_CUSHIONS) {
        if (isSeatAllowed(c.index, allowedSeats)) continue;
        pushOutFromCircle(c.x, c.z, CUSHION_AVOID_RADIUS, 0.015, 1);
      }
    }

    // 청풍사 실내 빈 방석 밟기 방지 밀어내기
    const hallCushions = MURYANGSUJEON_CONFIG.interior?.cushions;
    if (hallCushions && cz >= 7.0 && cz <= 30.0) {
      for (const c of hallCushions) {
        if (isHallSeatAllowed(c.index, allowedSeats)) continue;
        pushOutFromCircle(c.x, c.z, HALL_CUSHION_AVOID_RADIUS, 0.015, 1);
      }
    }

    cx = Math.max(minX, Math.min(maxX, cx));
    cz = Math.max(minZ, Math.min(maxZ, cz));
    if (cz < anyangruMaxZ) {
      cx = Math.max(-anyangruHalfX, Math.min(anyangruHalfX, cx));
    }
  }

  return { x: cx, z: cz };
}

export function findObstacleFreePath(
  startX,
  startZ,
  goalX,
  goalZ,
  allowedSeats = null,
  dynamicCircles = null
) {
  if (hasLineOfSight(startX, startZ, goalX, goalZ, 0.05, allowedSeats, dynamicCircles)) {
    return [{ x: goalX, z: goalZ }];
  }

  const step = 0.48;
  const { minX, maxX, minZ, maxZ } = COURTYARD_CONFIG.walkBounds.clamp;

  const cols = Math.round((maxX - minX) / step) + 1;
  const rows = Math.round((maxZ - minZ) / step) + 1;

  const toGrid = (wx, wz) => ({
    gx: Math.max(0, Math.min(cols - 1, Math.round((wx - minX) / step))),
    gz: Math.max(0, Math.min(rows - 1, Math.round((wz - minZ) / step)))
  });
  const toWorld = (gx, gz) => ({
    x: minX + gx * step,
    z: minZ + gz * step
  });

  const startNode = toGrid(startX, startZ);
  const goalNode = toGrid(goalX, goalZ);
  const keyOf = (gx, gz) => gz * cols + gx;

  const gScore = new Map();
  const cameFrom = new Map();
  const closed = new Set();

  // Binary Min-Heap (O(N log N) A* 탐색)
  const heap = [];
  const pushHeap = (node) => {
    heap.push(node);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent].f <= heap[i].f) break;
      const tmp = heap[parent];
      heap[parent] = heap[i];
      heap[i] = tmp;
      i = parent;
    }
  };
  const popHeap = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      const len = heap.length;
      while (true) {
        const left = (i << 1) + 1;
        const right = left + 1;
        let smallest = i;
        if (left < len && heap[left].f < heap[smallest].f) smallest = left;
        if (right < len && heap[right].f < heap[smallest].f) smallest = right;
        if (smallest === i) break;
        const tmp = heap[i];
        heap[i] = heap[smallest];
        heap[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  };

  const startKey = keyOf(startNode.gx, startNode.gz);
  const goalKey = keyOf(goalNode.gx, goalNode.gz);
  gScore.set(startKey, 0);
  pushHeap({
    gx: startNode.gx,
    gz: startNode.gz,
    key: startKey,
    f: Math.hypot(goalNode.gx - startNode.gx, goalNode.gz - startNode.gz)
  });

  const dirs = [
    [1, 0, 1.0],
    [-1, 0, 1.0],
    [0, 1, 1.0],
    [0, -1, 1.0],
    [1, 1, 1.414],
    [-1, 1, 1.414],
    [1, -1, 1.414],
    [-1, -1, 1.414]
  ];

  let bestKey = startKey;
  let bestDistToGoal = Math.hypot(goalNode.gx - startNode.gx, goalNode.gz - startNode.gz);
  let iterations = 0;

  while (heap.length > 0 && iterations < 14000) {
    iterations++;
    const current = popHeap();
    if (current.key === goalKey) {
      bestKey = goalKey;
      break;
    }
    if (closed.has(current.key)) continue;
    closed.add(current.key);

    const dGoal = Math.hypot(goalNode.gx - current.gx, goalNode.gz - current.gz);
    if (dGoal < bestDistToGoal) {
      bestDistToGoal = dGoal;
      bestKey = current.key;
    }

    const curG = gScore.get(current.key) ?? Infinity;

    for (const [dx, dz, cost] of dirs) {
      const nx = current.gx + dx;
      const nz = current.gz + dz;
      if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
      const nKey = keyOf(nx, nz);
      if (closed.has(nKey)) continue;

      const wPos = toWorld(nx, nz);
      if (nKey !== goalKey && isPointBlocked(wPos.x, wPos.z, 0.05, allowedSeats, dynamicCircles)) {
        continue;
      }

      if (dx !== 0 && dz !== 0) {
        const sideA = toWorld(current.gx + dx, current.gz);
        const sideB = toWorld(current.gx, current.gz + dz);
        if (
          isPointBlocked(sideA.x, sideA.z, 0.02, allowedSeats, dynamicCircles) ||
          isPointBlocked(sideB.x, sideB.z, 0.02, allowedSeats, dynamicCircles)
        ) {
          continue;
        }
      }

      const tentativeG = curG + cost;
      if (tentativeG < (gScore.get(nKey) ?? Infinity)) {
        cameFrom.set(nKey, current.key);
        gScore.set(nKey, tentativeG);
        const h = Math.hypot(goalNode.gx - nx, goalNode.gz - nz);
        pushHeap({ gx: nx, gz: nz, key: nKey, f: tentativeG + h });
      }
    }
  }

  const rawPts = [{ x: startX, z: startZ }];
  const chain = [];
  let curr = bestKey;
  while (curr !== undefined && curr !== startKey) {
    chain.push(curr);
    curr = cameFrom.get(curr);
  }
  chain.reverse();
  for (const k of chain) {
    const gz = Math.floor(k / cols);
    const gx = k % cols;
    rawPts.push(toWorld(gx, gz));
  }
  const lastPt = rawPts[rawPts.length - 1];
  if (
    bestKey === goalKey &&
    hasLineOfSight(lastPt.x, lastPt.z, goalX, goalZ, 0.02, allowedSeats, dynamicCircles)
  ) {
    rawPts.push({ x: goalX, z: goalZ });
  }

  const smoothed = [];
  let anchorIdx = 0;
  while (anchorIdx < rawPts.length - 1) {
    let furthestIdx = anchorIdx + 1;
    for (let testIdx = rawPts.length - 1; testIdx > anchorIdx + 1; testIdx--) {
      if (
        hasLineOfSight(
          rawPts[anchorIdx].x,
          rawPts[anchorIdx].z,
          rawPts[testIdx].x,
          rawPts[testIdx].z,
          0.04,
          allowedSeats,
          dynamicCircles
        )
      ) {
        furthestIdx = testIdx;
        break;
      }
    }
    smoothed.push(rawPts[furthestIdx]);
    anchorIdx = furthestIdx;
  }

  return smoothed;
}

export function buildWalkPath(startPos, endPos, targetSeat = null, dynamicCircles = null) {
  const allowedSeats = new Set();
  if (Number.isInteger(targetSeat) || typeof targetSeat === 'string') {
    allowedSeats.add(targetSeat);
  }
  // 방석 위에서 일어서서 출발할 때 현재 방석에서만 빠져나올 수 있도록 출발 방석 허용
  for (const c of ANYANGRU_CUSHIONS) {
    if (Math.hypot(startPos.x - c.x, startPos.z - c.z) <= CUSHION_AVOID_RADIUS + 0.14) {
      allowedSeats.add(c.index);
    }
  }
  const hallCushions = MURYANGSUJEON_CONFIG.interior?.cushions || [];
  for (const c of hallCushions) {
    if (Math.hypot(startPos.x - c.x, startPos.z - c.z) <= HALL_CUSHION_AVOID_RADIUS + 0.14) {
      allowedSeats.add(`hall:${c.index}`);
    }
  }

  const clampedEnd = clampWalkableXZ(
    endPos.x,
    endPos.z,
    null,
    null,
    allowedSeats,
    dynamicCircles
  );

  const stageTargets = [];
  const mPortal = MURYANGSUJEON_CONFIG.stepPortal;
  const aPortal = ANYANGRU_CONFIG.stepPortal;

  const isOnMuryangTerrace = (p) =>
    p.x >= MURYANGSUJEON_CONFIG.stylobateMinX &&
    p.x <= MURYANGSUJEON_CONFIG.stylobateMaxX &&
    p.z > mPortal.thresholdZ &&
    p.z < MURYANGSUJEON_CONFIG.stylobateMaxZ + 0.15;

  const startOnMuryang = isOnMuryangTerrace(startPos);
  const endOnMuryang = isOnMuryangTerrace(clampedEnd);
  const startOnAnyang = startPos.z < aPortal.thresholdZ;
  const endOnAnyang = clampedEnd.z < aPortal.thresholdZ;

  const pickNearestFrontStairX = (refX) => {
    let bestX = 0.0;
    let bestD = Infinity;
    for (const sx of MURYANGSUJEON_CONFIG.frontStairXs) {
      const d = Math.abs(refX - sx);
      if (d < bestD) {
        bestD = d;
        bestX = sx;
      }
    }
    return bestX;
  };

  const br = YEONHWAJI_CONFIG.bridge;
  const brPondMinZ = br.pondPassMinZ ?? br.minZ;
  const brPondMaxZ = br.pondPassMaxZ ?? br.maxZ;
  const isOnBridgeZone = (p) =>
    p.x >= br.passMinX &&
    p.x <= br.passMaxX &&
    p.z >= brPondMinZ &&
    p.z <= brPondMaxZ;

  const startOnBridge = isOnBridgeZone(startPos);
  const endOnBridge = isOnBridgeZone(clampedEnd);

  // 청풍교 전용 안정 경유지: 다리 위 이동 시 초입으로 되돌아가거나 연못을 빙 도는 루프 원천 방지
  const bridgeWestEntry = { x: br.passMinX - 0.45, z: br.centerZ, directBridge: false };
  const bridgeEastEntry = { x: br.passMaxX + 0.45, z: br.centerZ, directBridge: false };
  const clampBridgeZ = (z) => Math.max(br.minZ + 0.08, Math.min(br.maxZ - 0.08, z));

  if (startOnBridge && endOnBridge) {
    // 다리 위 -> 다리 위: 초입으로 나가지 않고 다리 상판을 따라 직선 이동
    stageTargets.push({ x: clampedEnd.x, z: clampBridgeZ(clampedEnd.z), directBridge: true });
  } else {
    if (startOnBridge && !endOnBridge) {
      // 다리 위 -> 다리 밖: 총 이동 거리가 짧은 양 끝 출구로 먼저 직선 하교
      const westCost =
        Math.abs(startPos.x - bridgeWestEntry.x) +
        Math.hypot(clampedEnd.x - bridgeWestEntry.x, clampedEnd.z - bridgeWestEntry.z);
      const eastCost =
        Math.abs(startPos.x - bridgeEastEntry.x) +
        Math.hypot(clampedEnd.x - bridgeEastEntry.x, clampedEnd.z - bridgeEastEntry.z);
      const exitPt = westCost <= eastCost ? bridgeWestEntry : bridgeEastEntry;
      stageTargets.push({ x: exitPt.x, z: exitPt.z, directBridge: true });
    }

    if (startOnMuryang && !endOnMuryang) {
      if (clampedEnd.z > MURYANGSUJEON_CONFIG.stylobateMaxZ) {
        stageTargets.push({ x: 0.0, z: mPortal.rearUpperZ });
        stageTargets.push({ x: 0.0, z: mPortal.rearLowerZ });
      } else {
        const sx = pickNearestFrontStairX(startPos.x);
        stageTargets.push({ x: sx, z: mPortal.upperZ });
        stageTargets.push({ x: sx, z: mPortal.lowerZ });
      }
    }
    if (startOnAnyang && !endOnAnyang) {
      stageTargets.push({ x: 0.0, z: aPortal.upperZ });
      stageTargets.push({ x: 0.0, z: aPortal.lowerZ });
    }
    if (!startOnMuryang && endOnMuryang) {
      if (startPos.z > MURYANGSUJEON_CONFIG.stylobateMaxZ) {
        stageTargets.push({ x: 0.0, z: mPortal.rearLowerZ });
        stageTargets.push({ x: 0.0, z: mPortal.rearUpperZ });
      } else {
        const sx = pickNearestFrontStairX(clampedEnd.x);
        stageTargets.push({ x: sx, z: mPortal.lowerZ });
        stageTargets.push({ x: sx, z: mPortal.upperZ });
      }
    }
    if (!startOnAnyang && endOnAnyang) {
      stageTargets.push({ x: 0.0, z: aPortal.lowerZ });
      stageTargets.push({ x: 0.0, z: aPortal.upperZ });
    }

    if (!startOnBridge && endOnBridge) {
      // 다리 밖 -> 다리 위: 출발지에서 더 가까운 다리 초입으로 접근 후 다리 중앙선을 따라 직선 진입
      const westDist = Math.hypot(startPos.x - bridgeWestEntry.x, startPos.z - bridgeWestEntry.z);
      const eastDist = Math.hypot(startPos.x - bridgeEastEntry.x, startPos.z - bridgeEastEntry.z);
      const entryPt = westDist <= eastDist ? bridgeWestEntry : bridgeEastEntry;
      stageTargets.push({ x: entryPt.x, z: entryPt.z });
      stageTargets.push({ x: clampedEnd.x, z: clampBridgeZ(clampedEnd.z), directBridge: true });
    } else {
      stageTargets.push({ x: clampedEnd.x, z: clampedEnd.z });
    }
  }

  const points = [];
  let curX = startPos.x;
  let curZ = startPos.z;

  for (const stage of stageTargets) {
    const subPath = stage.directBridge
      ? [{ x: stage.x, z: stage.z }]
      : findObstacleFreePath(
          curX,
          curZ,
          stage.x,
          stage.z,
          allowedSeats,
          dynamicCircles
        );
    for (const pt of subPath) {
      const y = getGroundHeightAt(pt.x, pt.z);
      points.push(new C_ENGINE.Vector3(pt.x, y, pt.z));
    }
    curX = stage.x;
    curZ = stage.z;
  }

  return points;
}

export function findNearestAnyangruCushion(
  x,
  z,
  { occupiedSeatIndices = null } = {}
) {
  if (occupiedSeatIndices) {
    return selectPriorityAnyangruCushion(x, z, occupiedSeatIndices);
  }

  let best = ANYANGRU_CUSHIONS[0];
  let bestDist = Infinity;
  for (const c of ANYANGRU_CUSHIONS) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return { cushion: best, dist: bestDist };
}
