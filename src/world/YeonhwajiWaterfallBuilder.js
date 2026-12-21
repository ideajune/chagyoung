/**
 * YeonhwajiWaterfallBuilder — 실사급 자연 화강암 바위 계곡 · 4단 오버행 판석 와폭(臥瀑) 빌더
 *
 * - 둥근 구체/단색 이끼 덩어리 대신 절리면(Fracture Plane) + 층리(Strata)가 살아있는
 *   자연 화강암 바위와 오버행 판석·어두운 음영 받침 바위 구조를 절차적으로 생성합니다.
 * - 월드 공간 트라이플래너(Tri-Planar) 화강암 텍스처 + 상면 경사도 기반 부분 이끼(Slope Moss) +
 *   수면 인접 젖은 암반 광택(Wetness) 셰이더를 결합해 외부 대용량 이미지 없이 실사 질감을 구현합니다.
 */

import { YEONHWAJI_CONFIG } from '../config/worldConfig.js';
import { SANSA_CORE as C_ENGINE } from '../engine/CoreRuntime.js';

export class YeonhwajiWaterfallBuilder {
  constructor(materials, waterTimeUniform, waterNormalTex, waterFoamNoiseTex, isMobile = false) {
    this.materials = materials;
    this.waterTimeUniform = waterTimeUniform;
    this.waterNormalTex = waterNormalTex;
    this.waterFoamNoiseTex = waterFoamNoiseTex;
    this.isMobile = Boolean(isMobile);

    this.graniteAlbedoTex = null;
    this.graniteNormalTex = null;
    this.graniteMat = null;
    this.wetGraniteMat = null;

    this.ripples = [];
    this.mists = [];
    this.drops = [];
  }

  // 초고속 정수 비트 해시(Math.sin 제거) / 심리스 fBm 유틸리티
  hash3(x, y, z, seed = 1) {
    let h =
      Math.imul(x | 0, 374761393) ^
      Math.imul(y | 0, 668265263) ^
      Math.imul(z | 0, 2147483647) ^
      Math.imul((seed * 100) | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  valueNoise3(x, y, z, seed = 1) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fy = y - iy;
    const fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const uz = fz * fz * (3 - 2 * fz);

    const c000 = this.hash3(ix, iy, iz, seed);
    const c100 = this.hash3(ix + 1, iy, iz, seed);
    const c010 = this.hash3(ix, iy + 1, iz, seed);
    const c110 = this.hash3(ix + 1, iy + 1, iz, seed);
    const c001 = this.hash3(ix, iy, iz + 1, seed);
    const c101 = this.hash3(ix + 1, iy, iz + 1, seed);
    const c011 = this.hash3(ix, iy + 1, iz + 1, seed);
    const c111 = this.hash3(ix + 1, iy + 1, iz + 1, seed);

    const x00 = c000 + (c100 - c000) * ux;
    const x10 = c010 + (c110 - c010) * ux;
    const x01 = c001 + (c101 - c001) * ux;
    const x11 = c011 + (c111 - c011) * ux;

    const y0 = x00 + (x10 - x00) * uy;
    const y1 = x01 + (x11 - x01) * uy;
    return y0 + (y1 - y0) * uz;
  }

  fbm3(x, y, z, octaves = 3, seed = 1) {
    let val = 0;
    let amp = 0.5;
    let freq = 1.0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      val += this.valueNoise3(x * freq, y * freq, z * freq, seed + o * 13.7) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.05;
    }
    return val / norm;
  }

  /**
   * 256×256 심리스 한국 자연 화강암 알베도 + 균열 범프/노멀맵 초고속 생성 (정수 비트 해시)
   */
  initGraniteTextures() {
    if (this.graniteAlbedoTex && this.graniteNormalTex) return;

    const size = 256;
    const hash2 = (ix, iy, p, seedInt) => {
      const x = ((ix % p) + p) % p;
      const y = ((iy % p) + p) % p;
      let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seedInt, 1274126177);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
    };
    const sNoise = (u, v, p, seedInt) => {
      const fx = u * p;
      const fy = v * p;
      const ix = fx | 0;
      const iy = fy | 0;
      const tx = fx - ix;
      const ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const a = hash2(ix, iy, p, seedInt);
      const b = hash2(ix + 1, iy, p, seedInt);
      const c = hash2(ix, iy + 1, p, seedInt);
      const d = hash2(ix + 1, iy + 1, p, seedInt);
      const top = a + (b - a) * sx;
      return top + (c + (d - c) * sx - top) * sy;
    };
    const fbm2 = (u, v, baseP, oct, seedInt) => {
      let val = 0;
      let amp = 0.5;
      let p = baseP;
      let norm = 0;
      for (let o = 0; o < oct; o++) {
        val += sNoise(u, v, p, seedInt + o * 197) * amp;
        norm += amp;
        amp *= 0.5;
        p <<= 1;
      }
      return val / norm;
    };

    const height = new Float32Array(size * size);
    const albedo = new Uint8Array(size * size * 4);
    const invSize = 1 / size;

    for (let y = 0; y < size; y++) {
      const v = y * invSize;
      for (let x = 0; x < size; x++) {
        const u = x * invSize;
        const idx = y * size + x;

        // 화강암 기본 광물 얼룩 + 수평 절리(층리) + 미세 균열(ridged noise)
        const macro = fbm2(u, v, 5, 4, 31);
        const strata = fbm2(u * 0.5, v * 2.4, 6, 3, 174);
        const crackRaw = Math.abs(fbm2(u + macro * 0.12, v + strata * 0.10, 10, 3, 412) - 0.5) * 2.0;
        const crack = Math.pow(Math.min(1, crackRaw * 2.8), 0.55);
        const grain = sNoise(u, v, 64, 835);
        const speckle = hash2(x, y, size, 1213);

        const h = macro * 0.45 + strata * 0.25 + crack * 0.22 + grain * 0.08;
        height[idx] = h;

        let r = 112 + macro * 54 + strata * 18 + (grain - 0.5) * 28;
        let g = 106 + macro * 50 + strata * 16 + (grain - 0.5) * 26;
        let b = 95 + macro * 44 + strata * 14 + (grain - 0.5) * 24;

        if (speckle > 0.90) {
          r += 24;
          g += 22;
          b += 18;
        } else if (speckle < 0.09) {
          r -= 28;
          g -= 26;
          b -= 24;
        }

        const creviceDark = 0.52 + 0.48 * crack;
        r *= creviceDark;
        g *= creviceDark;
        b *= creviceDark;

        const lichen = fbm2(u, v, 14, 2, 678);
        if (lichen > 0.68) {
          const lt = (lichen - 0.68) * 1.4;
          r = r * (1 - lt * 0.35) + 128 * lt * 0.35;
          g = g * (1 - lt * 0.35) + 136 * lt * 0.35;
          b = b * (1 - lt * 0.35) + 104 * lt * 0.35;
        }

        const p4 = idx * 4;
        albedo[p4] = Math.min(255, Math.max(0, r | 0));
        albedo[p4 + 1] = Math.min(255, Math.max(0, g | 0));
        albedo[p4 + 2] = Math.min(255, Math.max(0, b | 0));
        albedo[p4 + 3] = 255;
      }
    }

