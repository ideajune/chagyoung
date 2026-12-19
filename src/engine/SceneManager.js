/**
 * SceneManager — Three.js WebGLRenderer, Scene, 조명 리그, 환경 파노라마 및 단일 통합 렌더 루프 관리
 */

import { SANSA_CORE as C_ENGINE } from './CoreRuntime.js';

export class SceneManager {
  constructor(container) {
    this.container = container;
    this.width = container.clientWidth || window.innerWidth;
    this.height = container.clientHeight || window.innerHeight;
    this.isMobile = this.width < 768;
    this.qualityMode = this.readSavedQualityMode();
    this.webglSupported = true;
    this.isContextLost = false;
    this.qualityChangeCallbacks = [];

    this.windUniform = { value: 0 };
    this.horizonUpdaters = [];
    this.woodlandPanorama = null;

    this.beforeRenderCallbacks = [];
    this.afterRenderCallbacks = [];
    this.resizeCallbacks = [];

    this.lastFrameTime = performance.now();
    this.lastRenderTime = 0;
    this.isPageHidden = document.hidden || false;

    this.initRendererAndScene();
    this.bindLifecycleEvents();
  }

  readSavedQualityMode() {
    try {
      const saved = window.localStorage?.getItem('sansa_graphics_quality');
      if (saved === 'low' || saved === 'standard') return saved;
    } catch {
      // 스토리지 접근 불가 환경 무시
    }
    return 'standard';
  }

  getTargetPixelRatio() {
    if (this.qualityMode === 'low') return 1;
    return Math.min(window.devicePixelRatio || 1, 1.5);
  }

  showWebGLFallback(reasonText = '이 기기 또는 브라우저에서 3D 화면(WebGL)을 실행할 수 없습니다.') {
    if (this.fallbackEl) {
      const desc = this.fallbackEl.querySelector('.webgl-fallback-desc');
      if (desc) desc.textContent = reasonText;
      this.fallbackEl.hidden = false;
      return;
    }
    const card = document.createElement('div');
    card.className = 'webgl-fallback-card';
    card.setAttribute('role', 'alert');
    card.innerHTML = `
      <div class="webgl-fallback-inner">
        <div class="webgl-fallback-eyebrow">THE FORESTAY · 3D 안내</div>
        <h2 class="webgl-fallback-title">3D 산사 화면을 불러오지 못했습니다</h2>
        <p class="webgl-fallback-desc"></p>
        <button type="button" class="webgl-fallback-retry-btn">🔄 화면 다시 불러오기</button>
      </div>
    `;
    card.querySelector('.webgl-fallback-desc').textContent = reasonText;
    card.querySelector('.webgl-fallback-retry-btn')?.addEventListener('click', () => {
      window.location.reload();
    });
    this.container.appendChild(card);
    this.fallbackEl = card;
  }

  setQualityMode(mode) {
    const nextMode = mode === 'low' ? 'low' : 'standard';
    this.qualityMode = nextMode;
    try {
      window.localStorage?.setItem('sansa_graphics_quality', nextMode);
    } catch {
      // 무시
    }

    if (this.renderer) {
      this.renderer.setPixelRatio(this.getTargetPixelRatio());
      this.renderer.setSize(this.width, this.height);
      const enableShadows = nextMode !== 'low';
      this.renderer.shadowMap.enabled = enableShadows;
      if (this.sunLight) {
        this.sunLight.castShadow = enableShadows;
      }
      this.renderer.shadowMap.needsUpdate = true;
      this.scene?.traverse((obj) => {
        if (obj.isMesh && obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((mat) => {
            if (mat) mat.needsUpdate = true;
          });
        }
      });
    }

    for (const cb of this.qualityChangeCallbacks) {
      cb(nextMode);
    }
  }

  onQualityChange(callback) {
    if (typeof callback === 'function') {
      this.qualityChangeCallbacks.push(callback);
    }
  }

  getBaseFov(aspect = this.width / Math.max(1, this.height)) {
    return aspect < 0.65 ? 64 : aspect < 0.85 ? 58 : 48;
  }

