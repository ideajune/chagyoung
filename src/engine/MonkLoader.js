/**
 * MonkLoader — 심플하고 깔끔한 클레이 조형 「산사 나그네」 절차적 3D 캐릭터
 * - 외부 GLB 0KB · 무료 · 상용 안전 · 경량(~13,500 삼각형)
 * - 매끄러운 무광 도자기·클레이 질감 + 3등신 힐링 비율 + 선명한 동정·깃·세조대
 * - 자연스러운 서기 · 산책 보행 · 좌선 명상(양반다리·선정인) · 합장 인사 애니메이션
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

let sharedFaceTexture = null;
let sharedGeos = null;

function getSharedFaceTexture() {
  if (sharedFaceTexture) return sharedFaceTexture;

  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // 1) 포근하고 매끈한 복숭아빛 클레이 피부 톤
  const skinGrad = ctx.createLinearGradient(0, 0, 0, h);
  skinGrad.addColorStop(0.0, '#fde9da');
  skinGrad.addColorStop(0.65, '#fae0cd');
  skinGrad.addColorStop(0.92, '#f2cfb8');
  skinGrad.addColorStop(1.0, '#e9c1a7');
  ctx.fillStyle = skinGrad;
  ctx.fillRect(0, 0, w, h);

  // headMesh.rotation.y = Math.PI * 0.5 → u = 0.5 (cx = 512)가 정면(-Z), u = 0.25/0.75가 좌/우 귀
  const cx = w * 0.5;

  // 2) 단정한 5:5 가르마 먹갈색 머리카락 (텍스처 곡선으로 관자놀이까지 매끈하게 처리하여 폴리곤 톱니 방지)
  ctx.fillStyle = '#2a201b';
  ctx.fillRect(0, 0, w, h * 0.28);
  // 뒤통수 및 귀 뒤 영역
  ctx.fillRect(0, h * 0.26, w * 0.265, h * 0.50);
  ctx.fillRect(w * 0.735, h * 0.26, w * 0.265, h * 0.50);

  // 좌·우 관자놀이를 감싸는 부드러운 5:5 가르마 헤어라인
  ctx.beginPath();
  ctx.moveTo(w * 0.25, h * 0.24);
  ctx.lineTo(w * 0.75, h * 0.24);
  ctx.lineTo(w * 0.75, h * 0.56);
  ctx.bezierCurveTo(cx + 215, h * 0.54, cx + 188, h * 0.39, cx + 135, h * 0.33);
  ctx.bezierCurveTo(cx + 80, h * 0.27, cx + 28, h * 0.25, cx, h * 0.215);
  ctx.bezierCurveTo(cx - 28, h * 0.25, cx - 80, h * 0.27, cx - 135, h * 0.33);
  ctx.bezierCurveTo(cx - 188, h * 0.39, cx - 215, h * 0.54, w * 0.25, h * 0.56);
  ctx.closePath();
  ctx.fill();

  // 3) 은은한 복숭아빛 볼 발그레 (양 볼)
  for (const sign of [-1, 1]) {
    const bx = cx + sign * 84;
    const by = h * 0.575;
    const grad = ctx.createRadialGradient(bx, by, 4, bx, by, 50);
    grad.addColorStop(0, 'rgba(238, 128, 114, 0.44)');
    grad.addColorStop(0.5, 'rgba(240, 150, 136, 0.20)');
    grad.addColorStop(1, 'rgba(240, 150, 136, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(bx, by, 50, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4) 온화하고 깔끔한 눈썹
  ctx.strokeStyle = '#3b2921';
  ctx.lineWidth = 7.5;
  ctx.lineCap = 'round';
  for (const sign of [-1, 1]) {
    const ex = cx + sign * 54;
    const ey = h * 0.442;
    ctx.beginPath();
    ctx.moveTo(ex - 18, ey + 2);
    ctx.quadraticCurveTo(ex, ey - 6, ex + 18, ey + 2);
    ctx.stroke();
  }

  // 5) 평온하게 감은 반달 미소 눈
  ctx.strokeStyle = '#261914';
  ctx.lineWidth = 9.5;
  ctx.lineCap = 'round';
  for (const sign of [-1, 1]) {
    const ex = cx + sign * 54;
    const ey = h * 0.505;
    ctx.beginPath();
    ctx.moveTo(ex - 21, ey - 2);
    ctx.quadraticCurveTo(ex, ey + 10, ex + 21, ey - 2);
    ctx.stroke();
  }

  // 6) 잔잔하고 따뜻한 입꼬리 미소
  ctx.strokeStyle = '#965445';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 18, h * 0.612);
  ctx.quadraticCurveTo(cx, h * 0.636, cx + 18, h * 0.612);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  sharedFaceTexture = tex;
  return tex;
}

function makeFlatRibbonGeo(points, width, thickness, segments = 12) {
  const curve = new THREE.CatmullRomCurve3(points);
  const tube = new THREE.TubeGeometry(curve, segments, width * 0.5, 6, false);
  const pos = tube.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, Math.floor(i / 7) / segments));
    const pt = curve.getPointAt(t);
    const dz = pos.getZ(i) - pt.z;
    pos.setZ(i, pt.z + dz * (thickness / width));
  }
  tube.computeVertexNormals();
  return tube;
}

/**
 * 앞트임이 매끄럽게 라운딩된 일체형 도포 하의 자락 (속자락·무릎 관통 방지 여유 확보)
 */
