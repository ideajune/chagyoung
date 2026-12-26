/**
 * main.js — 산사 View-mung(차경 3D) 애플리케이션 진입점 및 모듈 오케스트레이션
 */

import './engine/CoreRuntime.js';
import { SceneManager } from './engine/SceneManager.js';
import { CameraController } from './engine/CameraController.js';
import { InputRouter } from './engine/InputRouter.js';
import { SurfaceMaterials } from './world/SurfaceMaterials.js';
import { BuseoksaBuilder } from './world/BuseoksaBuilder.js';
import { PropsManager } from './world/PropsManager.js';
import { WandererManager } from './character/WandererManager.js';
import { SanSaAudioEngine } from './audio/SanSaAudioEngine.js';
import { WishStore } from './ui/WishStore.js';
import { HudController } from './ui/HudController.js';
import { MultiplayerClient } from './network/MultiplayerClient.js';
import { analyticsTracker } from './network/AnalyticsTracker.js';

function createLoadingOverlayController() {
  const overlayEl = document.getElementById('sansa-loading-overlay');
  const barEl = document.getElementById('sansa-loading-bar');
  const statusEl = document.getElementById('sansa-loading-status');
  let dismissed = false;

  const setProgress = (percent, message) => {
    if (dismissed || !overlayEl) return;
    if (barEl) {
      barEl.style.width = `${Math.max(0, Math.min(100, percent))}%`;
    }
    if (statusEl && message) {
      statusEl.textContent = message;
    }
  };

  const dismiss = () => {
    if (dismissed || !overlayEl) return;
    dismissed = true;
    if (barEl) barEl.style.width = '100%';
    if (statusEl) statusEl.textContent = '청풍명월 차경루에 도착했습니다';
    requestAnimationFrame(() => {
      overlayEl.classList.add('is-hidden');
      overlayEl.setAttribute('aria-hidden', 'true');
      window.setTimeout(() => {
        overlayEl.remove();
      }, 800);
    });
  };

  // 예기치 못한 지연 시에도 화면이 막히지 않도록 안전 해제 타이머
  const safetyTimer = window.setTimeout(() => {
    dismiss();
  }, 10000);

  return {
    setProgress,
    finish() {
      window.clearTimeout(safetyTimer);
      dismiss();
    }
  };
}

