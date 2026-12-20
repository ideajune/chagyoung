/**
 * HudController — 상단 산방 현황 표시·음향 바, 음향 설정 믹서, 소원 연등 열람·작성 모달, 하단 3버튼 독, 호흡 명상 가이드, 풍경멍 모드 및 토스트 UI 전담 제어
 */

import { SPACE_META, TEA_SUPPORT_CONFIG, LANTERN_COLORS } from '../config/constants.js';

export class HudController {
  constructor({ wishStore, propsManager, cameraController, audioEngine }) {
    this.wishStore = wishStore;
    this.propsManager = propsManager;
    this.cameraController = cameraController;
    this.audioEngine = audioEngine;

    this.wandererManager = null;
    this.multiplayerClient = null;

    this.activeWishId = null;
    this.selectedLanternColor = 'amber';
    this.selectedTeaTierId = TEA_SUPPORT_CONFIG.defaultTierId || 'refreshment';
    this.breathGuideTimer = null;
    this.toastTimeout = null;

    // ?wish=연등ID 공유 링크 진입 처리 상태
    this.deepLinkWishId = this.readDeepLinkWishId();
    this.linkedWishId = null;
    this.deepLinkTimers = [];

    this.bindAudioControls();
    this.bindWishReaderControls();
    this.bindMyWishesControls();
    this.bindWriteModalControls();
    this.bindTeaSupportControls();
    this.bindZenControls();

    this.sync3DLanterns();
  }

  setMultiplayerClient(client) {
    this.multiplayerClient = client;
    if (client) {
      this.updateRoomStatusUI(client.getRoomInfo());
    }
  }

  bindWandererActions(wandererManager) {
    this.wandererManager = wandererManager;

    document
      .getElementById('spirit-bow-btn')
      ?.addEventListener('click', () => wandererManager.triggerGreeting());
    document
      .getElementById('spirit-stack-btn')
      ?.addEventListener('click', () => wandererManager.togglePosture());

    this.updatePostureButton(wandererManager.isMeditatingOrHeading);
  }

  updateRoomStatusUI(roomInfo) {
    if (!roomInfo) return;

    const nameEl = document.getElementById('room-status-name');
    const countEl = document.getElementById('room-status-count');
    const dotEl = document.getElementById('room-live-dot');

    if (nameEl) nameEl.textContent = `청풍명월 제 ${roomInfo.roomId}산방`;
    if (countEl) countEl.textContent = `${roomInfo.visitorCount} / ${roomInfo.maxCapacity}명`;
    if (dotEl) {
      dotEl.classList.toggle('is-local', roomInfo.transportMode === 'local-channel');
    }
  }

  updatePostureButton(isMeditatingOrHeading) {
    const stackBtn = document.getElementById('spirit-stack-btn');
    if (!stackBtn) return;

    stackBtn.classList.toggle('active', Boolean(isMeditatingOrHeading));
    const span = stackBtn.querySelector('span');
    if (span) {
      span.textContent = isMeditatingOrHeading ? '🎋 일어서기' : '🍵 명상하기';
    }
  }

  hasActiveWish() {
    return Boolean(this.activeWishId);
  }

  isWriteModalOpen() {
    return Boolean(document.getElementById('write-modal-backdrop')?.classList.contains('open'));
  }

  isTeaModalOpen() {
    return Boolean(document.getElementById('tea-modal-backdrop')?.classList.contains('open'));
  }

  sync3DLanterns() {
    const wishes = this.wishStore.getWishes();
    const countEl = document.getElementById('count-buseoksa');
    if (countEl) {
      countEl.textContent = String(wishes.length);
    }
    this.propsManager.rebuild3DLanterns(wishes, this.activeWishId, this.wishStore.myWishIds);
    this.updateMyWishesUI();
  }

  /* ------------------------------------------------------------------
     내 연등 찾기 (내 연등 목록 · 연등 링크 · ?wish= 진입)
     ------------------------------------------------------------------ */