function buildOpenCoatSkirtGeo() {
  const profile = [
    { y: 0.155, r: 0.168, zs: 0.89 },
    { y: 0.050, r: 0.188, zs: 0.92 },
    { y: -0.090, r: 0.214, zs: 0.95 },
    { y: -0.230, r: 0.240, zs: 0.97 },
    { y: -0.345, r: 0.258, zs: 0.98 },
    { y: -0.360, r: 0.252, zs: 0.98 }
  ];
  const thick = 0.013;
  const startAngle = 0.23;
  const endAngle = Math.PI * 2 - 0.23;
  const arcSegs = 32;
  const rows = profile.length;

  const ringCount = (arcSegs + 1) * 2;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let rIdx = 0; rIdx < rows; rIdx++) {
    const { y, r, zs } = profile[rIdx];
    const v = rIdx / (rows - 1);
    const rOut = r;
    const rIn = Math.max(0.04, r - thick);

    for (let i = 0; i <= arcSegs; i++) {
      const u = i / arcSegs;
      const th = startAngle + (endAngle - startAngle) * u;
      positions.push(Math.sin(th) * rOut, y, -Math.cos(th) * rOut * zs);
      uvs.push(u, v);
    }
    for (let i = 0; i <= arcSegs; i++) {
      const u = i / arcSegs;
      const th = endAngle - (endAngle - startAngle) * u;
      positions.push(Math.sin(th) * rIn, y, -Math.cos(th) * rIn * zs);
      uvs.push(u, v);
    }
  }

  for (let rIdx = 0; rIdx < rows - 1; rIdx++) {
    const rowA = rIdx * ringCount;
    const rowB = (rIdx + 1) * ringCount;
    for (let i = 0; i < ringCount; i++) {
      const next = (i + 1) % ringCount;
      const a = rowA + i;
      const b = rowA + next;
      const c = rowB + next;
      const d = rowB + i;
      indices.push(a, d, b, b, d, c);
    }
  }

  const lastRow = (rows - 1) * ringCount;
  for (let i = 0; i < arcSegs; i++) {
    const outA = lastRow + i;
    const outB = lastRow + i + 1;
    const inA = lastRow + (ringCount - 1 - i);
    const inB = lastRow + (ringCount - 2 - i);
    indices.push(outA, inA, outB, outB, inA, inB);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 2관절(어깨-팔꿈치-손 또는 골반-무릎-발) 목표 좌표로 정확한 상부 관절 Quaternion과 하부 굽힘각을 계산
 * @param {THREE.Vector3} rootPos  상부 관절 위치
 * @param {THREE.Vector3} midPos   중간 관절(팔꿈치/무릎) 위치
 * @param {THREE.Vector3} endPos   말단(손/발) 위치
 * @param {number} hingeSign       +1: 팔꿈치(+Rx가 앞으로 굽힘), -1: 무릎(-Rx가 뒤로 굽힘)
 */
function solveTwoBonePose(rootPos, midPos, endPos, hingeSign) {
  const dU = midPos.clone().sub(rootPos).normalize();
  const dL = endPos.clone().sub(midPos).normalize();
  const bendAngle = Math.acos(THREE.MathUtils.clamp(dU.dot(dL), -0.999, 0.999));
  const bendRx = hingeSign * bendAngle;

  // Rx(bendRx) * (0, -1, 0) = (0, -cos(bendRx), -sin(bendRx)) = cos(bendAngle)*dU - sin(bendRx)*zAxis
  // 따라서 zAxis = (cos(bendAngle)*dU - dL) / sin(bendRx)
  const zU = dU.clone().multiplyScalar(Math.cos(bendAngle)).sub(dL).divideScalar(Math.sin(bendRx)).normalize();
  const yU = dU.clone().negate();
  const xU = new THREE.Vector3().crossVectors(yU, zU).normalize();
  zU.crossVectors(xU, yU).normalize();

  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xU, yU, zU));
  return { quat, bendRx };
}

