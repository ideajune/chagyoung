/**
 * YeonhwajiBuilder — 동쪽 연화지(蓮花池), 아치형 목교 청풍교(淸風橋), 코이 비단잉어, 실시간 물결 셰이더, 연꽃·수초 빌더
 * - worldConfig.js의 YEONHWAJI_CONFIG 및 getCheongpungBridgeY(x) 단일 원본을 공유합니다.
 * - InstancedMesh, 지오메트리/재질 공유, 경량 GPU 수면 셰이더 및 isMobile 자동 경량화를 적용합니다.
 */

import { YEONHWAJI_CONFIG, getCheongpungBridgeY } from '../config/worldConfig.js';
import { TextureFactory } from './TextureFactory.js';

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
  }

  build(parent) {
    const group = new C_ENGINE.Group();
    group.name = 'EastYeonhwaji';

    this.initProceduralWaterTextures();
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
   * 외부 이미지 용량 0바이트로 실사급 수면 노멀맵 & 유체 포말 fBm 노이즈 텍스처(256×256 심리스 타일링) 생성
   */
  initProceduralWaterTextures() {
    if (this.waterNormalTex && this.waterFoamNoiseTex) return;

    const size = 256;
    const hash2 = (ix, iy, p, seed) => {
      const x = ((ix % p) + p) % p;
      const y = ((iy % p) + p) % p;
      const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
      return h - Math.floor(h);
    };
    const smoothNoise = (u, v, period, seed) => {
      const fx = u * period;
      const fy = v * period;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = fx - ix;
      const ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const a = hash2(ix, iy, period, seed);
      const b = hash2(ix + 1, iy, period, seed);
      const c = hash2(ix, iy + 1, period, seed);
      const d = hash2(ix + 1, iy + 1, period, seed);
      return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
    };
    const fbm = (u, v, baseP, octaves, seed) => {
      let val = 0;
      let amp = 0.5;
      let p = baseP;
      let norm = 0;
      for (let o = 0; o < octaves; o++) {
        val += smoothNoise(u, v, p, seed + o * 17.3) * amp;
        norm += amp;
        amp *= 0.5;
        p *= 2;
      }
      return val / norm;
    };

    const heightField = new Float32Array(size * size);
    const foamData = new Uint8Array(size * size * 4);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const idx = y * size + x;

        // 1. 수면 잔물결 높이장 (다중 옥타브 심리스 fBm)
        heightField[idx] = fbm(u, v, 6, 4, 1.7);

        // 2. 폭포·포말 유체 노이즈 (R: 부드러운 난류, G: 미세 거품 레이스, B: 수직 비단 물줄기 스트림)
        const turb = fbm(u, v, 5, 4, 11.3);
        const fine = fbm(u, v, 14, 3, 29.1);
        const streak = fbm(u * 2.0, v * 0.5, 8, 4, 47.9);
        const p4 = idx * 4;
        foamData[p4] = Math.min(255, Math.max(0, Math.floor(turb * 255)));
        foamData[p4 + 1] = Math.min(255, Math.max(0, Math.floor(fine * 255)));
        foamData[p4 + 2] = Math.min(255, Math.max(0, Math.floor(streak * 255)));
        foamData[p4 + 3] = 255;
      }
    }

    // 높이장에서 Sobel 중앙차분으로 탄젠트 공간 노멀맵 추출
    const normalData = new Uint8Array(size * size * 4);
    const strength = 4.2;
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

    // 3. 연못 둘레 자연 화강암 호안석 및 이끼 바위 (청풍교 접속부 개방, 충돌 타원 내측 정렬)
    const rockCount = this.isMobile ? 28 : 38;
    for (let i = 0; i < rockCount; i++) {
      const ang = (i / rockCount) * Math.PI * 2;
      const jitter = Math.sin(i * 2.7) * 0.08;
      const px = cx + Math.cos(ang) * (rx + 0.04 + jitter);
      const pz = cz + Math.sin(ang) * (rz + 0.02 + jitter);
      if (Math.abs(pz - YEONHWAJI_CONFIG.bridge.centerZ) < 1.95) continue;
      // 북동쪽 암벽 소폭포 낙수 소(沼) 앞쪽 호안석은 개방해 포말과 파문이 시원하게 보이도록 처리
      if (Math.hypot(px - 31.3, pz - 2.5) < 2.65) continue;

      const sx = 0.56 + (i % 3) * 0.16;
      const sy = 0.34 + (i % 4) * 0.09;
      const sz = 0.54 + ((i + 1) % 3) * 0.15;
      m.createMesh(
        new C_ENGINE.SphereGeometry(1, 12, 9),
        i % 3 === 0 ? m.matMoss : i % 2 === 0 ? m.matRock : m.matStone,
        group,
        {
          pos: [px, -0.84, pz],
          scale: [sx, sy, sz],
          rot: [0, ang + 0.4, 0],
          tone: 0.88 + (i % 4) * 0.035,
          castShadow: !this.isMobile
        }
      );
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

  /**
   * 1안: 4단 계단식 바위 계곡 와폭(臥瀑 · 자연 계류형) 빌더
   * - 연화지 북동쪽 언덕 경사면을 따라 너른 화강암 판석 단차와 이끼 바위 계곡이 4단으로 이어지며,
   *   각 단의 맑은 소(沼)를 채운 계곡물이 바위 턱을 넘어 하얀 포말과 함께 연못으로 흘러듭니다.
   */
  createFlatSlabRockGeo(seed = 1) {
    // 윗면이 완만하고 가장자리가 자연스럽게 울퉁불퉁한 한국 화강암 판석(와폭 암반)
    const geo = new C_ENGINE.BoxGeometry(1, 1, 1, 10, 4, 10);
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      let vx = pos.getX(i);
      let vy = pos.getY(i);
      let vz = pos.getZ(i);

      // 모서리를 둥글게 다듬어 자연석 실루엣 형성
      const rXZ = Math.hypot(vx * 2, vz * 2);
      const roundScale = rXZ > 0.9 ? 1.0 - (rXZ - 0.9) * 0.24 : 1.0;
      vx *= roundScale;
      vz *= roundScale;

      const edgeNoise =
        Math.sin(vx * 7.5 + seed * 1.7) * 0.055 +
        Math.cos(vz * 6.8 - seed * 2.1) * 0.055;
      const topRipple =
        Math.sin(vx * 5.2 + vz * 4.8 + seed) * 0.025;

      // 상단 모서리 살짝 둥글리고 윗면은 평탄하게 유지
      const yBevel = vy > 0.2 ? -Math.max(0, rXZ - 0.72) * 0.14 : 0;
      pos.setXYZ(
        i,
        vx * (1.0 + edgeNoise),
        vy + topRipple + yBevel,
        vz * (1.0 + edgeNoise)
      );
    }
    geo.computeVertexNormals();
    return geo;
  }

  createJitteredRockGeo(radius = 1, detail = 2, seed = 1) {
    const geo = new C_ENGINE.IcosahedronGeometry(radius, detail);
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const n =
        Math.sin(vx * 3.1 + seed * 1.9) * 0.09 +
        Math.cos(vy * 3.7 - seed * 2.3) * 0.08 +
        Math.sin(vz * 2.9 + vy * 2.4 + seed) * 0.08;
      const scale = 1.0 + n;
      const flatY = vy < -0.3 ? vy * 0.78 : vy;
      pos.setXYZ(i, vx * scale, flatY * scale, vz * scale);
    }
    geo.computeVertexNormals();
    return geo;
  }

  createWaterfallRibbonGeo(points, widthTop, widthBot, segU = 10, segV = 22) {
    const curve = new C_ENGINE.CatmullRomCurve3(points);
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      const pt = curve.getPoint(v);
      const w = widthTop + (widthBot - widthTop) * v;
      for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU;
        const offsetX = (u - 0.5) * w;
        const bowZ = Math.sin(u * Math.PI) * 0.055 * (0.4 + 0.6 * v);
        positions.push(pt.x + offsetX, pt.y, pt.z + bowZ);
        uvs.push(u, v);
      }
    }

    const rowStride = segU + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * rowStride + iu;
        const b = a + 1;
        const c = a + rowStride;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new C_ENGINE.BufferGeometry();
    geo.setAttribute('position', new C_ENGINE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new C_ENGINE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  createWaterfallMaterial(speedMul = 1.0, phaseOffset = 0.0) {
    // 2단계 유체 이류(Fluid Advection) 기반 실사 폭포 셰이더 — 인위적 줄무늬 없이 비단결 물줄기와 미세 포말 구현
    return new C_ENGINE.ShaderMaterial({
      uniforms: {
        uTime: this.waterTimeUniform,
        uSpeed: { value: speedMul },
        uPhase: { value: phaseOffset },
        uNoiseMap: { value: this.waterFoamNoiseTex }
      },
      vertexShader: `
        uniform float uTime;
        uniform float uSpeed;
        uniform float uPhase;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          float wave = sin(uv.y * 12.0 - uTime * 4.4 * uSpeed + uv.x * 5.0 + uPhase) * 0.015;
          p.z += wave * sin(uv.x * 3.14159) * smoothstep(0.0, 0.25, uv.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uSpeed;
        uniform float uPhase;
        uniform sampler2D uNoiseMap;
        varying vec2 vUv;
        void main() {
          float t = uTime * uSpeed + uPhase;

          // 1단계: 부드러운 하향 난류 샘플링
          vec2 uv1 = vec2(vUv.x * 1.45, vUv.y * 1.15 - t * 0.88);
          vec3 n1 = texture2D(uNoiseMap, uv1).rgb;

          // 2단계: 1단계 난류로 UV를 왜곡(Advection)시켜 자연스러운 비단 물줄기·미세 포말 생성
          vec2 advect = (n1.rg - 0.5) * 0.24;
          vec2 uv2 = vec2(vUv.x * 2.6, vUv.y * 1.95 - t * 1.42) + advect;
          vec3 n2 = texture2D(uNoiseMap, uv2).rgb;

          // 세밀한 물방울·포말 레이스
          vec2 uv3 = vec2(vUv.x * 4.2, vUv.y * 3.1 - t * 2.05) - advect * 0.6;
          float fineMist = texture2D(uNoiseMap, uv3).g;

          // 투명한 유리빛 물막(core) + 흰 포말 가닥(filaments) 조합
          float filament = smoothstep(0.32, 0.78, n1.b * 0.55 + n2.b * 0.45);
          float froth = smoothstep(0.42, 0.82, n2.g * 0.6 + fineMist * 0.4);
          float lipAeration = smoothstep(0.22, 0.0, vUv.y) * (0.32 + 0.35 * n2.g);
          float plungeAeration = smoothstep(0.62, 1.0, vUv.y) * (0.58 + 0.35 * fineMist);

          float foam = clamp(filament * 0.58 + froth * 0.42 + lipAeration + plungeAeration, 0.0, 1.0);

          vec3 glassWater = vec3(0.24, 0.48, 0.49);
          vec3 aeratedWater = vec3(0.76, 0.89, 0.90);
          vec3 pureFoam = vec3(0.97, 0.99, 1.0);

          vec3 col = mix(glassWater, aeratedWater, smoothstep(0.15, 0.58, foam));
          col = mix(col, pureFoam, smoothstep(0.54, 0.92, foam));

          // 가장자리를 노이즈로 유기적으로 녹여 칼같이 잘린 면 느낌 제거
          float edgeNoise = (n1.r - 0.5) * 0.18;
          float edgeL = smoothstep(0.02 + edgeNoise, 0.24 + edgeNoise, vUv.x);
          float edgeR = smoothstep(0.98 + edgeNoise, 0.76 + edgeNoise, vUv.x);
          float topSoft = smoothstep(0.0, 0.07, vUv.y);
          float alpha = edgeL * edgeR * topSoft * mix(0.24, 0.90, foam);

          if (alpha < 0.02) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: C_ENGINE.DoubleSide
    });
  }

  createCascadePoolMaterial(phaseOffset = 0.0) {
    // 각 판석 위 맑은 계곡 소(沼) — 노멀맵 반사 + 유체 포말 흐름 통합
    return new C_ENGINE.ShaderMaterial({
      uniforms: {
        uTime: this.waterTimeUniform,
        uPhase: { value: phaseOffset },
        uNormalMap: { value: this.waterNormalTex },
        uNoiseMap: { value: this.waterFoamNoiseTex }
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uPhase;
        uniform sampler2D uNormalMap;
        uniform sampler2D uNoiseMap;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          float t = uTime + uPhase;
          vec2 uvA = vec2(vUv.x * 2.2, vUv.y * 1.8 - t * 0.28);
          vec2 uvB = vec2(vUv.x * 3.6 + t * 0.06, vUv.y * 2.8 - t * 0.42);
          vec3 nA = texture2D(uNormalMap, uvA).xyz * 2.0 - 1.0;
          vec3 nB = texture2D(uNormalMap, uvB).xyz * 2.0 - 1.0;
          vec3 wn = normalize(vec3((nA.x + nB.x) * 0.45, 1.0, (nA.y + nB.y) * 0.45));

          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float fresnel = 0.05 + 0.95 * pow(1.0 - clamp(dot(wn, viewDir), 0.0, 1.0), 3.6);
          vec3 sunDir = normalize(vec3(0.42, 0.76, 0.48));
          float spec = pow(max(dot(wn, normalize(sunDir + viewDir)), 0.0), 96.0);

          float fNoise = texture2D(uNoiseMap, uvB + wn.xz * 0.12).g;
          float entryFoam = smoothstep(0.32, 0.0, vUv.y) * smoothstep(0.32, 0.78, fNoise);
          float lipFoam = smoothstep(0.76, 1.0, vUv.y) * smoothstep(0.38, 0.80, fNoise);

          vec3 poolDeep = vec3(0.06, 0.22, 0.21);
          vec3 skyRefl = vec3(0.42, 0.58, 0.68);
          vec3 col = mix(poolDeep, skyRefl, clamp(fresnel * 0.72, 0.0, 0.72));
          col = mix(col, vec3(0.95, 0.99, 1.0), clamp(entryFoam * 0.82 + lipFoam * 0.58, 0.0, 0.88));
          col += vec3(1.0, 0.97, 0.88) * spec * 0.95;

          float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x)
                     * smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
          float alpha = clamp(0.46 + fresnel * 0.40 + entryFoam * 0.35 + spec * 0.3, 0.38, 0.92) * edge;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false
    });
  }

  createPlungeFoamMaterial(phaseOffset = 0.0) {
    // 낙수 지점 방사형 유체 포말 레이스 (거품이 바깥으로 퍼지며 유기적으로 소멸)
    return new C_ENGINE.ShaderMaterial({
      uniforms: {
        uTime: this.waterTimeUniform,
        uPhase: { value: phaseOffset },
        uNoiseMap: { value: this.waterFoamNoiseTex }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uPhase;
        uniform sampler2D uNoiseMap;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          if (r > 1.0) discard;
          float ang = atan(p.y, p.x) / 6.283185 + 0.5;
          float t = uTime + uPhase;

          vec2 polarUv = vec2(ang * 3.0, r * 1.4 - t * 0.55);
          float n1 = texture2D(uNoiseMap, polarUv).g;
          float n2 = texture2D(uNoiseMap, vUv * 2.8 - vec2(0.0, t * 0.35)).r;
          float lace = smoothstep(0.35, 0.82, n1 * 0.62 + n2 * 0.38);

          float core = smoothstep(0.58, 0.06, r);
          float outerFade = smoothstep(1.0, 0.25, r);
          float alpha = clamp(core * 0.68 + lace * outerFade * 0.72, 0.0, 0.88) * smoothstep(1.0, 0.76, r);
          vec3 col = mix(vec3(0.76, 0.91, 0.92), vec3(0.98, 1.0, 1.0), clamp(core * 0.65 + lace * 0.45, 0.0, 1.0));
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false
    });
  }

  buildCliffWaterfall(group) {
    const m = this.materials;
    const { cx, cz, waterY } = YEONHWAJI_CONFIG;

    // 연화지 북동쪽 상부 언덕에 배치하고 연못 중심(청풍교 방향)으로 완만히 흘러내리도록 정렬
    const wfX = 31.8;
    const wfBaseY = -0.82;
    const wfZ = 3.85;
    const facingYaw = Math.atan2(cx - wfX, cz - wfZ);

    const wfGroup = new C_ENGINE.Group();
    wfGroup.name = 'YeonhwajiRockyCascade';
    wfGroup.position.set(wfX, wfBaseY, wfZ);
    wfGroup.rotation.y = facingYaw;

    const localWaterY = waterY - wfBaseY; // -0.10

    // 1. 4단 너른 화강암 판석 계곡 단차 (와폭 핵심 — 둥근 덩어리가 아닌 평평하고 넓은 자연 판석 층리)
    const terraceSlabs = [
      // 4단 (최상부 계곡 원천 반석)
      { pos: [0.0, 2.02, -5.0], scale: [3.6, 0.72, 2.2], rot: [0.04, 0.06, 0.0], mat: m.matRock, seed: 101 },
      // 3단 (상부 와폭 평반석)
      { pos: [0.05, 1.38, -3.35], scale: [4.2, 0.76, 2.25], rot: [0.03, -0.05, 0.0], mat: m.matStone, seed: 102 },
      // 2단 (중부 와폭 넓은 평반석)
      { pos: [-0.05, 0.76, -1.65], scale: [4.8, 0.74, 2.25], rot: [0.02, 0.04, 0.0], mat: m.matRock, seed: 103 },
      // 1단 (연못 직전 하부 판석 턱 — 좌·우 2갈래로 연못에 쏟아지는 넓은 턱)
      { pos: [0.0, 0.16, -0.05], scale: [5.2, 0.62, 1.85], rot: [0.02, -0.03, 0.0], mat: m.matStone, seed: 104 }
    ];
    for (const sl of terraceSlabs) {
      m.createMesh(this.createFlatSlabRockGeo(sl.seed), sl.mat, wfGroup, {
        pos: sl.pos,
        scale: sl.scale,
        rot: sl.rot,
        tone: 0.90 + (sl.seed % 3) * 0.035,
        castShadow: !this.isMobile
      });
    }

    // 2. 좌·우 계곡 제방을 감싸는 이끼 화강암 자연석 (가운데 물길은 오목하게 열어두고 양옆으로 자연스럽게 감쌈)
    const bankBoulders = [
      // 좌측 계곡 둑 (위 → 아래로 완만히 낮아지는 이끼 바위들)
      { pos: [-2.45, 2.38, -5.1], scale: [1.55, 0.95, 1.40], rot: [0.0, 0.5, 0.05], mat: m.matMoss, seed: 201 },
      { pos: [-2.65, 1.88, -3.5], scale: [1.65, 1.05, 1.45], rot: [0.04, 0.9, -0.04], mat: m.matRock, seed: 202 },
      { pos: [-2.85, 1.32, -1.9], scale: [1.60, 0.98, 1.42], rot: [-0.03, 0.4, 0.06], mat: m.matMoss, seed: 203 },
      { pos: [-3.05, 0.78, -0.4], scale: [1.52, 0.84, 1.30], rot: [0.0, 1.1, 0.0], mat: m.matRock, seed: 204 },
      { pos: [-2.95, 0.26, 0.85], scale: [1.22, 0.58, 1.08], rot: [0.0, 0.6, 0.0], mat: m.matMoss, seed: 205 },

      // 우측 계곡 둑 (위 → 아래로 완만히 낮아지는 이끼 바위들)
      { pos: [2.50, 2.42, -5.0], scale: [1.62, 1.00, 1.42], rot: [0.02, -0.6, -0.05], mat: m.matRock, seed: 211 },
      { pos: [2.72, 1.90, -3.35], scale: [1.68, 1.02, 1.48], rot: [-0.04, -0.8, 0.04], mat: m.matMoss, seed: 212 },
      { pos: [2.95, 1.34, -1.65], scale: [1.62, 0.95, 1.38], rot: [0.03, -0.4, -0.05], mat: m.matRock, seed: 213 },
      { pos: [3.12, 0.82, -0.15], scale: [1.55, 0.85, 1.32], rot: [0.0, -1.0, 0.0], mat: m.matMoss, seed: 214 },
      { pos: [2.95, 0.28, 0.95], scale: [1.28, 0.60, 1.10], rot: [0.0, -0.5, 0.0], mat: m.matMoss, seed: 215 }
    ];
    for (const rk of bankBoulders) {
      m.createMesh(this.createJitteredRockGeo(1, 2, rk.seed), rk.mat, wfGroup, {
        pos: rk.pos,
        scale: rk.scale,
        rot: rk.rot,
        tone: 0.91 + (rk.seed % 4) * 0.025,
        castShadow: !this.isMobile
      });
    }

    // 2-1. 판석에 깊게 묻혀 물줄기를 비대칭으로 자연스럽게 가르는 낮은 화강암 여울 돌턱 (일렬·들뜸 없이 판석과 일체화)
    const embeddedRiverStones = [
      { pos: [0.95, 1.64, -2.85], scale: [0.95, 0.34, 0.72], rot: [0.02, -0.25, 0.0], mat: m.matRock, seed: 231 },
      { pos: [-1.15, 1.02, -1.12], scale: [1.05, 0.32, 0.76], rot: [0.02, 0.32, 0.0], mat: m.matStone, seed: 232 },
      { pos: [0.85, 0.36, 0.28], scale: [0.98, 0.30, 0.74], rot: [0.01, -0.18, 0.0], mat: m.matRock, seed: 233 }
    ];
    for (const rs of embeddedRiverStones) {
      m.createMesh(this.createFlatSlabRockGeo(rs.seed), rs.mat, wfGroup, {
        pos: rs.pos,
        scale: rs.scale,
        rot: rs.rot,
        tone: 0.84 + (rs.seed % 3) * 0.03,
        castShadow: false
      });
    }

    // 3. 계곡 바위 틈 고사리·수초·가을 단풍 관목
    const fernMat = new C_ENGINE.MeshStandardMaterial({
      color: 0x3f6936,
      roughness: 0.86,
      metalness: 0.02
    });
    const autumnShrubMat = new C_ENGINE.MeshStandardMaterial({
      color: 0xc24d2c,
      roughness: 0.84,
      metalness: 0.02
    });
    const plantSpots = [
      { pos: [-2.3, 2.75, -4.6], s: 0.65, autumn: true },
      { pos: [2.45, 2.78, -4.4], s: 0.68, autumn: true },
      { pos: [-2.55, 1.65, -1.6], s: 0.58, autumn: true },
      { pos: [2.65, 1.68, -1.4], s: 0.55, autumn: false },
      { pos: [-2.65, 0.82, 0.45], s: 0.52, autumn: false },
      { pos: [2.72, 0.85, 0.55], s: 0.54, autumn: false }
    ];
    for (const ps of plantSpots) {
      const mat = ps.autumn ? autumnShrubMat : fernMat;
      for (let k = 0; k < 5; k++) {
        const ang = (k / 5) * Math.PI * 2 + ps.pos[0];
        const blade = new C_ENGINE.Mesh(new C_ENGINE.ConeGeometry(0.11 * ps.s, 0.66 * ps.s, 4), mat);
        blade.position.set(
          ps.pos[0] + Math.cos(ang) * 0.14 * ps.s,
          ps.pos[1] + 0.12 * ps.s,
          ps.pos[2] + Math.sin(ang) * 0.14 * ps.s
        );
        blade.rotation.set(Math.sin(ang) * 0.68, ang, Math.cos(ang) * 0.68);
        wfGroup.add(blade);
      }
    }

    // 4. 각 단차 위에 고였다가 흘러넘치는 맑은 옥빛 계곡 소(沼) 수면 (3단)
    const terracePools = [
      { pos: [0.0, 2.40, -4.85], w: 2.55, d: 1.55, phase: 0.2 },
      { pos: [0.04, 1.79, -3.28], w: 3.15, d: 1.75, phase: 1.4 },
      { pos: [-0.04, 1.15, -1.58], w: 3.65, d: 1.78, phase: 2.6 },
      { pos: [0.0, 0.50, -0.02], w: 3.95, d: 1.48, phase: 3.8 }
    ];
    for (const tp of terracePools) {
      const poolGeo = new C_ENGINE.PlaneGeometry(tp.w, tp.d, 1, 1);
      poolGeo.rotateX(-Math.PI / 2);
      const poolMesh = new C_ENGINE.Mesh(poolGeo, this.createCascadePoolMaterial(tp.phase));
      poolMesh.position.set(tp.pos[0], tp.pos[1], tp.pos[2]);
      poolMesh.renderOrder = 3;
      poolMesh.userData.dynamic = true;
      wfGroup.add(poolMesh);
    }

    // 5. 단차 턱을 넘어 비대칭으로 자연스럽게 굽이쳐 흐르는 실시간 와폭 물줄기
    const cascadeFalls = [
      // 4단 → 3단 (상부 계곡 원천에서 넓게 쏟아짐)
      {
        pts: [
          new C_ENGINE.Vector3(-0.10, 2.40, -4.14),
          new C_ENGINE.Vector3(-0.14, 2.11, -3.87),
          new C_ENGINE.Vector3(-0.18, 1.78, -3.70)
        ],
        wTop: 1.55, wBot: 1.85, speed: 0.96, phase: 0.3
      },
      // 3단 → 2단 (우측 여울 돌턱을 피해 좌·중앙으로 넓게 + 우측 보조 줄기)
      {
        pts: [
          new C_ENGINE.Vector3(-0.48, 1.79, -2.46),
          new C_ENGINE.Vector3(-0.52, 1.48, -2.16),
          new C_ENGINE.Vector3(-0.56, 1.14, -1.98)
        ],
        wTop: 1.68, wBot: 1.98, speed: 1.02, phase: 1.6
      },
      {
        pts: [
          new C_ENGINE.Vector3(1.52, 1.79, -2.44),
          new C_ENGINE.Vector3(1.54, 1.48, -2.14),
          new C_ENGINE.Vector3(1.56, 1.14, -1.96)
        ],
        wTop: 0.62, wBot: 0.82, speed: 1.08, phase: 2.5
      },
      // 2단 → 1단 (좌측 여울 돌턱을 피해 중앙·우측으로 넓게 + 좌측 보조 줄기)
      {
        pts: [
          new C_ENGINE.Vector3(0.45, 1.15, -0.76),
          new C_ENGINE.Vector3(0.48, 0.84, -0.44),
          new C_ENGINE.Vector3(0.52, 0.49, -0.26)
        ],
        wTop: 1.88, wBot: 2.22, speed: 1.06, phase: 3.1
      },
      {
        pts: [
          new C_ENGINE.Vector3(-1.72, 1.15, -0.78),
          new C_ENGINE.Vector3(-1.74, 0.84, -0.46),
          new C_ENGINE.Vector3(-1.76, 0.49, -0.28)
        ],
        wTop: 0.68, wBot: 0.90, speed: 1.12, phase: 0.9
      },
      // 1단 → 연화지 수면 (우측 여울 돌턱을 피해 좌·중앙 넓은 주 폭포 + 우측 맑은 보조 물줄기)
      {
        pts: [
          new C_ENGINE.Vector3(-0.62, 0.50, 0.65),
          new C_ENGINE.Vector3(-0.66, 0.22, 0.96),
          new C_ENGINE.Vector3(-0.70, localWaterY - 0.03, 1.16)
        ],
        wTop: 2.05, wBot: 2.42, speed: 1.14, phase: 0.0
      },
      {
        pts: [
          new C_ENGINE.Vector3(1.58, 0.50, 0.66),
          new C_ENGINE.Vector3(1.60, 0.22, 0.96),
          new C_ENGINE.Vector3(1.62, localWaterY - 0.03, 1.16)
        ],
        wTop: 0.78, wBot: 1.02, speed: 1.18, phase: 2.2
      }
    ];
    for (const cf of cascadeFalls) {
      const fallGeo = this.createWaterfallRibbonGeo(cf.pts, cf.wTop, cf.wBot, 10, 16);
      const fallMesh = new C_ENGINE.Mesh(fallGeo, this.createWaterfallMaterial(cf.speed, cf.phase));
      fallMesh.renderOrder = 4;
      fallMesh.userData.dynamic = true;
      wfGroup.add(fallMesh);
    }

    // 6. 최종 연못 유입부 백색 포말(거품 소) & 확산 파문
    const plungeSpots = [
      { x: -0.70, z: 1.24, radius: 1.65, phase: 0.0 },
      { x: 1.62, z: 1.24, radius: 1.05, phase: 1.8 }
    ];
    for (const sp of plungeSpots) {
      const foamGeo = new C_ENGINE.PlaneGeometry(sp.radius * 2, sp.radius * 2);
      foamGeo.rotateX(-Math.PI / 2);
      const foamMesh = new C_ENGINE.Mesh(foamGeo, this.createPlungeFoamMaterial(sp.phase));
      foamMesh.position.set(sp.x, localWaterY + 0.022, sp.z);
      foamMesh.renderOrder = 5;
      foamMesh.userData.dynamic = true;
      wfGroup.add(foamMesh);

      for (let k = 0; k < 2; k++) {
        const rGeo = new C_ENGINE.RingGeometry(0.24, 0.32, 28);
        rGeo.rotateX(-Math.PI / 2);
        const rMat = new C_ENGINE.MeshBasicMaterial({
          color: 0xf0fdfc,
          transparent: true,
          opacity: 0.40,
          depthWrite: false
        });
        const rMesh = new C_ENGINE.Mesh(rGeo, rMat);
        rMesh.position.set(sp.x, localWaterY + 0.018, sp.z);
        rMesh.renderOrder = 5;
        rMesh.userData.dynamic = true;
        wfGroup.add(rMesh);
        this.ripples.push({
          mesh: rMesh,
          mat: rMat,
          phase: sp.phase + k * 1.2,
          speed: 0.85
        });
      }
    }

    // 7. 계곡 단차와 연못 유입부에 은은하게 피어오르는 물안개
    const mistOrigins = [
      { x: -1.20, y: localWaterY + 0.12, z: 1.22 },
      { x: 1.25, y: localWaterY + 0.12, z: 1.22 },
      { x: -0.98, y: 1.22, z: -1.85 },
      { x: 0.98, y: 1.22, z: -1.85 }
    ];
    const mistCount = this.isMobile ? 10 : 18;
    const mistGeo = new C_ENGINE.PlaneGeometry(1.1, 1.1);
    for (let i = 0; i < mistCount; i++) {
      const sp = mistOrigins[i % mistOrigins.length];
      const mistMat = new C_ENGINE.MeshBasicMaterial({
        map: m.cloudTex,
        color: 0xeef8fa,
        transparent: true,
        opacity: 0.22,
        depthWrite: false
      });
      const mistMesh = new C_ENGINE.Mesh(mistGeo, mistMat);
      mistMesh.renderOrder = 6;
      mistMesh.userData.dynamic = true;
      wfGroup.add(mistMesh);
      this.waterfallMists.push({
        mesh: mistMesh,
        mat: mistMat,
        originX: sp.x + ((i % 5) - 2) * 0.24,
        originY: sp.y,
        originZ: sp.z + ((i % 3) - 1) * 0.16,
        driftX: ((i % 7) - 3) * 0.10,
        driftZ: 0.28 + (i % 4) * 0.10,
        riseH: 0.65 + (i % 4) * 0.18,
        baseScale: 0.50 + (i % 4) * 0.20,
        phase: (i / mistCount) * Math.PI * 2,
        speed: 0.38 + (i % 3) * 0.09
      });
    }

    // 8. 낙수 지점 작은 물방울 비산
    const dropCount = this.isMobile ? 10 : 20;
    const dropGeo = new C_ENGINE.SphereGeometry(0.036, 6, 5);
    const dropMat = new C_ENGINE.MeshBasicMaterial({
      color: 0xf4fcff,
      transparent: true,
      opacity: 0.76,
      depthWrite: false
    });
    for (let i = 0; i < dropCount; i++) {
      const sp = plungeSpots[i % plungeSpots.length];
      const dropMesh = new C_ENGINE.Mesh(dropGeo, dropMat);
      dropMesh.renderOrder = 6;
      dropMesh.userData.dynamic = true;
      wfGroup.add(dropMesh);
      const ang = (i * 2.39996) % (Math.PI * 2);
      this.waterfallDrops.push({
        mesh: dropMesh,
        originX: sp.x + Math.cos(ang) * 0.28,
        originY: localWaterY + 0.06,
        originZ: sp.z + Math.sin(ang) * 0.16,
        vx: Math.cos(ang) * (0.30 + (i % 4) * 0.10),
        vz: 0.22 + Math.abs(Math.sin(ang)) * (0.30 + (i % 3) * 0.12),
        peakH: 0.32 + (i % 5) * 0.09,
        phase: (i / dropCount) * 1.4,
        speed: 1.32 + (i % 3) * 0.20
      });
    }

    group.add(wfGroup);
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
