/**
 * WandererManager — 플레이어 '삿갓 쓴 산사 나그네' 및 동료 NPC 제어, 클릭 보행, WASD 이동, 합장·명상 액션 및 머리 위 닉네임 투영
 */

import {
  STORAGE_KEYS,
  WANDERER_PALETTES,
  WANDERER_SPOTS,
  FELLOW_WANDERERS_PRESETS
} from '../config/constants.js';
import {
  MURYANGSUJEON_CONFIG,
  ANYANGRU_CONFIG,
  ANYANGRU_CUSHIONS,
  COURTYARD_CONFIG,
  YEONHWAJI_CONFIG,
  getCheongpungBridgeY,
  getHallCushionByIndex,
  selectNearestHallCushion
} from '../config/worldConfig.js';
import {
  equipWandererActor,
  applyWiderWalkingStride,
  applyWandererPalette
} from './WandererActor.js';
import {
  getGroundHeightAt,
  isPointBlocked,
  clampWalkableXZ,
  buildWalkPath,
  findNearestAnyangruCushion,
  getAnyangruCushionByIndex,
  selectPriorityAnyangruCushion
} from './Navigation.js';

import { loadWandererProfile, saveWandererProfile } from './PlayerProfileStore.js';
import { pickUniqueHoName } from '../config/hoNaming.js';
import { VisitorLabelOverlay } from './VisitorLabelOverlay.js';
import { SANSA_CORE as C_ENGINE } from '../engine/CoreRuntime.js';

export class WandererManager {
  constructor(sceneManager, cameraController, callbacks = {}) {
    this.sceneManager = sceneManager;
    this.cameraController = cameraController;
    this.callbacks = callbacks;

    this.scene = sceneManager.scene;
    this.camera = sceneManager.camera;

    this.rootGroup = new C_ENGINE.Group();
    this.rootGroup.name = 'SansaWanderersRoot';
    this.scene.add(this.rootGroup);

    this.profile = this.loadProfile();
    this.currentSpotId = 'courtyard_steps';
    this.posture = 'walk'; // 'walk' | 'kneel'

    this.selfActor = null;
    this.hasUserMoved = false;
    this.npcWanderers = [];
    this.remotePlayers = new Map();
    this.multiplayerClient = null;
    this.occupiedSeatIndex = null;
    this.seatRequestInFlight = false;
    this.labelOverlay = new VisitorLabelOverlay(sceneManager);
    this.greetingRipples = [];
    this.sharedRippleGeo = new C_ENGINE.RingGeometry(0.18, 0.26, 40);

    this.mobileMoveSpeed = 2.42;
    this.pcMoveSpeed = 4.65; // PC 보행 속도 상향 (넓은 경내 쾌적 이동)
    this.moveSpeed = this.getEffectiveMoveSpeed();
    this.velocity = new C_ENGINE.Vector3();
    this.keys = { w: false, a: false, s: false, d: false };
    this.waypoints = [];
    this.waypointStallTime = 0;
    this.lastWaypointDist = Infinity;
    this.journeyFinalSpotId = null;
    this.pendingMeditationOnArrival = false;
    this.targetCushion = null;
    this.activeHallSeatIndex = null;
    this.targetHallCushion = null;
    this.pendingHallMeditationOnArrival = false;

    this.raycaster = new C_ENGINE.Raycaster();
    this.ndcPointer = new C_ENGINE.Vector2();
    this.destinationMarker = this.createDestinationMarker();
    this.rootGroup.add(this.destinationMarker);

    this.lastElapsed = 0;

    this.cameraController.setFollowSubjectProvider(() => {
      if (!this.selfActor?.group) return null;
      return {
        position: this.selfActor.group.position,
        posture: this.posture
      };
    });

    this.buildWanderers();
  }

  loadProfile() {
    return loadWandererProfile();
  }

  saveProfile() {
    saveWandererProfile(this.profile);
  }

  get currentPalette() {
    return WANDERER_PALETTES[this.profile.paletteIdx % WANDERER_PALETTES.length];
  }

  get isMeditatingOrHeading() {
    return this.posture === 'kneel' || this.pendingMeditationOnArrival;
  }

  isMobileViewport() {
    return window.innerWidth <= 768 || Boolean(this.camera && this.camera.aspect < 0.88);
  }

  getEffectiveMoveSpeed() {
    return this.isMobileViewport() ? this.mobileMoveSpeed : this.pcMoveSpeed;
  }

  notifyPostureChanged() {
    this.callbacks.onPostureChange?.(this.isMeditatingOrHeading);
  }

  notifySeatStateChanged() {
    this.callbacks.onSeatStateChange?.(this.getAllSeatsSnapshot());
  }

  setMultiplayerClient(client) {
    this.multiplayerClient = client;
  }

  getInitialNetworkProfile() {
    const pos = this.selfActor?.group?.position;
    return {
      name: this.profile.name,
      paletteIdx: this.profile.paletteIdx,
      x: pos ? pos.x : 0,
      z: pos ? pos.z : 1.5,
      yaw: this.selfActor?.group?.rotation?.y || 0,
      posture: this.posture,
      seatIndex: this.occupiedSeatIndex,
      hallSeatIndex: this.activeHallSeatIndex
    };
  }

  applyAssignedProfile({ name, paletteIdx }) {
    let changed = false;
    if (name && typeof name === 'string' && name !== this.profile.name) {
      this.profile.name = name;
      if (this.labelOverlay.selfLabel) {
        this.labelOverlay.applyLabelName(this.labelOverlay.selfLabel, name);
      }
      this.ensureDistinctNpcNames();
      changed = true;
    }
    if (
      Number.isInteger(paletteIdx) &&
      paletteIdx >= 0 &&
      paletteIdx < WANDERER_PALETTES.length &&
      !this.profile.userPickedPalette &&
      paletteIdx !== this.profile.paletteIdx
    ) {
      this.profile.paletteIdx = paletteIdx;
      this.saveProfile();
      if (this.selfActor) {
        applyWandererPalette(this.selfActor, this.currentPalette);
      }
      changed = true;
    }
    if (changed) {
      this.notifySeatStateChanged();
    }
  }

  publishImmediateSelfState() {
    if (!this.multiplayerClient || !this.selfActor?.group) return;
    const pos = this.selfActor.group.position;
    this.multiplayerClient.publishSelfState(
      {
        name: this.profile.name,
        paletteIdx: this.profile.paletteIdx,
        x: pos.x,
        z: pos.z,
        yaw: this.selfActor.group.rotation.y,
        posture: this.posture,
        seatIndex: this.occupiedSeatIndex,
        hallSeatIndex: this.activeHallSeatIndex
      },
      true
    );
  }

  releaseOccupiedSeat() {
    if (this.occupiedSeatIndex === null && this.activeHallSeatIndex === null) return;
    this.occupiedSeatIndex = null;
    this.activeHallSeatIndex = null;
    this.multiplayerClient?.releaseSeat();
    this.notifySeatStateChanged();
  }

  getSeatInfo(seatIndex) {
    const seat = getAnyangruCushionByIndex(seatIndex);
    if (!seat) return null;

    if (this.occupiedSeatIndex === seatIndex) {
      return {
        seat,
        status: 'mine',
        occupantName: this.profile.name,
        peerId: null,
        isKneeling: this.posture === 'kneel'
      };
    }

    for (const peer of this.remotePlayers.values()) {
      if (peer.seatIndex === seatIndex) {
        return {
          seat,
          status: 'occupied',
          occupantName: peer.name || '산사 나그네',
          peerId: peer.id,
          isKneeling: peer.posture === 'kneel'
        };
      }
    }

    return {
      seat,
      status: 'empty',
      occupantName: null,
      peerId: null,
      isKneeling: false
    };
  }

  getAllSeatsSnapshot() {
    return ANYANGRU_CUSHIONS.map((c) => this.getSeatInfo(c.index));
  }

  syncNpcVisibility() {
    const showNpcs = this.remotePlayers.size === 0;
    for (const npc of this.npcWanderers) {
      if (npc.actor?.group) {
        npc.actor.group.visible = showNpcs;
      }
      if (!showNpcs && npc.labelObj?.el) {
        npc.labelObj.el.hidden = true;
      }
    }
  }