function getSharedGeometries() {
  if (sharedGeos) return sharedGeos;

  // 1) 매끄럽게 떨어지는 상의 도포
  const upperBodicePts = [
    new THREE.Vector2(0.165, -0.055),
    new THREE.Vector2(0.171, 0.045),
    new THREE.Vector2(0.168, 0.135),
    new THREE.Vector2(0.146, 0.200),
    new THREE.Vector2(0.102, 0.238),
    new THREE.Vector2(0.062, 0.254)
  ];
  const upperBodiceGeo = new THREE.LatheGeometry(upperBodicePts, 26);
  upperBodiceGeo.scale(1.0, 1.0, 0.88);

  // 2) 허리 아래 크림색 속자락 (겉자락 안쪽 면보다 2cm 안쪽으로 들여 톱니 겹침 완전 차단)
  const innerSkirtPts = [
    new THREE.Vector2(0.001, -0.330),
    new THREE.Vector2(0.204, -0.325),
    new THREE.Vector2(0.190, -0.210),
    new THREE.Vector2(0.170, -0.070),
    new THREE.Vector2(0.148, 0.060),
    new THREE.Vector2(0.138, 0.155)
  ];
  const innerSkirtGeo = new THREE.LatheGeometry(innerSkirtPts, 24);
  innerSkirtGeo.scale(1.0, 1.0, 0.88);

  // 3) 일체형 앞트임 도포 겉자락
  const lowerSkirtGeo = buildOpenCoatSkirtGeo();

  // 4) 한복 V자 흰 동정 & 겉깃
  const collarBackCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.072, 0.248, -0.045),
    new THREE.Vector3(-0.078, 0.246, 0.038),
    new THREE.Vector3(0.0, 0.246, 0.074),
    new THREE.Vector3(0.078, 0.246, 0.038),
    new THREE.Vector3(0.072, 0.248, -0.045)
  ]);
  const backCollarGeo = new THREE.TubeGeometry(collarBackCurve, 14, 0.015, 6, false);

  const collarLCurve = [
    new THREE.Vector3(-0.068, 0.248, -0.048),
    new THREE.Vector3(-0.056, 0.205, -0.126),
    new THREE.Vector3(-0.026, 0.156, -0.152),
    new THREE.Vector3(0.008, 0.116, -0.159)
  ];
  const collarRCurve = [
    new THREE.Vector3(0.068, 0.248, -0.048),
    new THREE.Vector3(0.056, 0.205, -0.126),
    new THREE.Vector3(0.026, 0.156, -0.150),
    new THREE.Vector3(-0.004, 0.120, -0.156)
  ];
  const collarLGeo = makeFlatRibbonGeo(collarLCurve, 0.026, 0.012, 10);
  const collarRGeo = makeFlatRibbonGeo(collarRCurve, 0.026, 0.012, 10);

  const lapelLCurve = [
    new THREE.Vector3(-0.082, 0.242, -0.052),
    new THREE.Vector3(-0.072, 0.194, -0.134),
    new THREE.Vector3(-0.034, 0.138, -0.157),
    new THREE.Vector3(0.028, 0.084, -0.161)
  ];
  const lapelRCurve = [
    new THREE.Vector3(0.082, 0.242, -0.052),
    new THREE.Vector3(0.072, 0.194, -0.134),
    new THREE.Vector3(0.034, 0.140, -0.154),
    new THREE.Vector3(-0.020, 0.090, -0.157)
  ];
  const lapelLGeo = makeFlatRibbonGeo(lapelLCurve, 0.032, 0.013, 10);
  const lapelRGeo = makeFlatRibbonGeo(lapelRCurve, 0.032, 0.013, 10);

  // 5) 심플하고 단정한 세조대(황금빛 허리띠)
  const sashBandGeo = new THREE.TorusGeometry(0.173, 0.016, 8, 28);
  sashBandGeo.scale(1.0, 0.90, 0.78);

  const sashTail1Geo = makeFlatRibbonGeo([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.005, -0.08, -0.014),
    new THREE.Vector3(0.010, -0.17, -0.026),
    new THREE.Vector3(0.012, -0.25, -0.034)
  ], 0.028, 0.010, 8);

  const sashTail2Geo = makeFlatRibbonGeo([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.020, -0.07, -0.012),
    new THREE.Vector3(0.032, -0.15, -0.023),
    new THREE.Vector3(0.038, -0.21, -0.030)
  ], 0.025, 0.010, 8);

  // 6) 매끄러운 일체형 한복 배래 소매
  const upperSleevePts = [
    new THREE.Vector2(0.074, -0.170),
    new THREE.Vector2(0.068, -0.105),
    new THREE.Vector2(0.061, -0.045),
    new THREE.Vector2(0.055, 0.0)
  ];
  const upperSleeveGeo = new THREE.LatheGeometry(upperSleevePts, 16);

  const foreSleevePts = [
    new THREE.Vector2(0.094, -0.185),
    new THREE.Vector2(0.091, -0.125),
    new THREE.Vector2(0.083, -0.055),
    new THREE.Vector2(0.072, 0.0)
  ];
  const foreSleeveGeo = new THREE.LatheGeometry(foreSleevePts, 16);

  // 7) 통통하고 심플한 한복 항아리 바지
  const trouserPts = [
    new THREE.Vector2(0.041, -0.215),
    new THREE.Vector2(0.063, -0.190),
    new THREE.Vector2(0.082, -0.140),
    new THREE.Vector2(0.086, -0.075),
    new THREE.Vector2(0.078, -0.015),
    new THREE.Vector2(0.070, 0.020)
  ];
  const shinGeo = new THREE.LatheGeometry(trouserPts, 14);

  const thighGeo = new THREE.CylinderGeometry(0.074, 0.072, 0.21, 12);
  thighGeo.translate(0, -0.105, 0);

  sharedGeos = {
    headGeo: new THREE.SphereGeometry(0.228, 28, 22),
    noseGeo: new THREE.SphereGeometry(0.020, 12, 10),
    earGeo: new THREE.SphereGeometry(0.038, 10, 8),
    // 뒷머리 캡은 귀 뒤쪽만 부드럽게 감싸 정면 볼에 톱니 자국이 절대 생기지 않도록 설계
    hairBackGeo: new THREE.SphereGeometry(0.231, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.54),
    hairNapeGeo: new THREE.SphereGeometry(0.124, 14, 10),
    neckGeo: new THREE.CylinderGeometry(0.056, 0.068, 0.08, 12),
    upperBodiceGeo,
    innerSkirtGeo,
    lowerSkirtGeo,
    backCollarGeo,
    lapelLGeo,
    lapelRGeo,
    collarLGeo,
    collarRGeo,
    sashBandGeo,
    sashKnotGeo: new RoundedBoxGeometry(0.038, 0.040, 0.026, 2, 0.010),
    sashTail1Geo,
    sashTail2Geo,
    shoulderJointGeo: new THREE.SphereGeometry(0.055, 12, 10),
    elbowJointGeo: new THREE.SphereGeometry(0.070, 12, 10),
    sleeveRimGeo: new THREE.TorusGeometry(0.090, 0.008, 6, 18),
    sleeveInnerCapGeo: new THREE.CircleGeometry(0.086, 16),
    upperSleeveGeo,
    foreSleeveGeo,
    palmGeo: new THREE.SphereGeometry(0.044, 14, 12),
    thumbGeo: new THREE.SphereGeometry(0.017, 10, 8),
    hipPelvisGeo: new THREE.SphereGeometry(0.130, 14, 10),
    thighGeo,
    kneeJointGeo: new THREE.SphereGeometry(0.070, 10, 8),
    shinGeo,
    sockGeo: new THREE.CylinderGeometry(0.039, 0.042, 0.072, 12),
    shoeGeo: new THREE.SphereGeometry(0.057, 14, 10),
    soleGeo: new THREE.CylinderGeometry(0.055, 0.057, 0.014, 14)
  };
  return sharedGeos;
}