function bootstrapApp() {
  const container = document.getElementById('webgl-container');
  if (!container) return;

  const loadingOverlay = createLoadingOverlayController();
  loadingOverlay.setProgress(28, '3D 산사 공간을 여는 중...');

  // 1. 코어 3D 씬 매니저 및 카메라 컨트롤러 초기화
  const sceneManager = new SceneManager(container);
  if (!sceneManager.webglSupported) {
    loadingOverlay.finish();
    return;
  }
  const cameraController = new CameraController(sceneManager);

  loadingOverlay.setProgress(56, '차경루와 연화지 구성 중...');

  // 2. PBR 재질·텍스처 및 부석사 건축물/조경 월드 생성
  const materials = new SurfaceMaterials(sceneManager.windUniform);
  const buseoksaBuilder = new BuseoksaBuilder(sceneManager, materials);
  buseoksaBuilder.setQualityMode(sceneManager.qualityMode);
  const buseoksaGroundMat = buseoksaBuilder.build();

  sceneManager.loadEnvironmentPanorama();
  materials.upgradeWithSurfaceManager(sceneManager, buseoksaGroundMat);

  loadingOverlay.setProgress(78, '연등과 산방 소리를 준비하는 중...');

  // 3. 인터랙티브 오브젝트(풍경종·연등·차경루 21석 방석·낙엽·파티클) 매니저 초기화
  const propsManager = new PropsManager(sceneManager, materials);
  propsManager.setWishGardenBuilder(buseoksaBuilder.wishGardenBuilder);

  // 4. 사운드스케이프 오디오 엔진, 소원 저장소 및 HUD 컨트롤러 초기화
  let hudController = null;
  const audioEngine = new SanSaAudioEngine({
    onBellStrike: () => propsManager.exciteWindBell(),
    onZoneChange: (zoneMeta) => hudController?.updateAudioZoneUI(zoneMeta)
  });
  const wishStore = new WishStore();
  hudController = new HudController({
    wishStore,
    propsManager,
    cameraController,
    audioEngine
  });

  // 5. 플레이어 산사 나그네 및 원격 동시접속자(방당 최대 21명) 매니저 초기화
  const wandererManager = new WandererManager(sceneManager, cameraController, {
    onToast: (msg) => hudController.showToast(msg),
    onPostureChange: (isMeditating) => {
      hudController.updatePostureButton(isMeditating);
      if (isMeditating) analyticsTracker.track('meditate');
    },
    onBreathingToggle: (active) => hudController.toggleBreathingGuide(active)
  });

  propsManager.registerCushionTargets(
    buseoksaBuilder.cushionInteractiveEntries,
    (seatIdx) => wandererManager.getSeatInfo(seatIdx)
  );
  propsManager.registerIndoorCushionTargets(
    buseoksaBuilder.getIndoorCushionEntries(),
    (hallSeatIdx) => wandererManager.getIndoorSeatInfo(hallSeatIdx)
  );
  hudController.bindWandererActions(wandererManager);

  // 5-1. 21인 정원제 산방(채널) 실시간 멀티플레이어 클라이언트 연결
  const multiplayerClient = new MultiplayerClient({
    onAssignedProfile: (profilePatch) => {
      wandererManager.applyAssignedProfile(profilePatch);
    },
    onRoomUpdate: (roomInfo) => {
      hudController.updateRoomStatusUI(roomInfo);
    },
    onPeerJoined: (peer) => {
      wandererManager.upsertRemotePlayer(peer);
    },
    onPeerUpdated: (peer) => {
      wandererManager.upsertRemotePlayer(peer);
    },
    onPeerLeft: (peerId) => {
      wandererManager.removeRemotePlayer(peerId);
    },
    onPeerAction: (peerId, actionType, payload) => {
      if (actionType === 'bell') {
        hudController.triggerBellRingInteraction({ fromRemote: true });
        return;
      }
      wandererManager.handleRemoteAction(peerId, actionType, payload);
    },
    onWishesSync: (remoteWishes, options) => {
      hudController.handleRemoteWishesSync(remoteWishes, options);
    },
    onRemoteWishAdded: (wish) => {
      hudController.handleRemoteWishAdded(wish);
    },
    onRemoteWishUpdated: (wish) => {
      hudController.handleRemoteWishUpdated(wish);
    },
    onRemoteWishRemoved: (wishId) => {
      hudController.handleRemoteWishRemoved(wishId);
    },
    onRemoteWishHapjang: (wishId, hapjang) => {
      hudController.handleRemoteWishHapjang(wishId, hapjang);
    }
  });

  wandererManager.setMultiplayerClient(multiplayerClient);
  hudController.setMultiplayerClient(multiplayerClient);
  multiplayerClient.connect(wandererManager.getInitialNetworkProfile());

  // 6. 뷰포트 포인터·키보드·드래그앤드롭 단일 입력 라우터 연결
  const tooltipEl = document.getElementById('lantern-3d-tooltip');
  const inputRouter = new InputRouter({
    canvas: sceneManager.renderer.domElement,
    cameraController,
    callbacks: {
      onHover: (clientX, clientY) => {
        propsManager.updateHoverTooltip(clientX, clientY, tooltipEl);
      },
      onCanvasTap: (clientX, clientY) => {
        wandererManager.spawnScreenTapRipple(clientX, clientY);

        const target = propsManager.pickInteractiveTarget(clientX, clientY);
        if (target) {
          if (target.type === 'windbell') {
            hudController.triggerBellRingInteraction();
            return;
          }
          if (target.type === 'lantern' && target.wishId) {
            hudController.openWishReader(target.wishId, { lanternTarget: target });
            return;
          }
          if (target.type === 'cushion' && Number.isInteger(target.seatIndex)) {
            tooltipEl?.classList.remove('visible');
            if (hudController.hasActiveWish()) {
              hudController.closeWishReader();
            }
            wandererManager.sitAtSpecificSeat(target.seatIndex);
            return;
          }
          if (target.type === 'hallCushion' && Number.isInteger(target.hallSeatIndex)) {
            tooltipEl?.classList.remove('visible');
            if (hudController.hasActiveWish()) {
              hudController.closeWishReader();
            }
            wandererManager.sitAtHallCushion(target.hallSeatIndex);
            return;
          }
        }

        if (hudController.hasActiveWish()) {
          hudController.closeWishReader();
          return;
        }

        wandererManager.handleGroundClick(clientX, clientY);
      },
      onMoveKey: (key, pressed) => wandererManager.setMoveKey(key, pressed),
      onGreet: () => {
        analyticsTracker.track('bow');
        wandererManager.triggerGreeting();
      },
      onTogglePosture: () => wandererManager.togglePosture(),
      onCyclePalette: () => wandererManager.cyclePalette(),
      onEscape: () => hudController.handleEscape(),
      canToggleZen: () => !hudController.isWriteModalOpen() && !hudController.isTeaModalOpen(),
      onToggleZen: () => hudController.toggleZenMode(),
      onDropCustomPhoto: (url) => {
        sceneManager.applyCustomPanorama(url);
        hudController.showToast('📷 직접 찍으신 실사 사진이 3D 원경 배경에 적용되었습니다!');
      }
    }
  });

  // 7. 단일 통합 렌더 루프 파이프라인 등록 및 시작
  sceneManager.onBeforeRender((elapsed, dt) => {
    wandererManager.updateFrame(elapsed, dt);
    const playerPos = wandererManager.selfActor?.group?.position;
    if (playerPos) {
      audioEngine.updateListenerPosition(playerPos.x, playerPos.z);
      hudController.updateLanternZoneFromPosition(playerPos.x, playerPos.z);
    }
    cameraController.update(elapsed, dt);
    buseoksaBuilder.update(elapsed, dt);
    propsManager.update(elapsed, dt);
  });

  let firstFrameRendered = false;
  sceneManager.onAfterRender(() => {
    wandererManager.updateVisitorLabels();
    if (!firstFrameRendered) {
      firstFrameRendered = true;
      loadingOverlay.finish();
      hudController.handleSceneReady();
      analyticsTracker.trackVisit();
    }
  });

  loadingOverlay.setProgress(92, '첫 차경 풍경을 비추는 중...');
  sceneManager.startLoop();

  window.wandererManager = wandererManager;
  window.sansaApp = {
    sceneManager,
    cameraController,
    buseoksaBuilder,
    propsManager,
    wandererManager,
    hudController,
    audioEngine,
    multiplayerClient,
    inputRouter
  };
}

function scheduleBootstrap() {
  // 초기 로딩 오버레이가 먼저 페인트된 뒤 3D 씬을 초기화하여 체감 먹통 방지
  requestAnimationFrame(() => bootstrapApp());
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', scheduleBootstrap);
} else {
  scheduleBootstrap();
}