  initRendererAndScene() {
    this.scene = new C_ENGINE.Scene();
    this.scene.fog = new C_ENGINE.Fog(0xd7e4df, 62, 255);

    const aspect = this.width / Math.max(1, this.height);
    const baseFov = this.getBaseFov(aspect);
    this.camera = new C_ENGINE.PerspectiveCamera(baseFov, aspect, 0.15, 520);

    try {
      this.renderer = new C_ENGINE.WebGLRenderer({
        antialias: this.qualityMode !== 'low',
        powerPreference: this.qualityMode === 'low' ? 'low-power' : 'high-performance'
      });
    } catch {
      this.webglSupported = false;
      this.showWebGLFallback('브라우저의 하드웨어 가속(WebGL)이 꺼져 있거나 지원되지 않습니다. 크롬/사파리 최신 버전에서 다시 열어주세요.');
      return;
    }

    const isLow = this.qualityMode === 'low';
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.outputColorSpace = C_ENGINE.SRGBColorSpace;
    this.renderer.toneMapping = C_ENGINE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = !isLow;
    this.renderer.shadowMap.type = C_ENGINE.PCFSoftShadowMap;
    this.renderer.domElement.style.touchAction = 'none';
    this.container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.isContextLost = true;
      this.showWebGLFallback('그래픽 메모리 부족으로 3D 화면이 일시 중단되었습니다. 절전 모드로 다시 불러오기를 시도해 보세요.');
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.isContextLost = false;
      if (this.fallbackEl) this.fallbackEl.hidden = true;
    });

    // 은은한 PBR 환경 반사 (RoomEnvironment + PMREMGenerator)
    try {
      const pmrem = new C_ENGINE.PMREMGenerator(this.renderer);
      const roomEnv = new C_ENGINE.RoomEnvironment();
      this.envRT = pmrem.fromScene(roomEnv, 0.04);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = 0.25;
      roomEnv.dispose?.();
      pmrem.dispose();
    } catch {
      // PMREM 미지원 환경 폴백
    }

    // 청명한 아침·낮 산사 조명 리그
    this.hemiLight = new C_ENGINE.HemisphereLight(0xeaf4f0, 0x6b6859, 0.94);
    this.hemiLight.position.set(0, 40, 0);
    this.scene.add(this.hemiLight);

    this.ambientLight = new C_ENGINE.AmbientLight(0xfff5e6, 0.34);
    this.scene.add(this.ambientLight);

    this.sunLight = new C_ENGINE.DirectionalLight(0xfff0d8, 2.45);
    this.sunLight.position.set(-28, 34, -26);
    this.sunLight.castShadow = !isLow;
    const shadowRes = 1024;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 140;
    this.sunLight.shadow.camera.left = -42;
    this.sunLight.shadow.camera.right = 42;
    this.sunLight.shadow.camera.top = 42;
    this.sunLight.shadow.camera.bottom = -42;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);

    // 처마 밑 따뜻한 보조광
    this.eaveFillLight = new C_ENGINE.PointLight(0xffb86b, 1.15, 32, 1.5);
    this.eaveFillLight.position.set(0, 4.2, -16.5);
    this.scene.add(this.eaveFillLight);

    this.buseoksaGroup = new C_ENGINE.Group();
    this.lanternsRoot = new C_ENGINE.Group();
    this.fxRoot = new C_ENGINE.Group();

    this.scene.add(this.buseoksaGroup);
    this.scene.add(this.lanternsRoot);
    this.scene.add(this.fxRoot);
  }

  createSobaeksanSkyPanorama() {
    // mountain-vista.jpg 상단 하늘 실측 색상(#629BE1 -> #73A9E5 -> #92B6D6)과 완벽히 일치하는 360° 맑은 하늘 파노라마
    // (기존 woodland.jpg 숲 나무가 소백산맥 하늘 위로 비쳐 보이던 현상 원천 제거)
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    grad.addColorStop(0.0, '#4f89d6');  // 천정 맑은 가을 하늘
    grad.addColorStop(0.24, '#629be1'); // mountain-vista 상단 실측색
    grad.addColorStop(0.38, '#73a9e5'); // mountain-vista 중상단 실측색
    grad.addColorStop(0.49, '#9abbd9'); // 능선 상공 맑은 하늘
    grad.addColorStop(0.55, '#d7e4df'); // 씬 안개(Fog) 지평선 경계
    grad.addColorStop(0.72, '#9aa89e'); // 지평선 아래 원경 산자락 톤
    grad.addColorStop(1.0, '#6e7a72');  // 하단
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const tex = new C_ENGINE.CanvasTexture(canvas);
    tex.colorSpace = C_ENGINE.SRGBColorSpace;
    tex.mapping = C_ENGINE.EquirectangularReflectionMapping;
    return tex;
  }

  loadEnvironmentPanorama(_defaultUrl = 'assets/environment/woodland.jpg') {
    const texLoader = new C_ENGINE.TextureLoader();

    this._applyPanoramaTexture = (url, blurriness) => {
      texLoader.load(
        url,
        (tex) => {
          tex.colorSpace = C_ENGINE.SRGBColorSpace;
          tex.mapping = C_ENGINE.EquirectangularReflectionMapping;
          const prevTex = this.woodlandPanorama;
          this.woodlandPanorama = tex;
          this.scene.background = tex;
          this.scene.backgroundBlurriness = blurriness;
          this.scene.backgroundIntensity = 0.94;
          if (prevTex && prevTex !== tex) {
            prevTex.dispose?.();
          }
          if (typeof url === 'string' && url.startsWith('blob:')) {
            URL.revokeObjectURL(url);
          }
          this.horizonUpdaters.forEach((fn) => fn());
        },
        undefined,
        () => {
          if (typeof url === 'string' && url.startsWith('blob:')) {
            URL.revokeObjectURL(url);
          }
        }
      );
    };

    // 기본 배경을 소백산맥 맑은 하늘색 파노라마로 설정해 정면 소백산맥 사진 위로 숲 이미지가 겹치지 않도록 통일
    const skyTex = this.createSobaeksanSkyPanorama();
    const prevTex = this.woodlandPanorama;
    this.woodlandPanorama = skyTex;
    this.scene.background = skyTex;
    this.scene.backgroundBlurriness = 0.0;
    this.scene.backgroundIntensity = 1.0;
    if (prevTex && prevTex !== skyTex) {
      prevTex.dispose?.();
    }
    this.horizonUpdaters.forEach((fn) => fn());

    // 사용자 실사 사진 드래그 앤 드롭 교체 훅 유지
    window.applyCustomBuseoksaPhoto = (imageUrl) => {
      this.applyCustomPanorama(imageUrl);
    };
  }

  applyCustomPanorama(imageUrl) {
    if (this._applyPanoramaTexture && imageUrl) {
      this._applyPanoramaTexture(imageUrl, 0.004);
    }
  }

  registerHorizonUpdater(updaterFn) {
    if (typeof updaterFn === 'function') {
      this.horizonUpdaters.push(updaterFn);
    }
  }

  onBeforeRender(callback) {
    this.beforeRenderCallbacks.push(callback);
  }

  onAfterRender(callback) {
    this.afterRenderCallbacks.push(callback);
  }

  onResizeCallback(callback) {
    this.resizeCallbacks.push(callback);
  }

  bindLifecycleEvents() {
    this._handleResizeBound = () => this.handleResize();
    window.addEventListener('resize', this._handleResizeBound);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', this._handleResizeBound);
    }
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this._handleResizeBound);
      this.resizeObserver.observe(this.container);
    }

    this._handleVisibilityBound = () => {
      this.isPageHidden = document.hidden;
      if (!this.isPageHidden) {
        this.lastFrameTime = performance.now();
      }
    };
    document.addEventListener('visibilitychange', this._handleVisibilityBound);
  }

  handleResize() {
    const nextW = this.container.clientWidth || window.innerWidth;
    const nextH = this.container.clientHeight || window.innerHeight;
    if (nextW === this.width && nextH === this.height) return;

    this.width = nextW;
    this.height = nextH;
    this.isMobile = this.width < 768;

    const aspect = this.width / Math.max(1, this.height);
    this.camera.aspect = aspect;
    this.camera.fov = this.getBaseFov(aspect);
    this.camera.updateProjectionMatrix();

    if (this.renderer) {
      this.renderer.setPixelRatio(this.getTargetPixelRatio());
      this.renderer.setSize(this.width, this.height);
    }

    for (const cb of this.resizeCallbacks) {
      cb(this.width, this.height, aspect);
    }
  }

  startLoop() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
    const tick = () => {
      this._rafId = requestAnimationFrame(tick);

      if (this.isPageHidden || this.isContextLost || !this.renderer) {
        this.lastFrameTime = performance.now();
        return;
      }

      const now = performance.now();
      // 절전 모드(~30 FPS) 및 모바일 발열 방지(~38 FPS) 프레임 제한
      const minFrameMs = this.qualityMode === 'low' ? 33 : this.isMobile ? 26 : 0;
      if (minFrameMs > 0 && now - this.lastRenderTime < minFrameMs) {
        return;
      }
      this.lastRenderTime = now;

      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) * 0.001));
      this.lastFrameTime = now;
      const elapsed = now * 0.001;
      this.windUniform.value = elapsed;

      for (const cb of this.beforeRenderCallbacks) {
        cb(elapsed, dt);
      }

      this.renderer.render(this.scene, this.camera);

      for (const cb of this.afterRenderCallbacks) {
        cb(elapsed, dt);
      }
    };

    tick();
  }

  destroy() {
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    if (this._handleResizeBound) {
      window.removeEventListener('resize', this._handleResizeBound);
      window.visualViewport?.removeEventListener('resize', this._handleResizeBound);
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this._handleVisibilityBound) {
      document.removeEventListener('visibilitychange', this._handleVisibilityBound);
    }
    this.woodlandPanorama?.dispose?.();
    this.envRT?.dispose?.();
    this.renderer?.dispose?.();
  }
}