  readDeepLinkWishId() {
    try {
      const id = new URLSearchParams(window.location.search).get('wish');
      return id ? id.trim().slice(0, 64) : null;
    } catch {
      return null;
    }
  }

  buildWishLink(wishId) {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('wish', wishId);
    return url.toString();
  }

  async copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // 폴백으로 진행
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  async handleCopyWishLink() {
    if (!this.activeWishId) return;
    const link = this.buildWishLink(this.activeWishId);
    const ok = await this.copyText(link);
    const btn = document.getElementById('copy-wish-link-btn');
    if (ok) {
      if (btn) {
        btn.textContent = '✅ 링크가 복사되었어요';
        btn.classList.add('is-copied');
      }
      this.showToast('🔗 연등 링크를 복사했어요. 카톡 "나에게 보내기"로 저장해 두면 언제든 찾아올 수 있어요.');
    } else {
      window.prompt('아래 연등 링크를 복사해 두세요.', link);
    }
  }

  resetCopyLinkButton() {
    const btn = document.getElementById('copy-wish-link-btn');
    if (!btn) return;
    btn.textContent = '🔗 연등 링크 복사';
    btn.classList.remove('is-copied');
  }

  handleClaimWish() {
    if (!this.activeWishId) return;
    if (this.wishStore.addMyWishId(this.activeWishId)) {
      this.sync3DLanterns();
      this.propsManager.setActiveLantern(this.activeWishId);
      this.updateReaderOwnershipUI(this.activeWishId);
      this.showToast('⭐ 내 연등에 담았어요. 이제 이 기기에서도 "내 연등"으로 바로 찾을 수 있어요.');
    }
  }

  updateReaderOwnershipUI(wishId) {
    const isMine = this.wishStore.isMine(wishId);
    const badge = document.getElementById('reader-mine-badge');
    if (badge) badge.hidden = !isMine;
    const claimBtn = document.getElementById('claim-wish-btn');
    if (claimBtn) claimBtn.hidden = isMine || wishId !== this.linkedWishId;
  }

