/**
 * HudController — 상단 산방 현황 표시·음향 바, 음향 설정 믹서, 소원 연등 열람·작성 모달, 하단 3버튼 독, 호흡 명상 가이드, 풍경멍 모드 및 토스트 UI 전담 제어
 */

import { SPACE_META, TEA_SUPPORT_CONFIG, LANTERN_COLORS } from '../config/constants.js';
import { isInSowonjeongZone } from '../config/worldConfig.js';
import { WishStore, normalizeWishSpace } from './WishStore.js';
import { analyticsTracker } from '../network/AnalyticsTracker.js';

export class HudController {
  constructor({ wishStore, propsManager, cameraController, audioEngine }) {
    this.wishStore = wishStore;
    this.propsManager = propsManager;
    this.cameraController = cameraController;
    this.audioEngine = audioEngine;

    this.wandererManager = null;
    this.multiplayerClient = null;

    this.activeWishId = null;
    this.activeLanternWorldPos = null;
    this.isInSowonjeong = false;
    this.activeWriteSpace = 'cheongpungsa';
    this.selectedLanternColor = 'amber';
    this.selectedTeaTierId = TEA_SUPPORT_CONFIG.defaultTierId || 'refreshment';
    this.breathGuideTimer = null;
    this.toastTimeout = null;

    // ?wish=연등ID(&key=주인열쇠) 링크 진입 처리 상태
    this.deepLinkWishId = this.readDeepLinkParam('wish');
    const linkKey = this.readDeepLinkParam('key');
    this.deepLinkOwnerKey = WishStore.isValidOwnerKey(linkKey) ? linkKey : null;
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
      ?.addEventListener('click', () => {
        analyticsTracker.track('bow');
        wandererManager.triggerGreeting();
      });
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

  getSpaceMeta(space) {
    return normalizeWishSpace(space) === 'sowonjeong'
      ? SPACE_META.sowonjeong
      : SPACE_META.buseoksa;
  }

  updateLanternZoneFromPosition(x, z) {
    const inSowon = isInSowonjeongZone(x, z);
    if (inSowon === this.isInSowonjeong) return;
    this.isInSowonjeong = inSowon;

    const btn = document.getElementById('open-write-modal-btn');
    const labelEl = document.getElementById('open-write-modal-label');
    if (btn) {
      btn.title = inSowon ? '소원정에 소원 연등 달기' : '차경루 처마에 소원 연등 달기';
    }
    if (labelEl) {
      labelEl.textContent = inSowon ? '🏮 소원정 등달기' : '🏮 소원연등달기';
    }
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

  readDeepLinkParam(name) {
    try {
      const value = new URLSearchParams(window.location.search).get(name);
      return value ? value.trim().slice(0, 64) : null;
    } catch {
      return null;
    }
  }

  /** 주소창에서 주인 열쇠를 지워, 주소창 복사로 열쇠가 실수로 퍼지는 것을 방지 */
  stripOwnerKeyFromAddressBar() {
    try {
      const url = new URL(window.location.href);
      if (!url.searchParams.has('key')) return;
      url.searchParams.delete('key');
      window.history.replaceState(window.history.state, '', url.toString());
    } catch {
      // ignore
    }
  }

  buildWishLink(wishId, ownerKey = null) {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('wish', wishId);
    if (ownerKey) url.searchParams.set('key', ownerKey);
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

  /** kind: 'owner' = 주인 열쇠 포함(나에게 저장용) · 'share' = 공유용 */
  async handleCopyWishLink(kind) {
    if (!this.activeWishId) return;
    const ownerKey = kind === 'owner' ? this.wishStore.getMyWishKey(this.activeWishId) : null;
    if (kind === 'owner' && !ownerKey) return;

    const link = this.buildWishLink(this.activeWishId, ownerKey);
    const ok = await this.copyText(link);
    const btn = document.getElementById(kind === 'owner' ? 'copy-owner-link-btn' : 'copy-wish-link-btn');
    if (ok) {
      this.resetCopyLinkButtons();
      if (btn) {
        btn.textContent = '✅ 복사되었어요';
        btn.classList.add('is-copied');
      }
      this.showToast(
        kind === 'owner'
          ? '📌 나에게 저장 링크를 복사했어요. 카톡 "나에게 보내기"로 보관하세요. 이 링크는 남에게 보내지 마세요!'
          : '🔗 공유 링크를 복사했어요. 친구에게 보내면 이 연등으로 바로 찾아와요.'
      );
    } else {
      window.prompt('아래 연등 링크를 복사해 두세요.', link);
    }
  }

  resetCopyLinkButtons() {
    const ownerBtn = document.getElementById('copy-owner-link-btn');
    if (ownerBtn) {
      ownerBtn.textContent = '📌 나에게 저장 링크';
      ownerBtn.classList.remove('is-copied');
    }
    const shareBtn = document.getElementById('copy-wish-link-btn');
    if (shareBtn) {
      shareBtn.textContent = '🔗 공유 링크';
      shareBtn.classList.remove('is-copied');
    }
  }

  updateReaderOwnershipUI(wishId) {
    const isMine = this.wishStore.isMine(wishId);
    const badge = document.getElementById('reader-mine-badge');
    if (badge) badge.hidden = !isMine;
    const ownerBtn = document.getElementById('copy-owner-link-btn');
    if (ownerBtn) ownerBtn.hidden = !(isMine && this.wishStore.getMyWishKey(wishId));
  }

  /** ?wish=ID&key=열쇠 진입 시: 열쇠 해시를 DB의 owner_hash와 비교해 내 연등으로 자동 등록 */
  async verifyOwnerKeyFromLink(wishId, ownerKey) {
    this.stripOwnerKeyFromAddressBar();

    if (this.wishStore.isMine(wishId)) {
      if (!this.wishStore.getMyWishKey(wishId)) this.wishStore.setMyWishKey(wishId, ownerKey);
      this.updateReaderOwnershipUI(wishId);
      return;
    }

    const [linkHash, storedHash] = await Promise.all([
      WishStore.hashOwnerKey(ownerKey),
      this.multiplayerClient?.fetchWishOwnerHash?.(wishId)
    ]);

    if (linkHash && storedHash && linkHash === storedHash) {
      this.wishStore.addMyWishId(wishId);
      this.wishStore.setMyWishKey(wishId, ownerKey);
      this.sync3DLanterns();
      this.propsManager.setActiveLantern(this.activeWishId);
      if (this.activeWishId === wishId) this.updateReaderOwnershipUI(wishId);
      this.showToast('⭐ 주인 열쇠가 확인되었어요. 이 기기에서도 내 연등으로 등록했어요.');
    } else if (!storedHash) {
      this.showToast('🏮 이 연등은 주인 확인 정보가 없어 내 연등으로 등록할 수 없어요.');
    } else {
      this.showToast('🏮 주인 열쇠가 맞지 않아요. 링크가 잘렸는지 확인해 주세요.');
    }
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
      .getElementById('copy-owner-link-btn')
      ?.addEventListener('click', () => this.handleCopyWishLink('owner'));
    document
      .getElementById('copy-wish-link-btn')
      ?.addEventListener('click', () => this.handleCopyWishLink('share'));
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
      const placeName = this.getSpaceMeta(wish.space).shortName || '차경루';
      meta.textContent = `${placeName} · ${wish.date || ''} · 🙏 ${wish.hapjang} · ${wish.tag || ''}`;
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
        this.deepLinkOwnerKey = null;
        this.stripOwnerKeyFromAddressBar();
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

    const ownerKey = this.deepLinkOwnerKey;
    this.deepLinkOwnerKey = null;

    this.openWishReader(targetId);
    this.propsManager.spawnHapjangParticles3D(targetId);

    if (this.wishStore.isMine(targetId)) {
      this.showToast('⭐ 내 연등을 찾았어요.');
    } else if (ownerKey) {
      this.showToast('🔑 주인 열쇠를 확인하고 있어요…');
    } else {
      this.showToast('🏮 링크로 전해진 연등입니다. 마음을 보태 합장해 보세요.');
    }

    if (ownerKey) this.verifyOwnerKeyFromLink(targetId, ownerKey);
    return true;
  }

  openWishReader(wishId, options = {}) {
    const wish = this.wishStore.getWishById(wishId);
    if (!wish) return;

    this.activeWishId = wishId;
    this.propsManager.setActiveLantern(this.activeWishId);

    const clickedTarget = options?.lanternTarget;
    const lanternInfo = clickedTarget?.worldPos
      ? {
          worldPos: clickedTarget.worldPos,
          focusDir: clickedTarget.focusDir || null,
          focusDist: clickedTarget.focusDist || null,
          isSowonjeong: Boolean(clickedTarget.isSowonjeong)
        }
      : this.propsManager.getLanternInfo(wishId);

    this.activeLanternWorldPos = lanternInfo?.worldPos || null;
    if (lanternInfo?.worldPos) {
      this.cameraController.focusOnLantern(lanternInfo.worldPos, lanternInfo);
    }

    const isSowonjeong = Boolean(
      lanternInfo?.isSowonjeong || normalizeWishSpace(wish.space) === 'sowonjeong'
    );
    const meta = this.getSpaceMeta(isSowonjeong ? 'sowonjeong' : 'cheongpungsa');
    const setElText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    setElText('reader-location', meta.locationBadge);
    setElText('reader-tag', wish.tag || '소원 기원');
    setElText('reader-text', wish.text);
    setElText('reader-author', wish.author || '익명의 순례자');
    setElText('reader-date', wish.date || '2026.12.18');
    setElText('reader-hapjang-count', String(wish.hapjang));

    const hapjangBtn = document.getElementById('hapjang-btn');
    hapjangBtn?.classList.toggle('pressed', this.wishStore.isLiked(wish.id));

    this.updateReaderOwnershipUI(wish.id);
    this.resetCopyLinkButtons();

    document.getElementById('wish-reader-card')?.classList.add('open');
  }

  closeWishReader() {
    if (!this.activeWishId) return;
    this.activeWishId = null;
    this.activeLanternWorldPos = null;
    document.getElementById('wish-reader-card')?.classList.remove('open');
    this.propsManager.setActiveLantern(null);
    this.cameraController.returnToFollow();
  }

  navigateWish(direction) {
    const chagyeongruWishes = this.wishStore.getWishesBySpace('cheongpungsa');
    const sowonjeongWishes = this.wishStore.getWishesBySpace('sowonjeong');
    const orderedWishes = [...chagyeongruWishes, ...sowonjeongWishes];
    if (orderedWishes.length === 0) return;
    const idx = orderedWishes.findIndex((w) => w.id === this.activeWishId);
    const nextIdx = (idx + direction + orderedWishes.length) % orderedWishes.length;
    this.openWishReader(orderedWishes[nextIdx].id);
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
    analyticsTracker.track('hapjang', { space: normalizeWishSpace(wish.space) });
    this.propsManager.spawnHapjangParticles3D(wish.id, this.activeLanternWorldPos);
    this.showToast('🙏 따뜻한 합장의 마음이 3D 연등 불빛을 타고 하늘로 피어오릅니다.');
  }

  openWriteModal() {
    const playerPos = this.wandererManager?.selfActor?.group?.position;
    if (playerPos) {
      this.updateLanternZoneFromPosition(playerPos.x, playerPos.z);
    }
    this.activeWriteSpace = this.isInSowonjeong ? 'sowonjeong' : 'cheongpungsa';

    const meta = this.getSpaceMeta(this.activeWriteSpace);
    const titleEl = document.getElementById('write-modal-title');
    if (titleEl && meta.writeTitle) titleEl.textContent = meta.writeTitle;
    const descEl = document.getElementById('write-modal-desc');
    if (descEl && meta.writeDesc) descEl.textContent = meta.writeDesc;
    const submitBtn = document.getElementById('submit-lantern-btn');
    if (submitBtn && meta.submitLabel) submitBtn.textContent = meta.submitLabel;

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
    const targetSpace = this.activeWriteSpace === 'sowonjeong' ? 'sowonjeong' : 'cheongpungsa';

    const newWish = this.wishStore.addWish({
      space: targetSpace,
      color: this.selectedLanternColor,
      author,
      tag,
      text
    });

    // 주인 열쇠는 이 기기에만 보관하고 DB에는 SHA-256 해시만 함께 저장
    const ownerKey = this.wishStore.getMyWishKey(newWish.id);
    WishStore.hashOwnerKey(ownerKey)
      .catch(() => null)
      .then((ownerHash) => this.multiplayerClient?.publishWishAdded(newWish, { ownerHash }));

    // 새 연등을 차경루 또는 소원정 처마에 즉시 걸고 내 연등 목록 갱신
    this.sync3DLanterns();

    if (textInput) textInput.value = '';
    if (authorInput) authorInput.value = '';
    const counter = document.getElementById('char-counter');
    if (counter) counter.textContent = '0 / 90자';

    this.closeWriteModal();
    analyticsTracker.track('wish_create', { space: targetSpace, meta: tag });
    this.openWishReader(newWish.id);
    this.propsManager.spawnHapjangParticles3D(newWish.id, this.activeLanternWorldPos);
    const placePrefix = targetSpace === 'sowonjeong' ? '소원정에 ' : '';
    this.showToast(`🏮 ${placePrefix}연등이 밝혀졌어요! "📌 나에게 저장 링크"를 카톡 나에게 보내 두면 다른 기기에서도 내 연등으로 인식돼요.`);
  }

  handleRemoteWishesSync(remoteWishes, options = {}) {
    if (this.wishStore.syncFromServer(remoteWishes, options)) {
      if (this.activeWishId && !this.wishStore.getWishById(this.activeWishId)) {
        this.closeWishReader();
      }
      this.sync3DLanterns();
    }
    this.tryOpenDeepLinkWish();
  }

  handleRemoteWishAdded(wish) {
    if (wish?.is_hidden === true) return;
    const added = this.wishStore.applyRemoteWishAdded(wish);
    if (!added) return;
    this.sync3DLanterns();
    if (this.tryOpenDeepLinkWish()) return;
    this.propsManager.spawnHapjangParticles3D(added.id);
    const placePhrase =
      normalizeWishSpace(added.space) === 'sowonjeong' ? '소원정에' : '차경루 처마에';
    this.showToast(`🏮 '${added.author}'님이 ${placePhrase} 새 소원 연등을 걸었습니다.`);
  }

  handleRemoteWishUpdated(wish) {
    const result = this.wishStore.applyRemoteWishUpdated(wish);
    if (!result.changed) return;
    if (result.removed && this.activeWishId === wish?.id) {
      this.closeWishReader();
    }
    this.sync3DLanterns();
    if (!result.removed && result.wish && this.activeWishId === result.wish.id) {
      const setElText = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
      };
      setElText('reader-tag', result.wish.tag || '소원 기원');
      setElText('reader-text', result.wish.text);
      setElText('reader-author', result.wish.author || '익명의 순례자');
      setElText('reader-hapjang-count', String(result.wish.hapjang));
    }
  }

  handleRemoteWishRemoved(wishId) {
    if (!this.wishStore.removeWish(wishId)) return;
    if (this.activeWishId === wishId) {
      this.closeWishReader();
    }
    this.sync3DLanterns();
  }

  handleRemoteWishHapjang(wishId, hapjangCount) {
    const updated = this.wishStore.applyRemoteHapjang(wishId, hapjangCount);
    if (!updated) return;
    if (this.activeWishId === wishId) {
      const countEl = document.getElementById('reader-hapjang-count');
      if (countEl) countEl.textContent = String(updated.hapjang);
      this.propsManager.spawnHapjangParticles3D(wishId, this.activeLanternWorldPos);
      return;
    }
    this.propsManager.spawnHapjangParticles3D(wishId);
  }

  triggerBellRingInteraction({ fromRemote = false } = {}) {
    this.audioEngine.strikeWindBell(fromRemote ? 0.72 : 0.95);
    this.propsManager.exciteWindBell();
    if (!fromRemote) {
      this.multiplayerClient?.sendAction('bell', {});
      analyticsTracker.track('bell');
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
    analyticsTracker.track('tea_open');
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

    analyticsTracker.track('tea_click', { meta: `${channel}:${tier?.id || ''}` });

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
