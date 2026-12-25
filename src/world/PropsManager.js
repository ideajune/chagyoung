/**
 * PropsManager — 인터랙티브 3D 청동 풍경종, 안양루 소원 연등, 낙엽(단풍잎) InstancedMesh, 음파 링·합장 파티클 및 레이캐스팅 관리
 */

import { LANTERN_COLORS } from '../config/constants.js';
import { COURTYARD_CONFIG } from '../config/worldConfig.js';

import { SANSA_CORE as C_ENGINE } from '../engine/CoreRuntime.js';

export class PropsManager {
  constructor(sceneManager, materials) {
    this.sceneManager = sceneManager;
    this.materials = materials;

    this.raycaster = new C_ENGINE.Raycaster();
    this.mouseNDC = new C_ENGINE.Vector2();

    this.interactiveTargets = [];
    this.gardenLanternTargets = [];
    this.wishGardenBuilder = null;
    this.cushionEntries = [];
    this.cushionHitMeshes = [];
    this.seatInfoProvider = null;
    this.hoveredSeatIndex = null;
    this.indoorCushionEntries = [];
    this.indoorCushionHitMeshes = [];
    this.indoorSeatInfoProvider = null;
    this.hoveredIndoorSeatIndex = null;
    this.allPickTargets = [];
    this.cachedContainerRect = null;
    this.lanternMeshes = [];
    this.sonicRings = [];
    this.hapjangParticles = [];
    this.bellExcitation = 0;

    // 공용 연등·이펙트 지오메트리/재질 캐시 (재빌드 및 FX 반복 생성 시 GPU 누수 방지)
    const lanternPts = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const y = (t - 0.5) * 0.58;
      const r = 0.085 + Math.sin(t * Math.PI) * 0.2;
      lanternPts.push(new C_ENGINE.Vector2(r, y));
    }
    this.sharedLanternBodyGeo = new C_ENGINE.LatheGeometry(lanternPts, 24);
    this.sharedLanternCapGeo = new C_ENGINE.CylinderGeometry(0.13, 0.13, 0.042, 16);
    this.sharedLanternTagGeo = new C_ENGINE.PlaneGeometry(0.11, 0.36);
    this.sharedLanternHitGeo = new C_ENGINE.SphereGeometry(0.62, 8, 8);
    this.sharedLanternHitMat = new C_ENGINE.MeshBasicMaterial({ visible: false });
    this.sharedLanternCapMat = new C_ENGINE.MeshStandardMaterial({ color: 0x3b281e, roughness: 0.8 });
    this.sharedLanternTagMat = new C_ENGINE.MeshBasicMaterial({
      color: 0xf5efe2,
      side: C_ENGINE.DoubleSide
    });
    this.sharedSonicRingGeo = new C_ENGINE.PlaneGeometry(0.55, 0.55);
    this.sharedHapjangParticleGeo = new C_ENGINE.PlaneGeometry(1, 1);
    // 내 연등 표식: 몸통 바깥 금빛 링(일반 블렌딩·톤매핑 제외로 밝은 낮 배경에서도 선명) + 상단 ⭐ 스프라이트
    this.sharedMyLanternHaloGeo = new C_ENGINE.PlaneGeometry(1.65, 1.65);
    this.sharedMyLanternHaloMat = new C_ENGINE.MeshBasicMaterial({
      map: this.createMyLanternRingTexture(),
      side: C_ENGINE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      toneMapped: false
    });
    this.sharedMyLanternStarMat = new C_ENGINE.SpriteMaterial({
      map: this.createMyLanternStarTexture(),
      transparent: true,
      depthWrite: false,
      toneMapped: false
    });
    this._lanternDisposableGeos = [];
    this._lanternDisposableMats = [];

    this.sceneManager.onResizeCallback(() => {
      this.cachedContainerRect = null;
    });