  upsertRemotePlayer(peer) {
    if (!peer || !peer.id) return;

    const paletteIdx = Math.abs(Number(peer.paletteIdx) || 0) % WANDERER_PALETTES.length;
    const palette = WANDERER_PALETTES[paletteIdx];
    const seatIdx = Number.isInteger(peer.seatIndex) ? peer.seatIndex : null;
    const hallSeatIdx = Number.isInteger(peer.hallSeatIndex) ? peer.hallSeatIndex : null;
    const posture = peer.posture === 'kneel' ? 'kneel' : 'walk';
    const seatCushion = seatIdx !== null ? getAnyangruCushionByIndex(seatIdx) : null;
    const hallCushion = hallSeatIdx !== null ? getHallCushionByIndex(hallSeatIdx) : null;

    let targetX = Number.isFinite(peer.x) ? Number(peer.x) : 0;
    let targetZ = Number.isFinite(peer.z) ? Number(peer.z) : 1.5;
    let targetY = getGroundHeightAt(targetX, targetZ);
    let targetYaw = Number.isFinite(peer.yaw) ? Number(peer.yaw) : 0;

    if (posture === 'kneel' && seatCushion) {
      targetX = seatCushion.x;
      targetY = ANYANGRU_CONFIG.cushionWorldY;
      targetZ = seatCushion.z;
      targetYaw = 0;
    } else if (posture === 'kneel' && hallCushion) {
      targetX = hallCushion.x;
      targetY = MURYANGSUJEON_CONFIG.interior.floorY + 0.08;
      targetZ = hallCushion.z;
      targetYaw = hallCushion.yaw;
    }

    if (!this.remotePlayers.has(peer.id)) {
      const actor = C_ENGINE.createMonk({ detail: 'reduced', remote: true });
      actor.group.name = `RemoteWanderer_${peer.id}`;
      actor.group.position.set(targetX, targetY, targetZ);
      actor.group.rotation.y = targetYaw;
      this.rootGroup.add(actor.group);

      const labelObj = this.createVisitorLabelElement(peer.name || '산사 나그네', false);

      const entry = {
        id: peer.id,
        name: peer.name || '산사 나그네',
        paletteIdx,
        palette,
        actor,
        labelObj,
        posture,
        seatIndex: seatIdx,
        hallSeatIndex: hallSeatIdx,
        targetPos: new C_ENGINE.Vector3(targetX, targetY, targetZ),
        targetYaw,
        animSeed: Math.random() * 8.0,
        equipped: false
      };

      this.remotePlayers.set(peer.id, entry);

      actor.ready?.then(() => {
        if (!this.remotePlayers.has(peer.id)) return;
        equipWandererActor(actor, entry.palette, false, entry.posture);
        entry.equipped = true;
      });

      this.syncNpcVisibility();
      this.ensureDistinctNpcNames();
      this.separateSelfFromOverlap();
      this.notifySeatStateChanged();
      return;
    }

    const entry = this.remotePlayers.get(peer.id);
    const prevSeat = entry.seatIndex;
    const prevHallSeat = entry.hallSeatIndex;
    const prevPosture = entry.posture;

    if (peer.name && peer.name !== entry.name) {
      entry.name = peer.name;
      if (entry.labelObj) {
        this.labelOverlay.applyLabelName(entry.labelObj, peer.name);
      }
      this.ensureDistinctNpcNames();
    }

    if (paletteIdx !== entry.paletteIdx) {
      entry.paletteIdx = paletteIdx;
      entry.palette = palette;
      if (entry.equipped) {
        applyWandererPalette(entry.actor, palette);
      }
    }

    entry.seatIndex = seatIdx;
    entry.hallSeatIndex = hallSeatIdx;
    entry.targetPos.set(targetX, targetY, targetZ);
    entry.targetYaw = targetYaw;

    if (posture !== entry.posture) {
      entry.posture = posture;
      entry.actor.setMode(posture);
      if (posture === 'kneel' && seatCushion) {
        entry.actor.group.position.set(seatCushion.x, ANYANGRU_CONFIG.cushionWorldY, seatCushion.z);
        entry.actor.group.rotation.y = 0;
      } else if (posture === 'kneel' && hallCushion) {
        entry.actor.group.position.set(
          hallCushion.x,
          MURYANGSUJEON_CONFIG.interior.floorY + 0.08,
          hallCushion.z
        );
        entry.actor.group.rotation.y = hallCushion.yaw;
      }
    }

    if (
      prevSeat !== entry.seatIndex ||
      prevHallSeat !== entry.hallSeatIndex ||
      prevPosture !== entry.posture
    ) {
      this.notifySeatStateChanged();
    }
    this.separateSelfFromOverlap();
  }

  removeRemotePlayer(peerId) {
    const entry = this.remotePlayers.get(peerId);
    if (!entry) return;

    if (entry.actor?.group) {
      this.rootGroup.remove(entry.actor.group);
    }
    entry.actor?.destroy?.();
    entry.labelObj?.el?.remove();
    this.labelOverlay.clearIfRevealed(entry);

    this.remotePlayers.delete(peerId);
    this.syncNpcVisibility();
    this.notifySeatStateChanged();
  }

  handleRemoteAction(peerId, actionType) {
    if (actionType !== 'greet') return;
    const entry = this.remotePlayers.get(peerId);
    if (!entry || !entry.actor?.group) return;

    const now = this.lastElapsed || 0;
    if (entry.posture === 'kneel') {
      entry.actor.bow(now);
    } else {
      entry.actor.greet(now);
    }

    this.spawnGroundRipple(
      entry.actor.group.position,
      entry.palette?.markerHex || 0x98f5c4
    );
    this.revealNpcLabel(entry, 3200);
  }

  createDestinationMarker() {
    const group = new C_ENGINE.Group();
    group.name = 'WandererDestinationMarker';
    group.visible = false;

    const ringGeo = new C_ENGINE.RingGeometry(0.24, 0.33, 48);
    const ringMat = new C_ENGINE.MeshBasicMaterial({
      color: 0xffd27d,
      side: C_ENGINE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      depthWrite: false
    });
    const ringMesh = new C_ENGINE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.renderOrder = 18;
    group.add(ringMesh);

    const dotGeo = new C_ENGINE.CircleGeometry(0.095, 32);
    const dotMat = new C_ENGINE.MeshBasicMaterial({
      color: 0xfff3d1,
      side: C_ENGINE.DoubleSide,
      transparent: true,
      opacity: 0.98,
      depthWrite: false
    });
    const dotMesh = new C_ENGINE.Mesh(dotGeo, dotMat);
    dotMesh.rotation.x = -Math.PI / 2;
    dotMesh.position.y = 0.005;
    dotMesh.renderOrder = 19;
    group.add(dotMesh);

    const waveGeo = new C_ENGINE.RingGeometry(0.26, 0.31, 48);
    const waveMat = new C_ENGINE.MeshBasicMaterial({
      color: 0xffd27d,
      side: C_ENGINE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      depthWrite: false
    });
    const waveMesh = new C_ENGINE.Mesh(waveGeo, waveMat);
    waveMesh.rotation.x = -Math.PI / 2;
    waveMesh.position.y = 0.003;
    waveMesh.renderOrder = 17;
    group.add(waveMesh);

    const beamGeo = new C_ENGINE.CylinderGeometry(0.018, 0.075, 0.85, 16, 1, true);
    const beamMat = new C_ENGINE.MeshBasicMaterial({
      color: 0xffe29e,
      transparent: true,
      opacity: 0.42,
      side: C_ENGINE.DoubleSide,
      depthWrite: false,
      blending: C_ENGINE.AdditiveBlending
    });
    const beamMesh = new C_ENGINE.Mesh(beamGeo, beamMat);
    beamMesh.position.y = 0.425;
    beamMesh.renderOrder = 16;
    group.add(beamMesh);

    group.userData = {
      ringMesh,
      ringMat,
      dotMesh,
      dotMat,
      waveMesh,
      waveMat,
      beamMesh,
      beamMat
    };

    return group;
  }

  findSafeSpawnPosition(baseX, baseZ, avoidPositions = [], minClearance = 1.25) {
    const isClear = (x, z) => {
      if (isPointBlocked(x, z, 0.25)) return false;
      for (const p of avoidPositions) {
        if (Math.hypot(x - p.x, z - p.z) < minClearance) return false;
      }
      return true;
    };

    // 1. 박석길 초기 영역 내 랜덤 분산 탐색 (x: ±2.6m, z: -1.1m ~ +1.3m)
    for (let i = 0; i < 24; i++) {
      const rx = baseX + (Math.random() * 2 - 1) * 2.6;
      const rz = baseZ + (Math.random() * 2.4 - 1.1);
      if (isClear(rx, rz)) {
        return { x: rx, z: rz };
      }
    }

    // 2. 밀집 시 동심원 링 탐색으로 겹침 없는 가장 가까운 빈 자리 확보
    const startAngle = Math.random() * Math.PI * 2;
    for (let ring = 1; ring <= 4; ring++) {
      const radius = minClearance * (0.9 + ring * 0.65);
      const steps = 12;
      for (let s = 0; s < steps; s++) {
        const angle = startAngle + (s / steps) * Math.PI * 2;
        const cx = baseX + Math.cos(angle) * radius;
        const cz = baseZ + Math.sin(angle) * radius;
        if (isClear(cx, cz)) {
          return { x: cx, z: cz };
        }
      }
    }

    return { x: baseX, z: baseZ };
  }

  separateSelfFromOverlap() {
    if (this.hasUserMoved || this.posture !== 'walk' || !this.selfActor?.group) return;
    if (this.remotePlayers.size === 0) return;

    const selfPos = this.selfActor.group.position;
    const peerPositions = [];
    let isOverlapping = false;

    for (const peer of this.remotePlayers.values()) {
      const p = peer.targetPos || peer.actor?.group?.position;
      if (!p) continue;
      peerPositions.push({ x: p.x, z: p.z });
      if (Math.hypot(selfPos.x - p.x, selfPos.z - p.z) < 1.05) {
        isOverlapping = true;
      }
    }

    if (!isOverlapping) return;

    const initialSpot = WANDERER_SPOTS.buseoksa[0];
    const safe = this.findSafeSpawnPosition(
      initialSpot.pos[0],
      initialSpot.pos[2],
      peerPositions,
      1.25
    );
    const safeY = getGroundHeightAt(safe.x, safe.z);
    selfPos.set(safe.x, safeY, safe.z);
    this.publishImmediateSelfState();
  }