  bindMyWishesControls() {
    document
      .getElementById('my-wishes-btn')
      ?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleMyWishesPanel();
      });
    document
      .getElementById('close-my-wishes-btn')
      ?.addEventListener('click', () => this.toggleMyWishesPanel(false));
    document
      .getElementById('copy-wish-link-btn')
      ?.addEventListener('click', () => this.handleCopyWishLink());
    document
      .getElementById('claim-wish-btn')
      ?.addEventListener('click', () => this.handleClaimWish());
  }

  toggleMyWishesPanel(forceState) {
    const panel = document.getElementById('my-wishes-panel');
    if (!panel) return;
    const isOpen =
      typeof forceState === 'boolean' ? forceState : !panel.classList.contains('open');
    if (isOpen) this.renderMyWishesList();
    panel.classList.toggle('open', isOpen);
    document.getElementById('my-wishes-btn')?.setAttribute('aria-expanded', String(isOpen));
  }

  updateMyWishesUI() {
    const count = this.wishStore.getMyWishes().length;
    const btn = document.getElementById('my-wishes-btn');
    if (btn) btn.hidden = count === 0;
    document.querySelector('.dock-actions')?.classList.toggle('has-my-wishes', count > 0);
    const countEl = document.getElementById('my-wishes-count');
    if (countEl) countEl.textContent = String(count);
    if (count === 0) this.toggleMyWishesPanel(false);
    else if (document.getElementById('my-wishes-panel')?.classList.contains('open')) {
      this.renderMyWishesList();
    }
  }

  renderMyWishesList() {
    const listEl = document.getElementById('my-wishes-list');
    if (!listEl) return;
    listEl.replaceChildren();

    for (const wish of this.wishStore.getMyWishes()) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'my-wish-item';

      const dot = document.createElement('span');
      dot.className = 'my-wish-dot';
      const hex = (LANTERN_COLORS[wish.color] || LANTERN_COLORS.amber).mid;
      dot.style.background = hex;
      dot.style.color = hex;

      const main = document.createElement('span');
      main.className = 'my-wish-main';
      const text = document.createElement('span');
      text.className = 'my-wish-text';
      text.textContent = wish.text;
      const meta = document.createElement('span');
      meta.className = 'my-wish-meta';
      meta.textContent = `${wish.date || ''} · 🙏 ${wish.hapjang} · ${wish.tag || ''}`;
      main.append(text, meta);

      btn.append(dot, main);
      btn.addEventListener('click', () => {
        this.toggleMyWishesPanel(false);
        this.openWishReader(wish.id);
      });
      li.appendChild(btn);
      listEl.appendChild(li);
    }
  }

  /** 첫 프레임 렌더 이후 호출: ?wish= 링크로 들어온 연등을 찾아 줌인 */
  handleSceneReady() {
    this.sceneReady = true;
    if (!this.deepLinkWishId) return;
    const targetId = this.deepLinkWishId;

    // 1) 이미 로컬/초기 목록에 있으면 로딩 오버레이가 걷힌 뒤 바로 열기
    this.deepLinkTimers.push(setTimeout(() => this.tryOpenDeepLinkWish(), 900));

    // 2) 서버 동기화로도 안 들어오면 단건 조회 (Supabase는 최신 200개만 일괄 로드)
    this.deepLinkTimers.push(
      setTimeout(async () => {
        if (this.deepLinkWishId !== targetId) return;
        const wish = await this.multiplayerClient?.fetchWishById?.(targetId);
        if (wish && this.deepLinkWishId === targetId) {
          if (this.wishStore.applyRemoteWishAdded(wish)) this.sync3DLanterns();
          this.tryOpenDeepLinkWish();
        }
      }, 3500)
    );

    // 3) 끝내 찾지 못하면 안내
    this.deepLinkTimers.push(
      setTimeout(() => {
        if (this.deepLinkWishId !== targetId) return;
        this.deepLinkWishId = null;
        this.showToast('🏮 링크의 연등을 찾지 못했어요. 오래되어 내려졌거나 주소가 잘못되었을 수 있어요.');
      }, 9000)
    );
  }

  tryOpenDeepLinkWish() {
    const targetId = this.deepLinkWishId;
    if (!this.sceneReady || !targetId || !this.wishStore.getWishById(targetId)) return false;

    this.deepLinkWishId = null;
    this.deepLinkTimers.forEach((t) => clearTimeout(t));
    this.deepLinkTimers = [];

    this.linkedWishId = targetId;
    this.openWishReader(targetId);
    this.propsManager.spawnHapjangParticles3D(targetId);
    this.showToast(
      this.wishStore.isMine(targetId)
        ? '⭐ 내 연등을 찾았어요.'
        : '🏮 링크로 전해진 연등입니다. 마음을 보태 합장해 보세요.'
    );
    return true;
  }

  openWishReader(wishId) {
    const wish = this.wishStore.getWishById(wishId);
    if (!wish) return;

    this.activeWishId = wishId;
    this.propsManager.setActiveLantern(this.activeWishId);

    const worldPos = this.propsManager.getLanternWorldPos(wishId);
    if (worldPos) {
      this.cameraController.focusOnLantern(worldPos);
    }

    const meta = SPACE_META.buseoksa;
    const setElText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    setElText('reader-location', meta.locationBadge);
    setElText('reader-tag', wish.tag || '소원 기원');
    setElText('reader-text', wish.text);
    setElText('reader-author', wish.author || '익명의 순례자');
    setElText('reader-date', wish.date || '2026.11.03');
    setElText('reader-hapjang-count', String(wish.hapjang));

    const hapjangBtn = document.getElementById('hapjang-btn');
    hapjangBtn?.classList.toggle('pressed', this.wishStore.isLiked(wish.id));

    this.updateReaderOwnershipUI(wish.id);
    this.resetCopyLinkButton();

    document.getElementById('wish-reader-card')?.classList.add('open');
  }

  closeWishReader() {
    if (!this.activeWishId) return;
    this.activeWishId = null;
    document.getElementById('wish-reader-card')?.classList.remove('open');
    this.propsManager.setActiveLantern(null);
    this.cameraController.returnToFollow();
  }

  navigateWish(direction) {
    const spaceWishes = this.wishStore.getWishes();
    if (spaceWishes.length === 0) return;
    const idx = spaceWishes.findIndex((w) => w.id === this.activeWishId);
    const nextIdx = (idx + direction + spaceWishes.length) % spaceWishes.length;
    this.openWishReader(spaceWishes[nextIdx].id);
  }

  handleHapjangClick() {
    if (!this.activeWishId) return;
    const wish = this.wishStore.incrementHapjang(this.activeWishId);
    if (!wish) return;

    const countEl = document.getElementById('reader-hapjang-count');
    if (countEl) countEl.textContent = String(wish.hapjang);

    const btn = document.getElementById('hapjang-btn');
    if (btn) {
      btn.classList.remove('pressed');
      void btn.offsetWidth;
      btn.classList.add('pressed');
    }

    this.multiplayerClient?.publishWishHapjang(wish.id, wish.hapjang);
    this.propsManager.spawnHapjangParticles3D(wish.id);
    this.showToast('🙏 따뜻한 합장의 마음이 3D 연등 불빛을 타고 하늘로 피어오릅니다.');
  }

  openWriteModal() {
    const meta = SPACE_META.buseoksa;
    const descEl = document.getElementById('write-modal-desc');
    if (descEl) descEl.textContent = meta.writeDesc;

    const authorInput = document.getElementById('wish-author');
    if (authorInput && this.wandererManager?.profile?.name) {
      authorInput.placeholder = this.wandererManager.profile.name;
    }

    document.getElementById('write-modal-backdrop')?.classList.add('open');
    setTimeout(() => {
      document.getElementById('wish-input')?.focus();
    }, 140);
  }

  closeWriteModal() {
    document.getElementById('write-modal-backdrop')?.classList.remove('open');
  }

  handleWriteFormSubmit(e) {
    e.preventDefault();
    const textInput = document.getElementById('wish-input');
    const authorInput = document.getElementById('wish-author');
    const tagSelect = document.getElementById('wish-tag');

    const text = textInput?.value.trim();
    if (!text) return;

    const defaultAuthor = this.wandererManager?.profile?.name || '산사 나그네';
    const author = authorInput?.value.trim() || defaultAuthor;
    const tag = tagSelect?.value || '마음 평안';

    const newWish = this.wishStore.addWish({
      color: this.selectedLanternColor,
      author,
      tag,
      text
    });

    this.multiplayerClient?.publishWishAdded(newWish);

    // 새 연등을 처마에 즉시 걸고(이전엔 새로고침 전까지 3D에 보이지 않았음) 내 연등 목록 갱신
    this.sync3DLanterns();

    if (textInput) textInput.value = '';
    if (authorInput) authorInput.value = '';
    const counter = document.getElementById('char-counter');
    if (counter) counter.textContent = '0 / 90자';

    this.closeWriteModal();
    this.openWishReader(newWish.id);
    this.propsManager.spawnHapjangParticles3D(newWish.id);
    this.showToast('🏮 연등이 밝혀졌어요! "🔗 연등 링크 복사"로 저장해 두면 다른 기기에서도 찾을 수 있어요.');
  }

  handleRemoteWishesSync(remoteWishes) {
    if (this.wishStore.syncFromServer(remoteWishes)) {
      this.sync3DLanterns();
    }
    this.tryOpenDeepLinkWish();
  }

  handleRemoteWishAdded(wish) {
    const added = this.wishStore.applyRemoteWishAdded(wish);
    if (!added) return;
    this.sync3DLanterns();
    if (this.tryOpenDeepLinkWish()) return;
    this.propsManager.spawnHapjangParticles3D(added.id);
    this.showToast(`🏮 '${added.author}'님이 차경루 처마에 새 소원 연등을 걸었습니다.`);
  }

  handleRemoteWishHapjang(wishId, hapjangCount) {
    const updated = this.wishStore.applyRemoteHapjang(wishId, hapjangCount);
    if (!updated) return;
    if (this.activeWishId === wishId) {
      const countEl = document.getElementById('reader-hapjang-count');
      if (countEl) countEl.textContent = String(updated.hapjang);
    }
    this.propsManager.spawnHapjangParticles3D(wishId);
  }

  triggerBellRingInteraction({ fromRemote = false } = {}) {
    this.audioEngine.strikeWindBell(fromRemote ? 0.72 : 0.95);
    this.propsManager.exciteWindBell();
    if (!fromRemote) {
      this.multiplayerClient?.sendAction('bell', {});
      this.showToast('🔔 처마 끝 풍경종이 은은하게 울립니다.');
    }
  }

  updateAudioZoneUI(zoneMeta) {
    if (!zoneMeta) return;
    const badgeEl = document.getElementById('mixer-zone-badge');
    const descEl = document.getElementById('mixer-zone-desc');
    if (badgeEl) badgeEl.textContent = `${zoneMeta.icon} ${zoneMeta.label}`;
    if (descEl) descEl.textContent = zoneMeta.desc;
  }

  setMasterVolume(val) {
    const clamped = Math.max(0, Math.min(100, Number(val) || 0));
    const slider = document.getElementById('slider-master');
    const valEl = document.getElementById('val-master');
    if (slider) slider.value = String(clamped);
    if (valEl) valEl.textContent = `${clamped}%`;

    const level = clamped / 100;
    this.audioEngine.bellLevel = level;
    this.audioEngine.waterLevel = level;
    this.audioEngine.windLevel = level;
    this.audioEngine.ambienceLevel = level;
    this.audioEngine.updateContinuousVolumes();
  }

  bindAudioControls() {
    const audioMuteBtn = document.getElementById('audio-mute-btn');
    const audioSettingsBtn = document.getElementById('audio-settings-btn');
    const mixerPanel = document.getElementById('sound-mixer-panel');

    const syncAudioMuteUI = (playing) => {
      if (!audioMuteBtn) return;
      audioMuteBtn.classList.toggle('active-audio', playing);
      audioMuteBtn.classList.toggle('is-muted', !playing);
      audioMuteBtn.setAttribute('aria-pressed', String(playing));
      audioMuteBtn.setAttribute('aria-label', playing ? '소리 끄기' : '소리 켜기');
      audioMuteBtn.setAttribute('title', playing ? '소리 켜짐 (클릭 시 음소거)' : '소리 꺼짐 (클릭 시 켜기)');
    };

    const meta = SPACE_META.buseoksa;
    const defaultVol = Math.round(((meta.defaultWaterMix ?? 50) + (meta.defaultWindMix ?? 50)) / 2);
    this.setMasterVolume(defaultVol);
    this.audioEngine.startDefaultPlayback();
    syncAudioMuteUI(this.audioEngine.isPlaying);

    audioMuteBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const playing = this.audioEngine.toggle();
      syncAudioMuteUI(playing);
      if (playing) {
        this.propsManager.exciteWindBell();
      }
    });

    audioSettingsBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = mixerPanel?.classList.toggle('open');
      audioSettingsBtn.setAttribute('aria-expanded', String(Boolean(isOpen)));
    });

    document.getElementById('close-mixer-btn')?.addEventListener('click', () => {
      mixerPanel?.classList.remove('open');
      audioSettingsBtn?.setAttribute('aria-expanded', 'false');
    });

    const masterSlider = document.getElementById('slider-master');
    masterSlider?.addEventListener('input', () => {
      const val = Number(masterSlider.value);
      this.setMasterVolume(val);
      if (!this.audioEngine.isPlaying && val > 0) {
        const playing = this.audioEngine.toggle();
        syncAudioMuteUI(playing);
      }
    });
  }

  bindWishReaderControls() {
    document
      .getElementById('close-reader-btn')
      ?.addEventListener('click', () => this.closeWishReader());
    document
      .getElementById('prev-wish-btn')
      ?.addEventListener('click', () => this.navigateWish(-1));
    document
      .getElementById('next-wish-btn')
      ?.addEventListener('click', () => this.navigateWish(1));
    document
      .getElementById('hapjang-btn')
      ?.addEventListener('click', () => this.handleHapjangClick());
  }

  bindWriteModalControls() {
    document
      .getElementById('open-write-modal-btn')
      ?.addEventListener('click', () => this.openWriteModal());
    document
      .getElementById('close-write-modal-btn')
      ?.addEventListener('click', () => this.closeWriteModal());
    document.getElementById('write-modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'write-modal-backdrop') this.closeWriteModal();
    });

    document.querySelectorAll('#lantern-color-picker .color-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedLanternColor = btn.dataset.color || 'amber';
        document
          .querySelectorAll('#lantern-color-picker .color-option')
          .forEach((b) => b.classList.toggle('selected', b === btn));
      });
    });

    const wishInput = document.getElementById('wish-input');
    wishInput?.addEventListener('input', () => {
      const counter = document.getElementById('char-counter');
      if (counter) counter.textContent = `${wishInput.value.length} / 90자`;
    });

    document
      .getElementById('write-lantern-form')
      ?.addEventListener('submit', (e) => this.handleWriteFormSubmit(e));
  }

  openTeaModal() {
    document.getElementById('sound-mixer-panel')?.classList.remove('open');
    document.getElementById('audio-settings-btn')?.setAttribute('aria-expanded', 'false');

    const qrDrawer = document.getElementById('tea-qr-drawer');
    if (qrDrawer) qrDrawer.hidden = true;

    document.getElementById('tea-modal-backdrop')?.classList.add('open');
    document.getElementById('tea-support-btn')?.setAttribute('aria-expanded', 'true');
  }

  closeTeaModal() {
    document.getElementById('tea-modal-backdrop')?.classList.remove('open');
    document.getElementById('tea-support-btn')?.setAttribute('aria-expanded', 'false');
    const qrDrawer = document.getElementById('tea-qr-drawer');
    if (qrDrawer) qrDrawer.hidden = true;
  }

  selectTeaTier(tierId) {
    const tier =
      TEA_SUPPORT_CONFIG.tiers.find((item) => item.id === tierId) ||
      TEA_SUPPORT_CONFIG.tiers[1] ||
      TEA_SUPPORT_CONFIG.tiers[0];
    if (!tier) return;

    this.selectedTeaTierId = tier.id;

    document.querySelectorAll('#tea-tier-picker .tea-tier-card').forEach((card) => {
      const isSelected = card.dataset.tier === tier.id;
      card.classList.toggle('selected', isSelected);
      card.setAttribute('aria-checked', String(isSelected));
    });

    const kakaoCta = document.getElementById('kakaopay-tea-cta');
    if (kakaoCta) kakaoCta.textContent = tier.ctaText;

    const globalSub = document.getElementById('global-tea-sub');
    if (globalSub) globalSub.textContent = `Global · Card (${tier.usdLabel})`;

    const qrHint = document.getElementById('tea-qr-hint');
    if (qrHint) {
      qrHint.textContent = `선택하신 마음: ${tier.icon} ${tier.name} (${tier.priceLabel}) · 금액은 자유롭게 보내실 수 있습니다`;
    }
  }

  isMobileDevice() {
    const ua = navigator.userAgent || '';
    if (/Android|iPhone|iPad|iPod|Mobile|KakaoTalk/i.test(ua)) {
      return true;
    }
    // iPadOS desktop-mode Safari 대응
    if (navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua)) {
      return true;
    }
    return false;
  }

  playTeaGratitudeCeremony(tier) {
    this.closeTeaModal();
    this.audioEngine.strikeWindBell(0.92);
    this.propsManager.exciteWindBell();
    this.wandererManager?.triggerGreeting();
    this.showToast(tier?.toastMsg || '🍵 따뜻한 마음을 보태주셔서 깊이 감사합니다!');
  }

  handleTeaSupportAction(channel) {
    const tier =
      TEA_SUPPORT_CONFIG.tiers.find((item) => item.id === this.selectedTeaTierId) ||
      TEA_SUPPORT_CONFIG.tiers[0];

    if (channel === 'global') {
      const globalUrl = TEA_SUPPORT_CONFIG.buyMeATeaUrl?.trim();
      if (globalUrl) {
        window.open(globalUrl, '_blank', 'noopener,noreferrer');
      }
      this.playTeaGratitudeCeremony(tier);
      return;
    }

    const kakaoUrl = TEA_SUPPORT_CONFIG.kakaoPayUrl?.trim();
    if (!kakaoUrl) {
      this.playTeaGratitudeCeremony(tier);
      return;
    }

    // 모바일/태블릿: 카카오톡 송금 화면 바로 실행 + 3D 감사 연출
    if (this.isMobileDevice()) {
      window.open(kakaoUrl, '_blank', 'noopener,noreferrer');
      this.playTeaGratitudeCeremony(tier);
      return;
    }

    // PC 데스크톱: 카카오페이 정책상 모바일 스캔이 필요하므로 모달 내 선명한 로컬 QR 드로어 토글
    const qrDrawer = document.getElementById('tea-qr-drawer');
    if (qrDrawer) {
      qrDrawer.hidden = !qrDrawer.hidden;
    }
  }

  bindTeaSupportControls() {
    this.selectTeaTier(this.selectedTeaTierId);

    const globalBtn = document.getElementById('global-tea-btn');
    if (globalBtn) {
      globalBtn.hidden = !Boolean(TEA_SUPPORT_CONFIG.buyMeATeaUrl?.trim());
    }

    const qrImg = document.getElementById('tea-qr-img');
    if (qrImg && TEA_SUPPORT_CONFIG.kakaoPayQrImage) {
      qrImg.src = TEA_SUPPORT_CONFIG.kakaoPayQrImage;
    }

    document.getElementById('tea-support-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.isTeaModalOpen()) {
        this.closeTeaModal();
      } else {
        this.openTeaModal();
      }
    });

    document
      .getElementById('close-tea-modal-btn')
      ?.addEventListener('click', () => this.closeTeaModal());

    document.getElementById('tea-modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'tea-modal-backdrop') this.closeTeaModal();
    });

    document.querySelectorAll('#tea-tier-picker .tea-tier-card').forEach((card) => {
      card.addEventListener('click', () => {
        if (card.dataset.tier) {
          this.selectTeaTier(card.dataset.tier);
        }
      });
    });

    document
      .getElementById('kakaopay-tea-btn')
      ?.addEventListener('click', () => this.handleTeaSupportAction('kakaopay'));

    document
      .getElementById('global-tea-btn')
      ?.addEventListener('click', () => this.handleTeaSupportAction('global'));

    document.getElementById('tea-copy-link-btn')?.addEventListener('click', async () => {
      const kakaoUrl = TEA_SUPPORT_CONFIG.kakaoPayUrl?.trim();
      if (!kakaoUrl) return;
      try {
        await navigator.clipboard.writeText(kakaoUrl);
        this.showToast('📋 카카오페이 송금 링크가 복사되었습니다.');
      } catch {
        this.showToast(`송금 링크: ${kakaoUrl}`);
      }
    });

    document.getElementById('tea-qr-done-btn')?.addEventListener('click', () => {
      const tier =
        TEA_SUPPORT_CONFIG.tiers.find((item) => item.id === this.selectedTeaTierId) ||
        TEA_SUPPORT_CONFIG.tiers[0];
      this.playTeaGratitudeCeremony(tier);
    });
  }

  bindZenControls() {
    document
      .getElementById('zen-restore-btn')
      ?.addEventListener('click', () => this.toggleZenMode(false));
  }

  toggleZenMode(forceState) {
    const isZen =
      typeof forceState === 'boolean'
        ? forceState
        : !document.body.classList.contains('zen-mode');

    document.body.classList.toggle('zen-mode', isZen);
    if (isZen) {
      this.closeWishReader();
      this.closeTeaModal();
      this.toggleMyWishesPanel(false);
      document.getElementById('sound-mixer-panel')?.classList.remove('open');
      document.getElementById('audio-settings-btn')?.setAttribute('aria-expanded', 'false');
      this.showToast('풍경멍 모드입니다. 드래그로 3D 시선을 천천히 둘러보세요 (Esc로 복귀).');
    }
  }

  toggleBreathingGuide(forceState) {
    const guideEl = document.getElementById('breathing-guide');
    if (!guideEl) return;
    const textEl = document.getElementById('breath-text');
    const orbEl = guideEl.querySelector('.breath-orb');

    const isActive =
      typeof forceState === 'boolean'
        ? (guideEl.classList.toggle('active', forceState), forceState)
        : guideEl.classList.toggle('active');

    if (this.breathGuideTimer) {
      clearTimeout(this.breathGuideTimer);
      this.breathGuideTimer = null;
    }
    if (this.breathGuideRaf) {
      cancelAnimationFrame(this.breathGuideRaf);
      this.breathGuideRaf = null;
    }

    if (isActive && textEl) {
      // 호흡 오브 CSS 애니메이션(14초 주기: 5.5초 들숨 / 3초 멈춤 / 5.5초 날숨)을 0초 지점에서 정확히 재시작
      if (orbEl) {
        orbEl.style.animation = 'none';
        void orbEl.offsetWidth;
        orbEl.style.animation = '';
      }

      const phases = [
        { label: '코끝으로 산사의 맑은 공기를 천천히 들이마십니다', durationSec: 5.5 },
        { label: '가슴 가득 고요함을 잠시 머금어 봅니다', durationSec: 3 },
        { label: '어깨의 긴장을 내려놓으며 길게 내쉽니다', durationSec: 5.5 }
      ];
      const cycleDurationSec = phases.reduce((sum, p) => sum + p.durationSec, 0); // 14초
      const maxCycles = 2; // 총 28초 (2회 사이클)
      const totalDurationMs = cycleDurationSec * maxCycles * 1000;
      const startTime = performance.now();
      let lastRenderedText = '';

      const updateBreathingText = (now) => {
        const elapsedMs = now - startTime;
        if (elapsedMs >= totalDurationMs) {
          this.breathGuideRaf = null;
          guideEl.classList.remove('active');
          return;
        }

        const inCycleSec = (elapsedMs * 0.001) % cycleDurationSec;
        let acc = 0;
        let activePhase = phases[phases.length - 1];
        let phaseRemainingLabel = '1';

        for (const phase of phases) {
          if (inCycleSec < acc + phase.durationSec) {
            activePhase = phase;
            const remaining = Math.max(0.01, acc + phase.durationSec - inCycleSec);
            if (!Number.isInteger(phase.durationSec) && remaining > Math.floor(phase.durationSec)) {
              phaseRemainingLabel = String(phase.durationSec);
            } else {
              phaseRemainingLabel = String(Math.max(1, Math.ceil(remaining)));
            }
            break;
          }
          acc += phase.durationSec;
        }

        const nextText = `${activePhase.label} (${phaseRemainingLabel}초)`;
        if (nextText !== lastRenderedText) {
          textEl.textContent = nextText;
          lastRenderedText = nextText;
        }

        this.breathGuideRaf = requestAnimationFrame(updateBreathingText);
      };

      updateBreathingText(startTime);
    }
  }

  showToast(message) {
    const banner = document.getElementById('toast-banner');
    if (!banner) return;
    banner.textContent = message;
    banner.classList.add('show');
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastTimeout = setTimeout(() => {
      banner.classList.remove('show');
    }, 3200);
  }

  handleEscape() {
    this.closeTeaModal();
    this.closeWriteModal();
    this.closeWishReader();
    this.toggleMyWishesPanel(false);
    document.getElementById('sound-mixer-panel')?.classList.remove('open');
    document.getElementById('audio-settings-btn')?.setAttribute('aria-expanded', 'false');
    if (document.body.classList.contains('zen-mode')) {
      this.toggleZenMode(false);
    }
  }
}