export function createMonk(options = {}) {
  const group = new THREE.Group();
  group.name = options.remote ? 'RemoteWandererActor' : 'PlayerWandererActor';
  const castShadow = !options.remote;

  const geos = getSharedGeometries();
  const faceTex = getSharedFaceTexture();

  const outerRobeMat = new THREE.MeshStandardMaterial({
    name: 'saffron_outer_robe',
    color: 0x99af96,
    roughness: 0.86,
    metalness: 0.01
  });
  const lapelMat = new THREE.MeshStandardMaterial({
    name: 'saffron_outer_robe',
    color: 0x8ea48b,
    roughness: 0.86,
    metalness: 0.01
  });
  const sleeveInnerMat = new THREE.MeshStandardMaterial({
    name: 'saffron_sleeve_inner',
    color: 0x5c6d5a,
    roughness: 0.95,
    metalness: 0.0
  });
  const innerRobeMat = new THREE.MeshStandardMaterial({
    name: 'sage_inner_robe',
    color: 0xeee3cf,
    roughness: 0.88,
    metalness: 0.01
  });
  const trousersMat = new THREE.MeshStandardMaterial({
    name: 'trouser_fabric',
    color: 0xd0bfa6,
    roughness: 0.90,
    metalness: 0.01
  });
  const collarMat = new THREE.MeshStandardMaterial({
    name: 'rice_collar',
    color: 0xfaf6ee,
    roughness: 0.82,
    metalness: 0.01
  });
  const sashMat = new THREE.MeshStandardMaterial({
    name: 'amber_waist_sash',
    color: 0xd09c49,
    roughness: 0.78,
    metalness: 0.02
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    name: 'cotton_shoe',
    color: 0xf0e9dc,
    roughness: 0.84,
    metalness: 0.01
  });
  const soleMat = new THREE.MeshStandardMaterial({
    name: 'sole_tan',
    color: 0x9e8b70,
    roughness: 0.90,
    metalness: 0.01
  });
  const skinMat = new THREE.MeshStandardMaterial({
    name: 'warm_peach_skin',
    color: 0xfbe1cf,
    roughness: 0.74,
    metalness: 0.01
  });
  const noseMat = new THREE.MeshStandardMaterial({
    name: 'warm_peach_nose',
    color: 0xf4cbb5,
    roughness: 0.70,
    metalness: 0.01
  });
  const faceMat = new THREE.MeshStandardMaterial({
    name: 'serene_wanderer_face',
    map: faceTex,
    roughness: 0.74,
    metalness: 0.01
  });
  const hairMat = new THREE.MeshStandardMaterial({
    name: 'dark_ink_hair',
    color: 0x2a201b,
    roughness: 0.86,
    metalness: 0.01
  });

  const makeMesh = (geo, mat, name) => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.castShadow = castShadow;
    m.receiveShadow = false;
    return m;
  };

  // === 17개 표준 본(Group) 계층 ===
  const hips = new THREE.Group();
  hips.name = 'hips';
  const baseHipsY = 0.50;
  hips.position.set(0, baseHipsY, 0);
  group.add(hips);

  const pelvisMesh = makeMesh(geos.hipPelvisGeo, trousersMat, 'trouser_pelvis');
  pelvisMesh.scale.set(1.0, 0.75, 0.82);
  pelvisMesh.position.set(0, -0.01, 0.01);
  hips.add(pelvisMesh);

  const spine = new THREE.Group();
  spine.name = 'spine';
  spine.position.set(0, 0.06, 0);
  hips.add(spine);

  const chest = new THREE.Group();
  chest.name = 'chest';
  chest.position.set(0, 0.20, 0);
  spine.add(chest);

  const upperBodice = makeMesh(geos.upperBodiceGeo, outerRobeMat, 'saffron_upper_bodice');
  chest.add(upperBodice);

  const innerSkirt = makeMesh(geos.innerSkirtGeo, innerRobeMat, 'sage_inner_skirt');
  spine.add(innerSkirt);

  const lowerSkirt = new THREE.Group();
  lowerSkirt.name = 'saffron_lower_skirt_group';
  spine.add(lowerSkirt);

  const lowerSkirtMesh = makeMesh(geos.lowerSkirtGeo, outerRobeMat, 'saffron_lower_skirt');
  lowerSkirt.add(lowerSkirtMesh);

  const backCollar = makeMesh(geos.backCollarGeo, lapelMat, 'saffron_back_collar');
  chest.add(backCollar);

  const lapelR = makeMesh(geos.lapelRGeo, lapelMat, 'saffron_lapel_R');
  chest.add(lapelR);
  const lapelL = makeMesh(geos.lapelLGeo, lapelMat, 'saffron_lapel_L');
  chest.add(lapelL);

  const collarR = makeMesh(geos.collarRGeo, collarMat, 'rice_collar_R');
  chest.add(collarR);
  const collarL = makeMesh(geos.collarLGeo, collarMat, 'rice_collar_L');
  chest.add(collarL);

  const sashBand = makeMesh(geos.sashBandGeo, sashMat, 'waist_sash_ring');
  sashBand.rotation.x = Math.PI * 0.5;
  sashBand.position.set(0, 0.155, 0);
  spine.add(sashBand);

  const sashKnot = makeMesh(geos.sashKnotGeo, sashMat, 'waist_sash_knot');
  sashKnot.position.set(0.056, 0.155, -0.156);
  spine.add(sashKnot);

  const sashTail1 = makeMesh(geos.sashTail1Geo, sashMat, 'waist_sash_tail_L');
  sashTail1.position.set(0.050, 0.148, -0.160);
  spine.add(sashTail1);

  const sashTail2 = makeMesh(geos.sashTail2Geo, sashMat, 'waist_sash_tail_R');
  sashTail2.position.set(0.064, 0.148, -0.156);
  spine.add(sashTail2);

  // 목 & 머리
  const neck = new THREE.Group();
  neck.name = 'neck';
  neck.position.set(0, 0.235, 0);
  chest.add(neck);

  const neckMesh = makeMesh(geos.neckGeo, skinMat, 'neck_mesh');
  neckMesh.position.set(0, 0.032, 0);
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.050, 0);
  neck.add(head);

  const headMesh = makeMesh(geos.headGeo, faceMat, 'wanderer_head');
  headMesh.position.set(0, 0.192, 0);
  headMesh.scale.set(1.05, 0.95, 0.98);
  headMesh.rotation.y = Math.PI * 0.5;
  head.add(headMesh);

  const noseMesh = makeMesh(geos.noseGeo, noseMat, 'wanderer_nose');
  noseMesh.position.set(0, 0.165, -0.224);
  noseMesh.scale.set(1.05, 0.85, 0.85);
  head.add(noseMesh);

  // 뒷머리 캡을 뒤쪽으로 살짝 물려 정면 볼 라인이 100% 매끄럽게 떨어지도록 배치
  const hairBack = makeMesh(geos.hairBackGeo, hairMat, 'wanderer_hair_back');
  hairBack.position.set(0, 0.196, 0.024);
  hairBack.scale.set(1.045, 0.95, 0.98);
  hairBack.rotation.x = 0.58;
  head.add(hairBack);

  const hairNape = makeMesh(geos.hairNapeGeo, hairMat, 'wanderer_hair_nape');
  hairNape.position.set(0, 0.125, 0.120);
  hairNape.scale.set(1.22, 0.78, 0.88);
  head.add(hairNape);

  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'L' : 'R';
    const ear = makeMesh(geos.earGeo, skinMat, `ear_${tag}`);
    ear.position.set(side * 0.232, 0.178, 0.012);
    ear.scale.set(0.65, 0.95, 0.75);
    head.add(ear);
  }

  // === 양팔 ===
  const buildArm = (side) => {
    const tag = side < 0 ? 'L' : 'R';
    const upper = new THREE.Group();
    upper.name = `upper_arm.${tag}`;
    upper.position.set(side * 0.132, 0.198, 0);
    chest.add(upper);

    const shoulderJoint = makeMesh(geos.shoulderJointGeo, outerRobeMat, `saffron_shoulder_${tag}`);
    upper.add(shoulderJoint);

    const upperMesh = makeMesh(geos.upperSleeveGeo, outerRobeMat, `saffron_upper_sleeve_${tag}`);
    upper.add(upperMesh);

    const forearm = new THREE.Group();
    forearm.name = `forearm.${tag}`;
    forearm.position.set(0, -0.165, 0);
    upper.add(forearm);

    const elbowJoint = makeMesh(geos.elbowJointGeo, outerRobeMat, `saffron_elbow_${tag}`);
    forearm.add(elbowJoint);

    const foreMesh = makeMesh(geos.foreSleeveGeo, outerRobeMat, `saffron_fore_sleeve_${tag}`);
    forearm.add(foreMesh);

    const sleeveRim = makeMesh(geos.sleeveRimGeo, outerRobeMat, `saffron_rim_${tag}`);
    sleeveRim.rotation.x = Math.PI * 0.5;
    sleeveRim.position.y = -0.185;
    forearm.add(sleeveRim);

    const sleeveInner = makeMesh(geos.sleeveInnerCapGeo, sleeveInnerMat, `saffron_sleeve_in_${tag}`);
    sleeveInner.rotation.x = Math.PI * 0.5;
    sleeveInner.position.y = -0.176;
    forearm.add(sleeveInner);

    const hand = new THREE.Group();
    hand.name = `hand.${tag}`;
    hand.position.set(0, -0.195, 0);
    forearm.add(hand);

    const palm = makeMesh(geos.palmGeo, skinMat, `hand_palm_${tag}`);
    palm.scale.set(0.86, 1.12, 0.68);
    palm.position.set(0, -0.016, 0);
    hand.add(palm);

    const thumb = makeMesh(geos.thumbGeo, skinMat, `hand_thumb_${tag}`);
    thumb.scale.set(0.85, 1.15, 0.85);
    thumb.position.set(-side * 0.028, -0.004, -0.016);
    thumb.rotation.z = side * 0.45;
    hand.add(thumb);

    return { upper, forearm, hand };
  };
  const armL = buildArm(-1);
  const armR = buildArm(1);

  // === 양다리 ===
  const buildLeg = (side) => {
    const tag = side < 0 ? 'L' : 'R';
    const thigh = new THREE.Group();
    thigh.name = `thigh.${tag}`;
    thigh.position.set(side * 0.082, 0, 0.014);
    hips.add(thigh);

    const thighMesh = makeMesh(geos.thighGeo, trousersMat, `trouser_thigh_${tag}`);
    thigh.add(thighMesh);

    const shin = new THREE.Group();
    shin.name = `shin.${tag}`;
    shin.position.set(0, -0.21, 0);
    thigh.add(shin);

    const kneeJoint = makeMesh(geos.kneeJointGeo, trousersMat, `trouser_knee_${tag}`);
    shin.add(kneeJoint);

    const shinMesh = makeMesh(geos.shinGeo, trousersMat, `trouser_shin_${tag}`);
    shin.add(shinMesh);

    const sockMesh = makeMesh(geos.sockGeo, collarMat, `sock_${tag}`);
    sockMesh.position.set(0, -0.228, 0);
    shin.add(sockMesh);

    const foot = new THREE.Group();
    foot.name = `foot.${tag}`;
    foot.position.set(0, -0.250, 0);
    shin.add(foot);

    const shoeMesh = makeMesh(geos.shoeGeo, shoeMat, `shoe_${tag}`);
    shoeMesh.scale.set(0.92, 0.52, 1.42);
    shoeMesh.position.set(0, -0.010, -0.024);
    foot.add(shoeMesh);

    const soleMesh = makeMesh(geos.soleGeo, soleMat, `sole_${tag}`);
    soleMesh.scale.set(0.94, 1.0, 1.44);
    soleMesh.position.set(0, -0.033, -0.025);
    foot.add(soleMesh);

    return { thigh, shin, foot };
  };
  const legL = buildLeg(-1);
  const legR = buildLeg(1);

  // === 정확한 2관절 Quaternion 목표 포즈 사전 계산 ===
  // 1) 좌선 양반다리 (hips 로컬 기준: 무릎이 좌우 바깥으로 벌어지고 발이 안쪽 중앙으로 수평 포개짐)
  const kneelLegL = solveTwoBonePose(
    new THREE.Vector3(-0.082, 0, 0.014),
    new THREE.Vector3(-0.228, -0.055, -0.125),
    new THREE.Vector3(-0.015, -0.072, -0.165),
    -1
  );
  const kneelLegR = solveTwoBonePose(
    new THREE.Vector3(0.082, 0, 0.014),
    new THREE.Vector3(0.228, -0.055, -0.125),
    new THREE.Vector3(0.020, -0.070, -0.205),
    -1
  );

  // 2) 좌선 선정인 양팔 (chest 로컬 기준: 팔꿈치는 옆아래로, 소매는 가로로 안쪽을 향해 두 손이 단전 앞에서 맞닿음)
  const kneelArmL = solveTwoBonePose(
    new THREE.Vector3(-0.132, 0.198, 0),
    new THREE.Vector3(-0.186, 0.045, -0.048),
    new THREE.Vector3(-0.018, 0.015, -0.215),
    1
  );
  const kneelArmR = solveTwoBonePose(
    new THREE.Vector3(0.132, 0.198, 0),
    new THREE.Vector3(0.186, 0.045, -0.048),
    new THREE.Vector3(0.018, 0.015, -0.215),
    1
  );

  // 3) 합장 인사 양팔 (chest 로컬 기준: 가슴 앞에서 두 손을 정갈하게 모아 합장)
  const greetArmL = solveTwoBonePose(
    new THREE.Vector3(-0.132, 0.198, 0),
    new THREE.Vector3(-0.180, 0.048, -0.068),
    new THREE.Vector3(-0.016, 0.135, -0.225),
    1
  );
  const greetArmR = solveTwoBonePose(
    new THREE.Vector3(0.132, 0.198, 0),
    new THREE.Vector3(0.180, 0.048, -0.068),
    new THREE.Vector3(0.016, 0.135, -0.225),
    1
  );

  const tmpEuler = new THREE.Euler();
  const qWalkL = new THREE.Quaternion();
  const qWalkR = new THREE.Quaternion();
  const qTargetL = new THREE.Quaternion();
  const qTargetR = new THREE.Quaternion();

  // === 애니메이션 상태 ===
  let mode = 'walk';
  let sitProgress = 0.0;
  let stance = 1.0;
  let walkPhase = 0;
  let smoothedSpeed = 0;
  let lastElapsed = 0;
  let greetStart = -999;
  let bowStart = -999;

  const smoothstep01 = (t) => {
    const s = Math.max(0, Math.min(1, t));
    return s * s * (3 - 2 * s);
  };

  const gestureEnvelope = (elapsed, start, duration) => {
    const u = (elapsed - start) / duration;
    if (u <= 0 || u >= 1) return 0;
    if (u < 0.25) return smoothstep01(u / 0.25);
    if (u <= 0.72) return 1;
    return smoothstep01((1 - u) / 0.28);
  };

  const lerp = (a, b, t) => a + (b - a) * t;

  const actor = {
    group,
    ready: null,
    isProceduralMonk: true,

    setMode(nextMode) {
      mode = nextMode === 'kneel' ? 'kneel' : 'walk';
    },

    greet(now) {
      greetStart = Number.isFinite(now) ? now : lastElapsed;
    },

    bow(now) {
      bowStart = Number.isFinite(now) ? now : lastElapsed;
    },

    captureMotion() {
      return { mode, stance, walkPhase };
    },

    update(elapsed = 0, dt = 0.016, normalizedSpeed = 0) {
      lastElapsed = elapsed;
      const targetSit = mode === 'kneel' ? 1.0 : 0.0;
      if (dt > 0) {
        const step = dt * 1.35;
        if (sitProgress < targetSit) {
          sitProgress = Math.min(targetSit, sitProgress + step);
        } else if (sitProgress > targetSit) {
          sitProgress = Math.max(targetSit, sitProgress - step * 1.15);
        }
      } else {
        sitProgress = targetSit;
      }
      const k = smoothstep01(sitProgress);
      stance = 1.0 - k;

      const rawSpeed = Math.max(0, Math.min(2.0, Number(normalizedSpeed) || 0));
      const speedBlend = dt > 0 ? 1 - Math.exp(-dt * 12.5) : 1.0;
      smoothedSpeed += (rawSpeed - smoothedSpeed) * speedBlend;
      const speed = smoothedSpeed < 0.005 ? 0 : smoothedSpeed;
      const poseAmp = Math.min(1.15, speed);

      if (stance > 0.15 && speed > 0.005) {
        walkPhase += dt * (2.3 + speed * 5.8);
      }

      const w = stance;
      const sitTransitionLean = -Math.sin(k * Math.PI) * 0.09;

      const greetPulse = gestureEnvelope(elapsed, greetStart, 2.4);
      const bowPulse = gestureEnvelope(elapsed, bowStart, 2.5);
      const prayer = Math.max(greetPulse, bowPulse);
      const bowDepth = bowPulse > greetPulse ? 1.15 : 1.0;

      const sinP = Math.sin(walkPhase);
      const cosP = Math.cos(walkPhase);
      const stride = sinP * poseAmp * w;
      const breath = Math.sin(elapsed * 1.5);

      const walkBob = (Math.cos(walkPhase * 2) * 0.5 + 0.5) * 0.024 * poseAmp * w;
      const hipSwayX = cosP * 0.014 * poseAmp * w;
      hips.position.set(hipSwayX, baseHipsY + walkBob - 0.37 * k, 0);

      // 도포 자락 움직임 (보행 시 살짝 열리고 좌선 시 무릎 위로 단정히 감싸짐)
      const hemSway = sinP * 0.035 * poseAmp * w;
      const walkFlare = 0.04 * poseAmp * w;
      lowerSkirt.scale.set(1 + 0.24 * k, 1 - 0.46 * k, 1 + 0.16 * k + walkFlare);
      lowerSkirt.position.y = 0.05 * k;
      lowerSkirt.rotation.set(hemSway * 0.45, 0, -cosP * 0.022 * poseAmp * w);

      innerSkirt.scale.set(1 + 0.16 * k, 1 - 0.46 * k, 1 + 0.12 * k + walkFlare);
      innerSkirt.position.y = 0.05 * k;

      sashTail1.scale.y = 1 - 0.48 * k;
      sashTail1.rotation.x = -0.24 * k + hemSway * 0.7;
      sashTail2.scale.y = 1 - 0.48 * k;
      sashTail2.rotation.x = -0.20 * k + hemSway * 0.6;

      // 상체·고개 (합장 인사 시 정중하되 얼굴 미소가 보이는 온화한 목례)
      const forwardLean = -0.04 * poseAmp * w;
      hips.rotation.set(forwardLean * 0.4, stride * 0.07, sinP * 0.022 * poseAmp * w);
      spine.rotation.set(
        forwardLean * 0.6 + sitTransitionLean + breath * 0.010 - prayer * 0.11 * bowDepth,
        -stride * 0.05,
        -sinP * 0.016 * poseAmp * w
      );
      chest.rotation.set(
        sitTransitionLean * 0.5 + breath * 0.012 - prayer * 0.09 * bowDepth,
        -stride * 0.06,
        -sinP * 0.012 * poseAmp * w
      );
      head.rotation.set(
        0.015 - forwardLean * 0.4 - breath * 0.008 - prayer * 0.13 * bowDepth,
        Math.sin(elapsed * 0.45) * 0.025 * k * (1 - prayer) + stride * 0.03,
        0
      );

      // === 양다리: 보행 <-> 양반다리 Quaternion 보간 ===
      const thighAmp = 0.40;
      qWalkL.setFromEuler(tmpEuler.set(stride * thighAmp, 0, 0));
      qWalkR.setFromEuler(tmpEuler.set(-stride * thighAmp, 0, 0));
      legL.thigh.quaternion.copy(qWalkL).slerp(kneelLegL.quat, k);
      legR.thigh.quaternion.copy(qWalkR).slerp(kneelLegR.quat, k);

      const leftKneeWalk = -(Math.pow(Math.max(0, cosP), 1.2) * 0.52 + Math.max(0, sinP) * 0.08) * poseAmp * w;
      const rightKneeWalk = -(Math.pow(Math.max(0, -cosP), 1.2) * 0.52 + Math.max(0, -sinP) * 0.08) * poseAmp * w;
      legL.shin.rotation.set(lerp(leftKneeWalk, kneelLegL.bendRx, k), 0, 0);
      legR.shin.rotation.set(lerp(rightKneeWalk, kneelLegR.bendRx, k), 0, 0);

      const leftFootWalk = (sinP * 0.16 + Math.max(0, cosP) * 0.12) * poseAmp * w;
      const rightFootWalk = (-sinP * 0.16 + Math.max(0, -cosP) * 0.12) * poseAmp * w;
      legL.foot.rotation.set(lerp(leftFootWalk, 0.15, k), 0, 0);
      legR.foot.rotation.set(lerp(rightFootWalk, 0.15, k), 0, 0);

      // === 양팔: 보행 <-> 선정인(k) <-> 합장(prayer) Quaternion 보간 ===
      const idleArmOut = 0.18;
      const armAmp = 0.40;
      qWalkL.setFromEuler(tmpEuler.set(-stride * armAmp, 0, -idleArmOut));
      qWalkR.setFromEuler(tmpEuler.set(stride * armAmp, 0, idleArmOut));

      qTargetL.copy(qWalkL).slerp(kneelArmL.quat, k).slerp(greetArmL.quat, prayer);
      qTargetR.copy(qWalkR).slerp(kneelArmR.quat, k).slerp(greetArmR.quat, prayer);
      armL.upper.quaternion.copy(qTargetL);
      armR.upper.quaternion.copy(qTargetR);

      const leftElbowWalk = 0.10 + Math.max(0, -stride) * 0.22;
      const rightElbowWalk = 0.10 + Math.max(0, stride) * 0.22;
      const foreRxL = lerp(lerp(leftElbowWalk, kneelArmL.bendRx, k), greetArmL.bendRx, prayer);
      const foreRxR = lerp(lerp(rightElbowWalk, kneelArmR.bendRx, k), greetArmR.bendRx, prayer);
      armL.forearm.rotation.set(foreRxL, 0, 0);
      armR.forearm.rotation.set(foreRxR, 0, 0);

      // 손목 각도: 합장 시 두 손바닥이 수직으로 마주 닿도록 정렬
      armL.hand.rotation.set(0, lerp(0, -0.25, prayer), lerp(0, 0.22, prayer));
      armR.hand.rotation.set(0, lerp(0, 0.25, prayer), lerp(0, -0.22, prayer));
    }
  };

  actor.update(0, 0, 0);
  actor.ready = Promise.resolve(actor);
  return actor;
}