  buildWanderers() {
    if (this.selfActor?.group) {
      this.rootGroup.remove(this.selfActor.group);
    }
    this.npcWanderers.forEach((npc) => {
      if (npc.actor?.group) this.rootGroup.remove(npc.actor.group);
    });
    this.npcWanderers = [];
    this.waypoints = [];
    this.destinationMarker.visible = false;
    this.hasUserMoved = false;

    const spots = WANDERER_SPOTS.buseoksa;
    const initialSpot = spots[0];
    this.currentSpotId = initialSpot.id;
    this.posture = 'walk';

    // 1. 플레이어 나그네 스폰 (다중 접속자 Z-fighting 방지를 위해 박석길 영역 내 안전 분산)
    const selfActor = C_ENGINE.createMonk();
    selfActor.group.name = 'PlayerSansaWanderer';
    const spawnXZ = this.findSafeSpawnPosition(initialSpot.pos[0], initialSpot.pos[2]);
    const startY = getGroundHeightAt(spawnXZ.x, spawnXZ.z);
    selfActor.group.position.set(spawnXZ.x, startY, spawnXZ.z);
    selfActor.group.rotation.y = initialSpot.facingYaw || 0;
    this.rootGroup.add(selfActor.group);
    this.selfActor = selfActor;

    this.cameraController.setFollowOrientation(initialSpot.facingYaw || 0, 0.02, true);

    selfActor.ready.then(() => {
      equipWandererActor(selfActor, this.currentPalette, true);
    });

    // 2. 동료 산사 나그네 NPC 스폰 (PC·모바일 동일 2명)
    const maxNpcs = 2;
    const presets = FELLOW_WANDERERS_PRESETS.buseoksa.slice(0, maxNpcs);
    presets.forEach((preset, idx) => {
      const spot = spots[preset.spotIdx % spots.length] || spots[0];
      const homeX = spot.pos[0] + preset.offset[0];
      const homeZ = spot.pos[2] + preset.offset[2];
      const clamped = clampWalkableXZ(homeX, homeZ);
      const homeY = getGroundHeightAt(clamped.x, clamped.z);

      const npcActor = C_ENGINE.createMonk({ detail: 'reduced', remote: true });
      npcActor.group.position.set(clamped.x, homeY, clamped.z);
      npcActor.group.rotation.y = spot.facingYaw || 0;
      this.rootGroup.add(npcActor.group);

      const palette = WANDERER_PALETTES[preset.paletteIdx % WANDERER_PALETTES.length];
      npcActor.ready.then(() => {
        equipWandererActor(npcActor, palette, false);
        // 고폴리곤(19.4만 삼각형) NPC의 실시간 그림자 패스 비활성화로 GPU 부하 대폭 절감
        npcActor.group.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = false;
            obj.receiveShadow = false;
          }
        });
      });

      const usedNames = new Set([this.profile.name, ...this.npcWanderers.map((n) => n.name)]);
      const npcName = pickUniqueHoName(usedNames, preset.name);