    // Sobel 노멀맵 추출 (깊고 날카로운 바위 표면 질감)
    const normalData = new Uint8Array(size * size * 4);
    const strength = 4.2;
    for (let y = 0; y < size; y++) {
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;
        const hL = height[y * size + xm];
        const hR = height[y * size + xp];
        const hD = height[ym * size + x];
        const hU = height[yp * size + x];
        let nx = (hL - hR) * strength;
        let ny = (hD - hU) * strength;
        let nz = 1.0;
        const inv = 1.0 / Math.hypot(nx, ny, nz);
        nx *= inv;
        ny *= inv;
        nz *= inv;
        const p4 = (y * size + x) * 4;
        normalData[p4] = Math.floor((nx * 0.5 + 0.5) * 255);
        normalData[p4 + 1] = Math.floor((ny * 0.5 + 0.5) * 255);
        normalData[p4 + 2] = Math.floor((nz * 0.5 + 0.5) * 255);
        normalData[p4 + 3] = 255;
      }
    }

    const aTex = new C_ENGINE.DataTexture(albedo, size, size, C_ENGINE.RGBAFormat);
    aTex.colorSpace = C_ENGINE.SRGBColorSpace;
    aTex.wrapS = C_ENGINE.RepeatWrapping;
    aTex.wrapT = C_ENGINE.RepeatWrapping;
    aTex.magFilter = C_ENGINE.LinearFilter;
    aTex.minFilter = C_ENGINE.LinearMipmapLinearFilter;
    aTex.generateMipmaps = true;
    aTex.needsUpdate = true;
    this.graniteAlbedoTex = aTex;

    const nTex = new C_ENGINE.DataTexture(normalData, size, size, C_ENGINE.RGBAFormat);
    nTex.wrapS = C_ENGINE.RepeatWrapping;
    nTex.wrapT = C_ENGINE.RepeatWrapping;
    nTex.magFilter = C_ENGINE.LinearFilter;
    nTex.minFilter = C_ENGINE.LinearMipmapLinearFilter;
    nTex.generateMipmaps = true;
    nTex.needsUpdate = true;
    this.graniteNormalTex = nTex;
  }

  /**
   * 월드 공간 트라이플래너 화강암 + 상면 부분 이끼(Slope Moss) + 수면 젖음(Wetness) PBR 재질
   */
  createPhotorealisticGraniteMaterial({ mossAmount = 0.78, wetness = 0.0, tint = 0xffffff, cacheKey = 'dry' }) {
    this.initGraniteTextures();

    const mat = new C_ENGINE.MeshStandardMaterial({
      color: tint,
      vertexColors: true,
      roughness: wetness > 0.5 ? 0.34 : 0.84,
      metalness: wetness > 0.5 ? 0.10 : 0.03
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uGraniteMap = { value: this.graniteAlbedoTex };
      shader.uniforms.uGraniteNormal = { value: this.graniteNormalTex };
      shader.uniforms.uNoiseMap = { value: this.waterFoamNoiseTex };
      shader.uniforms.uMossAmount = { value: mossAmount };
      shader.uniforms.uWetness = { value: wetness };

      shader.vertexShader =
        `varying vec3 vRockWorldPos;
         varying vec3 vRockWorldNorm;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec4 rockWp = modelMatrix * vec4(transformed, 1.0);
           vRockWorldPos = rockWp.xyz;
           vRockWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
        );

      shader.fragmentShader =
        `uniform sampler2D uGraniteMap;
         uniform sampler2D uGraniteNormal;
         uniform sampler2D uNoiseMap;
         uniform float uMossAmount;
         uniform float uWetness;
         varying vec3 vRockWorldPos;
         varying vec3 vRockWorldNorm;\n` +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
             // 1. 월드 공간 트라이플래너(Tri-Planar) 화강암 매핑 — 선명한 화강암 결·균열·광물 입자
             vec3 triW = pow(abs(vRockWorldNorm), vec3(4.0));
             triW /= max(0.0001, triW.x + triW.y + triW.z);
             float tScale = 0.62;
             vec3 gx = texture2D(uGraniteMap, vRockWorldPos.zy * tScale).rgb;
             vec3 gy = texture2D(uGraniteMap, vRockWorldPos.xz * tScale).rgb;
             vec3 gz = texture2D(uGraniteMap, vRockWorldPos.xy * tScale).rgb;
             vec3 rockCol = gx * triW.x + gy * triW.y + gz * triW.z;

             // 2. 2차 고주파 화강암 거친 입자 & 암반 명암 대비 강화
             float detailN = texture2D(uNoiseMap, vRockWorldPos.xz * 0.85 + vRockWorldPos.y * 0.45).r;
             float microGrain = texture2D(uGraniteMap, vRockWorldPos.xz * 1.65 + vRockWorldPos.y * 0.9).g;
             rockCol *= (0.78 + detailN * 0.36);
             rockCol = mix(rockCol * 0.86, rockCol * 1.14, microGrain);

             // 3. 불규칙 패치형 짙은 벨벳 이끼(Patchy Slope Moss) — 전체를 덮지 않고 바위 상면 틈·어깨에만 자연스럽게 얼룩짐
             float upFactor = clamp(vRockWorldNorm.y, 0.0, 1.0);
             float patchMacro = texture2D(uNoiseMap, vRockWorldPos.xz * 0.28 + vec2(0.13, 0.41)).r;
             float patchMicro = texture2D(uNoiseMap, vRockWorldPos.xz * 1.15 + vRockWorldPos.y * 0.55).g;
             float patchy = patchMacro * 0.58 + patchMicro * 0.42;
             float mossMask = smoothstep(0.66, 0.86, upFactor * 0.68 + patchy * 0.62) * uMossAmount;
             // 이끼에도 미세한 결·음영을 곱해 매끈한 단색 초록 느낌 완전 제거
             vec3 deepMoss = vec3(0.12, 0.19, 0.05);
             vec3 sunlitMoss = vec3(0.28, 0.36, 0.11);
             vec3 texturedMoss = mix(deepMoss, sunlitMoss, clamp(patchMicro * 0.75 + microGrain * 0.35, 0.0, 1.0));
             texturedMoss *= (0.68 + microGrain * 0.55);
             vec3 rockWithMoss = mix(rockCol, texturedMoss, clamp(mossMask, 0.0, 0.86));

             // 4. 수면·낙수 인접 젖은 암반 효과 (어둡고 깊은 화강암 색감)
             float waterlineWet = smoothstep(-0.22, -0.88, vRockWorldPos.y) * 0.85;
             float totalWet = clamp(max(uWetness, waterlineWet), 0.0, 0.92);
             rockWithMoss *= mix(1.0, 0.45, totalWet);

             diffuseColor.rgb *= rockWithMoss;`
          )
          .replace(
            '#include <normal_fragment_maps>',
            `#include <normal_fragment_maps>
             // 트라이플래너 화강암 미세 균열·질감 법선 섭동 (태양광 하이라이트 & 음영 입체감 극대화)
             vec3 nTriW = pow(abs(vRockWorldNorm), vec3(4.0));
             nTriW /= max(0.0001, nTriW.x + nTriW.y + nTriW.z);
             float nScale = 0.62;
             vec3 nSampleX = texture2D(uGraniteNormal, vRockWorldPos.zy * nScale).xyz * 2.0 - 1.0;
             vec3 nSampleY = texture2D(uGraniteNormal, vRockWorldPos.xz * nScale).xyz * 2.0 - 1.0;
             vec3 nSampleZ = texture2D(uGraniteNormal, vRockWorldPos.xy * nScale).xyz * 2.0 - 1.0;
             vec3 worldPerturb = normalize(
               vec3(0.0, nSampleX.y, nSampleX.x) * nTriW.x +
               vec3(nSampleY.x, 0.0, nSampleY.y) * nTriW.y +
               vec3(nSampleZ.x, nSampleZ.y, 0.0) * nTriW.z +
               vRockWorldNorm * 1.15
             );
             vec3 viewPerturb = normalize((viewMatrix * vec4(worldPerturb, 0.0)).xyz);
             normal = normalize(mix(normal, viewPerturb, 0.78));`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
             float wWetR = clamp(max(uWetness, smoothstep(-0.22, -0.88, vRockWorldPos.y) * 0.85), 0.0, 0.92);
             roughnessFactor = mix(roughnessFactor, 0.20, wWetR);`
          );
    };

    mat.customProgramCacheKey = () => `yeonhwaji-granite-triplanar-${cacheKey}`;
    return mat;
  }

  /**
   * 각진 절리면(Fracture Plane)과 능선이 살아있는 자연 화강암 바위 지오메트리
   * (절대 둥근 달걀/감자처럼 보이지 않고 실제 산사 계곡의 깨진 화강암 암괴 형태)
   */
  createFracturedBoulderGeo(seed = 1, detail = 3, flatTop = 0.0) {
    const geo = new C_ENGINE.IcosahedronGeometry(1, detail);
    const pos = geo.getAttribute('position');

    // 바위마다 8개의 자연 절리면(cleavage plane) 생성
    const planes = [];
    for (let k = 0; k < 8; k++) {
      const a1 = this.hash3(k, 1, seed, 11) * Math.PI * 2;
      const z1 = (this.hash3(k, 2, seed, 23) - 0.5) * 1.85;
      const r1 = Math.sqrt(Math.max(0.05, 1 - z1 * z1));
      const nx = Math.cos(a1) * r1;
      const ny = z1;
      const nz = Math.sin(a1) * r1;
      const dist = 0.64 + this.hash3(k, 3, seed, 37) * 0.28;
      planes.push([nx, ny, nz, dist]);
    }

    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      let vx = pos.getX(i);
      let vy = pos.getY(i);
      let vz = pos.getZ(i);

      // 1. 절리면 평탄화 (각진 암괴 면과 능선 조각)
      for (let p = 0; p < planes.length; p++) {
        const [nx, ny, nz, d] = planes[p];
        const proj = vx * nx + vy * ny + vz * nz;
        if (proj > d) {
          const excess = proj - d;
          // 부드러운 경계 없이 자연스러운 화강암 깨짐 각도 유지
          const cut = excess * 0.78;
          vx -= nx * cut;
          vy -= ny * cut;
          vz -= nz * cut;
        }
      }

      // 2. 다중 옥타브 능선(Ridged) 암석 굴곡 & 수평 층리
      const n1 = this.fbm3(vx * 2.2 + seed * 1.3, vy * 2.2, vz * 2.2 - seed * 0.7, 3, seed);
      const ridge = 1.0 - Math.abs(this.valueNoise3(vx * 3.8, vy * 4.4, vz * 3.8, seed + 51) * 2.0 - 1.0);
      const disp = (n1 - 0.5) * 0.22 + (ridge - 0.5) * 0.09;
      vx += vx * disp;
      vy += vy * disp;
      vz += vz * disp;

      // 상단 평탄화 옵션 (판석 성격이 강한 어깨 바위)
      if (flatTop > 0 && vy > 0.32) {
        vy = 0.32 + (vy - 0.32) * (1.0 - flatTop);
      }
      // 하단은 지면·물속에 안정적으로 안착
      if (vy < -0.55) {
        vy = -0.55 + (vy + 0.55) * 0.35;
      }

      pos.setXYZ(i, vx, vy, vz);

      // 3. 버텍스 AO 베이킹 (하부 및 균열 부위 자연 음영, 능선은 밝게)
      const ao = Math.min(1.08, Math.max(0.46, 0.72 + vy * 0.24 + (ridge - 0.45) * 0.24));
      colors[i * 3] = ao;
      colors[i * 3 + 1] = ao * 0.99;
      colors[i * 3 + 2] = ao * 0.97;
    }

    geo.setAttribute('color', new C_ENGINE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 오버행(Overhanging) 자연 절리 화강암 판석 지오메트리
   * - 윗면은 물이 고이는 완만한 자연 반석, 앞면은 수평 층리 균열과 거친 절벽, 아래는 안쪽으로 파인 처마 음영
   * - spillNotches: 물줄기가 넘어가는 앞턱의 자연스러운 패임(노치) 좌표 배열 [{ x: -0.5..0.5, w: 0.16, depth: 0.12 }]
   */
  createOverhangingGraniteSlabGeo(seed = 1, spillNotches = []) {
    const geo = new C_ENGINE.BoxGeometry(1, 1, 1, 22, 8, 16);
    const pos = geo.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      let vx = pos.getX(i); // -0.5 ~ 0.5
      let vy = pos.getY(i); // -0.5 ~ 0.5
      let vz = pos.getZ(i); // -0.5 ~ 0.5 (+0.5가 폭포 앞턱)

      // 1. 판석 평면 윤곽을 거친 자연 암반 형태로 불규칙하게 조각
      const edgeN = this.fbm3(vx * 3.8 + seed * 2.1, vy * 2.5, vz * 3.8 - seed, 3, seed + 7);
      const frontJag = (this.valueNoise3(vx * 6.5 + seed, 0.5, vz * 2.0, seed + 19) - 0.5) * 0.13;
      const sideJag = (this.valueNoise3(0.5, vy * 3.0, vz * 5.2 + seed, seed + 31) - 0.5) * 0.14;

      // 모서리를 각지게 깎아 사각형 느낌 제거
      const cornerDist = Math.max(0, Math.hypot(vx * 1.9, vz * 1.9) - 0.92);
      const cornerCut = 1.0 - cornerDist * 0.22;
      vx = vx * cornerCut + Math.sign(vx) * sideJag * Math.abs(vx * 2);
      vz = vz * cornerCut + (vz > 0 ? frontJag * (vz * 2) : 0);

      // 2. 오버행(처마형 언더컷): 판석 상단(+vy)은 앞으로 돌출, 하단(-vy)은 안쪽으로 패여 깊은 그림자 형성
      const overhang = (vy + 0.5) * 0.11;
      if (vz > 0.1) {
        vz += overhang * (vz * 1.6);
      }

      // 3. 수평 층리(Strata) 홈 — 실제 화강암 판석 옆면의 깨진 수평 균열
      const strataGroove = Math.sin(vy * 18.0 + edgeN * 3.5) * 0.028;
      if (Math.abs(vy) < 0.44) {
        vx += Math.sign(vx) * strataGroove;
        vz += Math.sign(vz) * strataGroove;
      }

      // 4. 윗면 자연 기복 및 물줄기 낙수 턱 노치(패임)
      const topRelief = (edgeN - 0.5) * 0.14;
      vy += topRelief;

      let notchDrop = 0;
      if (vy > 0.12 && vz > 0.05) {
        for (const nt of spillNotches) {
          const dx = Math.abs(vx - nt.x) / nt.w;
          if (dx < 1.0) {
            const smooth = Math.cos(dx * Math.PI * 0.5);
            const frontWeight = Math.min(1, Math.max(0, (vz - 0.05) / 0.40));
            notchDrop = Math.max(notchDrop, smooth * smooth * nt.depth * frontWeight);
          }
        }
        vy -= notchDrop;
      }

      pos.setXYZ(i, vx, vy, vz);

      // 5. 버텍스 AO: 앞턱 언더컷 하단과 층리 홈을 깊게 어둡게 베이킹
      const underDark = vy < 0 ? 0.54 + (vy + 0.5) * 0.65 : 0.88 + vy * 0.28;
      const strataAO = 1.0 + strataGroove * 3.0;
      const ao = Math.min(1.06, Math.max(0.38, underDark * strataAO));
      colors[i * 3] = ao;
      colors[i * 3 + 1] = ao * 0.99;
      colors[i * 3 + 2] = ao * 0.96;
    }

    geo.setAttribute('color', new C_ENGINE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  createWaterfallRibbonGeo(points, widthTop, widthBot, segU = 10, segV = 20) {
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
        const bowZ = Math.sin(u * Math.PI) * 0.05 * (0.35 + 0.65 * v);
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

  createWaterfallMaterial(speedMul = 1.0, phaseOffset = 0.0, density = 1.0) {
    return new C_ENGINE.ShaderMaterial({
      uniforms: {
        uTime: this.waterTimeUniform,
        uSpeed: { value: speedMul },
        uPhase: { value: phaseOffset },
        uDensity: { value: density },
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
          float wave = sin(uv.y * 12.0 - uTime * 4.5 * uSpeed + uv.x * 5.0 + uPhase) * 0.014;
          p.z += wave * sin(uv.x * 3.14159) * smoothstep(0.0, 0.25, uv.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uSpeed;
        uniform float uPhase;
        uniform float uDensity;
        uniform sampler2D uNoiseMap;
        varying vec2 vUv;
        void main() {
          float t = uTime * uSpeed + uPhase;

          vec2 uv1 = vec2(vUv.x * 1.75, vUv.y * 1.15 - t * 0.92);
          vec3 n1 = texture2D(uNoiseMap, uv1).rgb;

          vec2 advect = (n1.rg - 0.5) * 0.22;
          vec2 uv2 = vec2(vUv.x * 3.1, vUv.y * 2.1 - t * 1.52) + advect;
          vec3 n2 = texture2D(uNoiseMap, uv2).rgb;

          vec2 uv3 = vec2(vUv.x * 5.0, vUv.y * 3.3 - t * 2.18) - advect * 0.55;
          float fineSpray = texture2D(uNoiseMap, uv3).g;

          // 실처럼 갈라지는 투명 물줄기 + 흰 포말 가닥
          float filament = smoothstep(0.28, 0.78, n1.b * 0.52 + n2.b * 0.48);
          float froth = smoothstep(0.40, 0.84, n2.g * 0.58 + fineSpray * 0.42);
          float lipAeration = smoothstep(0.20, 0.0, vUv.y) * (0.28 + 0.36 * n2.g);
          float plungeAeration = smoothstep(0.60, 1.0, vUv.y) * (0.62 + 0.36 * fineSpray);

          float foam = clamp((filament * 0.56 + froth * 0.44) * uDensity + lipAeration + plungeAeration, 0.0, 1.0);

          vec3 glassWater = vec3(0.28, 0.48, 0.47);
          vec3 aeratedWater = vec3(0.80, 0.90, 0.90);
          vec3 pureFoam = vec3(0.98, 0.995, 1.0);

          vec3 col = mix(glassWater, aeratedWater, smoothstep(0.14, 0.55, foam));
          col = mix(col, pureFoam, smoothstep(0.52, 0.90, foam));

          float edgeNoise = (n1.r - 0.5) * 0.20;
          float edgeL = smoothstep(0.02 + edgeNoise, 0.22 + edgeNoise, vUv.x);
          float edgeR = smoothstep(0.98 + edgeNoise, 0.78 + edgeNoise, vUv.x);
          float topSoft = smoothstep(0.0, 0.06, vUv.y);
          float alpha = edgeL * edgeR * topSoft * mix(0.20, 0.92, foam);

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
          vec2 uvA = vec2(vUv.x * 2.4, vUv.y * 2.0 - t * 0.30);
          vec2 uvB = vec2(vUv.x * 4.0 + t * 0.06, vUv.y * 3.1 - t * 0.45);
          vec3 nA = texture2D(uNormalMap, uvA).xyz * 2.0 - 1.0;
          vec3 nB = texture2D(uNormalMap, uvB).xyz * 2.0 - 1.0;
          vec3 wn = normalize(vec3((nA.x + nB.x) * 0.48, 1.0, (nA.y + nB.y) * 0.48));

          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float fresnel = 0.05 + 0.95 * pow(1.0 - clamp(dot(wn, viewDir), 0.0, 1.0), 3.6);
          vec3 sunDir = normalize(vec3(0.42, 0.76, 0.48));
          float spec = pow(max(dot(wn, normalize(sunDir + viewDir)), 0.0), 110.0);

          float fNoise = texture2D(uNoiseMap, uvB + wn.xz * 0.14).g;
          float entryFoam = smoothstep(0.30, 0.0, vUv.y) * smoothstep(0.30, 0.78, fNoise);
          float lipFoam = smoothstep(0.76, 1.0, vUv.y) * smoothstep(0.36, 0.78, fNoise);

          vec3 poolDeep = vec3(0.05, 0.18, 0.17);
          vec3 skyRefl = vec3(0.42, 0.56, 0.62);
          vec3 col = mix(poolDeep, skyRefl, clamp(fresnel * 0.72, 0.0, 0.72));
          col = mix(col, vec3(0.96, 0.99, 1.0), clamp(entryFoam * 0.85 + lipFoam * 0.55, 0.0, 0.90));
          col += vec3(1.0, 0.96, 0.86) * spec * 1.1;

          float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x)
                     * smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
          float alpha = clamp(0.48 + fresnel * 0.40 + entryFoam * 0.35 + spec * 0.32, 0.40, 0.92) * edge;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false
    });
  }

  createPlungeFoamMaterial(phaseOffset = 0.0) {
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

          vec2 polarUv = vec2(ang * 3.0, r * 1.5 - t * 0.52);
          float n1 = texture2D(uNoiseMap, polarUv).g;
          float n2 = texture2D(uNoiseMap, vUv * 3.0 - vec2(0.0, t * 0.36)).r;
          float lace = smoothstep(0.38, 0.84, n1 * 0.62 + n2 * 0.38);

          // 원형 레이스 거품 테두리 (사진 속 소용돌이치는 하얀 거품 띠 재현)
          float swirlRing = smoothstep(0.75, 0.52, r) * smoothstep(0.28, 0.48, r) * lace;
          float core = smoothstep(0.48, 0.05, r);
          float outerFade = smoothstep(1.0, 0.25, r);
          float alpha = clamp(core * 0.72 + swirlRing * 0.75 + lace * outerFade * 0.45, 0.0, 0.90) * smoothstep(1.0, 0.76, r);
          vec3 col = mix(vec3(0.78, 0.91, 0.91), vec3(0.98, 1.0, 1.0), clamp(core * 0.65 + lace * 0.45, 0.0, 1.0));
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false
    });
  }

  initMaterials() {
    if (this.mossyGraniteMat) return;
    // 3종 실사 트라이플래너 화강암 재질 (상면 부분 이끼 바위 / 일반 자연 화강암 / 물가·받침 젖은 암반)
    this.mossyGraniteMat = this.createPhotorealisticGraniteMaterial({
      mossAmount: 0.78,
      wetness: 0.04,
      tint: 0xf0ece4,
      cacheKey: 'mossy-v2'
    });
    this.cliffGraniteMat = this.createPhotorealisticGraniteMaterial({
      mossAmount: 0.34,
      wetness: 0.14,
      tint: 0xe6e0d6,
      cacheKey: 'cliff-v2'
    });
    this.wetGraniteMat = this.createPhotorealisticGraniteMaterial({
      mossAmount: 0.16,
      wetness: 0.76,
      tint: 0xc6c0b6,
      cacheKey: 'wet-v2'
    });
  }

  build(parent) {
    const m = this.materials;
    const { cx, cz, waterY } = YEONHWAJI_CONFIG;

    // 연화지 북동쪽 언덕에 배치하고 청풍교·연못 중심을 향하도록 정렬
    const wfX = 31.8;
    const wfBaseY = -0.82;
    const wfZ = 3.85;
    const facingYaw = Math.atan2(cx - wfX, cz - wfZ);

    const wfGroup = new C_ENGINE.Group();
    wfGroup.name = 'YeonhwajiNaturalGraniteCascade';
    wfGroup.position.set(wfX, wfBaseY, wfZ);
    wfGroup.rotation.y = facingYaw;

    const localWaterY = waterY - wfBaseY; // -0.10

    this.initMaterials();
    const mossyGraniteMat = this.mossyGraniteMat;
    const cliffGraniteMat = this.cliffGraniteMat;
    const wetGraniteMat = this.wetGraniteMat;

    const addMesh = (geo, mat, pos, scale, rot = [0, 0, 0], castShadow = !this.isMobile) => {
      const mesh = new C_ENGINE.Mesh(geo, mat);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.scale.set(scale[0], scale[1], scale[2]);
      mesh.rotation.set(rot[0], rot[1], rot[2]);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      // StaticMeshBatcher가 커스텀 셰이더/버텍스컬러를 덮어쓰지 않도록 보호
      mesh.userData.noBatch = true;
      wfGroup.add(mesh);
      return mesh;
    };

    // =========================================================================
    // 1. 사진 구도 기반 4단 오버행 자연 화강암 판석 + 깊은 음영 받침 바위 (Undercut Strata)
    // =========================================================================

    // [4단 최상부 원천 바위 턱]
    addMesh(
      this.createOverhangingGraniteSlabGeo(401, [{ x: 0.02, w: 0.30, depth: 0.16 }]),
      cliffGraniteMat,
      [0.10, 2.72, -5.65],
      [3.1, 0.56, 1.85],
      [0.03, 0.05, 0.0]
    );

    // [3단 상부 오버행 폭포 절벽 — 좌·우 2줄기가 힘차게 떨어지는 수직 절벽 판석]
    addMesh(
      this.createOverhangingGraniteSlabGeo(301, [
        { x: -0.34, w: 0.18, depth: 0.16 },
        { x: 0.24, w: 0.22, depth: 0.18 }
      ]),
      cliffGraniteMat,
      [0.08, 2.18, -3.95],
      [3.85, 0.62, 2.05],
      [0.02, -0.04, 0.01]
    );
    // 3단 판석 아래 안쪽으로 패인 어두운 젖은 받침 암괴 (사진의 깊은 수평 그림자 언더컷)
    addMesh(this.createFracturedBoulderGeo(311, 2, 0.3), wetGraniteMat, [-1.05, 1.56, -3.72], [1.15, 0.58, 0.95], [0, 0.2, 0]);
    addMesh(this.createFracturedBoulderGeo(312, 2, 0.3), wetGraniteMat, [0.35, 1.54, -3.65], [1.28, 0.62, 0.98], [0, -0.3, 0]);
    addMesh(this.createFracturedBoulderGeo(313, 2, 0.2), wetGraniteMat, [1.55, 1.62, -3.75], [0.98, 0.55, 0.90], [0, 0.5, 0]);

    // [2단 중부 넓은 오버행 화강암 판석 — 중앙 너른 평반석 양옆으로 2줄기 와폭 낙하]
    addMesh(
      this.createOverhangingGraniteSlabGeo(201, [
        { x: -0.32, w: 0.18, depth: 0.15 },
        { x: 0.30, w: 0.18, depth: 0.16 }
      ]),
      cliffGraniteMat,
      [-0.06, 1.18, -1.78],
      [4.35, 0.54, 1.92],
      [0.02, 0.04, -0.01]
    );
    // 2단 판석 중앙 윗면의 자연스럽게 층진 얇은 평반석 어깨 (사진 중앙의 밝은 화강암 상판)
    addMesh(
      this.createOverhangingGraniteSlabGeo(202, []),
      mossyGraniteMat,
      [-0.02, 1.46, -1.68],
      [1.75, 0.24, 1.32],
      [0.01, -0.08, 0.01]
    );
    // 2단 판석 하부 어두운 젖은 받침 바위 (깊은 수평 그림자 형성)
    addMesh(this.createFracturedBoulderGeo(211, 2, 0.3), wetGraniteMat, [-1.35, 0.74, -1.62], [1.15, 0.42, 0.90], [0, 0.4, 0]);
    addMesh(this.createFracturedBoulderGeo(212, 2, 0.3), wetGraniteMat, [0.05, 0.72, -1.52], [1.32, 0.44, 0.92], [0, -0.2, 0]);
    addMesh(this.createFracturedBoulderGeo(213, 2, 0.3), wetGraniteMat, [1.45, 0.74, -1.65], [1.05, 0.42, 0.88], [0, 0.6, 0]);

    // [1단 전경 연못 접합부 오버행 화강암 판석 — 좌측 주폭포 + 중앙 가는 물줄기 + 우측 폭포]
    addMesh(
      this.createOverhangingGraniteSlabGeo(101, [
        { x: -0.34, w: 0.19, depth: 0.16 },
        { x: -0.08, w: 0.09, depth: 0.09 },
        { x: 0.26, w: 0.18, depth: 0.16 }
      ]),
      cliffGraniteMat,
      [-0.08, 0.46, 0.08],
      [4.75, 0.48, 1.75],
      [0.02, -0.04, 0.01]
    );
    // 1단 판석 아래 수면 경계 젖은 받침 암반 (처마처럼 돌출된 판석 아래 깊은 그림자)
    addMesh(this.createFracturedBoulderGeo(111, 2, 0.35), wetGraniteMat, [-1.55, 0.02, 0.18], [1.22, 0.36, 0.95], [0, 0.3, 0]);
    addMesh(this.createFracturedBoulderGeo(112, 2, 0.35), wetGraniteMat, [-0.15, 0.00, 0.22], [1.35, 0.38, 0.92], [0, -0.4, 0]);
    addMesh(this.createFracturedBoulderGeo(113, 2, 0.35), wetGraniteMat, [1.28, -0.04, 0.38], [1.25, 0.34, 0.98], [0, 0.5, 0]);

    // =========================================================================
    // 2. 좌·우를 웅장하게 감싸는 각진 자연 화강암 대형 바위 & 이끼 상면 바위 (Hero Boulders)
    // =========================================================================
    const heroBoulders = [
      // 좌측 계곡 절벽 & 이끼 대형 바위 (납작한 상면 없이 거칠고 기울어진 자연 산사 바위)
      { pos: [-2.65, 2.85, -4.65], scale: [1.75, 1.48, 1.55], rot: [0.16, 0.65, -0.22], mat: cliffGraniteMat, seed: 501, flat: 0.0 },
      { pos: [-3.35, 2.22, -3.15], scale: [1.65, 1.18, 1.45], rot: [-0.14, 1.15, 0.24], mat: mossyGraniteMat, seed: 502, flat: 0.0 },
      { pos: [-3.42, 1.38, -1.25], scale: [1.74, 1.24, 1.48], rot: [-0.18, 0.42, 0.28], mat: mossyGraniteMat, seed: 503, flat: 0.0 },
      { pos: [-3.32, 0.60, 0.45], scale: [1.45, 0.86, 1.28], rot: [0.15, 0.85, -0.22], mat: mossyGraniteMat, seed: 504, flat: 0.0 },
      { pos: [-2.95, 0.12, 1.55], scale: [1.12, 0.56, 0.98], rot: [0.12, 0.35, 0.16], mat: wetGraniteMat, seed: 505, flat: 0.0 },

      // 우측 계곡 절벽 & 이끼 대형 바위 (각진 경사 절리면과 깊은 화강암 능선)
      { pos: [2.78, 2.95, -4.55], scale: [1.85, 1.62, 1.60], rot: [-0.15, -0.72, 0.20], mat: cliffGraniteMat, seed: 511, flat: 0.0 },
      { pos: [3.48, 2.18, -2.95], scale: [1.72, 1.25, 1.52], rot: [0.18, -1.05, -0.24], mat: cliffGraniteMat, seed: 512, flat: 0.0 },
      { pos: [3.40, 1.35, -1.15], scale: [1.78, 1.12, 1.48], rot: [0.16, -0.45, -0.26], mat: mossyGraniteMat, seed: 513, flat: 0.0 },
      { pos: [3.26, 0.58, 0.72], scale: [1.68, 1.02, 1.45], rot: [-0.18, -0.82, 0.22], mat: mossyGraniteMat, seed: 514, flat: 0.0 },
      { pos: [2.85, 0.08, 1.85], scale: [1.18, 0.58, 1.05], rot: [0.14, -0.48, -0.18], mat: mossyGraniteMat, seed: 515, flat: 0.0 }
    ];
    for (const b of heroBoulders) {
      addMesh(this.createFracturedBoulderGeo(b.seed, 3, b.flat), b.mat, b.pos, b.scale, b.rot);
    }

    // 2-1. 바위 틈과 물가 가장자리를 자연스럽게 채워주는 중소형 각진 계곡 돌(Chinking Stones / River Cobbles)
    const cobbles = [
      { pos: [-2.18, 1.72, -3.10], scale: [0.72, 0.42, 0.62], rot: [0.05, 0.8, 0.0], mat: cliffGraniteMat, seed: 601 },
      { pos: [-1.58, 1.56, -2.75], scale: [0.58, 0.34, 0.52], rot: [0.0, 1.4, 0.0], mat: wetGraniteMat, seed: 602 },
      { pos: [2.15, 1.76, -2.85], scale: [0.76, 0.40, 0.64], rot: [-0.04, -0.9, 0.0], mat: cliffGraniteMat, seed: 603 },
      { pos: [2.25, 1.12, -0.45], scale: [0.85, 0.44, 0.72], rot: [0.02, -0.4, 0.0], mat: mossyGraniteMat, seed: 604 },
      { pos: [-2.28, 0.95, -0.58], scale: [0.78, 0.38, 0.66], rot: [0.0, 0.6, 0.0], mat: mossyGraniteMat, seed: 605 },
      { pos: [2.05, 0.52, 0.95], scale: [0.72, 0.36, 0.65], rot: [0.0, -1.2, 0.0], mat: wetGraniteMat, seed: 606 },
      { pos: [-2.25, 0.38, 0.92], scale: [0.68, 0.34, 0.58], rot: [0.0, 0.9, 0.0], mat: wetGraniteMat, seed: 607 },
      { pos: [-0.45, 2.75, -5.05], scale: [0.68, 0.36, 0.56], rot: [0.0, 0.5, 0.0], mat: cliffGraniteMat, seed: 608 },
      { pos: [1.35, 2.78, -5.15], scale: [0.74, 0.40, 0.62], rot: [0.0, -0.7, 0.0], mat: mossyGraniteMat, seed: 609 }
    ];
    for (const cb of cobbles) {
      addMesh(this.createFracturedBoulderGeo(cb.seed, 2, 0.25), cb.mat, cb.pos, cb.scale, cb.rot, false);
    }

    // =========================================================================
    // 3. 바위 틈 야생 사초·고사리·단풍 관목 & 판석 위 흩뿌려진 가을 낙엽(InstancedMesh)
    // =========================================================================
    const grassMat = new C_ENGINE.MeshStandardMaterial({
      color: 0x566c36,
      roughness: 0.85,
      metalness: 0.01,
      side: C_ENGINE.DoubleSide
    });
    const bushGreenMat = new C_ENGINE.MeshStandardMaterial({
      color: 0x4b632d,
      roughness: 0.88,
      metalness: 0.01
    });
    const bushAutumnMat = new C_ENGINE.MeshStandardMaterial({
      color: 0xa84324,
      roughness: 0.86,
      metalness: 0.01
    });

    // 가늘게 휘어져 자라는 바위 틈 수초·사초 묶음
    const tuftSpots = [
      { pos: [-2.68, 0.95, 0.08], s: 0.85, count: 9 },
      { pos: [2.72, 1.38, -0.58], s: 0.90, count: 10 },
      { pos: [2.52, 0.88, 0.48], s: 0.78, count: 8 },
      { pos: [-2.45, 1.85, -2.65], s: 0.95, count: 10 },
      { pos: [2.42, 2.02, -2.55], s: 0.88, count: 8 },
      { pos: [-2.55, 0.48, 1.15], s: 0.72, count: 7 }
    ];
    const bladeGeo = new C_ENGINE.ConeGeometry(0.026, 0.62, 3);
    bladeGeo.translate(0, 0.31, 0);
    for (const tf of tuftSpots) {
      for (let k = 0; k < tf.count; k++) {
        const ang = (k / tf.count) * Math.PI * 2 + tf.pos[0] * 1.3;
        const tilt = 0.25 + (k % 3) * 0.22;
        const hMul = tf.s * (0.72 + (k % 4) * 0.16);
        const blade = new C_ENGINE.Mesh(bladeGeo, grassMat);
        blade.position.set(
          tf.pos[0] + Math.cos(ang) * 0.09,
          tf.pos[1],
          tf.pos[2] + Math.sin(ang) * 0.09
        );
        blade.rotation.set(Math.sin(ang) * tilt, ang, Math.cos(ang) * tilt);
        blade.scale.set(1, hMul, 1);
        blade.userData.noBatch = true;
        wfGroup.add(blade);
      }
    }

    // 바위 상단 틈새 낮은 산사 관목(초록 + 단풍빛)
    const shrubSpots = [
      { pos: [-3.15, 2.45, -2.75], s: 0.68, autumn: false },
      { pos: [-3.55, 2.02, -2.05], s: 0.56, autumn: true },
      { pos: [3.25, 2.48, -2.45], s: 0.64, autumn: true },
      { pos: [3.35, 1.48, -0.45], s: 0.52, autumn: true },
      { pos: [-2.95, 3.02, -4.15], s: 0.60, autumn: true }
    ];
    const shrubLeafGeo = this.createFracturedBoulderGeo(777, 1, 0.1);
    for (const sh of shrubSpots) {
      const mat = sh.autumn ? bushAutumnMat : bushGreenMat;
      for (let c = 0; c < 4; c++) {
        const a = (c / 4) * Math.PI * 2 + sh.pos[0];
        const puff = new C_ENGINE.Mesh(shrubLeafGeo, mat);
        puff.position.set(
          sh.pos[0] + Math.cos(a) * 0.26 * sh.s,
          sh.pos[1] + (c % 2) * 0.14 * sh.s,
          sh.pos[2] + Math.sin(a) * 0.26 * sh.s
        );
        puff.scale.setScalar((0.36 + (c % 3) * 0.08) * sh.s);
        puff.userData.noBatch = true;
        wfGroup.add(puff);
      }
    }

    // 바위 턱과 이끼 위에 자연스럽게 흩뿌려진 가을 낙엽 (InstancedMesh, 1 Draw Call)
    const leafCount = this.isMobile ? 42 : 84;
    const leafGeo = new C_ENGINE.PlaneGeometry(0.14, 0.11);
    leafGeo.rotateX(-Math.PI / 2);
    const leafMat = new C_ENGINE.MeshStandardMaterial({
      color: 0xb84e24,
      roughness: 0.78,
      metalness: 0.02,
      side: C_ENGINE.DoubleSide
    });
    const leafInst = new C_ENGINE.InstancedMesh(leafGeo, leafMat, leafCount);
    leafInst.userData.noBatch = true;
    const dummy = new C_ENGINE.Object3D();
    const lCol = new C_ENGINE.Color();
    const leafZones = [
      { cx: -2.05, y: 1.56, cz: -2.45, rx: 0.75, rz: 0.55 },
      { cx: 1.85, y: 0.80, cz: 0.35, rx: 0.72, rz: 0.58 },
      { cx: 3.15, y: 1.18, cz: 0.65, rx: 0.85, rz: 0.70 },
      { cx: -3.15, y: 1.24, cz: 0.42, rx: 0.75, rz: 0.55 },
      { cx: 0.05, y: 1.62, cz: -1.65, rx: 0.68, rz: 0.45 },
      { cx: 2.25, y: 1.48, cz: -0.45, rx: 0.55, rz: 0.45 }
    ];
    for (let i = 0; i < leafCount; i++) {
      const z = leafZones[i % leafZones.length];
      const ang = this.hash3(i, 1, 91) * Math.PI * 2;
      const rad = Math.sqrt(this.hash3(i, 2, 91));
      dummy.position.set(
        z.cx + Math.cos(ang) * z.rx * rad,
        z.y + (this.hash3(i, 3, 91) - 0.5) * 0.06,
        z.cz + Math.sin(ang) * z.rz * rad
      );
      dummy.rotation.set(
        (this.hash3(i, 4, 91) - 0.5) * 0.25,
        this.hash3(i, 5, 91) * Math.PI * 2,
        (this.hash3(i, 6, 91) - 0.5) * 0.25
      );
      const sc = 0.72 + this.hash3(i, 7, 91) * 0.65;
      dummy.scale.set(sc, 1, sc);
      dummy.updateMatrix();
      leafInst.setMatrixAt(i, dummy.matrix);
      lCol.setHSL(0.03 + (i % 5) * 0.016, 0.62, 0.32 + (i % 4) * 0.05);
      leafInst.setColorAt(i, lCol);
    }
    leafInst.instanceMatrix.needsUpdate = true;
    if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
    wfGroup.add(leafInst);

    // =========================================================================
    // 4. 각 단차 사이의 맑은 옥빛 계곡 소(沼) 수면 (노멀맵 + 프레넬 반사 + 포말)
    // =========================================================================
    const terracePools = [
      // 4단 상부 원천 소
      { pos: [0.08, 2.96, -5.75], w: 2.35, d: 1.45, phase: 0.2 },
      // 3단 상부 소 (3단 절벽 폭포가 떨어져 고이는 맑은 웅덩이)
      { pos: [0.02, 1.46, -2.55], w: 3.35, d: 1.65, phase: 1.3 },
      // 2단 중부 소 (2단 2줄기 폭포가 떨어져 고이는 넓은 에메랄드 소)
      { pos: [-0.04, 0.72, -0.68], w: 3.85, d: 1.55, phase: 2.5 }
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

    // =========================================================================
    // 5. 사진 구도 그대로의 다단·다갈래 실사 유체 이류 폭포수 물줄기
    // =========================================================================
    const cascadeFalls = [
      // (a) 4단 최상부 원천 폭포 (뒤쪽 높은 바위 틈에서 유입)
      {
        pts: [
          new C_ENGINE.Vector3(0.14, 2.98, -4.85),
          new C_ENGINE.Vector3(0.12, 2.72, -4.55),
          new C_ENGINE.Vector3(0.10, 2.46, -4.38)
        ],
        wTop: 0.92, wBot: 1.15, speed: 0.92, phase: 0.4, density: 0.95
      },
      // (b) 3단 → 2단 소: 좌측 가늘고 맑은 수직 물줄기 + 우측 시원한 주 물줄기 (사진 상단 2줄기)
      {
        pts: [
          new C_ENGINE.Vector3(-1.22, 2.42, -2.98),
          new C_ENGINE.Vector3(-1.26, 1.98, -2.74),
          new C_ENGINE.Vector3(-1.28, 1.45, -2.58)
        ],
        wTop: 0.46, wBot: 0.68, speed: 1.08, phase: 1.1, density: 0.96
      },
      {
        pts: [
          new C_ENGINE.Vector3(0.98, 2.44, -2.96),
          new C_ENGINE.Vector3(1.00, 1.96, -2.68),
          new C_ENGINE.Vector3(1.02, 1.45, -2.52)
        ],
        wTop: 0.78, wBot: 1.12, speed: 1.12, phase: 2.3, density: 1.05
      },
      // (c) 2단 → 1단 소: 중앙 화강암 평반석 양옆으로 갈라져 떨어지는 2줄기 와폭 (사진 중단 2줄기)
      {
        pts: [
          new C_ENGINE.Vector3(-1.42, 1.42, -0.92),
          new C_ENGINE.Vector3(-1.46, 1.08, -0.66),
          new C_ENGINE.Vector3(-1.48, 0.71, -0.48)
        ],
        wTop: 0.76, wBot: 1.04, speed: 1.06, phase: 0.8, density: 1.02
      },
      {
        pts: [
          new C_ENGINE.Vector3(1.25, 1.42, -0.88),
          new C_ENGINE.Vector3(1.28, 1.08, -0.62),
          new C_ENGINE.Vector3(1.30, 0.71, -0.45)
        ],
        wTop: 0.68, wBot: 0.96, speed: 1.10, phase: 3.0, density: 1.00
      },
      // (d) 1단 → 연화지 수면: 좌측 넓은 주 폭포 + 중앙 가는 물줄기 + 우측 활기찬 폭포 (사진 전경 3줄기)
      {
        pts: [
          new C_ENGINE.Vector3(-1.62, 0.68, 0.88),
          new C_ENGINE.Vector3(-1.68, 0.32, 1.24),
          new C_ENGINE.Vector3(-1.72, localWaterY - 0.03, 1.44)
        ],
        wTop: 1.12, wBot: 1.46, speed: 1.14, phase: 0.0, density: 1.06
      },
      {
        pts: [
          new C_ENGINE.Vector3(-0.42, 0.66, 0.94),
          new C_ENGINE.Vector3(-0.44, 0.30, 1.24),
          new C_ENGINE.Vector3(-0.45, localWaterY - 0.03, 1.42)
        ],
        wTop: 0.24, wBot: 0.36, speed: 1.04, phase: 1.9, density: 0.78
      },
      {
        pts: [
          new C_ENGINE.Vector3(1.12, 0.68, 0.92),
          new C_ENGINE.Vector3(1.16, 0.32, 1.26),
          new C_ENGINE.Vector3(1.20, localWaterY - 0.03, 1.48)
        ],
        wTop: 0.88, wBot: 1.22, speed: 1.18, phase: 2.7, density: 1.04
      }
    ];
    for (const cf of cascadeFalls) {
      const fallGeo = this.createWaterfallRibbonGeo(cf.pts, cf.wTop, cf.wBot, 10, 18);
      const fallMesh = new C_ENGINE.Mesh(
        fallGeo,
        this.createWaterfallMaterial(cf.speed, cf.phase, cf.density)
      );
      fallMesh.renderOrder = 4;
      fallMesh.userData.dynamic = true;
      wfGroup.add(fallMesh);
    }

    // =========================================================================
    // 6. 단별 낙수 포말(레이스 거품) & 연못 유입부 확산 파문
    // =========================================================================
    const plungeSpots = [
      // 연화지 수면 주 유입부 (좌·우)
      { x: -1.72, y: localWaterY + 0.022, z: 1.54, radius: 1.48, phase: 0.0, ripple: true },
      { x: 1.20, y: localWaterY + 0.022, z: 1.56, radius: 1.28, phase: 1.8, ripple: true },
      { x: -0.45, y: localWaterY + 0.020, z: 1.48, radius: 0.62, phase: 0.9, ripple: false },
      // 중단 소 유입 포말
      { x: -1.48, y: 0.735, z: -0.42, radius: 0.85, phase: 2.2, ripple: false },
      { x: 1.30, y: 0.735, z: -0.38, radius: 0.78, phase: 0.5, ripple: false },
      // 상단 소 유입 포말
      { x: -1.28, y: 1.475, z: -2.50, radius: 0.68, phase: 1.4, ripple: false },
      { x: 1.02, y: 1.475, z: -2.44, radius: 0.92, phase: 2.8, ripple: false }
    ];
    for (const sp of plungeSpots) {
      const foamGeo = new C_ENGINE.PlaneGeometry(sp.radius * 2, sp.radius * 2);
      foamGeo.rotateX(-Math.PI / 2);
      const foamMesh = new C_ENGINE.Mesh(foamGeo, this.createPlungeFoamMaterial(sp.phase));
      foamMesh.position.set(sp.x, sp.y, sp.z);
      foamMesh.renderOrder = 5;
      foamMesh.userData.dynamic = true;
      wfGroup.add(foamMesh);

      if (sp.ripple) {
        for (let k = 0; k < 2; k++) {
          const rGeo = new C_ENGINE.RingGeometry(0.26, 0.34, 28);
          rGeo.rotateX(-Math.PI / 2);
          const rMat = new C_ENGINE.MeshBasicMaterial({
            color: 0xf0fdfc,
            transparent: true,
            opacity: 0.38,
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
            speed: 0.80
          });
        }
      }
    }

    // =========================================================================
    // 7. 상단 절벽 및 연못 합류부의 은은한 물안개 & 미세 물방울
    // =========================================================================
    const mistOrigins = [
      { x: -1.70, y: localWaterY + 0.14, z: 1.50 },
      { x: 1.18, y: localWaterY + 0.14, z: 1.52 },
      { x: -1.25, y: 1.55, z: -2.48 },
      { x: 1.02, y: 1.58, z: -2.42 }
    ];
    const mistCount = this.isMobile ? 10 : 18;
    const mistGeo = new C_ENGINE.PlaneGeometry(1.15, 1.15);
    for (let i = 0; i < mistCount; i++) {
      const sp = mistOrigins[i % mistOrigins.length];
      const mistMat = new C_ENGINE.MeshBasicMaterial({
        map: m.cloudTex,
        color: 0xf2f9fa,
        transparent: true,
        opacity: 0.22,
        depthWrite: false
      });
      const mistMesh = new C_ENGINE.Mesh(mistGeo, mistMat);
      mistMesh.renderOrder = 6;
      mistMesh.userData.dynamic = true;
      wfGroup.add(mistMesh);
      this.mists.push({
        mesh: mistMesh,
        mat: mistMat,
        originX: sp.x + ((i % 5) - 2) * 0.22,
        originY: sp.y,
        originZ: sp.z + ((i % 3) - 1) * 0.16,
        driftX: ((i % 7) - 3) * 0.10,
        driftZ: 0.28 + (i % 4) * 0.10,
        riseH: 0.68 + (i % 4) * 0.18,
        baseScale: 0.54 + (i % 4) * 0.22,
        phase: (i / mistCount) * Math.PI * 2,
        speed: 0.36 + (i % 3) * 0.08
      });
    }

    const dropCount = this.isMobile ? 10 : 18;
    const dropGeo = new C_ENGINE.SphereGeometry(0.032, 6, 5);
    const dropMat = new C_ENGINE.MeshBasicMaterial({
      color: 0xf6fdff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false
    });
    const splashPts = plungeSpots.slice(0, 2);
    for (let i = 0; i < dropCount; i++) {
      const sp = splashPts[i % splashPts.length];
      const dropMesh = new C_ENGINE.Mesh(dropGeo, dropMat);
      dropMesh.renderOrder = 6;
      dropMesh.userData.dynamic = true;
      wfGroup.add(dropMesh);
      const ang = (i * 2.39996) % (Math.PI * 2);
      this.drops.push({
        mesh: dropMesh,
        originX: sp.x + Math.cos(ang) * 0.26,
        originY: localWaterY + 0.06,
        originZ: sp.z + Math.sin(ang) * 0.16,
        vx: Math.cos(ang) * (0.28 + (i % 4) * 0.09),
        vz: 0.20 + Math.abs(Math.sin(ang)) * (0.28 + (i % 3) * 0.11),
        peakH: 0.28 + (i % 5) * 0.08,
        phase: (i / dropCount) * 1.4,
        speed: 1.26 + (i % 3) * 0.18
      });
    }

    parent.add(wfGroup);
    return {
      group: wfGroup,
      ripples: this.ripples,
      mists: this.mists,
      drops: this.drops
    };
  }
}