    this.initInteractiveWindBell();
    this.initFallingFoliage3D();
    this.rebuildPickTargetsCache();
  }

  rebuildPickTargetsCache() {
    this.allPickTargets = [
      ...this.interactiveTargets,
      ...this.cushionHitMeshes,
      ...this.indoorCushionHitMeshes
    ];
  }

  registerCushionTargets(entries = [], seatInfoProvider = null) {
    this.cushionEntries = Array.isArray(entries) ? entries : [];
    this.cushionHitMeshes = this.cushionEntries.map((e) => e.hitMesh).filter(Boolean);
    this.seatInfoProvider = seatInfoProvider;
    this.rebuildPickTargetsCache();
  }

  registerIndoorCushionTargets(entries = [], indoorSeatInfoProvider = null) {
    this.indoorCushionEntries = Array.isArray(entries) ? entries : [];
    this.indoorCushionHitMeshes = this.indoorCushionEntries.map((e) => e.hitMesh).filter(Boolean);
    this.indoorSeatInfoProvider = indoorSeatInfoProvider;
    this.rebuildPickTargetsCache();
  }

  setWishGardenBuilder(builder) {
    this.wishGardenBuilder = builder || null;
    this.gardenLanternTargets = builder?.interactiveEntries || [];
    this.interactiveTargets = [
      ...this.interactiveTargets.filter((obj) => !obj.userData?.isSowonjeong),
      ...this.gardenLanternTargets
    ];
    this.rebuildPickTargetsCache();
  }

  getSharedMyLanternAssets() {
    return {
      haloGeo: this.sharedMyLanternHaloGeo,
      haloMat: this.sharedMyLanternHaloMat,
      starMat: this.sharedMyLanternStarMat
    };
  }

  registerGardenLanternTargets(targets = []) {
    this.gardenLanternTargets = Array.isArray(targets) ? targets : [];
    for (const t of this.gardenLanternTargets) {
      if (!this.interactiveTargets.includes(t)) {
        this.interactiveTargets.push(t);
      }
    }
    this.rebuildPickTargetsCache();
  }

  initInteractiveWindBell() {
    const [bx, by, bz] = COURTYARD_CONFIG.windBellPos;
    this.windBellPivot = new C_ENGINE.Group();
    this.windBellPivot.position.set(bx, by, bz);

    const chainGeo = new C_ENGINE.CylinderGeometry(0.014, 0.014, 0.52, 8);
    const chainMesh = new C_ENGINE.Mesh(chainGeo, this.materials.matBronze);
    chainMesh.position.y = -0.26;
    this.windBellPivot.add(chainMesh);

    const bellPts = [
      new C_ENGINE.Vector2(0.01, 0),
      new C_ENGINE.Vector2(0.2, -0.05),
      new C_ENGINE.Vector2(0.26, -0.26),
      new C_ENGINE.Vector2(0.33, -0.54),
      new C_ENGINE.Vector2(0.37, -0.62),
      new C_ENGINE.Vector2(0.3, -0.62)
    ];
    const bellGeo = new C_ENGINE.LatheGeometry(bellPts, 28);
    const bellMesh = new C_ENGINE.Mesh(bellGeo, this.materials.matBronze);
    bellMesh.position.y = -0.48;
    bellMesh.castShadow = true;
    bellMesh.userData = { type: 'windbell', label: '🔔 처마 끝 풍경종 울리기' };
    this.windBellPivot.add(bellMesh);
    this.interactiveTargets.push(bellMesh);

    const bellHitbox = new C_ENGINE.Mesh(
      new C_ENGINE.SphereGeometry(0.85, 8, 8),
      new C_ENGINE.MeshBasicMaterial({ visible: false })
    );
    bellHitbox.position.y = -0.82;
    bellHitbox.userData = { type: 'windbell', label: '🔔 처마 끝 풍경종 울리기' };
    this.windBellPivot.add(bellHitbox);
    this.interactiveTargets.push(bellHitbox);

    this.windFishPivot = new C_ENGINE.Group();
    this.windFishPivot.position.y = -1.12;

    const lowerCord = new C_ENGINE.Mesh(
      new C_ENGINE.CylinderGeometry(0.01, 0.01, 0.5, 6),
      this.materials.matBronze
    );
    lowerCord.position.y = 0.18;
    this.windFishPivot.add(lowerCord);

    const fishShape = new C_ENGINE.Shape();
    fishShape.moveTo(0, 0.22);
    fishShape.quadraticCurveTo(0.26, 0.05, 0.15, -0.26);
    fishShape.lineTo(0.3, -0.45);
    fishShape.lineTo(0.04, -0.34);
    fishShape.lineTo(-0.04, -0.34);
    fishShape.lineTo(-0.3, -0.45);
    fishShape.lineTo(-0.15, -0.26);
    fishShape.quadraticCurveTo(-0.26, 0.05, 0, 0.22);

    const fishGeo = new C_ENGINE.ExtrudeGeometry(fishShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008
    });
    const fishMat = new C_ENGINE.MeshStandardMaterial({
      color: 0xd9a760,
      roughness: 0.28,
      metalness: 0.85
    });
    const fishMesh = new C_ENGINE.Mesh(fishGeo, fishMat);
    fishMesh.position.set(0, -0.1, -0.014);
    fishMesh.userData = { type: 'windbell', label: '🔔 처마 끝 풍경종 울리기' };
    this.windFishPivot.add(fishMesh);
    this.interactiveTargets.push(fishMesh);

    this.windBellPivot.add(this.windFishPivot);
    this.sceneManager.scene.add(this.windBellPivot);
  }

  initFallingFoliage3D() {
    this.leafCount = 96;
    this.leafDummy = new C_ENGINE.Object3D();
    this.leafData = [];

    const leafGeo = new C_ENGINE.PlaneGeometry(0.24, 0.24, 3, 3);
    const lPos = leafGeo.getAttribute('position');
    for (let i = 0; i < lPos.count; i++) {
      const lx = lPos.getX(i);
      const ly = lPos.getY(i);
      const curlZ = (lx * lx * 1.4 - ly * ly * 0.6) * 0.45;
      lPos.setZ(i, curlZ);
    }
    leafGeo.computeVertexNormals();

    this.leafInstancedMat = new C_ENGINE.MeshStandardMaterial({
      map: this.materials.mapleLeafTex,
      color: 0xe86434,
      alphaTest: 0.18,
      transparent: true,
      side: C_ENGINE.DoubleSide,
      roughness: 0.65,
      metalness: 0.02
    });

    this.leafInstancedMesh = new C_ENGINE.InstancedMesh(
      leafGeo,
      this.leafInstancedMat,
      this.leafCount
    );
    this.leafInstancedMesh.raycast = () => {};

    const leafPalette = [
      new C_ENGINE.Color(0xff5e2b),
      new C_ENGINE.Color(0xe6391b),
      new C_ENGINE.Color(0xf59e0b),
      new C_ENGINE.Color(0xd94826),
      new C_ENGINE.Color(0xff8438)
    ];

    for (let i = 0; i < this.leafCount; i++) {
      this.leafInstancedMesh.setColorAt(i, leafPalette[i % leafPalette.length]);
      this.leafData.push({
        x: (Math.random() - 0.5) * 34,
        y: Math.random() * 9.0,
        z: 6 - Math.random() * 29,
        vx: 0.25 + Math.random() * 0.48,
        vy: -0.34 - Math.random() * 0.36,
        vz: (Math.random() - 0.5) * 0.34,
        rx: Math.random() * Math.PI * 2,
        ry: Math.random() * Math.PI * 2,
        rz: Math.random() * Math.PI * 2,
        spinX: (Math.random() - 0.5) * 2.4,
        spinY: (Math.random() - 0.5) * 2.2,
        spinZ: (Math.random() - 0.5) * 1.8,
        scale: 0.78 + Math.random() * 0.52,
        phase: Math.random() * Math.PI * 2
      });
    }
    if (this.leafInstancedMesh.instanceColor) {
      this.leafInstancedMesh.instanceColor.needsUpdate = true;
    }
    this.sceneManager.fxRoot.add(this.leafInstancedMesh);
  }

  rebuild3DLanterns(allWishes, activeWishId, myWishIds = []) {
    const myIdSet = new Set(myWishIds);
    const lanternsRoot = this.sceneManager.lanternsRoot;
    while (lanternsRoot.children.length > 0) {
      lanternsRoot.remove(lanternsRoot.children[0]);
    }
    for (const geo of this._lanternDisposableGeos) {
      geo.dispose?.();
    }
    for (const mat of this._lanternDisposableMats) {
      mat.dispose?.();
    }
    this._lanternDisposableGeos = [];
    this._lanternDisposableMats = [];

    const chagyeongruWishes = allWishes.filter(
      (w) => !w.space || w.space === 'cheongpungsa' || w.space === 'buseoksa'
    );
    const sowonjeongWishes = allWishes.filter((w) => w.space === 'sowonjeong');

    if (this.wishGardenBuilder) {
      this.gardenLanternTargets = this.wishGardenBuilder.rebuildLanterns(
        sowonjeongWishes,
        chagyeongruWishes,
        activeWishId,
        myWishIds,
        this.getSharedMyLanternAssets()
      );
    }

    this.lanternMeshes = [];
    this.interactiveTargets = [
      ...this.interactiveTargets.filter((obj) => obj.userData?.type === 'windbell'),
      ...(this.gardenLanternTargets || [])
    ];

    const spaceWishes = chagyeongruWishes;
    const total = spaceWishes.length;
    if (total === 0) {
      this.rebuildPickTargetsCache();
      return;
    }

    const bodyGeo = this.sharedLanternBodyGeo;
    const capGeo = this.sharedLanternCapGeo;
    const tagGeo = this.sharedLanternTagGeo;
    const hitSphereGeo = this.sharedLanternHitGeo;
    const hitSphereMat = this.sharedLanternHitMat;
    const darkCapMat = this.sharedLanternCapMat;
    const tagMat = this.sharedLanternTagMat;

    const hang = COURTYARD_CONFIG.lanternHang;

    spaceWishes.forEach((wish, idx) => {
      const pivot = new C_ENGINE.Group();
      const t = total <= 1 ? 0.5 : idx / (total - 1);

      const x = hang.minX + t * hang.spanX;
      const normX = Math.abs(x) / hang.normDivisorX;
      const y = hang.baseY + Math.pow(normX, 2.1) * hang.curveLiftY;
      const z = hang.frontZ - (idx % 2) * hang.rowOffsetZ;

      pivot.position.set(x, y, z);

      const cordLen = 0.38 + (idx % 3) * 0.1;
      const cordGeo = new C_ENGINE.CylinderGeometry(0.009, 0.009, cordLen, 6);
      this._lanternDisposableGeos.push(cordGeo);
      const cordMesh = new C_ENGINE.Mesh(cordGeo, this.materials.matBronze);
      cordMesh.position.y = -cordLen * 0.5;
      pivot.add(cordMesh);

      const lanternCenterY = -cordLen - 0.29;
      const colorKey = wish.color || 'amber';
      const pal = LANTERN_COLORS[colorKey] || LANTERN_COLORS.amber;
      const isSelected = wish.id === activeWishId;
      const isMine = myIdSet.has(wish.id);
      const lanternTex =
        this.materials.lanternTextures[colorKey] || this.materials.lanternTextures.amber;

      const bodyMat = new C_ENGINE.MeshStandardMaterial({
        map: lanternTex,
        emissive: new C_ENGINE.Color(pal.hex),
        emissiveMap: lanternTex,
        emissiveIntensity: isSelected ? 0.55 : isMine ? 0.42 : 0.28,
        roughness: 0.65
      });
      this._lanternDisposableMats.push(bodyMat);

      const lanternData = {
        type: 'lantern',
        wishId: wish.id,
        wish,
        isMine,
        worldPos: new C_ENGINE.Vector3(x, y + lanternCenterY, z)
      };

      const bodyMesh = new C_ENGINE.Mesh(bodyGeo, bodyMat);
      bodyMesh.position.y = lanternCenterY;
      bodyMesh.castShadow = true;
      bodyMesh.userData = lanternData;
      pivot.add(bodyMesh);
      this.interactiveTargets.push(bodyMesh);

      const hitMesh = new C_ENGINE.Mesh(hitSphereGeo, hitSphereMat);
      hitMesh.position.y = lanternCenterY - 0.1;
      hitMesh.userData = lanternData;
      pivot.add(hitMesh);
      this.interactiveTargets.push(hitMesh);

      const topCap = new C_ENGINE.Mesh(capGeo, darkCapMat);
      topCap.position.y = lanternCenterY + 0.29;
      pivot.add(topCap);

      const botCap = new C_ENGINE.Mesh(capGeo, darkCapMat);
      botCap.position.y = lanternCenterY - 0.29;
      pivot.add(botCap);

      const tagMesh = new C_ENGINE.Mesh(tagGeo, tagMat);
      tagMesh.position.y = lanternCenterY - 0.52;
      tagMesh.userData = lanternData;
      pivot.add(tagMesh);
      this.interactiveTargets.push(tagMesh);

      lanternsRoot.add(pivot);

      let halo = null;
      let star = null;
      let starBaseY = 0;
      if (isMine) {
        halo = new C_ENGINE.Mesh(this.sharedMyLanternHaloGeo, this.sharedMyLanternHaloMat);
        halo.position.y = lanternCenterY;
        halo.renderOrder = 2;
        pivot.add(halo);

        star = new C_ENGINE.Sprite(this.sharedMyLanternStarMat);
        starBaseY = lanternCenterY + 0.62;
        star.position.set(0.26, starBaseY, 0);
        star.scale.set(0.34, 0.34, 1);
        star.renderOrder = 3;
        pivot.add(star);
      }

      this.lanternMeshes.push({
        pivot,
        bodyMesh,
        tagMesh,
        halo,
        star,
        starBaseY,
        isMine,
        wishId: wish.id,
        phase: idx * 1.15,
        speed: 1.1 + (idx % 3) * 0.25
      });
    });

    this.rebuildPickTargetsCache();
  }

  /** 내 연등 금빛 링 텍스처: 중앙(연등 몸통에 가려지는 영역)은 비우고 몸통 바깥 테두리만 발광 */
  createMyLanternRingTexture() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;
    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, 'rgba(255, 236, 160, 0)');
    grad.addColorStop(0.34, 'rgba(255, 236, 160, 0)');
    grad.addColorStop(0.43, 'rgba(255, 244, 196, 1)');
    grad.addColorStop(0.5, 'rgba(252, 211, 77, 0.95)');
    grad.addColorStop(0.62, 'rgba(251, 191, 36, 0.5)');
    grad.addColorStop(0.8, 'rgba(245, 158, 11, 0.16)');
    grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new C_ENGINE.CanvasTexture(canvas);
    tex.colorSpace = C_ENGINE.SRGBColorSpace;
    return tex;
  }

  /** 내 연등 상단 ⭐ 표식 텍스처 (금빛 별 + 진갈색 외곽선 + 은은한 광채) */
  createMyLanternStarTexture() {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;

    const glow = ctx.createRadialGradient(c, c, 0, c, c, c);
    glow.addColorStop(0, 'rgba(255, 236, 160, 0.75)');
    glow.addColorStop(0.55, 'rgba(251, 191, 36, 0.25)');
    glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    ctx.beginPath();
    const outer = 40;
    const inner = 17;
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const x = c + Math.cos(a) * r;
      const y = c + 3 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    const fill = ctx.createLinearGradient(0, c - outer, 0, c + outer);
    fill.addColorStop(0, '#FFF7CC');
    fill.addColorStop(0.5, '#FCD34D');
    fill.addColorStop(1, '#F59E0B');
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#78350F';
    ctx.stroke();

    const tex = new C_ENGINE.CanvasTexture(canvas);
    tex.colorSpace = C_ENGINE.SRGBColorSpace;
    return tex;
  }

  getLanternInfo(wishId) {
    if (!wishId) return null;
    const gardenInfo = this.wishGardenBuilder?.getLanternInfo(wishId);
    if (gardenInfo?.isUserWish) {
      return gardenInfo;
    }
    const found = this.lanternMeshes.find((l) => l.wishId === wishId);
    if (found) {
      return {
        worldPos: found.bodyMesh.userData.worldPos,
        isSowonjeong: false
      };
    }
    return gardenInfo || null;
  }

  getLanternWorldPos(wishId) {
    return this.getLanternInfo(wishId)?.worldPos || null;
  }

  /**
   * 연등 선택/해제 시 전체 재빌드 없이 발광 강도만 부분 업데이트
   */
  setActiveLantern(activeWishId) {
    for (const l of this.lanternMeshes) {
      if (l.bodyMesh?.material) {
        l.bodyMesh.material.emissiveIntensity =
          l.wishId === activeWishId ? 0.55 : l.isMine ? 0.42 : 0.28;
      }
    }
    this.wishGardenBuilder?.setActiveLantern(activeWishId);
  }

  exciteWindBell() {
    this.bellExcitation = 1.0;

    const ringMat = new C_ENGINE.MeshBasicMaterial({
      map: this.materials.glowTex,
      color: 0xfbbf24,
      side: C_ENGINE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      blending: C_ENGINE.AdditiveBlending,
      depthWrite: false
    });
    const ringMesh = new C_ENGINE.Mesh(this.sharedSonicRingGeo, ringMat);
    ringMesh.position.copy(this.windBellPivot.position).add(new C_ENGINE.Vector3(0, -0.65, 0));
    this.sceneManager.fxRoot.add(ringMesh);
    this.sonicRings.push({ mesh: ringMesh, mat: ringMat, scale: 1, alpha: 0.9 });
  }

  spawnHapjangParticles3D(wishId, overrideWorldPos = null) {
    const targetWorldPos = overrideWorldPos || this.getLanternWorldPos(wishId);
    const origin = targetWorldPos
      ? targetWorldPos.clone()
      : new C_ENGINE.Vector3(0, 3.6, -15.8);

    const particleGeo = this.sharedHapjangParticleGeo;
    const cameraPos = this.sceneManager.camera.position;

    for (let i = 0; i < 28; i++) {
      const spriteMat = new C_ENGINE.MeshBasicMaterial({
        map: this.materials.glowTex,
        color: i % 2 === 0 ? 0xfef08a : 0xf59e0b,
        side: C_ENGINE.DoubleSide,
        transparent: true,
        opacity: 0.95,
        blending: C_ENGINE.AdditiveBlending,
        depthWrite: false
      });
      const sprite = new C_ENGINE.Mesh(particleGeo, spriteMat);
      const s = 0.24 + Math.random() * 0.3;
      sprite.scale.set(s, s, 1);
      sprite.position.set(
        origin.x + (Math.random() - 0.5) * 0.75,
        origin.y + (Math.random() - 0.5) * 0.42,
        origin.z + (Math.random() - 0.5) * 0.75
      );
      sprite.lookAt(cameraPos);
      this.sceneManager.fxRoot.add(sprite);

      this.hapjangParticles.push({
        sprite,
        mat: spriteMat,
        vx: (Math.random() - 0.5) * 0.55,
        vy: 0.7 + Math.random() * 1.1,
        vz: (Math.random() - 0.5) * 0.55,
        alpha: 0.98
      });
    }
  }

  pickInteractiveTarget(clientX, clientY) {
    if (!this.cachedContainerRect) {
      this.cachedContainerRect = this.sceneManager.container.getBoundingClientRect();
    }
    const rect = this.cachedContainerRect;
    if (!rect.width || !rect.height) return null;

    this.mouseNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouseNDC, this.sceneManager.camera);

    const hits = this.raycaster.intersectObjects(this.allPickTargets, false);
    if (hits.length > 0 && hits[0].distance < 75) {
      return hits[0].object.userData;
    }
    return null;
  }

  updateHoverTooltip(clientX, clientY, tooltipEl) {
    const data = this.pickInteractiveTarget(clientX, clientY);
    const canvas = this.sceneManager.renderer.domElement;

    this.hoveredSeatIndex = data?.type === 'cushion' ? data.seatIndex : null;
    this.hoveredIndoorSeatIndex = data?.type === 'hallCushion' ? data.hallSeatIndex : null;

    if (data) {
      canvas.style.cursor = 'pointer';
      // 방석(차경루·청풍사 실내)은 팝업 텍스트 상자 없이 바닥 호버 링만 표시
      if (data.type === 'cushion' || data.type === 'hallCushion') {
        if (tooltipEl) tooltipEl.classList.remove('visible');
        return;
      }
      if (tooltipEl) {
        tooltipEl.style.left = `${clientX}px`;
        tooltipEl.style.top = `${clientY}px`;
        if (data.type === 'windbell') {
          tooltipEl.textContent = data.label;
        } else if (data.wish) {
          const snippet =
            data.wish.text.length > 18 ? `${data.wish.text.slice(0, 18)}…` : data.wish.text;
          tooltipEl.textContent = `${data.isMine ? '⭐ 내 연등 · ' : '🏮 '}“${snippet}” · 🙏 ${data.wish.hapjang}`;
        }
        tooltipEl.classList.add('visible');
      }
      return;
    }

    canvas.style.cursor = 'grab';
    if (tooltipEl) tooltipEl.classList.remove('visible');
  }

  update(elapsed, dt) {
    const cameraPos = this.sceneManager.camera.position;
    const fxRoot = this.sceneManager.fxRoot;

    // 1. 청동 풍경종 및 물고기 풍탁 흔들림
    if (this.windBellPivot) {
      this.bellExcitation = Math.max(0, this.bellExcitation - dt * 0.42);
      const swayAmp = 0.042 + this.bellExcitation * 0.22;
      const swaySpeed = 1.8 + this.bellExcitation * 6.5;
      this.windBellPivot.rotation.z = Math.sin(elapsed * swaySpeed) * swayAmp;
      this.windBellPivot.rotation.x = Math.cos(elapsed * 1.3) * 0.03;

      if (this.windFishPivot) {
        this.windFishPivot.rotation.y =
          Math.sin(elapsed * 2.6) * (0.28 + this.bellExcitation * 0.8);
        this.windFishPivot.rotation.z =
          Math.cos(elapsed * 3.4) * (0.08 + this.bellExcitation * 0.25);
      }
    }

    // 2. 처마 밑 소원 연등 흔들림
    this.sharedMyLanternHaloMat.opacity = 0.72 + Math.sin(elapsed * 2.2) * 0.25;
    for (const l of this.lanternMeshes) {
      l.pivot.rotation.z = Math.sin(elapsed * l.speed + l.phase) * 0.052;
      l.pivot.rotation.x = Math.cos(elapsed * (l.speed * 0.8) + l.phase) * 0.032;
      l.tagMesh.rotation.z = Math.sin(elapsed * 2.4 + l.phase) * 0.14;
      l.tagMesh.rotation.y = Math.cos(elapsed * 1.7 + l.phase) * 0.25;
      if (l.halo) {
        l.halo.lookAt(cameraPos);
      }
      if (l.star) {
        l.star.position.y = l.starBaseY + Math.sin(elapsed * 2.0 + l.phase) * 0.045;
      }
    }

    // 3. 3D 가을 단풍잎 흩날림
    for (let i = 0; i < this.leafCount; i++) {
      const d = this.leafData[i];
      const flutter = Math.sin(elapsed * 2.1 + d.phase);
      const swayZ = Math.cos(elapsed * 1.6 + d.phase * 1.3);
      d.x += (d.vx + flutter * 0.48) * dt;
      d.y += (d.vy + Math.abs(flutter) * 0.08) * dt;
      d.z += (d.vz + swayZ * 0.32) * dt;
      d.rx += d.spinX * dt;
      d.ry += d.spinY * dt;
      d.rz += d.spinZ * dt;

      if (d.y < COURTYARD_CONFIG.groundY || d.x > 19 || d.x < -19) {
        d.x = -17 + Math.random() * 34;
        d.y = 6.5 + Math.random() * 4.2;
        d.z = 6 - Math.random() * 29;
      }

      this.leafDummy.position.set(d.x, d.y, d.z);
      this.leafDummy.rotation.set(d.rx, d.ry, d.rz);
      this.leafDummy.scale.setScalar(d.scale || 1);
      this.leafDummy.updateMatrix();
      this.leafInstancedMesh.setMatrixAt(i, this.leafDummy.matrix);
    }
    this.leafInstancedMesh.instanceMatrix.needsUpdate = true;

    // 4. 풍경종 음파 링 애니메이션
    for (let i = this.sonicRings.length - 1; i >= 0; i--) {
      const r = this.sonicRings[i];
      r.scale += dt * 7.5;
      r.alpha -= dt * 0.65;
      r.mesh.scale.setScalar(r.scale);
      r.mesh.lookAt(cameraPos);
      r.mat.opacity = Math.max(0, r.alpha);
      if (r.alpha <= 0) {
        fxRoot.remove(r.mesh);
        r.mat.dispose?.();
        this.sonicRings.splice(i, 1);
      }
    }

    // 5. 합장 불빛 파티클 애니메이션
    for (let i = this.hapjangParticles.length - 1; i >= 0; i--) {
      const p = this.hapjangParticles[i];
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      p.sprite.lookAt(cameraPos);
      p.alpha -= dt * 0.48;
      p.mat.opacity = Math.max(0, p.alpha);
      if (p.alpha <= 0) {
        fxRoot.remove(p.sprite);
        p.mat.dispose?.();
        this.hapjangParticles.splice(i, 1);
      }
    }

    // 6. 차경루 21개 방석 선택·호버·점유 링 피드백 업데이트
    if (this.cushionEntries.length > 0 && this.seatInfoProvider) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4.2);
      for (const entry of this.cushionEntries) {
        const info = this.seatInfoProvider(entry.seatIndex);
        const isHovered = this.hoveredSeatIndex === entry.seatIndex;
        if (info?.status === 'mine') {
          entry.ringMesh.visible = true;
          entry.ringMat.color.setHex(0xfbbf24);
          entry.ringMat.opacity = 0.65 + pulse * 0.28;
          entry.ringMesh.scale.setScalar(1.0 + pulse * 0.05);
        } else if (isHovered && info?.status === 'empty') {
          entry.ringMesh.visible = true;
          entry.ringMat.color.setHex(0xfef08a);
          entry.ringMat.opacity = 0.78;
          entry.ringMesh.scale.setScalar(1.04);
        } else if (info?.status === 'occupied') {
          entry.ringMesh.visible = true;
          entry.ringMat.color.setHex(isHovered ? 0xf87171 : 0x6ee7b7);
          entry.ringMat.opacity = isHovered ? 0.65 : 0.32;
          entry.ringMesh.scale.setScalar(1.0);
        } else {
          entry.ringMesh.visible = false;
          entry.ringMat.opacity = 0;
        }
      }
    }

    // 7. 청풍사 실내 40석 방석 선택·호버·점유 링 피드백 업데이트
    if (this.indoorCushionEntries.length > 0 && this.indoorSeatInfoProvider) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4.2);
      for (const entry of this.indoorCushionEntries) {
        const info = this.indoorSeatInfoProvider(entry.hallSeatIndex);
        const isHovered = this.hoveredIndoorSeatIndex === entry.hallSeatIndex;
        if (info?.status === 'mine') {
          entry.ringMesh.visible = true;
          entry.ringMat.color.setHex(0xfbbf24);
          entry.ringMat.opacity = 0.65 + pulse * 0.28;
          entry.ringMesh.scale.setScalar(1.0 + pulse * 0.05);
        } else if (isHovered && info?.status === 'empty') {
          entry.ringMesh.visible = true;
          entry.ringMat.color.setHex(0xfef08a);
          entry.ringMat.opacity = 0.78;
          entry.ringMesh.scale.setScalar(1.04);
        } else if (info?.status === 'occupied') {
          entry.ringMesh.visible = true;
          entry.ringMat.color.setHex(isHovered ? 0xf87171 : 0x6ee7b7);
          entry.ringMat.opacity = isHovered ? 0.65 : 0.32;
          entry.ringMesh.scale.setScalar(1.0);
        } else {
          entry.ringMesh.visible = false;
          entry.ringMat.opacity = 0;
        }
      }
    }
  }
}
