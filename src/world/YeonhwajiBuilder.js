/**
 * YeonhwajiBuilder — 동쪽 연화지(蓮花池), 아치형 목교 청풍교(淸風橋), 코이 비단잉어, 실시간 물결 셰이더, 연꽃·수초 빌더
 * - worldConfig.js의 YEONHWAJI_CONFIG 및 getCheongpungBridgeY(x) 단일 원본을 공유합니다.
 * - InstancedMesh, 지오메트리/재질 공유, 경량 GPU 수면 셰이더 및 isMobile 자동 경량화를 적용합니다.
 */

import { YEONHWAJI_CONFIG, getCheongpungBridgeY } from '../config/worldConfig.js';
import { TextureFactory } from './TextureFactory.js';
import { YeonhwajiWaterfallBuilder } from './YeonhwajiWaterfallBuilder.js';

import { SANSA_CORE as C_ENGINE } from '../engine/CoreRuntime.js';

export class YeonhwajiBuilder {
  constructor(materials, isMobile = false) {
    this.materials = materials;
    this.isMobile = Boolean(isMobile);
    this.fishList = [];
    this.ripples = [];
    this.lotusPads = [];
    this.waterfallMists = [];
    this.waterfallDrops = [];
    this.waterTimeUniform = { value: 0 };
    this.waterNormalTex = null;
    this.waterFoamNoiseTex = null;
    this.waterfallBuilder = null;
  }

  build(parent) {
    const group = new C_ENGINE.Group();
    group.name = 'EastYeonhwaji';

    this.initProceduralWaterTextures();
    this.waterfallBuilder = new YeonhwajiWaterfallBuilder(
      this.materials,
      this.waterTimeUniform,
      this.waterNormalTex,
      this.waterFoamNoiseTex,
      this.isMobile
    );
    this.waterfallBuilder.initMaterials();

    this.buildPondBasinAndWater(group);
    this.buildCliffWaterfall(group);
    this.buildShoreReedsInstanced(group);
    this.buildLotusClusters(group);
    this.buildCheongpungBridge(group);
    this.buildSwimmingFish(group);
    this.buildLakesidePathsAndBench(group);

    parent.add(group);
    return group;
  }

  /**
   * 외부 이미지 용량 0바이트로 실사급 수면 노멀맵 & 유체 포말 fBm 노이즈 텍스처(128×128 초고속 정수 해시 생성)
   */
  initProceduralWaterTextures() {
    if (this.waterNormalTex && this.waterFoamNoiseTex) return;

    const size = 128;
    const hash2 = (ix, iy, p, seedInt) => {
      const x = ((ix % p) + p) % p;
      const y = ((iy % p) + p) % p;
      let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seedInt, 1274126177);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
    };
    const smoothNoise = (u, v, period, seedInt) => {
      const fx = u * period;
      const fy = v * period;
      const ix = fx | 0;
      const iy = fy | 0;
      const tx = fx - ix;
      const ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const a = hash2(ix, iy, period, seedInt);
      const b = hash2(ix + 1, iy, period, seedInt);
      const c = hash2(ix, iy + 1, period, seedInt);
      const d = hash2(ix + 1, iy + 1, period, seedInt);
      const top = a + (b - a) * sx;
      return top + (c + (d - c) * sx - top) * sy;
    };
    const fbm = (u, v, baseP, octaves, seedInt) => {
      let val = 0;
      let amp = 0.5;
      let p = baseP;
      let norm = 0;
      for (let o = 0; o < octaves; o++) {
        val += smoothNoise(u, v, p, seedInt + o * 173) * amp;
        norm += amp;
        amp *= 0.5;
        p <<= 1;
      }
      return val / norm;
    };

    const heightField = new Float32Array(size * size);
    const foamData = new Uint8Array(size * size * 4);
    const invSize = 1 / size;

    for (let y = 0; y < size; y++) {
      const v = y * invSize;
      for (let x = 0; x < size; x++) {
        const u = x * invSize;
        const idx = y * size + x;

        heightField[idx] = fbm(u, v, 6, 4, 17);

        const turb = fbm(u, v, 5, 4, 113);
        const fine = fbm(u, v, 14, 3, 291);
        const streak = fbm(u * 2.0, v * 0.5, 8, 4, 479);
        const p4 = idx * 4;
        foamData[p4] = Math.min(255, Math.max(0, (turb * 255) | 0));
        foamData[p4 + 1] = Math.min(255, Math.max(0, (fine * 255) | 0));
        foamData[p4 + 2] = Math.min(255, Math.max(0, (streak * 255) | 0));
        foamData[p4 + 3] = 255;
      }
    }