      this.npcWanderers.push({
        name: npcName,
        actor: npcActor,
        palette,
        homePos: new C_ENGINE.Vector3(clamped.x, homeY, clamped.z),
        targetPos: new C_ENGINE.Vector3(clamped.x, homeY, clamped.z),
        patrolRadius: preset.patrolRadius || 1.8,
        seed: preset.seed || 1.0,
        nextMoveTime: 2.5 + Math.random() * 4.0,
        speed: 1.15
      });
    });

    this.initVisitorLabels();
    this.notifyPostureChanged();
  }

  ensureDistinctNpcNames() {
    if (!this.npcWanderers || this.npcWanderers.length === 0) return;
    const used = new Set();
    if (this.profile?.name) used.add(this.profile.name);
    for (const peer of this.remotePlayers.values()) {
      if (peer?.name) used.add(peer.name);
    }

    for (const npc of this.npcWanderers) {
      if (!npc) continue;
      if (!npc.name || used.has(npc.name)) {
        const nextName = pickUniqueHoName(used, '');
        npc.name = nextName;
        if (npc.labelObj) {
          this.labelOverlay.applyLabelName(npc.labelObj, nextName);
        }
      }
      used.add(npc.name);
    }
  }

  createVisitorLabelElement(nameText, isSelf) {
    return this.labelOverlay.createLabelElement(nameText, isSelf);
  }

  initVisitorLabels() {
    this.labelOverlay.reset(this.profile.name, this.npcWanderers, this.remotePlayers);
  }

  revealNpcLabel(npc, durationMs = 3000) {
    if (!npc) return;
    this.labelOverlay.reveal(npc, durationMs);
    this.updateVisitorLabels();
  }

  updateVisitorLabels() {
    this.labelOverlay.update({
      selfActor: this.selfActor,
      selfName: this.profile.name,
      selfKneeling: this.posture === 'kneel',
      npcWanderers: this.npcWanderers,
      remotePlayers: this.remotePlayers
    });
  }

  pickNpcWandererAtClient(clientX, clientY) {
    const canvas = this.sceneManager.renderer?.domElement;
    if (!canvas) return null;

    const candidates = [...this.remotePlayers.values(), ...this.npcWanderers];
    if (candidates.length === 0) return null;

    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this.ndcPointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndcPointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndcPointer, this.camera);

    const ray = this.raycaster.ray;
    let bestNpc = null;
    let bestDist = Infinity;

    for (const npc of candidates) {
      const grp = npc.actor?.group;
      if (!grp || !grp.visible) continue;

      const basePos = grp.position;
      const toCamDist = this.camera.position.distanceTo(basePos);
      if (toCamDist > 56) continue;

      for (const sampleH of [0.45, 0.95, 1.42]) {
        const center = new C_ENGINE.Vector3(basePos.x, basePos.y + sampleH, basePos.z);
        const distSq = ray.distanceSqToPoint(center);
        const hitRadius = sampleH > 1.25 ? 0.56 : 0.48;
        if (distSq <= hitRadius * hitRadius && toCamDist < bestDist) {
          bestDist = toCamDist;
          bestNpc = npc;
        }
      }
    }

    return bestNpc;
  }

  spawnScreenTapRipple(clientX, clientY) {
    this.labelOverlay.spawnTapRipple(clientX, clientY);
  }

  /**
   * 자신(excludeActor)을 제외한 현재 표시 중인 다른 나그네(원격 접속자·동료 NPC·플레이어)의 원형 충돌 목록 반환
   */
  getOtherCharacterObstacles(excludeActor = null, radius = 0.62) {
    const obstacles = [];
    if (this.selfActor && this.selfActor !== excludeActor && this.selfActor.group?.visible !== false) {
      const p = this.selfActor.group.position;
      obstacles.push({ x: p.x, z: p.z, r: radius });
    }
    for (const peer of this.remotePlayers.values()) {
      if (!peer.actor || peer.actor === excludeActor || peer.actor.group?.visible === false) continue;
      const p = peer.actor.group.position;
      obstacles.push({ x: p.x, z: p.z, r: radius });
    }
    if (this.remotePlayers.size === 0) {
      for (const npc of this.npcWanderers) {
        if (!npc.actor || npc.actor === excludeActor || !npc.actor.group?.visible) continue;
        const p = npc.actor.group.position;
        obstacles.push({ x: p.x, z: p.z, r: radius });
      }
    }
    return obstacles;
  }

  /**
   * 앞쪽 또는 근접한 다른 나그네를 크게 돌아가지 않고 바로 옆 열린 공간으로 자연스럽게 비켜 지나가도록 조향 보정
   */
  applyPersonAvoidanceSteering(posX, posZ, moveX, moveZ, obstacles, allowedSeats = null) {
    if (!obstacles || obstacles.length === 0) return { x: moveX, z: moveZ };
    const spd = Math.hypot(moveX, moveZ);
    if (spd < 0.01) return { x: moveX, z: moveZ };

    const dirX = moveX / spd;
    const dirZ = moveZ / spd;
    let steerX = 0;
    let steerZ = 0;

    const br = YEONHWAJI_CONFIG.bridge;
    const onBridgeNow =
      posX >= br.passMinX &&
      posX <= br.passMaxX &&
      posZ >= (br.pondPassMinZ ?? br.minZ) &&
      posZ <= (br.pondPassMaxZ ?? br.maxZ);

    for (const o of obstacles) {
      const rx = posX - o.x;
      const rz = posZ - o.z;
      const dist = Math.hypot(rx, rz);
      const avoidR = o.r + (onBridgeNow ? 0.24 : 0.42);
      if (dist >= avoidR) continue;

      // 내 위치 -> 상대방 방향 벡터
      const toX = -rx;
      const toZ = -rz;
      const forwardProj = toX * dirX + toZ * dirZ;
      if (forwardProj < -0.12 && dist > o.r) continue;

      const t = Math.max(0, Math.min(1, (avoidR - dist) / Math.max(0.05, avoidR - o.r * 0.85)));
      const weight = t * t;

      // 좁은 청풍교 위에서는 뒤로 밀리지 않고 다리 폭(Z축) 안에서만 부드럽게 비켜 지나감
      if (onBridgeNow) {
        const zSign = posZ >= o.z ? 1 : -1;
        const canShift =
          zSign > 0 ? posZ < br.maxZ - 0.14 : posZ > br.minZ + 0.14;
        const finalZSign = canShift ? zSign : -zSign;
        steerZ += finalZSign * spd * weight * 0.65;
        continue;
      }

      // 진행 방향 기준 좌/우 측면 회피 벡터 산출 후 벽·기둥이 없는 열린 방향 우선 선택
      const cross = dirX * toZ - dirZ * toX;
      let sideSign = cross >= 0 ? 1 : -1;
      const candAX = sideSign * dirZ;
      const candAZ = -sideSign * dirX;
      const probeDist = o.r + 0.14;
      const blockedA = isPointBlocked(
        o.x + candAX * probeDist,
        o.z + candAZ * probeDist,
        0.06,
        allowedSeats
      );
      if (blockedA) {
        const blockedB = isPointBlocked(
          o.x - candAX * probeDist,
          o.z - candAZ * probeDist,
          0.06,
          allowedSeats
        );
        if (!blockedB) {
          sideSign = -sideSign;
        }
      }

      const sideX = sideSign * dirZ;
      const sideZ = -sideSign * dirX;

      // 바로 옆으로 스치듯 지나가는 최소 우회(tangential) + 근접 밀어냄(radial)
      const radX = dist > 0.001 ? rx / dist : sideX;
      const radZ = dist > 0.001 ? rz / dist : sideZ;

      steerX += (sideX * 1.05 + radX * 0.45) * spd * weight;
      steerZ += (sideZ * 1.05 + radZ * 0.45) * spd * weight;
    }

    if (steerX === 0 && steerZ === 0) return { x: moveX, z: moveZ };

    const outX = moveX + steerX;
    const outZ = moveZ + steerZ;
    const outLen = Math.hypot(outX, outZ);
    if (outLen < 0.001) return { x: moveX, z: moveZ };

    return {
      x: (outX / outLen) * spd,
      z: (outZ / outLen) * spd
    };
  }

  startJourneyToPoint(targetVec, spotId = null, toastMessage = null, meditateOnArrival = false) {
    if (!this.selfActor) return;
    this.hasUserMoved = true;

    if (!meditateOnArrival) {
      this.pendingHallMeditationOnArrival = false;
      this.targetHallCushion = null;
      if (this.occupiedSeatIndex !== null || this.activeHallSeatIndex !== null) {
        this.targetCushion = null;
        this.releaseOccupiedSeat();
        this.publishImmediateSelfState();
      }
    }

    const allowedSeatKey =
      this.pendingHallMeditationOnArrival && this.targetHallCushion
        ? `hall:${this.targetHallCushion.index}`
        : meditateOnArrival && this.targetCushion
          ? this.targetCushion.index
          : null;
    const otherPeople = this.getOtherCharacterObstacles(this.selfActor);
    this.waypoints = buildWalkPath(
      this.selfActor.group.position,
      targetVec,
      allowedSeatKey,
      otherPeople
    );
    this.waypointStallTime = 0;
    this.lastWaypointDist = Infinity;
    this.journeyFinalSpotId = spotId;
    this.pendingMeditationOnArrival = meditateOnArrival;
    this.cameraController.returnToFollow();

    if (this.posture !== 'walk') {
      this.posture = 'walk';
      this.selfActor.setMode('walk');
      this.callbacks.onBreathingToggle?.(false);
      this.publishImmediateSelfState();
    }
    this.notifyPostureChanged();

    const finalDest = this.waypoints[this.waypoints.length - 1];
    if (finalDest) {
      this.destinationMarker.position.set(finalDest.x, finalDest.y + 0.035, finalDest.z);
      this.destinationMarker.visible = true;

      const hex = this.currentPalette.markerHex || 0xffd27d;
      const { ringMat, waveMat } = this.destinationMarker.userData;
      if (ringMat) ringMat.color.setHex(hex);
      if (waveMat) waveMat.color.setHex(hex);
    }

    if (spotId) {
      this.currentSpotId = spotId;
    }

    if (toastMessage) {
      this.callbacks.onToast?.(toastMessage);
    }
  }

  handleGroundClick(clientX, clientY) {
    const canvas = this.sceneManager.renderer?.domElement;
    if (!canvas) return;

    const clickedNpc = this.pickNpcWandererAtClient(clientX, clientY);
    if (clickedNpc) {
      this.revealNpcLabel(clickedNpc, 3000);
      return;
    }

    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    this.ndcPointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndcPointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndcPointer, this.camera);

    // 초고속 해석적(Analytical) 다층 지면 평면 교차 검사 (수백만 삼각형 CPU 레이캐스팅 완전 제거)
    const ray = this.raycaster.ray;
    let hitPoint = null;
    if (Math.abs(ray.direction.y) > 0.001) {
      let bestT = Infinity;
      const testPlane = (planeY, boundsCheck) => {
        const t = (planeY - ray.origin.y) / ray.direction.y;
        if (t <= 0.1 || t >= 95 || t >= bestT) return;
        const hx = ray.origin.x + ray.direction.x * t;
        const hz = ray.origin.z + ray.direction.z * t;
        if (!boundsCheck || boundsCheck(hx, hz)) {
          bestT = t;
          hitPoint = new C_ENGINE.Vector3(hx, planeY, hz);
        }
      };

      // 1) 차경루 누각 마루 (worldDeckY = 0.08)
      const anyangruHalfW = COURTYARD_CONFIG.walkBounds.anyangruHalfX;
      testPlane(ANYANGRU_CONFIG.worldDeckY, (x, z) =>
        Math.abs(x) <= anyangruHalfW && z >= -23.5 && z <= -15.2
      );
      // 2) 청풍사 본전 기단·실내 마루 (y = 0.20)
      testPlane(MURYANGSUJEON_CONFIG.verandaY, (x, z) =>
        x >= MURYANGSUJEON_CONFIG.stylobateMinX &&
        x <= MURYANGSUJEON_CONFIG.stylobateMaxX &&
        z >= MURYANGSUJEON_CONFIG.stylobateMinZ &&
        z <= MURYANGSUJEON_CONFIG.stylobateMaxZ
      );
      // 3) 동쪽 연화지 청풍교 곡면 아치 정밀 교차 검사 (getCheongpungBridgeY 곡률 반영)
      const br = YEONHWAJI_CONFIG.bridge;
      const tLow = (-0.82 - ray.origin.y) / ray.direction.y;
      const tHigh = (0.45 - ray.origin.y) / ray.direction.y;
      const tStart = Math.max(0.1, Math.min(tLow, tHigh));
      const tEnd = Math.min(95, Math.max(tLow, tHigh));
      if (tEnd > tStart && tStart < bestT) {
        const samples = 14;
        let prevT = tStart;
        let prevDiff = null;
        for (let s = 0; s <= samples; s++) {
          const ts = tStart + ((tEnd - tStart) * s) / samples;
          const rx = ray.origin.x + ray.direction.x * ts;
          const ry = ray.origin.y + ray.direction.y * ts;
          const rz = ray.origin.z + ray.direction.z * ts;
          const diff = ry - getCheongpungBridgeY(rx);
          if (
            prevDiff !== null &&
            ((prevDiff >= 0 && diff <= 0) || (prevDiff <= 0 && diff >= 0))
          ) {
            const frac = Math.abs(prevDiff) / (Math.abs(prevDiff) + Math.abs(diff) + 1e-6);
            const hitT = prevT + (ts - prevT) * frac;
            if (hitT > 0.1 && hitT < bestT) {
              const hx = ray.origin.x + ray.direction.x * hitT;
              const hz = ray.origin.z + ray.direction.z * hitT;
              if (
                hx >= br.passMinX &&
                hx <= br.passMaxX &&
                hz >= br.deckMinZ &&
                hz <= br.deckMaxZ
              ) {
                bestT = hitT;
                hitPoint = new C_ENGINE.Vector3(hx, getCheongpungBridgeY(hx), hz);
              }
            }
            break;
          }
          prevT = ts;
          prevDiff = diff;
        }
      }
      // 4) 기본 마당·정원 지면 (y = -0.78)
      testPlane(COURTYARD_CONFIG.groundY, null);
    }

    if (!hitPoint) return;

    const otherPeople = this.getOtherCharacterObstacles(this.selfActor);
    const clamped = clampWalkableXZ(hitPoint.x, hitPoint.z, null, null, null, otherPeople);
    const groundY = getGroundHeightAt(clamped.x, clamped.z);
    const finalTarget = new C_ENGINE.Vector3(clamped.x, groundY, clamped.z);

    this.startJourneyToPoint(finalTarget, null, null, false);
  }

  setMoveKey(key, pressed) {
    if (!(key in this.keys)) return;
    const wasPressed = this.keys[key];
    this.keys[key] = pressed;
    if (pressed && !wasPressed) {
      this.cancelPointJourney();
    }
  }

  cancelPointJourney() {
    this.waypoints = [];
    this.pendingMeditationOnArrival = false;
    this.targetCushion = null;
    this.targetHallCushion = null;
    this.pendingHallMeditationOnArrival = false;
    this.destinationMarker.visible = false;
    this.cameraController.returnToFollow();
    document.body.classList.remove('wanderer-walking');

    let changed = false;
    if (this.occupiedSeatIndex !== null || this.activeHallSeatIndex !== null) {
      this.releaseOccupiedSeat();
      changed = true;
    }

    if (this.posture !== 'walk' && this.selfActor) {
      this.posture = 'walk';
      this.selfActor.setMode('walk');
      this.callbacks.onBreathingToggle?.(false);
      changed = true;
    }

    if (changed) {
      this.publishImmediateSelfState();
    }
    this.notifyPostureChanged();
  }

  triggerGreeting() {
    if (!this.selfActor) return;
    const now = this.lastElapsed || 0;
    this._seatRequestSeq = (this._seatRequestSeq || 0) + 1;

    if (
      this.posture !== 'kneel' &&
      (this.occupiedSeatIndex !== null || this.activeHallSeatIndex !== null)
    ) {
      this.targetCushion = null;
      this.pendingHallMeditationOnArrival = false;
      this.targetHallCushion = null;
      this.releaseOccupiedSeat();
      this.publishImmediateSelfState();
    } else if (this.posture !== 'kneel') {
      this.pendingHallMeditationOnArrival = false;
      this.targetHallCushion = null;
    }

    this.waypoints = [];
    this.pendingMeditationOnArrival = false;
    this.destinationMarker.visible = false;
    this.keys.w = false;
    this.keys.a = false;
    this.keys.s = false;
    this.keys.d = false;
    this.velocity.set(0, 0, 0);
    document.body.classList.remove('wanderer-walking');
    this.notifyPostureChanged();

    if (this.posture === 'kneel') {
      this.selfActor.bow(now);
    } else {
      this.selfActor.update(now, 0.016, 0);
      this.selfActor.greet(now);
    }

    this.spawnGroundRipple(
      this.selfActor.group.position,
      this.currentPalette.markerHex || 0xffd27d
    );

    this.multiplayerClient?.sendAction('greet', {
      posture: this.posture
    });

    if (this.remotePlayers.size === 0) {
      this.npcWanderers.forEach((npc, idx) => {
        setTimeout(() => {
          if (!npc.actor || !npc.actor.group?.visible) return;
          npc.actor.greet((this.lastElapsed || 0) + 0.35);
          this.spawnGroundRipple(npc.actor.group.position, 0x98f5c4);
        }, 360 + idx * 280);
      });
    }
  }

  enterAnyangruMeditation() {
    if (!this.selfActor) return;
    this.pendingMeditationOnArrival = false;
    this.waypoints = [];
    this.destinationMarker.visible = false;
    this.posture = 'kneel';

    const selfPos = this.selfActor.group.position;
    const assignedCushion = getAnyangruCushionByIndex(this.occupiedSeatIndex);
    const fallbackCushion = findNearestAnyangruCushion(selfPos.x, selfPos.z).cushion;
    const targetCushion = this.targetCushion || assignedCushion || fallbackCushion;
    this.targetCushion = null;
    this.occupiedSeatIndex = targetCushion.index;

    this.seatGlideTarget = {
      x: targetCushion.x,
      y: ANYANGRU_CONFIG.cushionWorldY,
      z: targetCushion.z,
      yaw: 0.0
    };
    this.cameraController.setFollowOrientation(0.0, 0.04, false);
    this.selfActor.setMode('kneel');
    this.spawnGroundRipple(
      this.selfActor.group.position,
      this.currentPalette.markerHex || 0xffd27d
    );
    this.callbacks.onBreathingToggle?.(true);
    this.notifySeatStateChanged();
    this.notifyPostureChanged();
    this.publishImmediateSelfState();
  }

  standUpFromMeditation() {
    if (!this.selfActor) return;
    this.pendingMeditationOnArrival = false;
    this.targetCushion = null;
    this.targetHallCushion = null;
    this.pendingHallMeditationOnArrival = false;
    this.seatGlideTarget = null;
    this.waypoints = [];
    this.destinationMarker.visible = false;
    this.releaseOccupiedSeat();

    if (this.posture !== 'walk') {
      this.posture = 'walk';
      this.selfActor.setMode('walk');
      this.callbacks.onBreathingToggle?.(false);
    }

    this.notifyPostureChanged();
    this.publishImmediateSelfState();
  }

  getIndoorSeatInfo(hallSeatIndex) {
    const seat = getHallCushionByIndex(hallSeatIndex);
    if (!seat) return { status: 'empty', seat: null, occupantName: null, peerId: null, isKneeling: false };

    const isMine =
      this.activeHallSeatIndex === hallSeatIndex ||
      (this.pendingHallMeditationOnArrival && this.targetHallCushion?.index === hallSeatIndex);
    if (isMine) {
      return {
        seat,
        status: 'mine',
        occupantName: this.profile.name,
        peerId: null,
        isKneeling: this.posture === 'kneel'
      };
    }

    for (const peer of this.remotePlayers.values()) {
      if (peer.hallSeatIndex === hallSeatIndex) {
        return {
          seat,
          status: 'occupied',
          occupantName: peer.name || '산사 나그네',
          peerId: peer.id,
          isKneeling: peer.posture === 'kneel'
        };
      }
    }

    return {
      seat,
      status: 'empty',
      occupantName: null,
      peerId: null,
      isKneeling: false
    };
  }

  enterHallMeditation() {
    if (!this.selfActor || !this.targetHallCushion) return;
    const cushion = this.targetHallCushion;
    this.pendingHallMeditationOnArrival = false;
    this.pendingMeditationOnArrival = false;
    this.waypoints = [];
    this.destinationMarker.visible = false;
    this.posture = 'kneel';
    this.activeHallSeatIndex = cushion.index;

    const sitY = MURYANGSUJEON_CONFIG.interior.floorY + 0.08;
    this.seatGlideTarget = {
      x: cushion.x,
      y: sitY,
      z: cushion.z,
      yaw: cushion.yaw
    };
    this.cameraController.setFollowOrientation(cushion.yaw, 0.06, false);
    this.selfActor.setMode('kneel');
    this.spawnGroundRipple(
      this.selfActor.group.position,
      this.currentPalette.markerHex || 0xffd27d
    );
    this.callbacks.onBreathingToggle?.(true);
    this.notifySeatStateChanged();
    this.notifyPostureChanged();
    this.publishImmediateSelfState();
  }

  async sitAtHallCushion(hallSeatIndex) {
    if (!this.selfActor) return false;
    const cushion = getHallCushionByIndex(hallSeatIndex);
    if (!cushion) return false;

    if (
      (this.posture === 'kneel' && this.activeHallSeatIndex === hallSeatIndex) ||
      (this.pendingHallMeditationOnArrival && this.targetHallCushion?.index === hallSeatIndex)
    ) {
      this.standUpFromMeditation();
      return true;
    }

    const seatInfo = this.getIndoorSeatInfo(hallSeatIndex);
    if (seatInfo?.status === 'occupied') {
      if (seatInfo.peerId && this.remotePlayers.has(seatInfo.peerId)) {
        this.revealNpcLabel(this.remotePlayers.get(seatInfo.peerId), 3200);
      }
      this.callbacks.onToast?.(
        `🙏 이미 '${seatInfo.occupantName}'님이 명상 중인 자리입니다. 다른 방석을 선택해 주세요.`
      );
      return false;
    }

    if (this.seatRequestInFlight) return false;
    this.seatRequestInFlight = true;
    const reqSeq = (this._seatRequestSeq = (this._seatRequestSeq || 0) + 1);

    const selfPos = this.selfActor.group.position;
    let res;
    try {
      if (this.multiplayerClient) {
        res = await this.multiplayerClient.requestSeat({
          zone: 'hall',
          mode: 'manual',
          seatIndex: hallSeatIndex,
          x: selfPos.x,
          z: selfPos.z
        });
      } else {
        res = { ok: true, zone: 'hall', seatIndex: hallSeatIndex, hallSeatIndex };
      }
    } finally {
      this.seatRequestInFlight = false;
    }

    if (reqSeq !== this._seatRequestSeq) {
      if (res?.ok && this.multiplayerClient) {
        this.multiplayerClient.releaseSeat();
      }
      return false;
    }

    if (!res?.ok) {
      if (res?.reason === 'occupied') {
        this.callbacks.onToast?.(
          `🙏 방금 '${res.occupantName || '다른 나그네'}'님이 먼저 앉은 자리입니다. 다른 방석을 선택해 주세요.`
        );
      } else {
        this.callbacks.onToast?.('🙏 선택한 방석에 앉을 수 없습니다.');
      }
      this.notifySeatStateChanged();
      return false;
    }

    this.occupiedSeatIndex = null;
    this.targetCushion = null;
    this.pendingMeditationOnArrival = false;
    this.targetHallCushion = cushion;
    this.pendingHallMeditationOnArrival = true;
    this.activeHallSeatIndex = cushion.index;
    this.notifySeatStateChanged();
    this.publishImmediateSelfState();

    const dist = Math.hypot(selfPos.x - cushion.x, selfPos.z - cushion.z);
    if (dist <= 0.48) {
      this.enterHallMeditation();
    } else {
      const targetVec = new C_ENGINE.Vector3(
        cushion.x,
        MURYANGSUJEON_CONFIG.interior.floorY + 0.08,
        cushion.z
      );
      this.startJourneyToPoint(targetVec, null, null, true);
    }
    return true;
  }

  async sitAtAutoHallSeat() {
    if (!this.selfActor || this.seatRequestInFlight) return false;
    this.seatRequestInFlight = true;
    const reqSeq = (this._seatRequestSeq = (this._seatRequestSeq || 0) + 1);

    const selfPos = this.selfActor.group.position;
    let res;
    try {
      if (this.multiplayerClient) {
        res = await this.multiplayerClient.requestSeat({
          zone: 'hall',
          mode: 'auto',
          x: selfPos.x,
          z: selfPos.z
        });
      } else {
        const { cushion } = selectNearestHallCushion(selfPos.x, selfPos.z, new Set());
        res = cushion
          ? { ok: true, zone: 'hall', seatIndex: cushion.index, hallSeatIndex: cushion.index }
          : { ok: false, reason: 'full' };
      }
    } finally {
      this.seatRequestInFlight = false;
    }

    if (reqSeq !== this._seatRequestSeq) {
      if (res?.ok && this.multiplayerClient) {
        this.multiplayerClient.releaseSeat();
      }
      return false;
    }

    if (!res?.ok) {
      this.callbacks.onToast?.('🙏 실내 방석이 모두 차 있습니다. 차경루 방석을 이용해 주세요.');
      return false;
    }

    const hallIdx = Number.isInteger(res.hallSeatIndex) ? res.hallSeatIndex : res.seatIndex;
    const cushion = getHallCushionByIndex(hallIdx);
    if (!cushion) return false;

    this.occupiedSeatIndex = null;
    this.targetCushion = null;
    this.pendingMeditationOnArrival = false;
    this.targetHallCushion = cushion;
    this.pendingHallMeditationOnArrival = true;
    this.activeHallSeatIndex = cushion.index;
    this.notifySeatStateChanged();
    this.publishImmediateSelfState();

    const dist = Math.hypot(selfPos.x - cushion.x, selfPos.z - cushion.z);
    if (dist <= 0.48) {
      this.enterHallMeditation();
    } else {
      const targetVec = new C_ENGINE.Vector3(
        cushion.x,
        MURYANGSUJEON_CONFIG.interior.floorY + 0.08,
        cushion.z
      );
      this.startJourneyToPoint(targetVec, null, null, true);
    }
    return true;
  }

  async sitAtAutoSeat() {
    if (!this.selfActor || this.seatRequestInFlight) return false;
    this.seatRequestInFlight = true;
    const reqSeq = (this._seatRequestSeq = (this._seatRequestSeq || 0) + 1);

    const selfPos = this.selfActor.group.position;
    let res;
    try {
      if (this.multiplayerClient) {
        res = await this.multiplayerClient.requestSeat({
          zone: 'anyangru',
          mode: 'auto',
          x: selfPos.x,
          z: selfPos.z
        });
      } else {
        const { cushion } = selectPriorityAnyangruCushion(selfPos.x, selfPos.z, new Set());
        res = cushion ? { ok: true, zone: 'anyangru', seatIndex: cushion.index } : { ok: false, reason: 'full' };
      }
    } finally {
      this.seatRequestInFlight = false;
    }

    if (reqSeq !== this._seatRequestSeq) {
      if (res?.ok && this.multiplayerClient) {
        this.multiplayerClient.releaseSeat();
      }
      return false;
    }

    if (!res?.ok) {
      return false;
    }

    // 차경루 21석이 모두 차서 청풍사 실내 빈 방석이 자동 배정된 경우
    if (res.zone === 'hall') {
      const hallIdx = Number.isInteger(res.hallSeatIndex) ? res.hallSeatIndex : res.seatIndex;
      const hallCushion = getHallCushionByIndex(hallIdx);
      if (!hallCushion) return false;

      this.occupiedSeatIndex = null;
      this.targetCushion = null;
      this.pendingMeditationOnArrival = false;
      this.targetHallCushion = hallCushion;
      this.pendingHallMeditationOnArrival = true;
      this.activeHallSeatIndex = hallCushion.index;
      this.notifySeatStateChanged();
      this.publishImmediateSelfState();

      const dist = Math.hypot(selfPos.x - hallCushion.x, selfPos.z - hallCushion.z);
      if (dist <= 0.48) {
        this.enterHallMeditation();
      } else {
        const targetVec = new C_ENGINE.Vector3(
          hallCushion.x,
          MURYANGSUJEON_CONFIG.interior.floorY + 0.08,
          hallCushion.z
        );
        this.startJourneyToPoint(targetVec, null, null, true);
      }
      return true;
    }

    const cushion = getAnyangruCushionByIndex(res.seatIndex);
    if (!cushion) return false;

    if (this.posture === 'kneel' && this.occupiedSeatIndex === cushion.index) {
      return true;
    }

    this.pendingHallMeditationOnArrival = false;
    this.targetHallCushion = null;
    this.activeHallSeatIndex = null;
    this.occupiedSeatIndex = cushion.index;
    this.targetCushion = cushion;
    this.notifySeatStateChanged();
    this.publishImmediateSelfState();

    const dist = Math.hypot(selfPos.x - cushion.x, selfPos.z - cushion.z);
    if (dist <= 0.48) {
      this.enterAnyangruMeditation();
    } else {
      const cushionTarget = new C_ENGINE.Vector3(
        cushion.x,
        ANYANGRU_CONFIG.cushionWorldY,
        cushion.z
      );
      this.startJourneyToPoint(cushionTarget, 'anyangnu_cushion', null, true);
    }

    return true;
  }

  async sitAtSpecificSeat(seatIndex) {
    const cushion = getAnyangruCushionByIndex(seatIndex);
    if (!cushion || !this.selfActor) return false;

    // 이미 내가 앉아 있거나 이동 중인 방석을 다시 누르면 자리에서 일어섬
    if (this.occupiedSeatIndex === seatIndex && this.isMeditatingOrHeading) {
      this.standUpFromMeditation();
      return true;
    }

    const seatInfo = this.getSeatInfo(seatIndex);
    if (seatInfo?.status === 'occupied') {
      if (seatInfo.peerId && this.remotePlayers.has(seatInfo.peerId)) {
        this.revealNpcLabel(this.remotePlayers.get(seatInfo.peerId), 3200);
      }
      this.callbacks.onToast?.(
        `🙏 이미 '${seatInfo.occupantName}'님이 명상 중인 자리입니다. 다른 방석을 선택해 주세요.`
      );
      return false;
    }

    if (this.seatRequestInFlight) return false;
    this.seatRequestInFlight = true;
    const reqSeq = (this._seatRequestSeq = (this._seatRequestSeq || 0) + 1);

    const selfPos = this.selfActor.group.position;
    let res;
    try {
      if (this.multiplayerClient) {
        res = await this.multiplayerClient.requestSeat({
          mode: 'manual',
          seatIndex,
          x: selfPos.x,
          z: selfPos.z
        });
      } else {
        res = { ok: true, seatIndex };
      }
    } finally {
      this.seatRequestInFlight = false;
    }

    if (reqSeq !== this._seatRequestSeq) {
      if (res?.ok && this.multiplayerClient) {
        this.multiplayerClient.releaseSeat();
      }
      return false;
    }

    if (!res?.ok) {
      if (res?.reason === 'occupied') {
        this.callbacks.onToast?.(
          `🙏 방금 '${res.occupantName || '다른 나그네'}'님이 먼저 앉은 자리입니다. 다른 방석을 선택해 주세요.`
        );
      } else {
        this.callbacks.onToast?.('🙏 선택한 방석에 앉을 수 없습니다.');
      }
      this.notifySeatStateChanged();
      return false;
    }

    this.pendingHallMeditationOnArrival = false;
    this.targetHallCushion = null;
    this.activeHallSeatIndex = null;
    this.occupiedSeatIndex = cushion.index;
    this.targetCushion = cushion;
    this.notifySeatStateChanged();
    this.publishImmediateSelfState();

    const dist = Math.hypot(selfPos.x - cushion.x, selfPos.z - cushion.z);
    if (dist <= 0.48) {
      this.enterAnyangruMeditation();
    } else {
      const cushionTarget = new C_ENGINE.Vector3(
        cushion.x,
        ANYANGRU_CONFIG.cushionWorldY,
        cushion.z
      );
      this.startJourneyToPoint(cushionTarget, 'anyangnu_cushion', null, true);
    }

    return true;
  }

  togglePosture() {
    if (!this.selfActor) return;

    if (
      this.posture === 'kneel' ||
      this.pendingMeditationOnArrival ||
      this.pendingHallMeditationOnArrival
    ) {
      this.standUpFromMeditation();
      return;
    }

    // 캐릭터가 청풍사 실내에 있을 때는 가장 가까운 빈 실내 방석에 앉아 명상하기
    const selfPos = this.selfActor.group.position;
    const hallInt = MURYANGSUJEON_CONFIG.interior;
    if (
      hallInt &&
      selfPos.x >= hallInt.minX - 0.5 &&
      selfPos.x <= hallInt.maxX + 0.5 &&
      selfPos.z >= hallInt.thresholdStartZ &&
      selfPos.z <= hallInt.maxZ + 0.5 &&
      Array.isArray(hallInt.cushions) &&
      hallInt.cushions.length > 0
    ) {
      this.sitAtAutoHallSeat();
      return;
    }

    this.sitAtAutoSeat();
  }

  cyclePalette() {
    this.profile.paletteIdx = (this.profile.paletteIdx + 1) % WANDERER_PALETTES.length;
    this.profile.userPickedPalette = true;
    this.saveProfile();

    if (this.selfActor) {
      applyWandererPalette(this.selfActor, this.currentPalette);
      this.spawnGroundRipple(this.selfActor.group.position, this.currentPalette.markerHex);
    }

    this.publishImmediateSelfState();
    this.callbacks.onToast?.(`🎋 '${this.currentPalette.fullName}' 차림으로 갈아입었습니다.`);
  }

  spawnGroundRipple(pos, colorHex = 0xffd27d) {
    const mat = new C_ENGINE.MeshBasicMaterial({
      color: colorHex,
      side: C_ENGINE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    });
    const mesh = new C_ENGINE.Mesh(this.sharedRippleGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, pos.y + 0.04, pos.z);
    this.rootGroup.add(mesh);
    this.greetingRipples.push({ mesh, mat, age: 0, duration: 1.25 });
  }

  updateFrame(elapsed, dt) {
    this.lastElapsed = elapsed;
    if (!this.selfActor || !this.selfActor.group) return;

    const selfPos = this.selfActor.group.position;
    const isMobileScreen = this.isMobileViewport();
    const activeMoveSpeed = this.getEffectiveMoveSpeed();
    this.moveSpeed = activeMoveSpeed;
    const speedScale = activeMoveSpeed / this.mobileMoveSpeed;

    // 1. WASD 또는 클릭 목적지 경로 기반 이동 속도 산출
    let moveX = 0;
    let moveZ = 0;
    const forwardInput = (this.keys.w ? 1 : 0) - (this.keys.s ? 1 : 0);
    const strafeInput = (this.keys.d ? 1 : 0) - (this.keys.a ? 1 : 0);

    const selfPersonObstacles = this.getOtherCharacterObstacles(this.selfActor);

    if (forwardInput !== 0 || strafeInput !== 0) {
      this.hasUserMoved = true;
      const yaw = this.cameraController.yaw;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);

      moveX = fwdX * forwardInput + rightX * strafeInput;
      moveZ = fwdZ * forwardInput + rightZ * strafeInput;
      const len = Math.hypot(moveX, moveZ) || 1;
      moveX = (moveX / len) * activeMoveSpeed;
      moveZ = (moveZ / len) * activeMoveSpeed;
    } else if (this.waypoints.length > 0 && this.posture === 'walk') {
      const target = this.waypoints[0];
      const dx = target.x - selfPos.x;
      const dz = target.z - selfPos.z;
      const distSq = dx * dx + dz * dz;

      // 최종 목적지 바로 위에 다른 사람이 서 있는 경우 맴돌지 않고 옆에서 자연스럽게 멈춤
      const finalOccupied =
        this.waypoints.length === 1 &&
        !this.pendingMeditationOnArrival &&
        !this.pendingHallMeditationOnArrival &&
        selfPersonObstacles.some(
          (o) =>
            Math.hypot(target.x - o.x, target.z - o.z) < o.r * 0.92 &&
            Math.hypot(selfPos.x - o.x, selfPos.z - o.z) <= o.r + 0.16
        );

      const distNow = Math.sqrt(distSq);
      if (distNow < this.lastWaypointDist - 0.015) {
        this.lastWaypointDist = distNow;
        this.waypointStallTime = 0;
      } else {
        this.waypointStallTime += dt;
      }
      const stalledAtWaypoint =
        (distNow < 0.75 && this.waypointStallTime > 0.55) || this.waypointStallTime > 1.4;

      if (distSq <= 0.035 || finalOccupied || stalledAtWaypoint) {
        if (!finalOccupied && !stalledAtWaypoint) {
          const snapAllowedSeat =
            this.pendingHallMeditationOnArrival && this.targetHallCushion
              ? `hall:${this.targetHallCushion.index}`
              : this.pendingMeditationOnArrival && this.targetCushion
                ? this.targetCushion.index
                : null;
          const snapped = clampWalkableXZ(
            target.x,
            target.z,
            selfPos.x,
            selfPos.z,
            snapAllowedSeat,
            selfPersonObstacles
          );
          selfPos.x = snapped.x;
          selfPos.z = snapped.z;
          selfPos.y = getGroundHeightAt(selfPos.x, selfPos.z);
        }
        this.waypoints.shift();
        this.waypointStallTime = 0;
        this.lastWaypointDist = Infinity;

        if (this.waypoints.length === 0) {
          this.destinationMarker.visible = false;
          this.spawnGroundRipple(selfPos, this.currentPalette.markerHex || 0xffd27d);
          if (this.pendingHallMeditationOnArrival) {
            this.enterHallMeditation();
            return;
          }
          if (this.pendingMeditationOnArrival) {
            this.enterAnyangruMeditation();
            return;
          }
        }
      } else {
        const dist = Math.sqrt(distSq);
        const stepSpeed = Math.min(
          activeMoveSpeed,
          Math.max(0.95 * speedScale, dist * 3.2 * speedScale)
        );
        moveX = (dx / dist) * stepSpeed;
        moveZ = (dz / dist) * stepSpeed;
      }
    }

    // 다른 나그네가 전방·근접에 있으면 관통하지 않고 자연스럽게 옆으로 우회 조향
    if (moveX !== 0 || moveZ !== 0) {
      const steered = this.applyPersonAvoidanceSteering(
        selfPos.x,
        selfPos.z,
        moveX,
        moveZ,
        selfPersonObstacles
      );
      moveX = steered.x;
      moveZ = steered.z;
    }

    // 2. 위치 적분, 충돌 해소 및 보행 방향 회전
    const damp = Math.exp(-dt * 10);
    this.velocity.x = this.velocity.x * damp + moveX * (1 - damp);
    this.velocity.z = this.velocity.z * damp + moveZ * (1 - damp);

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed > 0.03 && this.posture === 'walk') {
      const prevX = selfPos.x;
      const prevZ = selfPos.z;
      const nextX = prevX + this.velocity.x * dt;
      const nextZ = prevZ + this.velocity.z * dt;
      const moveAllowedSeat =
        this.pendingHallMeditationOnArrival && this.targetHallCushion
          ? `hall:${this.targetHallCushion.index}`
          : this.pendingMeditationOnArrival && this.targetCushion
            ? this.targetCushion.index
            : null;
      const clamped = clampWalkableXZ(
        nextX,
        nextZ,
        prevX,
        prevZ,
        moveAllowedSeat,
        selfPersonObstacles
      );
      selfPos.x = clamped.x;
      selfPos.z = clamped.z;

      const actualDx = clamped.x - prevX;
      const actualDz = clamped.z - prevZ;
      const actualMoveLen = Math.hypot(actualDx, actualDz);
      const rotDirX = actualMoveLen > 0.0005 ? actualDx : this.velocity.x;
      const rotDirZ = actualMoveLen > 0.0005 ? actualDz : this.velocity.z;

      const targetRotY = Math.atan2(-rotDirX, -rotDirZ);
      const angleDiff = Math.atan2(
        Math.sin(targetRotY - this.selfActor.group.rotation.y),
        Math.cos(targetRotY - this.selfActor.group.rotation.y)
      );
      this.selfActor.group.rotation.y += angleDiff * (1 - Math.exp(-dt * 12));

      // 키보드 좌/우·후진 이동 중에는 카메라가 캐릭터와 서로 회전 충돌하지 않도록 클릭 이동·전진 시에만 자동 정렬
      const isKeyboardStrafeOrBack = strafeInput !== 0 || forwardInput < 0;
      if (!isKeyboardStrafeOrBack) {
        this.cameraController.alignBehindHeading(this.selfActor.group.rotation.y, dt);
      }
    } else {
      this.velocity.set(0, 0, 0);
    }

    if (this.posture === 'kneel' && this.seatGlideTarget) {
      const glidePos = 1 - Math.exp(-dt * 6.8);
      const glideRot = 1 - Math.exp(-dt * 5.8);
      selfPos.x += (this.seatGlideTarget.x - selfPos.x) * glidePos;
      selfPos.z += (this.seatGlideTarget.z - selfPos.z) * glidePos;
      selfPos.y += (this.seatGlideTarget.y - selfPos.y) * glidePos;

      const yawDiff = Math.atan2(
        Math.sin(this.seatGlideTarget.yaw - this.selfActor.group.rotation.y),
        Math.cos(this.seatGlideTarget.yaw - this.selfActor.group.rotation.y)
      );
      this.selfActor.group.rotation.y += yawDiff * glideRot;
    } else {
      const targetGroundY = getGroundHeightAt(selfPos.x, selfPos.z);
      selfPos.y += (targetGroundY - selfPos.y) * (1 - Math.exp(-dt * 16));
    }

    // 실제 지면 이동 속도에 비례한 보행 애니메이션 속도 산출 (PC 고속 보행 시 발 미끄러짐 방지)
    const walkAnimSpeed = Math.min(1.95, speed / 2.25);
    this.selfActor.update(elapsed, dt, walkAnimSpeed);
    if (this.posture === 'walk' && walkAnimSpeed > 0.02) {
      applyWiderWalkingStride(this.selfActor, Math.min(1.3, walkAnimSpeed));
    }

    const isActivelyWalking = speed > 0.06 || this.waypoints.length > 0;
    document.body.classList.toggle('wanderer-walking', isActivelyWalking);

    // 3. 목적지 포인트 마커 애니메이션
    if (this.destinationMarker.visible) {
      const { ringMesh, dotMesh, waveMesh, waveMat, beamMat } = this.destinationMarker.userData;
      const mobileScale = isMobileScreen ? 1.38 : 1.0;
      this.destinationMarker.scale.setScalar(mobileScale);

      const pulse = 1 + Math.sin(elapsed * 5.0) * 0.08;
      ringMesh.scale.setScalar(pulse);
      dotMesh.scale.setScalar(1 + Math.cos(elapsed * 5.0) * 0.14);

      const wavePhase = (elapsed * 0.95) % 1;
      waveMesh.scale.setScalar(1 + wavePhase * 1.5);
      waveMat.opacity = (1 - wavePhase) * 0.72;

      if (beamMat) {
        beamMat.opacity = 0.34 + Math.sin(elapsed * 4.0) * 0.14;
      }
    }

    // 4. 동료 나그네 NPC 패트롤 업데이트 (원격 접속자가 없을 때만 활성화)
    if (this.remotePlayers.size === 0) {
      this.npcWanderers.forEach((npc) => {
        if (!npc.actor || !npc.actor.group || !npc.actor.group.visible) return;
        const nPos = npc.actor.group.position;

        if (elapsed > npc.nextMoveTime) {
          const angle = Math.random() * Math.PI * 2;
          const r = Math.random() * npc.patrolRadius;
          const tx = npc.homePos.x + Math.cos(angle) * r;
          const tz = npc.homePos.z + Math.sin(angle) * r;
          const clamped = clampWalkableXZ(tx, tz);
          npc.targetPos.set(clamped.x, getGroundHeightAt(clamped.x, clamped.z), clamped.z);
          npc.nextMoveTime = elapsed + 6.0 + Math.random() * 6.5;
        }

        const dx = npc.targetPos.x - nPos.x;
        const dz = npc.targetPos.z - nPos.z;
        const dist = Math.hypot(dx, dz);

        let npcNormSpeed = 0;
        if (dist > 0.12) {
          const npcObstacles = this.getOtherCharacterObstacles(npc.actor);
          const rawVx = (dx / dist) * npc.speed;
          const rawVz = (dz / dist) * npc.speed;
          const steeredNpc = this.applyPersonAvoidanceSteering(
            nPos.x,
            nPos.z,
            rawVx,
            rawVz,
            npcObstacles
          );
          const stepScale = Math.min(1, dist / Math.max(0.001, npc.speed * dt));
          const nextNpcX = nPos.x + steeredNpc.x * dt * stepScale;
          const nextNpcZ = nPos.z + steeredNpc.z * dt * stepScale;
          const clampedNpc = clampWalkableXZ(
            nextNpcX,
            nextNpcZ,
            nPos.x,
            nPos.z,
            null,
            npcObstacles
          );
          const movedDx = clampedNpc.x - nPos.x;
          const movedDz = clampedNpc.z - nPos.z;
          nPos.x = clampedNpc.x;
          nPos.z = clampedNpc.z;
          nPos.y = getGroundHeightAt(nPos.x, nPos.z);

          const faceDx = Math.hypot(movedDx, movedDz) > 0.0005 ? movedDx : steeredNpc.x;
          const faceDz = Math.hypot(movedDx, movedDz) > 0.0005 ? movedDz : steeredNpc.z;
          const targetYaw = Math.atan2(-faceDx, -faceDz);
          const diff = Math.atan2(
            Math.sin(targetYaw - npc.actor.group.rotation.y),
            Math.cos(targetYaw - npc.actor.group.rotation.y)
          );
          npc.actor.group.rotation.y += diff * (1 - Math.exp(-dt * 8));
          npcNormSpeed = 0.68;
        }

        npc.actor.update(elapsed + npc.seed, dt, npcNormSpeed);
        if (npcNormSpeed > 0.02) {
          applyWiderWalkingStride(npc.actor, npcNormSpeed);
        }
      });
    }

    // 4-1. 같은 산방에 접속한 원격 나그네(최대 60명) 60fps 보간 업데이트
    if (this.remotePlayers.size > 0) {
      const posBlend = 1 - Math.exp(-dt * 11);
      const rotBlend = 1 - Math.exp(-dt * 12);

      for (const peer of this.remotePlayers.values()) {
        const grp = peer.actor?.group;
        if (!grp) continue;

        let remoteNormSpeed = 0;
        if (peer.posture === 'kneel' && Number.isInteger(peer.seatIndex)) {
          const seat = getAnyangruCushionByIndex(peer.seatIndex);
          if (seat) {
            grp.position.x += (seat.x - grp.position.x) * posBlend;
            grp.position.z += (seat.z - grp.position.z) * posBlend;
            grp.position.y += (ANYANGRU_CONFIG.cushionWorldY - grp.position.y) * posBlend;
            const yawDiff = Math.atan2(Math.sin(-grp.rotation.y), Math.cos(-grp.rotation.y));
            grp.rotation.y += yawDiff * rotBlend;
          }
        } else if (peer.posture === 'kneel' && Number.isInteger(peer.hallSeatIndex)) {
          const hallSeat = getHallCushionByIndex(peer.hallSeatIndex);
          if (hallSeat) {
            const sitY = MURYANGSUJEON_CONFIG.interior.floorY + 0.08;
            grp.position.x += (hallSeat.x - grp.position.x) * posBlend;
            grp.position.z += (hallSeat.z - grp.position.z) * posBlend;
            grp.position.y += (sitY - grp.position.y) * posBlend;
            const yawDiff = Math.atan2(
              Math.sin(hallSeat.yaw - grp.rotation.y),
              Math.cos(hallSeat.yaw - grp.rotation.y)
            );
            grp.rotation.y += yawDiff * rotBlend;
          }
        } else {
          const dx = peer.targetPos.x - grp.position.x;
          const dz = peer.targetPos.z - grp.position.z;
          const dist = Math.hypot(dx, dz);

          let instantSpeed = 0;
          if (dist > 9.0) {
            grp.position.copy(peer.targetPos);
            instantSpeed = 0;
          } else if (dist > 0.014) {
            const stepX = dx * posBlend;
            const stepZ = dz * posBlend;
            grp.position.x += stepX;
            grp.position.z += stepZ;
            grp.position.y = getGroundHeightAt(grp.position.x, grp.position.z);
            instantSpeed = Math.hypot(stepX, stepZ) / Math.max(dt, 0.008);
          } else {
            const groundY = getGroundHeightAt(grp.position.x, grp.position.z);
            grp.position.y += (groundY - grp.position.y) * posBlend;
            instantSpeed = 0;
          }

          // 100ms 네트워크 패킷 간격 사이에서도 다리 움직임이 끊기지 않도록 실제 이동 속도를 부드럽게 유지
          const velSmooth = 1 - Math.exp(-dt * (instantSpeed > 0.15 ? 14 : 9));
          peer.smoothedMoveSpeed =
            (peer.smoothedMoveSpeed || 0) + (instantSpeed - (peer.smoothedMoveSpeed || 0)) * velSmooth;
          remoteNormSpeed =
            peer.smoothedMoveSpeed > 0.08 ? Math.min(1.95, peer.smoothedMoveSpeed / 2.25) : 0;

          const yawDiff = Math.atan2(
            Math.sin(peer.targetYaw - grp.rotation.y),
            Math.cos(peer.targetYaw - grp.rotation.y)
          );
          grp.rotation.y += yawDiff * rotBlend;
        }

        peer.actor.update(elapsed + peer.animSeed, dt, remoteNormSpeed);
        if (peer.posture === 'walk' && remoteNormSpeed > 0.03) {
          applyWiderWalkingStride(peer.actor, Math.min(1.3, remoteNormSpeed));
        }
      }
    }

    // 4-2. 로컬 플레이어 상태 100ms 쓰로틀 송신 (정지·명상 중 패킷 0바이트)
    if (this.multiplayerClient) {
      this.multiplayerClient.publishSelfState(
        {
          name: this.profile.name,
          paletteIdx: this.profile.paletteIdx,
          x: selfPos.x,
          z: selfPos.z,
          yaw: this.selfActor.group.rotation.y,
          posture: this.posture,
          seatIndex: this.occupiedSeatIndex,
          hallSeatIndex: this.activeHallSeatIndex
        },
        false
      );
    }

    // 5. 바닥 합장 파문 업데이트
    for (let i = this.greetingRipples.length - 1; i >= 0; i--) {
      const r = this.greetingRipples[i];
      r.age += dt;
      const t = r.age / r.duration;
      r.mesh.scale.setScalar(1 + t * 3.8);
      r.mat.opacity = Math.max(0, (1 - t) * 0.75);
      if (r.age >= r.duration) {
        this.rootGroup.remove(r.mesh);
        r.mat.dispose();
        this.greetingRipples.splice(i, 1);
      }
    }
  }
}