    // 높이장에서 Sobel 중앙차분으로 탄젠트 공간 노멀맵 추출
    const normalData = new Uint8Array(size * size * 4);
    const strength = 3.6;
    for (let y = 0; y < size; y++) {
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;
        const hL = heightField[y * size + xm];
        const hR = heightField[y * size + xp];
        const hD = heightField[ym * size + x];
        const hU = heightField[yp * size + x];
        let nx = (hL - hR) * strength;
        let ny = (hD - hU) * strength;
        let nz = 1.0;
        const invLen = 1.0 / Math.hypot(nx, ny, nz);
        nx *= invLen;
        ny *= invLen;
        nz *= invLen;
        const p4 = (y * size + x) * 4;
        normalData[p4] = Math.floor((nx * 0.5 + 0.5) * 255);
        normalData[p4 + 1] = Math.floor((ny * 0.5 + 0.5) * 255);
        normalData[p4 + 2] = Math.floor((nz * 0.5 + 0.5) * 255);
        normalData[p4 + 3] = 255;
      }
    }

    const normalTex = new C_ENGINE.DataTexture(normalData, size, size, C_ENGINE.RGBAFormat);
    normalTex.wrapS = C_ENGINE.RepeatWrapping;
    normalTex.wrapT = C_ENGINE.RepeatWrapping;
    normalTex.magFilter = C_ENGINE.LinearFilter;
    normalTex.minFilter = C_ENGINE.LinearMipmapLinearFilter;
    normalTex.generateMipmaps = true;
    normalTex.needsUpdate = true;
    this.waterNormalTex = normalTex;

    const foamTex = new C_ENGINE.DataTexture(foamData, size, size, C_ENGINE.RGBAFormat);
    foamTex.wrapS = C_ENGINE.RepeatWrapping;
    foamTex.wrapT = C_ENGINE.RepeatWrapping;
    foamTex.magFilter = C_ENGINE.LinearFilter;
    foamTex.minFilter = C_ENGINE.LinearMipmapLinearFilter;
    foamTex.generateMipmaps = true;
    foamTex.needsUpdate = true;
    this.waterFoamNoiseTex = foamTex;
  }

  createPondBedTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createRadialGradient(128, 128, 14, 128, 128, 128);
    grad.addColorStop(0, '#222d26');
    grad.addColorStop(0.55, '#333f35');
    grad.addColorStop(0.86, '#485041');
    grad.addColorStop(1, '#5d5f4e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // 자연스러운 바닥 자갈·이끼·퇴적토 얼룩
    for (let i = 0; i < 620; i++) {
      const x = (i * 73 + (i % 7) * 11) % 256;
      const y = (i * 137 + (i % 5) * 13) % 256;
      const r = 1.0 + (i % 5) * 0.95;
      ctx.fillStyle =
        i % 4 === 0
          ? 'rgba(135,134,114,0.24)'
          : i % 3 === 0
            ? 'rgba(42,64,45,0.28)'
            : 'rgba(24,30,24,0.32)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new C_ENGINE.CanvasTexture(canvas);
    tex.colorSpace = C_ENGINE.SRGBColorSpace;
    return tex;
  }

  createLotusPadTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createRadialGradient(128, 128, 6, 128, 128, 126);
    grad.addColorStop(0, '#809e58');
    grad.addColorStop(0.10, '#4f7a42');
    grad.addColorStop(0.58, '#2f5b32');
    grad.addColorStop(0.90, '#224526');
    grad.addColorStop(1, '#3b4f2b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // 유기적인 연잎 잎맥(주맥 + Y자 분지 세맥)
    const veinCount = 19;
    for (let i = 0; i < veinCount; i++) {
      const a = (i / veinCount) * Math.PI * 2;
      const midR = 76 + (i % 3) * 8;
      const endR = 122;
      ctx.strokeStyle = 'rgba(148, 188, 108, 0.36)';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(128, 128);
      ctx.lineTo(128 + Math.cos(a) * midR, 128 + Math.sin(a) * midR);
      ctx.stroke();

      // 가장자리 Y자 분지 잎맥
      ctx.strokeStyle = 'rgba(138, 178, 98, 0.24)';
      ctx.lineWidth = 1.1;
      for (const s of [-0.14, 0.14]) {
        ctx.beginPath();
        ctx.moveTo(128 + Math.cos(a) * midR, 128 + Math.sin(a) * midR);
        ctx.lineTo(128 + Math.cos(a + s) * endR, 128 + Math.sin(a + s) * endR);
        ctx.stroke();
      }
    }

    // 중심 배꼽(잎자루 접합부) 은은한 황록색 포인트
    const navel = ctx.createRadialGradient(128, 128, 1, 128, 128, 10);
    navel.addColorStop(0, 'rgba(198, 212, 134, 0.72)');
    navel.addColorStop(1, 'rgba(79, 122, 66, 0.0)');
    ctx.fillStyle = navel;
    ctx.beginPath();
    ctx.arc(128, 128, 10, 0, Math.PI * 2);
    ctx.fill();

    const tex = new C_ENGINE.CanvasTexture(canvas);
    tex.colorSpace = C_ENGINE.SRGBColorSpace;
    return tex;
  }

  createLotusPetalTexture(kind = 'pink') {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 128, 0, 0);
    if (kind === 'pink') {
      grad.addColorStop(0.0, '#f9f3db');
      grad.addColorStop(0.24, '#fce4ec');
      grad.addColorStop(0.65, '#f29cb8');
      grad.addColorStop(1.0, '#d85584');
    } else {
      grad.addColorStop(0.0, '#eef1d2');
      grad.addColorStop(0.28, '#fafaf5');
      grad.addColorStop(0.78, '#ffffff');
      grad.addColorStop(1.0, '#f8dce4');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    // 미세한 세로 꽃잎 맥
    ctx.strokeStyle = kind === 'pink' ? 'rgba(190, 62, 108, 0.16)' : 'rgba(180, 175, 160, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 10; x < 128; x += 9) {
      ctx.beginPath();
      ctx.moveTo(x, 128);
      ctx.quadraticCurveTo(64 + (x - 64) * 1.08, 64, 64 + (x - 64) * 0.35, 4);
      ctx.stroke();
    }

    const tex = new C_ENGINE.CanvasTexture(canvas);
    tex.colorSpace = C_ENGINE.SRGBColorSpace;
    return tex;
  }

  createKoiTexture(variantIdx) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    // LatheGeometry UV: v=0(꼬리) ~ v=1(주둥이) -> 캔버스 y=256(꼬리) ~ y=0(머리)
    const variants = [
      // 0: 홍백(Kohaku) — 순백 바탕에 선명한 주홍 안장 무늬
      {
        base: '#f7f5f0',
        belly: '#e9e6de',
        patches: [
          { x: 128, y: 54, rx: 52, ry: 34, col: '#d92814' },
          { x: 128, y: 126, rx: 68, ry: 44, col: '#e03118' },
          { x: 120, y: 194, rx: 46, ry: 26, col: '#d92814' }
        ],
        sumi: []
      },
      // 1: 대정삼색(Taisho Sanke) — 순백 + 선홍 + 먹빛 반점
      {
        base: '#f8f6f2',
        belly: '#eae7df',
        patches: [
          { x: 126, y: 66, rx: 56, ry: 36, col: '#dc2626' },
          { x: 132, y: 152, rx: 62, ry: 40, col: '#ea381a' }
        ],
        sumi: [
          { x: 102, y: 98, rx: 18, ry: 15 },
          { x: 154, y: 124, rx: 20, ry: 17 },
          { x: 118, y: 196, rx: 16, ry: 14 }
        ]
      },
      // 2: 황금 야마부키(Yamabuki Ogon) — 깊이 있는 황금빛 비단잉어
      {
        base: '#eab308',
        belly: '#fef08a',
        patches: [
          { x: 128, y: 112, rx: 92, ry: 88, col: '#d97706' }
        ],
        sumi: []
      },
      // 3: 단정(Tancho) — 순백 몸체에 이마 정중앙 붉은 원형 반점
      {
        base: '#faf9f5',
        belly: '#ebe8e0',
        patches: [
          { x: 128, y: 42, rx: 28, ry: 24, col: '#dc2626' }
        ],
        sumi: []
      },
      // 4: 소화삼색(Showa) — 깊은 먹빛 + 주홍·순백 대담한 띠
      {
        base: '#1f2428',
        belly: '#374151',
        patches: [
          { x: 128, y: 68, rx: 74, ry: 34, col: '#e03118' },
          { x: 128, y: 124, rx: 82, ry: 30, col: '#f5f4ef' },
          { x: 128, y: 174, rx: 66, ry: 32, col: '#e03118' }
        ],
        sumi: []
      }
    ];
    const v = variants[variantIdx % variants.length];

    // 등쪽은 진하고 배쪽(가장자리 u=0,1)은 부드러운 그라데이션
    const bg = ctx.createLinearGradient(0, 0, 256, 0);
    bg.addColorStop(0.0, v.belly);
    bg.addColorStop(0.22, v.base);
    bg.addColorStop(0.78, v.base);
    bg.addColorStop(1.0, v.belly);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 256);

    // 주 무늬(홍·황·백)
    for (const p of v.patches) {
      ctx.fillStyle = p.col;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.rx, p.ry, 0.08, 0, Math.PI * 2);
      ctx.fill();
    }

    // 먹빛(Sumi) 반점
    ctx.fillStyle = '#181c20';
    for (const s of v.sumi) {
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, s.rx, s.ry, -0.15, 0, Math.PI * 2);
      ctx.fill();
    }

    // 섬세한 비늘(그물망) 질감 오버레이
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.11)';
    ctx.lineWidth = 1;
    const step = 12;
    for (let row = 4; row < 20; row++) {
      const yy = row * step;
      const xOff = (row % 2) * (step * 0.5);
      for (let xx = -step; xx < 256 + step; xx += step) {
        ctx.beginPath();
        ctx.arc(xx + xOff, yy, step * 0.52, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
      }
    }

    const tex = new C_ENGINE.CanvasTexture(canvas);
    tex.colorSpace = C_ENGINE.SRGBColorSpace;
    return tex;
  }

  buildPondBasinAndWater(group) {
    const m = this.materials;
    const { cx, cz, rx, rz, waterY, bedY } = YEONHWAJI_CONFIG;

    // 1. 질감이 살아있는 연못 바닥
    const bedGeo = new C_ENGINE.CircleGeometry(1, this.isMobile ? 40 : 56);
    bedGeo.rotateX(-Math.PI / 2);
    const bedMat = new C_ENGINE.MeshStandardMaterial({
      map: this.createPondBedTexture(),
      roughness: 0.94,
      metalness: 0.02
    });
    const bedMesh = new C_ENGINE.Mesh(bedGeo, bedMat);
    bedMesh.position.set(cx, bedY, cz);
    bedMesh.scale.set(rx * 0.96, 1, rz * 0.96);
    bedMesh.receiveShadow = true;
    group.add(bedMesh);

    // 2. 수중 조약돌 (InstancedMesh — 단일 Draw Call)
    const pebbleCount = this.isMobile ? 24 : 46;
    const pebbleGeo = new C_ENGINE.SphereGeometry(1, 8, 6);
    const pebbleMat = new C_ENGINE.MeshStandardMaterial({
      color: 0x9b9888,
      roughness: 0.9,
      metalness: 0.02
    });
    const pebbleInst = new C_ENGINE.InstancedMesh(pebbleGeo, pebbleMat, pebbleCount);
    const dummy = new C_ENGINE.Object3D();
    const toneColor = new C_ENGINE.Color();
    for (let i = 0; i < pebbleCount; i++) {
      const ang = i * 2.39996;
      const rad = 0.14 + ((i * 17) % 72) / 100;
      const px = cx + Math.cos(ang) * rx * rad;
      const pz = cz + Math.sin(ang) * rz * rad;
      const s = 0.16 + (i % 4) * 0.085;
      dummy.position.set(px, bedY + 0.03, pz);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.set(s * 1.28, s * 0.44, s);
      dummy.updateMatrix();
      pebbleInst.setMatrixAt(i, dummy.matrix);
      toneColor.setHSL(0.12, 0.08, 0.46 + (i % 5) * 0.05);
      pebbleInst.setColorAt(i, toneColor);
    }
    pebbleInst.instanceMatrix.needsUpdate = true;
    if (pebbleInst.instanceColor) pebbleInst.instanceColor.needsUpdate = true;
    pebbleInst.receiveShadow = true;
    group.add(pebbleInst);

    // 3. 연못 둘레 각진 자연 화강암 호안석 (폭포 바위와 동일한 트라이플래너 화강암·상면 부분 이끼 재질로 일체화)
    const rockCount = this.isMobile ? 26 : 34;
    const shoreRockGeos = [
      this.waterfallBuilder.createFracturedBoulderGeo(801, 2, 0.0),
      this.waterfallBuilder.createFracturedBoulderGeo(802, 2, 0.0),
      this.waterfallBuilder.createFracturedBoulderGeo(803, 2, 0.0),
      this.waterfallBuilder.createFracturedBoulderGeo(804, 2, 0.0)
    ];
    for (let i = 0; i < rockCount; i++) {
      const ang = (i / rockCount) * Math.PI * 2;
      const jitter = Math.sin(i * 2.7) * 0.10;
      const px = cx + Math.cos(ang) * (rx + 0.08 + jitter);
      const pz = cz + Math.sin(ang) * (rz + 0.06 + jitter);
      if (Math.abs(pz - YEONHWAJI_CONFIG.bridge.centerZ) < 1.95) continue;
      // 북동쪽 자연 바위 계곡 폭포 합류 구간은 폭포 자체 바위 군락과 자연스럽게 이어지도록 개방
      if (Math.hypot(px - 31.4, pz - 2.6) < 3.45) continue;

      const sx = 0.62 + (i % 3) * 0.19;
      const sy = 0.36 + (i % 4) * 0.11;
      const sz = 0.58 + ((i + 1) % 3) * 0.18;
      const mat =
        i % 3 === 0
          ? this.waterfallBuilder.mossyGraniteMat
          : i % 2 === 0
            ? this.waterfallBuilder.cliffGraniteMat
            : this.waterfallBuilder.wetGraniteMat;
      const mesh = new C_ENGINE.Mesh(shoreRockGeos[i % shoreRockGeos.length], mat);
      mesh.position.set(px, -0.82, pz);
      mesh.scale.set(sx, sy, sz);
      mesh.rotation.set(0, ang + (i % 5) * 0.45, 0);
      mesh.castShadow = !this.isMobile;
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    // 4. 실사급 듀얼 스크롤 노멀맵 · 물리 프레넬(Schlick) 반사 · 햇살 반짝임 수면 셰이더 (단일 Draw Call)
    const waterGeo = new C_ENGINE.CircleGeometry(1, this.isMobile ? 48 : 72);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new C_ENGINE.MeshStandardMaterial({
      color: 0x0e2c2b,
      emissive: new C_ENGINE.Color(0x041212),
      emissiveIntensity: 0.10,
      transparent: true,
      opacity: 0.68,
      roughness: 0.04,
      metalness: 0.16,
      depthWrite: false
    });
    waterMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWaterTime = this.waterTimeUniform;
      shader.uniforms.uWaterNormalMap = { value: this.waterNormalTex };
      shader.uniforms.uWaterNoiseMap = { value: this.waterFoamNoiseTex };
      shader.vertexShader =
        `varying vec2 vPondUv;\nvarying vec3 vPondWorldPos;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vPondUv = uv;
           vec4 wp = modelMatrix * vec4(transformed, 1.0);
           vPondWorldPos = wp.xyz;`
        );
      shader.fragmentShader =
        `uniform float uWaterTime;
         uniform sampler2D uWaterNormalMap;
         uniform sampler2D uWaterNoiseMap;
         varying vec2 vPondUv;
         varying vec3 vPondWorldPos;\n` +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           vec2 pCentered = (vPondUv - 0.5) * 2.0;
           float radial = clamp(length(pCentered), 0.0, 1.0);

           // 서로 다른 방향·속도로 교차 스크롤되는 실사 2중 수면 노멀맵 샘플링
           vec2 uvA = vPondUv * 4.6 + vec2(uWaterTime * 0.024, uWaterTime * 0.017);
           vec2 uvB = vPondUv * 7.8 + vec2(-uWaterTime * 0.019, uWaterTime * 0.028);
           vec3 nA = texture2D(uWaterNormalMap, uvA).xyz * 2.0 - 1.0;
           vec3 nB = texture2D(uWaterNormalMap, uvB).xyz * 2.0 - 1.0;
           vec3 waterN = normalize(vec3((nA.x + nB.x) * 0.42, 1.0, (nA.y + nB.y) * 0.42));

           // 시선 벡터 & 반사 벡터 기반 물리 Schlick 프레넬 반사
           vec3 viewDir = normalize(cameraPosition - vPondWorldPos);
           float ndotv = clamp(dot(waterN, viewDir), 0.0, 1.0);
           float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 4.2);

           // 반사 방향에 따른 하늘·산자락·단풍 수관 반사색 계산
           vec3 reflDir = reflect(-viewDir, waterN);
           float skyElev = clamp(reflDir.y * 1.45, 0.0, 1.0);
           vec3 horizonRefl = vec3(0.24, 0.28, 0.22); // 주변 산·단풍 반사
           vec3 zenithSky = vec3(0.46, 0.64, 0.78);   // 맑은 가을 하늘 반사
           vec3 envReflect = mix(horizonRefl, zenithSky, smoothstep(0.05, 0.75, skyElev));

           // 태양 방향 미세 잔물결 스페큘러 윤슬 (날카롭고 유기적인 반짝임)
           vec3 sunDir = normalize(vec3(0.42, 0.76, 0.48));
           vec3 halfVec = normalize(sunDir + viewDir);
           float specSharp = pow(max(dot(waterN, halfVec), 0.0), 180.0);
           float specBroad = pow(max(dot(waterN, halfVec), 0.0), 28.0);

           // 얕은 수중 미세 커스틱스(햇살 굴절) + 비어-람베르트 수심 흡수
           float caustA = texture2D(uWaterNoiseMap, uvA * 1.15 + waterN.xz * 0.08).g;
           float caustB = texture2D(uWaterNoiseMap, uvB * 1.05 - waterN.xz * 0.08).g;
           float caustics = smoothstep(0.54, 0.88, caustA * caustB * 1.9);

           vec3 deepWater = vec3(0.03, 0.13, 0.14);
           vec3 shallowWater = vec3(0.09, 0.24, 0.22);
           vec3 bodyCol = mix(deepWater, shallowWater, smoothstep(0.45, 0.98, radial));
           bodyCol += vec3(0.14, 0.24, 0.21) * caustics * (0.28 + 0.35 * radial);

           // 최종 수면색: 수중 깊이 + 프레넬 환경 반사 + 날카로운 햇살 윤슬
           diffuseColor.rgb = mix(bodyCol, envReflect, clamp(fresnel * 0.82, 0.0, 0.84));
           diffuseColor.rgb += vec3(1.0, 0.96, 0.86) * (specSharp * 1.35 + specBroad * 0.14);

           // 위에서 내려다볼 땐 맑게 비단잉어가 비치고, 비스듬히 볼 땐 거울처럼 반사 + 가장자리 자연 페이드
           float shoreFeather = smoothstep(1.0, 0.92, radial);
           float baseAlpha = mix(0.26, 0.54, smoothstep(0.18, 0.94, radial));
           diffuseColor.a = clamp(baseAlpha + fresnel * 0.56 + specSharp * 0.45, 0.24, 0.92) * shoreFeather;`
        );
    };
    waterMat.customProgramCacheKey = () => 'yeonhwaji-water-pbr-normal-v4';

    const waterMesh = new C_ENGINE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(cx, waterY, cz);
    waterMesh.scale.set(rx * 0.99, 1, rz * 0.99);
    waterMesh.receiveShadow = true;
    waterMesh.renderOrder = 2;
    group.add(waterMesh);

    // 5. 잔잔한 수면 파문 링
    const rippleCenters = [
      [cx - 1.9, cz + 3.1],
      [cx + 2.2, cz - 3.5],
      [cx - 2.3, cz - 2.6],
      [cx + 1.5, cz + 4.0]
    ];
    rippleCenters.forEach(([rxPos, rzPos], idx) => {
      const rGeo = new C_ENGINE.RingGeometry(0.16, 0.22, 28);
      rGeo.rotateX(-Math.PI / 2);
      const rMat = new C_ENGINE.MeshBasicMaterial({
        color: 0xe6faf7,
        transparent: true,
        opacity: 0.34,
        depthWrite: false
      });
      const rMesh = new C_ENGINE.Mesh(rGeo, rMat);
      rMesh.position.set(rxPos, waterY + 0.012, rzPos);
      rMesh.renderOrder = 3;
      rMesh.userData.dynamic = true;
      group.add(rMesh);
      this.ripples.push({
        mesh: rMesh,
        mat: rMat,
        phase: idx * 1.45,
        speed: 0.55 + (idx % 2) * 0.14
      });
    });
  }

  buildCliffWaterfall(group) {
    const res = this.waterfallBuilder.build(group);
    if (res.ripples?.length) this.ripples.push(...res.ripples);
    if (res.mists?.length) this.waterfallMists.push(...res.mists);
    if (res.drops?.length) this.waterfallDrops.push(...res.drops);
  }

  buildShoreReedsInstanced(group) {
    const { cx, cz, rx, rz, waterY } = YEONHWAJI_CONFIG;
    const reedCount = this.isMobile ? 36 : 72;
    const bladeGeo = new C_ENGINE.ConeGeometry(0.032, 0.85, 4);
    bladeGeo.translate(0, 0.425, 0);
    const bladeMat = new C_ENGINE.MeshStandardMaterial({
      color: 0x5c7c46,
      roughness: 0.84,
      metalness: 0.02
    });
    const inst = new C_ENGINE.InstancedMesh(bladeGeo, bladeMat, reedCount);
    const dummy = new C_ENGINE.Object3D();
    const col = new C_ENGINE.Color();

    let placed = 0;
    const clusters = [
      { ang: 0.72, spread: 0.24 },
      { ang: 2.38, spread: 0.24 },
      { ang: 3.92, spread: 0.24 },
      { ang: 5.55, spread: 0.24 }
    ];
    for (let i = 0; i < reedCount; i++) {
      const cl = clusters[i % clusters.length];
      const ang = cl.ang + (((i * 31) % 100) / 100 - 0.5) * cl.spread;
      const radMul = 0.94 + ((i * 13) % 10) * 0.008;
      const px = cx + Math.cos(ang) * rx * radMul;
      const pz = cz + Math.sin(ang) * rz * radMul;
      const hScale = 0.65 + (i % 5) * 0.18;
      dummy.position.set(px, waterY - 0.05, pz);
      dummy.rotation.set(
        Math.sin(i * 1.7) * 0.18,
        i * 0.9,
        Math.cos(i * 2.1) * 0.18
      );
      dummy.scale.set(1, hScale, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(placed, dummy.matrix);
      col.setHSL(0.24 + (i % 3) * 0.02, 0.32, 0.34 + (i % 4) * 0.04);
      inst.setColorAt(placed, col);
      placed++;
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  }

  createCuppedLotusPadGeo(radSegs = 6, angSegs = 28) {
    // 중앙이 살짝 오목하고 가장자리가 물결치듯 자연스럽게 들린 3D 연잎 지오메트리
    const positions = [];
    const uvs = [];
    const indices = [];
    const startAng = 0.16;
    const spanAng = Math.PI * 2 - 0.32;

    // 중심점 (배꼽)
    positions.push(0, -0.012, 0);
    uvs.push(0.5, 0.5);

    for (let ir = 1; ir <= radSegs; ir++) {
      const r = ir / radSegs;
      for (let ia = 0; ia <= angSegs; ia++) {
        const a = startAng + (ia / angSegs) * spanAng;
        const ruffle = Math.sin(a * 7.0) * 0.016 * r * r + Math.cos(a * 11.0) * 0.008 * r * r;
        const radJitter = 1.0 + Math.sin(a * 5.0) * 0.03 * r + Math.cos(a * 9.0) * 0.018 * r;
        const rr = r * radJitter;
        const px = Math.cos(a) * rr;
        const pz = Math.sin(a) * rr;
        // 컵 모양 완만한 곡률 + 가장자리 물결
        const py = -0.012 + Math.pow(r, 2.2) * 0.048 + ruffle;
        positions.push(px, py, pz);
        uvs.push(0.5 + Math.cos(a) * r * 0.49, 0.5 + Math.sin(a) * r * 0.49);
      }
    }

    const ringStride = angSegs + 1;
    // 중심 삼각형 팬
    for (let ia = 0; ia < angSegs; ia++) {
      indices.push(0, 1 + ia + 1, 1 + ia);
    }
    // 바깥쪽 링 쿼드
    for (let ir = 1; ir < radSegs; ir++) {
      const r0 = 1 + (ir - 1) * ringStride;
      const r1 = 1 + ir * ringStride;
      for (let ia = 0; ia < angSegs; ia++) {
        const a = r0 + ia;
        const b = r0 + ia + 1;
        const c = r1 + ia;
        const d = r1 + ia + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new C_ENGINE.BufferGeometry();
    geo.setAttribute('position', new C_ENGINE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new C_ENGINE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  createLotusPetalGeo() {
    // 오목한 배(숟가락) 형태로 끝이 뾰족하게 모이는 사실적 연꽃 꽃잎 지오메트리
    const segU = 6;
    const segV = 8;
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV; // 0(밑동) ~ 1(꽃잎 끝)
      // 중간이 넓고 밑동과 끝이 뾰족한 연꽃잎 윤곽
      const halfW = Math.sin(Math.pow(v, 0.78) * Math.PI) * 0.068;
      const y = v * 0.24;
      // 세로 방향 완만한 바깥/안쪽 굽음
      const bendZ = Math.sin(v * Math.PI) * 0.038 - Math.pow(v, 2.4) * 0.015;
      for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU;
        const nx = (u - 0.5) * 2.0; // -1 ~ +1
        const px = nx * halfW;
        // 가로 방향 오목한 컵 곡률
        const cupZ = (1.0 - nx * nx) * 0.022 * Math.sin(v * Math.PI);
        positions.push(px, y, bendZ + cupZ);
        uvs.push(u, v);
      }
    }

    const stride = segU + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * stride + iu;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new C_ENGINE.BufferGeometry();
    geo.setAttribute('position', new C_ENGINE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new C_ENGINE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  buildLotusClusters(group) {
    const { cx, cz, waterY } = YEONHWAJI_CONFIG;

    const padGeo = this.createCuppedLotusPadGeo(6, 28);
    const padTex = this.createLotusPadTexture();

    const padMats = [
      new C_ENGINE.MeshStandardMaterial({
        map: padTex,
        color: 0xcbe2be,
        roughness: 0.56,
        metalness: 0.04,
        side: C_ENGINE.DoubleSide
      }),
      new C_ENGINE.MeshStandardMaterial({
        map: padTex,
        color: 0xb7d4aa,
        roughness: 0.58,
        metalness: 0.04,
        side: C_ENGINE.DoubleSide
      }),
      new C_ENGINE.MeshStandardMaterial({
        map: padTex,
        color: 0xd9e8c5,
        roughness: 0.52,
        metalness: 0.05,
        side: C_ENGINE.DoubleSide
      })
    ];

    const padSpecs = [
      // 북서 군락
      { x: cx - 3.6, z: cz + 4.4, r: 0.56, rot: 0.4, flower: 'pink', stemH: 0.16 },
      { x: cx - 2.6, z: cz + 5.1, r: 0.44, rot: 1.8, bud: 'pink' },
      { x: cx - 4.2, z: cz + 3.2, r: 0.48, rot: 2.9, flower: 'white', stemH: 0.12 },
      { x: cx - 3.1, z: cz + 3.8, r: 0.36, rot: 4.1 },
      { x: cx - 2.0, z: cz + 5.8, r: 0.44, rot: 0.9, flower: 'pink', stemH: 0.19 },
      // 북동 군락 (폭포 아래 연못가)
      { x: cx + 2.8, z: cz + 4.8, r: 0.55, rot: 2.2, flower: 'white', stemH: 0.15 },
      { x: cx + 3.8, z: cz + 3.9, r: 0.46, rot: 5.1, bud: 'pink' },
      { x: cx + 2.1, z: cz + 5.7, r: 0.42, rot: 1.1, flower: 'pink', stemH: 0.14 },
      { x: cx + 4.3, z: cz + 2.6, r: 0.45, rot: 3.4 },
      { x: cx + 1.4, z: cz + 6.3, r: 0.38, rot: 0.6, bud: 'white' },
      // 남서 군락
      { x: cx - 3.4, z: cz - 4.5, r: 0.52, rot: 1.5, flower: 'pink', stemH: 0.16 },
      { x: cx - 2.4, z: cz - 5.4, r: 0.43, rot: 3.7, bud: 'pink' },
      { x: cx - 4.2, z: cz - 3.3, r: 0.47, rot: 0.2, flower: 'white', stemH: 0.13 },
      { x: cx - 1.7, z: cz - 6.1, r: 0.39, rot: 2.6 },
      // 남동 군락
      { x: cx + 3.1, z: cz - 4.7, r: 0.52, rot: 4.4, flower: 'pink', stemH: 0.18 },
      { x: cx + 4.0, z: cz - 3.7, r: 0.44, rot: 0.8, flower: 'white', stemH: 0.14 },
      { x: cx + 2.2, z: cz - 5.8, r: 0.42, rot: 2.1 },
      { x: cx + 1.2, z: cz - 6.4, r: 0.36, rot: 5.5, flower: 'pink', stemH: 0.15 }
    ];

    const pinkPetalMat = new C_ENGINE.MeshStandardMaterial({
      map: this.createLotusPetalTexture('pink'),
      roughness: 0.42,
      metalness: 0.02,
      side: C_ENGINE.DoubleSide
    });
    const whitePetalMat = new C_ENGINE.MeshStandardMaterial({
      map: this.createLotusPetalTexture('white'),
      roughness: 0.40,
      metalness: 0.02,
      side: C_ENGINE.DoubleSide
    });
    const podMat = new C_ENGINE.MeshStandardMaterial({
      color: 0xc8b94d,
      roughness: 0.65,
      metalness: 0.02
    });
    const stamenMat = new C_ENGINE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: new C_ENGINE.Color(0x92400e),
      emissiveIntensity: 0.16,
      roughness: 0.52
    });
    const stemMat = new C_ENGINE.MeshStandardMaterial({
      color: 0x3b5e34,
      roughness: 0.78,
      metalness: 0.02
    });

    const petalGeo = this.createLotusPetalGeo();
    const podGeo = new C_ENGINE.CylinderGeometry(0.056, 0.026, 0.068, 10);
    const stamenTipGeo = new C_ENGINE.SphereGeometry(0.011, 5, 4);

    padSpecs.forEach((spec, idx) => {
      const padGroup = new C_ENGINE.Group();
      padGroup.position.set(spec.x, waterY + 0.014, spec.z);
      padGroup.rotation.y = spec.rot;
      padGroup.userData.dynamic = true;

      const padMesh = new C_ENGINE.Mesh(padGeo, padMats[idx % padMats.length]);
      padMesh.scale.setScalar(spec.r);
      padMesh.receiveShadow = true;
      padGroup.add(padMesh);

      if (spec.flower) {
        const stemH = spec.stemH || 0.15;
        const fx = spec.r * 0.24;
        const fz = -spec.r * 0.12;

        // 연꽃 줄기(연대)
        const stemMesh = new C_ENGINE.Mesh(
          new C_ENGINE.CylinderGeometry(0.012, 0.016, stemH + 0.18, 6),
          stemMat
        );
        stemMesh.position.set(fx, stemH * 0.5 - 0.08, fz);
        stemMesh.rotation.z = -0.06;
        padGroup.add(stemMesh);

        const flowerGroup = new C_ENGINE.Group();
        flowerGroup.position.set(fx, stemH, fz);
        const pMat = spec.flower === 'pink' ? pinkPetalMat : whitePetalMat;

        // 3겹 오목한 연꽃잎 (외겹 9장 · 중겹 8장 · 내겹 6장)
        const tiers = [
          { count: 9, tilt: 1.08, scale: 1.08, dist: 0.032, yOff: 0.0 },
          { count: 8, tilt: 0.74, scale: 0.94, dist: 0.024, yOff: 0.012 },
          { count: 6, tilt: 0.40, scale: 0.78, dist: 0.016, yOff: 0.022 }
        ];
        tiers.forEach((tier, tIdx) => {
          for (let p = 0; p < tier.count; p++) {
            const a = (p / tier.count) * Math.PI * 2 + tIdx * 0.36;
            const petal = new C_ENGINE.Mesh(petalGeo, pMat);
            petal.scale.setScalar(tier.scale);
            petal.position.set(Math.cos(a) * tier.dist, tier.yOff, Math.sin(a) * tier.dist);
            petal.rotation.order = 'YXZ';
            petal.rotation.y = -a + Math.PI * 0.5;
            petal.rotation.x = tier.tilt;
            flowerGroup.add(petal);
          }
        });

        // 중앙 연밥(화탁) + 둘러싼 황금 수술 고리
        const podMesh = new C_ENGINE.Mesh(podGeo, podMat);
        podMesh.position.y = 0.064;
        flowerGroup.add(podMesh);

        const stamenCount = 12;
        for (let s = 0; s < stamenCount; s++) {
          const sa = (s / stamenCount) * Math.PI * 2;
          const st = new C_ENGINE.Mesh(stamenTipGeo, stamenMat);
          st.position.set(Math.cos(sa) * 0.066, 0.082 + (s % 2) * 0.01, Math.sin(sa) * 0.066);
          flowerGroup.add(st);
        }

        padGroup.add(flowerGroup);
      } else if (spec.bud) {
        // 아직 피지 않은 우아한 연꽃 봉오리
        const bx = -spec.r * 0.22;
        const bz = spec.r * 0.16;
        const budH = 0.18;
        const stemMesh = new C_ENGINE.Mesh(
          new C_ENGINE.CylinderGeometry(0.010, 0.014, budH + 0.16, 6),
          stemMat
        );
        stemMesh.position.set(bx, budH * 0.5 - 0.07, bz);
        padGroup.add(stemMesh);

        const budGroup = new C_ENGINE.Group();
        budGroup.position.set(bx, budH, bz);
        const bMat = spec.bud === 'pink' ? pinkPetalMat : whitePetalMat;
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * Math.PI * 2;
          const petal = new C_ENGINE.Mesh(petalGeo, bMat);
          petal.scale.set(0.68, 0.76, 0.68);
          petal.position.set(Math.cos(a) * 0.008, 0, Math.sin(a) * 0.008);
          petal.rotation.order = 'YXZ';
          petal.rotation.y = -a + Math.PI * 0.5;
          petal.rotation.x = 0.18;
          budGroup.add(petal);
        }
        padGroup.add(budGroup);
      }

      group.add(padGroup);
      this.lotusPads.push({ group: padGroup, baseY: waterY + 0.014, phase: idx * 0.8 });
    });
  }

  buildCheongpungBridge(group) {
    const m = this.materials;
    const br = YEONHWAJI_CONFIG.bridge;
    const bridgeGroup = new C_ENGINE.Group();
    bridgeGroup.name = 'CheongpungBridge';

    const span = br.maxX - br.minX;
    const plankCount = 44;
    const dxStep = span / plankCount;

    // 0. 다리 양 끝 화강암 석축 교대(橋臺)
    for (const endX of [br.minX - 0.15, br.maxX + 0.15]) {
      m.createMesh(
        new C_ENGINE.RoundedBoxGeometry(0.75, 0.42, br.deckWidth + 0.45, 2, 0.03),
        m.matStone,
        bridgeGroup,
        { pos: [endX, -0.96, br.centerZ], tone: 0.91 }
      );
    }

    // 1. 아치형 상판 널빤지 및 좌·우 홍예 들보
    for (let i = 0; i < plankCount; i++) {
      const px = br.minX + (i + 0.5) * dxStep;
      const py = getCheongpungBridgeY(px);
      const yPrev = getCheongpungBridgeY(px - dxStep * 0.5);
      const yNext = getCheongpungBridgeY(px + dxStep * 0.5);
      const slopeAngle = Math.atan2(yNext - yPrev, dxStep);

      m.createMesh(
        new C_ENGINE.RoundedBoxGeometry(dxStep - 0.03, 0.12, br.deckWidth, 2, 0.015),
        m.matFloorWood,
        bridgeGroup,
        {
          pos: [px, py - 0.06, br.centerZ],
          rot: [0, 0, slopeAngle],
          tone: 0.92 + (i % 5) * 0.025
        }
      );

      for (const zBeam of [br.centerZ - 1.08, br.centerZ + 1.08]) {
        m.createMesh(
          new C_ENGINE.RoundedBoxGeometry(dxStep + 0.02, 0.22, 0.2, 2, 0.015),
          m.matDarkTimber,
          bridgeGroup,
          {
            pos: [px, py - 0.21, zBeam],
            rot: [0, 0, slopeAngle],
            tone: 0.9
          }
        );
      }
    }

    // 2. 수중 화강암 교각 (2개소 — 주춧돌 + 팔각 돌기둥 + 석재 멍에보)
    for (const pierX of br.pierXs) {
      const deckY = getCheongpungBridgeY(pierX);
      const colH = deckY - 0.18 - YEONHWAJI_CONFIG.bedY;
      const colCenterY = YEONHWAJI_CONFIG.bedY + colH * 0.5;
      for (const zPier of [br.centerZ - 1.05, br.centerZ + 1.05]) {
        m.createMesh(
          new C_ENGINE.CylinderGeometry(0.24, 0.31, colH, 8),
          m.matStone,
          bridgeGroup,
          { pos: [pierX, colCenterY, zPier], tone: 0.88 }
        );
        m.createMesh(
          new C_ENGINE.CylinderGeometry(0.42, 0.48, 0.24, 8),
          m.matStone,
          bridgeGroup,
          { pos: [pierX, YEONHWAJI_CONFIG.bedY + 0.12, zPier], tone: 0.84 }
        );
      }
      m.createMesh(
        new C_ENGINE.RoundedBoxGeometry(0.42, 0.24, 2.65, 2, 0.02),
        m.matStone,
        bridgeGroup,
        { pos: [pierX, deckY - 0.29, br.centerZ], tone: 0.92 }
      );
    }

    // 3. 전통 계자난간 (상단 붉은 난간대 · 중단 옥빛 난간대 · 하엽동자 살대)
    const railSteps = 22;
    const railDx = (span - 0.4) / railSteps;
    for (const zRail of [br.centerZ - 1.24, br.centerZ + 1.24]) {
      for (let i = 0; i < railSteps; i++) {
        const rx0 = br.minX + 0.2 + i * railDx;
        const rx1 = rx0 + railDx;
        const rxMid = (rx0 + rx1) * 0.5;
        const y0 = getCheongpungBridgeY(rx0);
        const y1 = getCheongpungBridgeY(rx1);
        const yMid = (y0 + y1) * 0.5;
        const slope = Math.atan2(y1 - y0, railDx);
        const segLen = Math.hypot(railDx, y1 - y0) + 0.02;

        m.createMesh(
          new C_ENGINE.RoundedBoxGeometry(segLen, 0.1, 0.13, 2, 0.015),
          m.matDancheongRed,
          bridgeGroup,
          { pos: [rxMid, yMid + 0.8, zRail], rot: [0, 0, slope] }
        );
        m.createMesh(
          new C_ENGINE.RoundedBoxGeometry(segLen, 0.08, 0.09, 2, 0.012),
          m.matDancheongJade,
          bridgeGroup,
          { pos: [rxMid, yMid + 0.44, zRail], rot: [0, 0, slope] }
        );
        // 수직 동자주 + 하엽 장식판
        m.createMesh(
          new C_ENGINE.RoundedBoxGeometry(0.08, 0.78, 0.08, 2, 0.01),
          m.matTimber,
          bridgeGroup,
          { pos: [rx0, y0 + 0.39, zRail], tone: 0.95 }
        );
        if (i % 2 === 1) {
          m.createMesh(
            new C_ENGINE.RoundedBoxGeometry(0.22, 0.28, 0.05, 2, 0.01),
            m.matDancheongRed,
            bridgeGroup,
            { pos: [rxMid, yMid + 0.22, zRail] }
          );
        }
      }
    }

    // 4. 다리 양 끝 및 중앙 엄지기둥 + 연봉 장식 + 처마형 교량 초롱불
    const newelXs = [br.minX + 0.2, (br.minX + br.maxX) * 0.5, br.maxX - 0.2];
    for (const nx of newelXs) {
      const ny = getCheongpungBridgeY(nx);
      const isEnd = nx < br.minX + 1 || nx > br.maxX - 1;
      for (const zRail of [br.centerZ - 1.24, br.centerZ + 1.24]) {
        // 북측 중앙은 '淸 風 橋' 현판 좌·우 쌍기둥으로 대체하여 가운데 '風' 글자 가림 방지
        if (!isEnd && zRail < br.centerZ) continue;
        m.createMesh(
          new C_ENGINE.RoundedBoxGeometry(0.2, 1.12, 0.2, 2, 0.02),
          m.matDarkTimber,
          bridgeGroup,
          { pos: [nx, ny + 0.54, zRail], tone: 0.96 }
        );
        if (isEnd) {
          m.createMesh(
            new C_ENGINE.RoundedBoxGeometry(0.28, 0.06, 0.28, 2, 0.01),
            m.matDarkTimber,
            bridgeGroup,
            { pos: [nx, ny + 1.11, zRail] }
          );
          m.createMesh(
            new C_ENGINE.RoundedBoxGeometry(0.24, 0.3, 0.24, 2, 0.02),
            m.matWarmHanji,
            bridgeGroup,
            { pos: [nx, ny + 1.27, zRail], castShadow: false }
          );
          m.createMesh(
            new C_ENGINE.ConeGeometry(0.28, 0.16, 4),
            m.matRealisticGiwa,
            bridgeGroup,
            { pos: [nx, ny + 1.49, zRail], rot: [0, Math.PI * 0.25, 0] }
          );
          m.createMesh(
            new C_ENGINE.SphereGeometry(0.05, 8, 6),
            m.matBronze,
            bridgeGroup,
            { pos: [nx, ny + 1.59, zRail] }
          );
        } else {
          // 남측 중앙 엄지기둥 황동 연꽃 봉오리(연봉) 장식
          m.createMesh(
            new C_ENGINE.CylinderGeometry(0.13, 0.11, 0.07, 10),
            m.matBronze,
            bridgeGroup,
            { pos: [nx, ny + 1.12, zRail] }
          );
          m.createMesh(
            new C_ENGINE.SphereGeometry(0.115, 12, 10),
            m.matBronze,
            bridgeGroup,
            { pos: [nx, ny + 1.24, zRail], scale: [1, 1.32, 1] }
          );
        }
      }
    }

    // 5. 청풍교(淸 風 橋) 현판 및 좌·우 쌍기둥 프레임 (북측 중앙, 세 글자 완전 무가림 노출)
    const centerX = (br.minX + br.maxX) * 0.5;
    const centerY = getCheongpungBridgeY(centerX);
    const northRailZ = br.centerZ - 1.24;
    for (const dxPost of [-0.86, 0.86]) {
      const px = centerX + dxPost;
      const py = getCheongpungBridgeY(px);
      m.createMesh(
        new C_ENGINE.RoundedBoxGeometry(0.16, 1.44, 0.16, 2, 0.02),
        m.matDarkTimber,
        bridgeGroup,
        { pos: [px, py + 0.72, northRailZ], tone: 0.96 }
      );
      m.createMesh(
        new C_ENGINE.SphereGeometry(0.095, 10, 8),
        m.matBronze,
        bridgeGroup,
        { pos: [px, py + 1.5, northRailZ], scale: [1, 1.28, 1] }
      );
    }
    // 현판 상단 보호 갓(처마)
    m.createMesh(
      new C_ENGINE.RoundedBoxGeometry(1.94, 0.09, 0.28, 2, 0.015),
      m.matDarkTimber,
      bridgeGroup,
      { pos: [centerX, centerY + 1.44, northRailZ] }
    );
    const plaqueTex = this.createPlaqueTexture('淸 風 橋');
    const plaqueMat = new C_ENGINE.MeshStandardMaterial({
      map: plaqueTex,
      roughness: 0.55,
      metalness: 0.06
    });
    const plaqueMesh = new C_ENGINE.Mesh(
      new C_ENGINE.RoundedBoxGeometry(1.56, 0.48, 0.09, 2, 0.015),
      plaqueMat
    );
    plaqueMesh.position.set(centerX, centerY + 1.16, northRailZ);
    bridgeGroup.add(plaqueMesh);

    // 6. 청풍교는 자연광(Hemisphere + DirectionalLight)으로 표현 (PointLight 절감)
    group.add(bridgeGroup);
  }

  createPlaqueTexture(text) {
    return TextureFactory.createSimplePlaqueTexture(text);
  }

  createKoiBodyGeo() {
    // 유선형 비단잉어 체형 (넓은 어깨와 등선, 매끄럽게 가늘어지는 꼬리자루)
    const profile = [
      new C_ENGINE.Vector2(0.004, -0.34), // 꼬리자루 끝
      new C_ENGINE.Vector2(0.028, -0.26),
      new C_ENGINE.Vector2(0.062, -0.15),
      new C_ENGINE.Vector2(0.102, -0.02),
      new C_ENGINE.Vector2(0.122, 0.10),  // 가장 도톰한 가슴·어깨
      new C_ENGINE.Vector2(0.110, 0.21),  // 아가미
      new C_ENGINE.Vector2(0.074, 0.29),  // 이마
      new C_ENGINE.Vector2(0.032, 0.34),  // 주둥이
      new C_ENGINE.Vector2(0.002, 0.355)
    ];
    const geo = new C_ENGINE.LatheGeometry(profile, 18);
    // +Y(Lathe 축)를 +Z(전진 방향)로 회전, 등·배는 약간 도톰하고 좌우는 유선형으로 다듬음
    geo.rotateX(Math.PI * 0.5);
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      pos.setXYZ(i, vx * 0.86, vy * 1.06, vz);
    }
    geo.computeVertexNormals();
    return geo;
  }

  createForkedTailFinGeo() {
    // 우아하게 두 갈래로 갈라지는 반투명 베일 꼬리지느러미
    const s = new C_ENGINE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(0.09, 0.14, 0.22, 0.18);
    s.quadraticCurveTo(0.16, 0.05, 0.11, 0.0);
    s.quadraticCurveTo(0.16, -0.05, 0.22, -0.18);
    s.quadraticCurveTo(0.09, -0.14, 0, 0);
    const geo = new C_ENGINE.ShapeGeometry(s, 8);
    // +X(Shape) -> -Z(꼬리 뒤쪽), +Y(Shape) -> +Y(위아래)
    geo.rotateY(Math.PI * 0.5);
    return geo;
  }

  createPectoralFinGeo() {
    // 둥근 부채꼴 가슴지느러미
    const s = new C_ENGINE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(0.06, 0.06, 0.16, 0.02);
    s.quadraticCurveTo(0.15, -0.07, 0.04, -0.09);
    s.quadraticCurveTo(0.0, -0.04, 0, 0);
    const geo = new C_ENGINE.ShapeGeometry(s, 8);
    geo.rotateX(-Math.PI * 0.5);
    return geo;
  }

  createDorsalFinGeo() {
    // 등선을 따라 유려하게 뻗은 등지느러미
    const s = new C_ENGINE.Shape();
    s.moveTo(0.10, 0);
    s.quadraticCurveTo(0.04, 0.12, -0.14, 0.09);
    s.quadraticCurveTo(-0.18, 0.03, -0.14, 0);
    s.lineTo(0.10, 0);
    const geo = new C_ENGINE.ShapeGeometry(s, 8);
    geo.rotateY(Math.PI * 0.5);
    return geo;
  }

  buildSwimmingFish(group) {
    const { cx, cz, rx, rz, bedY } = YEONHWAJI_CONFIG;
    const fishCount = this.isMobile ? 12 : 18;

    const koiMats = [0, 1, 2, 3, 4].map((vIdx) => {
      const tex = this.createKoiTexture(vIdx);
      const finColors = [0xfef3ee, 0xfaf7f2, 0xfde047, 0xffffff, 0xf3e8e2];
      return {
        body: new C_ENGINE.MeshStandardMaterial({
          map: tex,
          emissive: new C_ENGINE.Color(vIdx === 2 ? 0x5c3a04 : 0x26120c),
          emissiveIntensity: 0.12,
          roughness: 0.22,
          metalness: 0.14
        }),
        fin: new C_ENGINE.MeshStandardMaterial({
          color: finColors[vIdx],
          transparent: true,
          opacity: 0.68,
          roughness: 0.26,
          metalness: 0.06,
          side: C_ENGINE.DoubleSide
        })
      };
    });

    const bodyGeo = this.createKoiBodyGeo();
    const tailGeo = this.createForkedTailFinGeo();
    const dorsalGeo = this.createDorsalFinGeo();
    const pecGeo = this.createPectoralFinGeo();
    const eyeGeo = new C_ENGINE.SphereGeometry(0.017, 7, 6);
    const eyeMat = new C_ENGINE.MeshStandardMaterial({ color: 0x0b0f14, roughness: 0.12, metalness: 0.2 });

    const shadowGeo = new C_ENGINE.CircleGeometry(0.28, 12);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new C_ENGINE.MeshBasicMaterial({
      color: 0x06100f,
      transparent: true,
      opacity: 0.30,
      depthWrite: false
    });

    for (let i = 0; i < fishCount; i++) {
      const matSet = koiMats[i % koiMats.length];
      const fishGroup = new C_ENGINE.Group();
      fishGroup.userData.dynamic = true;
      const fishScale = 0.92 + (i % 4) * 0.18;
      fishGroup.scale.setScalar(fishScale);

      const bodyMesh = new C_ENGINE.Mesh(bodyGeo, matSet.body);
      fishGroup.add(bodyMesh);

      const dorsal = new C_ENGINE.Mesh(dorsalGeo, matSet.fin);
      dorsal.position.set(0, 0.105, -0.02);
      fishGroup.add(dorsal);

      // 좌·우 부채꼴 가슴지느러미
      const leftFin = new C_ENGINE.Mesh(pecGeo, matSet.fin);
      leftFin.position.set(-0.088, -0.025, 0.12);
      leftFin.rotation.y = Math.PI - 0.35;
      fishGroup.add(leftFin);

      const rightFin = new C_ENGINE.Mesh(pecGeo, matSet.fin);
      rightFin.position.set(0.088, -0.025, 0.12);
      rightFin.rotation.y = 0.35;
      fishGroup.add(rightFin);

      for (const side of [-1, 1]) {
        const eye = new C_ENGINE.Mesh(eyeGeo, eyeMat);
        eye.position.set(side * 0.056, 0.028, 0.265);
        fishGroup.add(eye);
      }

      const tailPivot = new C_ENGINE.Group();
      tailPivot.position.set(0, 0, -0.32);
      const tailMesh = new C_ENGINE.Mesh(tailGeo, matSet.fin);
      tailPivot.add(tailMesh);
      fishGroup.add(tailPivot);

      // 수중 바닥 그림자
      const shadowMesh = new C_ENGINE.Mesh(shadowGeo, shadowMat);
      shadowMesh.position.set(cx, bedY + 0.025, cz);
      shadowMesh.scale.set(fishScale * 0.72, 1, fishScale * 1.55);
      group.add(shadowMesh);

      const orbitRx = rx * (0.24 + ((i * 19) % 52) / 100);
      const orbitRz = rz * (0.24 + ((i * 23) % 54) / 100);
      // 수면(-0.92) 바로 아래(-1.08 ~ -1.32)를 유유히 헤엄쳐 선명한 비단잉어 무늬가 잘 보이도록 조정
      const baseDepth = -1.07 - (i % 5) * 0.06;
      const dir = i % 2 === 0 ? 1 : -1;

      group.add(fishGroup);
      this.fishList.push({
        group: fishGroup,
        bodyMesh,
        tailPivot,
        leftFin,
        rightFin,
        shadowMesh,
        cx,
        cz,
        orbitRx,
        orbitRz,
        baseDepth,
        speed: (0.075 + (i % 4) * 0.022) * dir,
        phase: (i / fishCount) * Math.PI * 2,
        wobbleAmp: 0.38 + (i % 3) * 0.20,
        tailSpeed: 2.8 + (i % 4) * 0.55
      });
    }
  }

  buildLakesidePathsAndBench(group) {
    const m = this.materials;
    const { cx, cz, rx, rz, bridge } = YEONHWAJI_CONFIG;

    // 1. 중앙 마당(x=16.5) -> 청풍교 서쪽 입구(x=20.4) 연결 박석길
    for (let i = 0; i < 6; i++) {
      const px = 16.6 + i * 0.72;
      m.createMesh(
        new C_ENGINE.RoundedBoxGeometry(0.64, 0.075, 2.25 + (i % 2) * 0.2, 2, 0.02),
        m.matStone,
        group,
        { pos: [px, -0.795, bridge.centerZ], tone: 0.92 + (i % 3) * 0.03 }
      );
    }

    // 2. 연못 동쪽 호안(x=36.6 ~ 38.6) 산책 박석
    for (let i = -5; i <= 5; i++) {
      const pz = cz + i * 1.42;
      const px = cx + rx + 1.55 + Math.cos(i * 0.4) * 0.25;
      m.createMesh(
        new C_ENGINE.RoundedBoxGeometry(1.15, 0.07, 1.05, 2, 0.02),
        m.matStone,
        group,
        { pos: [px, -0.795, pz], rot: [0, (i % 2) * 0.05, 0], tone: 0.93 }
      );
    }

    // 북측·남측 연못 둘레 징검돌 (북동쪽 폭포 암벽 구간은 자연스럽게 개방)
    for (const zSign of [-1, 1]) {
      for (let i = -3; i <= 3; i++) {
        if (zSign === 1 && i >= 0) continue;
        const px = cx + i * 1.75;
        const pz = cz + zSign * (rz + 1.45) - zSign * Math.abs(i) * 0.14;
        m.createMesh(
          new C_ENGINE.RoundedBoxGeometry(1.12, 0.07, 0.92, 2, 0.02),
          m.matStone,
          group,
          { pos: [px, -0.795, pz], tone: 0.92 + (Math.abs(i) % 3) * 0.025 }
        );
      }
    }

    // 동쪽 언덕 쉼터 목조 벤치 (x=38.2, z=-1.2)
    m.createMesh(
      new C_ENGINE.RoundedBoxGeometry(0.62, 0.09, 2.4, 2, 0.02),
      m.matTimber,
      group,
      { pos: [38.2, -0.36, -1.2], tone: 0.95 }
    );
    for (const dz of [-0.92, 0.92]) {
      m.createMesh(
        new C_ENGINE.RoundedBoxGeometry(0.52, 0.42, 0.14, 2, 0.015),
        m.matStone,
        group,
        { pos: [38.2, -0.6, -1.2 + dz], tone: 0.9 }
      );
    }

    // 동쪽 호안 작은 화강암 석등 (x=37.6, z=-8.2)
    this.buildSmallGardenStoneLantern(group, 37.6, -0.78, -8.2);
  }

  buildSmallGardenStoneLantern(parent, x, y, z) {
    const m = this.materials;
    const lg = new C_ENGINE.Group();
    lg.position.set(x, y, z);

    m.createMesh(new C_ENGINE.CylinderGeometry(0.42, 0.48, 0.16, 6), m.matStone, lg, {
      pos: [0, 0.08, 0]
    });
    m.createMesh(new C_ENGINE.CylinderGeometry(0.14, 0.17, 0.72, 6), m.matStone, lg, {
      pos: [0, 0.52, 0]
    });
    m.createMesh(new C_ENGINE.CylinderGeometry(0.28, 0.22, 0.14, 6), m.matStone, lg, {
      pos: [0, 0.94, 0]
    });
    m.createMesh(new C_ENGINE.CylinderGeometry(0.22, 0.22, 0.32, 6), m.matWarmHanji, lg, {
      pos: [0, 1.16, 0],
      castShadow: false
    });
    m.createMesh(new C_ENGINE.ConeGeometry(0.44, 0.26, 6), m.matStone, lg, {
      pos: [0, 1.45, 0]
    });

    parent.add(lg);
  }

  update(elapsed, _dt) {
    this.waterTimeUniform.value = elapsed;

    // 1. 코이 비단잉어 S자 유영 및 바닥 그림자 동기화 (Zero-Allocation 스칼라 계산)
    for (const f of this.fishList) {
      const t = elapsed * f.speed + f.phase;
      const tNext = t + 0.03 * Math.sign(f.speed);

      const p0x = f.cx + Math.cos(t) * f.orbitRx + Math.sin(t * 2.0) * f.wobbleAmp;
      const p0z = f.cz + Math.sin(t) * f.orbitRz + Math.cos(t * 1.5) * f.wobbleAmp * 0.6;
      const p1x = f.cx + Math.cos(tNext) * f.orbitRx + Math.sin(tNext * 2.0) * f.wobbleAmp;
      const p1z = f.cz + Math.sin(tNext) * f.orbitRz + Math.cos(tNext * 1.5) * f.wobbleAmp * 0.6;
      const y = f.baseDepth + Math.sin(elapsed * 0.65 + f.phase) * 0.038;
      const heading = Math.atan2(p1x - p0x, p1z - p0z);

      f.group.position.set(p0x, y, p0z);
      f.group.rotation.y = heading;

      const wag = Math.sin(elapsed * f.tailSpeed + f.phase);
      f.bodyMesh.rotation.y = -wag * 0.055;
      f.tailPivot.rotation.y = wag * 0.34;
      f.leftFin.rotation.y = Math.PI - 0.35 + wag * 0.12;
      f.rightFin.rotation.y = 0.35 - wag * 0.12;

      f.shadowMesh.position.x = p0x + 0.12;
      f.shadowMesh.position.z = p0z + 0.12;
      f.shadowMesh.rotation.y = heading;
    }

    // 2. 수면 파문 링 확산
    for (const r of this.ripples) {
      const cycle = ((elapsed * r.speed + r.phase) % 2.4) / 2.4;
      const s = 0.6 + cycle * 3.8;
      r.mesh.scale.setScalar(s);
      r.mat.opacity = Math.max(0, (1 - cycle) * 0.34);
    }

    // 3. 연잎 잔잔한 일렁임
    for (const pad of this.lotusPads) {
      pad.group.position.y = pad.baseY + Math.sin(elapsed * 1.2 + pad.phase) * 0.008;
    }

    // 4. 폭포 물안개 스프레이 상승·확산 애니메이션
    for (const ms of this.waterfallMists) {
      const cycle = ((elapsed * ms.speed + ms.phase) % 2.0) / 2.0;
      ms.mesh.position.set(
        ms.originX + ms.driftX * cycle + Math.sin(elapsed * 1.1 + ms.phase) * 0.12,
        ms.originY + ms.riseH * cycle,
        ms.originZ + ms.driftZ * cycle
      );
      const sc = ms.baseScale * (0.65 + cycle * 1.15);
      ms.mesh.scale.setScalar(sc);
      ms.mat.opacity = Math.sin(cycle * Math.PI) * 0.30;
    }

    // 5. 폭포 낙수 물방울 포물선 비산 애니메이션
    for (const dr of this.waterfallDrops) {
      const cycle = (elapsed * dr.speed + dr.phase) % 1.0;
      const arcY = 4.0 * cycle * (1.0 - cycle) * dr.peakH;
      dr.mesh.position.set(
        dr.originX + dr.vx * cycle,
        dr.originY + arcY,
        dr.originZ + dr.vz * cycle
      );
      const s = 0.55 + (1.0 - cycle) * 0.65;
      dr.mesh.scale.setScalar(s);
    }
  }
}
