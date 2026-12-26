/**
 * adminApp.js — 청풍명월 차경루 (The Forestay) 관리자 대시보드 UI 컨트롤러
 */

import { INITIAL_WISHES, TEA_SUPPORT_CONFIG, WANDERER_PALETTES } from '../config/constants.js';
import { ANYANGRU_CUSHIONS, HALL_CUSHIONS } from '../config/worldConfig.js';
import { AdminService, buildAdminSetupSql } from './adminService.js';

const TAB_TITLES = {
  overview: '운영 요약',
  analytics: '통계',
  wishes: '소원 연등 관리',
  rooms: '실시간 산방 현황',
  settings: '설정 · SQL 가이드'
};

const ACTION_EVENT_LABELS = {
  meditate: { label: '명상하기', icon: '🍵' },
  bow: { label: '합장 인사', icon: '🙏' },
  bell: { label: '풍경종 타종', icon: '🔔' },
  wish_create: { label: '연등 달기', icon: '🏮' },
  hapjang: { label: '연등 합장', icon: '✨' },
  tea_open: { label: '후원 창 열람', icon: '👀' },
  tea_click: { label: '후원 송금 클릭', icon: '💛' }
};

const WEEKDAY_LABELS = ['월', '화', '수', '목', '금', '토', '일'];

const COLOR_LABELS = {
  amber: '치자빛',
  lotus: '연분홍',
  jade: '옥빛',
  moon: '달빛 한지'
};

const SPACE_LABELS = {
  cheongpungsa: '차경루',
  sowonjeong: '소원정'
};

function getSpaceLabel(space) {
  return space === 'sowonjeong' ? SPACE_LABELS.sowonjeong : SPACE_LABELS.cheongpungsa;
}

const TAG_LIST = ['마음 평안', '가족 건강', '소망 성취', '인연과 사랑', '오늘의 감사'];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toKstDateKey(input) {
  if (!input) return '';
  if (typeof input === 'string' && /^\d{4}\.\d{2}\.\d{2}$/.test(input.trim())) {
    return input.trim().replace(/\./g, '-');
  }
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const day = String(kst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatKstTime(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const mm = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatDurationSince(ts) {
  if (!ts || !Number.isFinite(Number(ts))) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - Number(ts)) / 1000));
  if (diffSec < 60) return `${diffSec}초 체류`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}분 체류`;
  const hr = Math.floor(min / 60);
  return `${hr}시간 ${min % 60}분 체류`;
}

function getLastNDaysKeys(days = 14) {
  const result = [];
  const nowKst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(nowKst.getTime() - i * 86400000);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    result.push({
      key: `${y}-${m}-${day}`,
      shortLabel: `${Number(m)}/${Number(day)}`
    });
  }
  return result;
}

class AdminApp {
  constructor() {
    this.service = new AdminService();
    this.state = {
      session: null,
      adminCheck: null,
      activeTab: 'overview',
      wishes: [],
      events: [],
      eventsTableReady: true,
      statsRange: '30d',
      rooms: [],
      localRooms: null,
      roomRange: 5,
      search: '',
      tagFilter: 'all',
      colorFilter: 'all',
      statusFilter: 'all',
      sortBy: 'newest',
      page: 1,
      pageSize: 20,
      selectedIds: new Set(),
      pendingDeleteIds: []
    };

    this.toastTimer = null;
    this.durationRefreshTimer = null;
  }

  async start() {
    this.bindEvents();
    this.setBootStatus('Supabase 관리자 세션을 확인하는 중...');

    try {
      await this.service.init();
      this.service.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT' && this.state.session) {
          this.handleSession(null);
        }
      });
      const session = await this.service.getCurrentSession();
      await this.handleSession(session);
    } catch (err) {
      this.showAuthStage();
      this.showAuthAlert(err?.message || '초기화에 실패했습니다.');
    }
  }

  setBootStatus(text) {
    const el = document.getElementById('boot-status-text');
    if (el) el.textContent = text;
  }

  hideBootScreen() {
    const el = document.getElementById('admin-boot-screen');
    if (el) el.hidden = true;
  }

  showAuthStage() {
    this.hideBootScreen();
    document.getElementById('admin-shell').hidden = true;
    document.getElementById('auth-stage').hidden = false;
  }

  showDashboardStage() {
    this.hideBootScreen();
    document.getElementById('auth-stage').hidden = true;
    document.getElementById('admin-shell').hidden = false;
  }

  showAuthAlert(message, { isInfo = false } = {}) {
    const el = document.getElementById('auth-alert');
    if (!el) return;
    if (!message) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.classList.toggle('is-info', isInfo);
    el.textContent = message;
  }

  showAuthSetupCallout(check, email) {
    const box = document.getElementById('auth-setup-callout');
    const titleEl = document.getElementById('auth-setup-title');
    const descEl = document.getElementById('auth-setup-desc');
    const sqlEl = document.getElementById('auth-setup-sql');
    const form = document.getElementById('admin-login-form');
    if (!box) return;

    if (!check) {
      box.hidden = true;
      if (form) form.hidden = false;
      return;
    }

    if (form) form.hidden = true;
    box.hidden = false;

    if (check.reason === 'schema_missing') {
      titleEl.textContent = '1회성 Supabase 관리자 SQL 실행이 필요합니다';
      descEl.textContent =
        `현재 로그인된 계정(${email})은 인증되었으나, 아직 Supabase DB에 관리자 정책(admin_schema.sql)이 적용되지 않았습니다. 아래 SQL을 Supabase SQL Editor에서 실행한 뒤 "다시 확인"을 눌러주세요.`;
    } else if (check.reason === 'not_admin') {
      titleEl.textContent = '관리자 화이트리스트(admin_users)에 미등록된 계정입니다';
      descEl.textContent =
        `로그인된 계정(${email})은 관리자 목록에 없습니다. 이 계정에 관리자 권한을 부여하려면 아래 SQL을 Supabase SQL Editor에서 실행하세요.`;
    } else {
      titleEl.textContent = '관리자 권한 확인 오류';
      descEl.textContent = check.message || '권한 확인 중 오류가 발생했습니다.';
    }

    sqlEl.textContent = buildAdminSetupSql(email);
  }

  async handleSession(session) {
    this.state.session = session;
    this.showAuthAlert('');

    if (!session?.user) {
      this.service.stopRoomMonitor();
      this.stopDurationTicker();
      this.showAuthSetupCallout(null);
      this.showAuthStage();
      return;
    }

    const email = session.user.email || '';
    this.setBootStatus('관리자 권한을 검증하는 중...');
    const check = await this.service.verifyAdminAccess();
    this.state.adminCheck = check;

    if (!check.ok) {
      this.service.stopRoomMonitor();
      this.showAuthStage();
      this.showAuthSetupCallout(check, email);
      return;
    }

    this.showAuthSetupCallout(null);
    this.showDashboardStage();
    this.renderAdminProfile();
    this.renderSettingsStatic();

    await this.refreshAllData();
    this.startRoomMonitoring();
    this.startDurationTicker();
  }

  startDurationTicker() {
    this.stopDurationTicker();
    this.durationRefreshTimer = setInterval(() => {
      if (this.state.activeTab === 'rooms') {
        this.renderRoomsPanel();
      }
    }, 15000);
  }

  stopDurationTicker() {
    if (this.durationRefreshTimer) {
      clearInterval(this.durationRefreshTimer);
      this.durationRefreshTimer = null;
    }
  }

  startRoomMonitoring() {
    this.service.startRoomMonitor(this.state.roomRange, (roomsSnapshot) => {
      this.state.rooms = roomsSnapshot;
      this.renderLiveBadges();
      if (this.state.activeTab === 'overview') {
        this.renderOverviewKPIs();
      } else if (this.state.activeTab === 'rooms') {
        this.renderRoomsPanel();
      }
    });
  }

  async refreshAllData({ silent = false } = {}) {
    const refreshBtn = document.getElementById('global-refresh-btn');
    if (refreshBtn) refreshBtn.disabled = true;

    try {
      const [wishes, eventRes, localRooms] = await Promise.all([
        this.service.fetchAllWishes(),
        this.service.fetchSiteEvents().catch(() => ({ events: [], tableReady: false })),
        this.service.fetchLocalServerRooms()
      ]);

      this.state.wishes = wishes;
      this.state.events = eventRes?.events || [];
      this.state.eventsTableReady = Boolean(eventRes?.tableReady);
      this.state.localRooms = localRooms;

      // 존재하지 않는 선택 ID 정리
      const validIdSet = new Set(wishes.map((w) => w.id));
      for (const id of [...this.state.selectedIds]) {
        if (!validIdSet.has(id)) this.state.selectedIds.delete(id);
      }

      this.renderAll();
      if (!silent) {
        this.showToast(`데이터를 불러왔습니다. (연등 ${wishes.length}건 · 이벤트 ${this.state.events.length}건)`);
      }
    } catch (err) {
      this.showToast(err?.message || '데이터를 불러오지 못했습니다.', { isError: true });
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
    }
  }

  /* =========================================================================
     이벤트 바인딩
     ========================================================================= */
  bindEvents() {
    // 로그인 폼
    document.getElementById('admin-login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('admin-email')?.value || '';
      const password = document.getElementById('admin-password')?.value || '';
      const btn = document.getElementById('login-submit-btn');

      this.showAuthAlert('');
      if (btn) {
        btn.disabled = true;
        btn.textContent = '로그인 중...';
      }

      try {
        const session = await this.service.signIn(email, password);
        await this.handleSession(session);
      } catch (err) {
        this.showAuthAlert(err?.message || '로그인에 실패했습니다.');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = '로그인하기';
        }
      }
    });

    document.getElementById('toggle-password-btn')?.addEventListener('click', () => {
      const input = document.getElementById('admin-password');
      const btn = document.getElementById('toggle-password-btn');
      if (!input || !btn) return;
      const isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';
      btn.textContent = isPassword ? '숨김' : '표시';
    });

    document.getElementById('auth-signout-btn')?.addEventListener('click', async () => {
      await this.service.signOut();
      await this.handleSession(null);
    });

    document.getElementById('recheck-admin-btn')?.addEventListener('click', async () => {
      const session = await this.service.getCurrentSession();
      await this.handleSession(session);
    });

    document.getElementById('copy-auth-sql-btn')?.addEventListener('click', () => {
      const sql = document.getElementById('auth-setup-sql')?.textContent || '';
      this.copyText(sql, '설정 SQL을 클립보드에 복사했습니다.');
    });

    // 로그아웃
    const handleLogout = async () => {
      await this.service.signOut();
      this.state.wishes = [];
      this.state.events = [];
      this.state.rooms = [];
      this.state.selectedIds.clear();
      await this.handleSession(null);
      this.showToast('안전하게 로그아웃되었습니다.');
    };
    document.getElementById('logout-btn')?.addEventListener('click', handleLogout);
    document.getElementById('mobile-logout-btn')?.addEventListener('click', handleLogout);

    // 탭 전환 (사이드바 + 모바일 탭)
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        if (tab) this.switchTab(tab);
      });
    });

    document.getElementById('goto-wishes-btn')?.addEventListener('click', () => {
      this.switchTab('wishes');
    });

    // 통계 기간 선택 및 CSV 내보내기
    document.querySelectorAll('#stats-period-picker .period-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const range = btn.dataset.range;
        if (!range || range === this.state.statsRange) return;
        this.state.statsRange = range;
        document.querySelectorAll('#stats-period-picker .period-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.range === range);
        });
        this.renderAnalyticsPanel();
      });
    });

    document.getElementById('export-stats-csv-btn')?.addEventListener('click', () => {
      this.exportAnalyticsCsv();
    });

    // 새로고침 / 신규 등록
    document.getElementById('global-refresh-btn')?.addEventListener('click', () => {
      this.refreshAllData();
    });

    const openCreate = () => this.openWishEditor(null);
    document.getElementById('topbar-new-wish-btn')?.addEventListener('click', openCreate);
    document.getElementById('wishes-new-btn')?.addEventListener('click', openCreate);

    // 검색 및 필터
    document.getElementById('wish-search-input')?.addEventListener('input', (e) => {
      this.state.search = e.target.value;
      this.state.page = 1;
      this.renderWishesTable();
    });

    document.getElementById('filter-tag')?.addEventListener('change', (e) => {
      this.state.tagFilter = e.target.value;
      this.state.page = 1;
      this.renderWishesTable();
    });

    document.getElementById('filter-color')?.addEventListener('change', (e) => {
      this.state.colorFilter = e.target.value;
      this.state.page = 1;
      this.renderWishesTable();
    });

    document.getElementById('filter-status')?.addEventListener('change', (e) => {
      this.state.statusFilter = e.target.value;
      this.state.page = 1;
      this.renderWishesTable();
    });

    document.getElementById('filter-sort')?.addEventListener('change', (e) => {
      this.state.sortBy = e.target.value;
      this.state.page = 1;
      this.renderWishesTable();
    });

    // 전체 선택 체크박스
    document.getElementById('select-all-wishes')?.addEventListener('change', (e) => {
      const checked = e.target.checked;
      const pageItems = this.getPagedWishes().items;
      for (const item of pageItems) {
        if (checked) this.state.selectedIds.add(item.id);
        else this.state.selectedIds.delete(item.id);
      }
      this.renderWishesTable();
    });

    // 일괄 작업
    document.getElementById('bulk-hide-btn')?.addEventListener('click', () => {
      this.handleBulkHidden(true);
    });
    document.getElementById('bulk-show-btn')?.addEventListener('click', () => {
      this.handleBulkHidden(false);
    });
    document.getElementById('bulk-delete-btn')?.addEventListener('click', () => {
      this.openDeleteConfirm([...this.state.selectedIds]);
    });
    document.getElementById('bulk-clear-btn')?.addEventListener('click', () => {
      this.state.selectedIds.clear();
      this.renderWishesTable();
    });

    // CSV 내보내기
    document.getElementById('export-csv-btn')?.addEventListener('click', () => {
      this.exportFilteredCsv();
    });

    // 테이블/최근 연등 위임 클릭 핸들러
    document.getElementById('wish-table-body')?.addEventListener('click', (e) => {
      this.handleWishActionClick(e);
    });
    document.getElementById('wish-table-body')?.addEventListener('change', (e) => {
      const cb = e.target.closest('.row-select-cb');
      if (!cb) return;
      const id = cb.dataset.id;
      if (cb.checked) this.state.selectedIds.add(id);
      else this.state.selectedIds.delete(id);
      this.renderBulkBar();
      this.syncSelectAllCheckbox();
    });
    document.getElementById('recent-wishes-list')?.addEventListener('click', (e) => {
      this.handleWishActionClick(e);
    });

    // 실시간 산방 관찰 범위 변경
    document.getElementById('room-range-select')?.addEventListener('change', (e) => {
      this.state.roomRange = Number(e.target.value) || 5;
      this.startRoomMonitoring();
      this.showToast(`제 1~${this.state.roomRange}산방 관찰로 전환했습니다.`);
    });

    document.getElementById('refresh-rooms-btn')?.addEventListener('click', async () => {
      this.startRoomMonitoring();
      this.state.localRooms = await this.service.fetchLocalServerRooms();
      this.renderRoomsPanel();
      this.showToast('실시간 산방 채널을 다시 연결했습니다.');
    });

    // 설정 SQL 복사
    document.getElementById('copy-settings-sql-btn')?.addEventListener('click', () => {
      const sql = document.getElementById('settings-sql-preview')?.textContent || '';
      this.copyText(sql, '관리자 SQL을 클립보드에 복사했습니다.');
    });

    // 연등 수정/등록 모달
    const closeEditor = () => this.closeWishEditor();
    document.getElementById('close-wish-editor-btn')?.addEventListener('click', closeEditor);
    document.getElementById('cancel-wish-editor-btn')?.addEventListener('click', closeEditor);
    document.getElementById('wish-editor-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'wish-editor-backdrop') closeEditor();
    });

    document.getElementById('edit-wish-text')?.addEventListener('input', (e) => {
      const counter = document.getElementById('edit-char-counter');
      if (counter) counter.textContent = `${e.target.value.length} / 200자`;
    });

    document.getElementById('wish-editor-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      await this.handleWishEditorSubmit();
    });

    // 삭제 확인 모달
    const closeDelete = () => this.closeDeleteConfirm();
    document.getElementById('close-confirm-delete-btn')?.addEventListener('click', closeDelete);
    document.getElementById('cancel-confirm-delete-btn')?.addEventListener('click', closeDelete);
    document.getElementById('confirm-delete-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'confirm-delete-backdrop') closeDelete();
    });
    document.getElementById('execute-delete-btn')?.addEventListener('click', async () => {
      await this.executePendingDelete();
    });

    // ESC 모달 닫기
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeWishEditor();
        this.closeDeleteConfirm();
      }
    });
  }

  switchTab(tab) {
    if (!TAB_TITLES[tab]) return;
    this.state.activeTab = tab;

    document.getElementById('topbar-title').textContent = TAB_TITLES[tab];

    document.querySelectorAll('.nav-item, .mobile-tab').forEach((el) => {
      el.classList.toggle('active', el.dataset.tab === tab);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.dataset.panel === tab);
    });

    if (tab === 'overview') this.renderOverviewPanel();
    if (tab === 'analytics') this.renderAnalyticsPanel();
    if (tab === 'wishes') this.renderWishesTable();
    if (tab === 'rooms') this.renderRoomsPanel();
  }

  /* =========================================================================
     렌더링 — 공통 / 프로필 / 설정
     ========================================================================= */
  renderAll() {
    this.renderLiveBadges();
    this.renderOverviewPanel();
    this.renderAnalyticsPanel();
    this.renderWishesTable();
    this.renderRoomsPanel();
  }

  renderAdminProfile() {
    const email = this.state.session?.user?.email || '-';
    const sidebarEmail = document.getElementById('sidebar-admin-email');
    const settingsEmail = document.getElementById('settings-admin-email');
    if (sidebarEmail) sidebarEmail.textContent = email;
    if (settingsEmail) settingsEmail.textContent = email;
  }

  renderSettingsStatic() {
    const email = this.state.session?.user?.email || '';
    const hostEl = document.getElementById('settings-supabase-host');
    const rlsEl = document.getElementById('settings-rls-status');
    const capEl = document.getElementById('settings-room-capacity');
    const sqlEl = document.getElementById('settings-sql-preview');
    const teaDl = document.getElementById('settings-tea-dl');

    if (hostEl) hostEl.textContent = this.service.getSupabaseHost();
    if (rlsEl) {
      rlsEl.innerHTML = this.state.adminCheck?.ok
        ? '<span class="status-pill is-visible">is_sansa_admin() 통과</span>'
        : '<span class="status-pill is-hidden">확인 필요</span>';
    }
    if (capEl) {
      capEl.textContent = `${this.service.getMaxRoomCapacity()}명 (차경루 ${ANYANGRU_CUSHIONS.length}석 + 실내 ${HALL_CUSHIONS.length}석)`;
    }
    if (sqlEl) {
      sqlEl.textContent = buildAdminSetupSql(email);
    }
    if (teaDl) {
      const tiersText = (TEA_SUPPORT_CONFIG.tiers || [])
        .map((t) => `${t.icon} ${t.name} (${t.priceLabel})`)
        .join(' · ');
      teaDl.innerHTML = `
        <div class="info-row">
          <dt>카카오페이 송금 링크</dt>
          <dd>${escapeHtml(TEA_SUPPORT_CONFIG.kakaoPayUrl || '미설정')}</dd>
        </div>
        <div class="info-row">
          <dt>해외 후원 링크</dt>
          <dd>${escapeHtml(TEA_SUPPORT_CONFIG.buyMeATeaUrl || '미설정 (숨김)')}</dd>
        </div>
        <div class="info-row">
          <dt>후원 단계</dt>
          <dd>${escapeHtml(tiersText)}</dd>
        </div>
      `;
    }
  }

  renderLiveBadges() {
    const totalLive = this.state.rooms.reduce((sum, r) => sum + r.count, 0);
    const navWish = document.getElementById('nav-wish-count');
    const navLive = document.getElementById('nav-live-count');
    const liveText = document.getElementById('topbar-live-text');

    if (navWish) navWish.textContent = String(this.state.wishes.length);
    if (navLive) navLive.textContent = String(totalLive);
    if (liveText) {
      const activeRoomCount = this.state.rooms.filter((r) => r.count > 0).length;
      liveText.textContent = `실시간 ${totalLive}명 · 활성 ${activeRoomCount}산방`;
    }
  }

  /* =========================================================================
     렌더링 — TAB 1: 운영 요약
     ========================================================================= */
  renderOverviewPanel() {
    this.renderOverviewKPIs();
    this.renderDailyTrendChart();
    this.renderDistributions();
    this.renderRecentWishes();
  }

  renderOverviewKPIs() {
    const wishes = this.state.wishes;
    const totalWishes = wishes.length;
    const hiddenCount = wishes.filter((w) => w.is_hidden).length;
    const visibleCount = totalWishes - hiddenCount;
    const totalHapjang = wishes.reduce((sum, w) => sum + (Number(w.hapjang) || 0), 0);
    const avgHapjang = totalWishes > 0 ? (totalHapjang / totalWishes).toFixed(1) : '0.0';

    const todayKey = toKstDateKey(new Date().toISOString());
    const last7Set = new Set(getLastNDaysKeys(7).map((d) => d.key));
    let todayCount = 0;
    let weekCount = 0;
    for (const w of wishes) {
      const k = toKstDateKey(w.created_at || w.date);
      if (k === todayKey) todayCount += 1;
      if (last7Set.has(k)) weekCount += 1;
    }

    const totalLive = this.state.rooms.reduce((sum, r) => sum + r.count, 0);
    const activeRooms = this.state.rooms.filter((r) => r.count > 0).length;

    document.getElementById('kpi-live-visitors').textContent = `${totalLive}명`;
    document.getElementById('kpi-live-rooms-sub').textContent =
      `활성 산방 ${activeRooms}곳 · 1~${this.state.roomRange}산방 관찰 중`;

    document.getElementById('kpi-total-wishes').textContent = `${totalWishes.toLocaleString()}개`;
    document.getElementById('kpi-wishes-sub').textContent =
      `공개 ${visibleCount} · 숨김 ${hiddenCount} · 오늘 +${todayCount}`;

    document.getElementById('kpi-total-hapjang').textContent = `${totalHapjang.toLocaleString()}회`;
    document.getElementById('kpi-hapjang-sub').textContent = `연등당 평균 ${avgHapjang}회`;

    document.getElementById('kpi-week-wishes').textContent = `${weekCount.toLocaleString()}개`;
    document.getElementById('kpi-week-sub').textContent =
      `코드 기본 시드 연등 ${INITIAL_WISHES.length}개 별도`;
  }

  renderDailyTrendChart() {
    const wrap = document.getElementById('daily-trend-chart');
    const totalChip = document.getElementById('chart-14d-total');
    if (!wrap) return;

    const days = getLastNDaysKeys(14);
    const counts = new Map(days.map((d) => [d.key, 0]));
    for (const w of this.state.wishes) {
      const k = toKstDateKey(w.created_at || w.date);
      if (counts.has(k)) counts.set(k, counts.get(k) + 1);
    }

    const values = days.map((d) => counts.get(d.key) || 0);
    const maxVal = Math.max(1, ...values);
    const sum14 = values.reduce((a, b) => a + b, 0);
    if (totalChip) totalChip.textContent = `14일 총 ${sum14}건`;

    wrap.innerHTML = days
      .map((d, idx) => {
        const val = values[idx];
        const heightPct = val > 0 ? Math.max(8, Math.round((val / maxVal) * 100)) : 0;
        return `
          <div class="bar-col" title="${d.key}: ${val}건">
            <span class="bar-count">${val > 0 ? val : ''}</span>
            <div class="bar-track">
              <div class="bar-fill ${val === 0 ? 'is-zero' : ''}" style="height: ${heightPct}%"></div>
            </div>
            <span class="bar-date">${d.shortLabel}</span>
          </div>
        `;
      })
      .join('');
  }

  renderDistributions() {
    const tagListEl = document.getElementById('tag-dist-list');
    const colorGridEl = document.getElementById('color-dist-grid');
    const wishes = this.state.wishes;
    const total = wishes.length;

    if (tagListEl) {
      const tagMap = new Map(TAG_LIST.map((t) => [t, 0]));
      for (const w of wishes) {
        const tag = w.tag || '기타';
        tagMap.set(tag, (tagMap.get(tag) || 0) + 1);
      }
      const entries = [...tagMap.entries()].sort((a, b) => b[1] - a[1]);
      tagListEl.innerHTML = entries
        .map(([tag, cnt]) => {
          const pct = total > 0 ? Math.round((cnt / total) * 100) : 0;
          return `
            <div class="dist-row">
              <div class="dist-row-head">
                <span>${escapeHtml(tag)}</span>
                <span>${cnt}건 (${pct}%)</span>
              </div>
              <div class="dist-bar-bg">
                <div class="dist-bar-fill" style="width: ${pct}%"></div>
              </div>
            </div>
          `;
        })
        .join('');
    }

    if (colorGridEl) {
      const colorCounts = { amber: 0, lotus: 0, jade: 0, moon: 0 };
      for (const w of wishes) {
        const c = colorCounts[w.color] !== undefined ? w.color : 'amber';
        colorCounts[c] += 1;
      }
      colorGridEl.innerHTML = Object.entries(COLOR_LABELS)
        .map(([key, label]) => {
          const cnt = colorCounts[key] || 0;
          return `
            <div class="color-stat-pill">
              <span class="color-stat-left">
                <span class="lantern-dot color-${key}"></span>
                <span>${label}</span>
              </span>
              <strong>${cnt}</strong>
            </div>
          `;
        })
        .join('');
    }
  }

  renderRecentWishes() {
    const listEl = document.getElementById('recent-wishes-list');
    if (!listEl) return;

    const recent = this.state.wishes.slice(0, 6);
    if (recent.length === 0) {
      listEl.innerHTML = '<div class="empty-state">아직 Supabase DB에 등록된 소원 연등이 없습니다.</div>';
      return;
    }

    listEl.innerHTML = recent
      .map((w) => {
        const colorKey = COLOR_LABELS[w.color] ? w.color : 'amber';
        const statusPill = w.is_hidden
          ? '<span class="status-pill is-hidden">숨김</span>'
          : '<span class="status-pill is-visible">공개</span>';
        return `
          <div class="recent-wish-item ${w.is_hidden ? 'is-hidden-row' : ''}">
            <div class="recent-wish-top">
              <span class="tag-cell">
                <span class="lantern-dot color-${colorKey}"></span>
                <span>${escapeHtml(getSpaceLabel(w.space))} · ${escapeHtml(w.tag)}</span>
              </span>
              ${statusPill}
            </div>
            <p class="recent-wish-text">${escapeHtml(w.text)}</p>
            <div class="recent-wish-bottom">
              <span>${escapeHtml(w.author)} · 🙏 ${w.hapjang} · ${escapeHtml(w.date || toKstDateKey(w.created_at))}</span>
              <div class="row-actions">
                <button class="icon-action-btn" type="button" data-action="edit" data-id="${escapeHtml(w.id)}">수정</button>
                <button class="icon-action-btn" type="button" data-action="toggle-hide" data-id="${escapeHtml(w.id)}">
                  ${w.is_hidden ? '공개' : '숨김'}
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  /* =========================================================================
     렌더링 — TAB 2: 소원 연등 관리
     ========================================================================= */
  getFilteredWishes() {
    const q = this.state.search.trim().toLowerCase();
    const filtered = this.state.wishes.filter((w) => {
      if (this.state.tagFilter !== 'all' && w.tag !== this.state.tagFilter) return false;
      if (this.state.colorFilter !== 'all' && w.color !== this.state.colorFilter) return false;
      if (this.state.statusFilter === 'visible' && w.is_hidden) return false;
      if (this.state.statusFilter === 'hidden' && !w.is_hidden) return false;
      if (q) {
        const hay = `${w.text || ''} ${w.author || ''} ${w.id || ''} ${w.tag || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (this.state.sortBy === 'oldest') {
      filtered.sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
    } else if (this.state.sortBy === 'hapjang') {
      filtered.sort((a, b) => (b.hapjang || 0) - (a.hapjang || 0));
    } else {
      filtered.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
    }

    return filtered;
  }

  getPagedWishes() {
    const filtered = this.getFilteredWishes();
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / this.state.pageSize));
    if (this.state.page > totalPages) this.state.page = totalPages;
    const start = (this.state.page - 1) * this.state.pageSize;
    return {
      total,
      totalPages,
      items: filtered.slice(start, start + this.state.pageSize)
    };
  }

  renderWishesTable() {
    const tbody = document.getElementById('wish-table-body');
    const summaryEl = document.getElementById('wish-result-summary');
    if (!tbody) return;

    const { total, totalPages, items } = this.getPagedWishes();
    if (summaryEl) {
      summaryEl.textContent = `검색 결과 ${total.toLocaleString()}건 (전체 DB ${this.state.wishes.length.toLocaleString()}건)`;
    }

    if (items.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" class="empty-state">조건에 맞는 소원 연등이 없습니다.</td>
        </tr>
      `;
    } else {
      tbody.innerHTML = items
        .map((w) => {
          const colorKey = COLOR_LABELS[w.color] ? w.color : 'amber';
          const checked = this.state.selectedIds.has(w.id) ? 'checked' : '';
          const timeStr = formatKstTime(w.created_at);
          const wishUrl = `/?wish=${encodeURIComponent(w.id)}`;
          return `
            <tr class="${w.is_hidden ? 'is-hidden-row' : ''}">
              <td class="col-check">
                <input
                  class="row-select-cb"
                  type="checkbox"
                  data-id="${escapeHtml(w.id)}"
                  aria-label="연등 선택"
                  ${checked}
                />
              </td>
              <td class="col-tag">
                <div class="tag-cell">
                  <span class="lantern-dot color-${colorKey}" title="${COLOR_LABELS[colorKey]}"></span>
                  <span>${escapeHtml(w.tag)}</span>
                </div>
                <div class="wish-id-sub">${escapeHtml(getSpaceLabel(w.space))}</div>
              </td>
              <td class="col-text">
                <div class="wish-text-main">${escapeHtml(w.text)}</div>
                <div class="wish-id-sub">${escapeHtml(w.id)}</div>
              </td>
              <td class="col-author">
                <div class="author-main">${escapeHtml(w.author)}</div>
                ${w.owner_hash ? '<span class="owner-key-badge">🔑 주인열쇠 등록</span>' : ''}
              </td>
              <td class="col-hapjang">
                <span class="hapjang-cell">🙏 ${Number(w.hapjang).toLocaleString()}</span>
              </td>
              <td class="col-date">
                <div class="date-main">${escapeHtml(w.date || toKstDateKey(w.created_at))}</div>
                ${timeStr ? `<div class="date-sub">${timeStr} KST</div>` : ''}
              </td>
              <td class="col-status">
                ${
                  w.is_hidden
                    ? '<span class="status-pill is-hidden">숨김됨</span>'
                    : '<span class="status-pill is-visible">공개 중</span>'
                }
              </td>
              <td class="col-actions">
                <div class="row-actions">
                  ${
                    w.is_hidden
                      ? ''
                      : `<a class="icon-action-btn" href="${wishUrl}" target="_blank" rel="noopener noreferrer" title="3D 산사에서 이 연등 보기">3D↗</a>`
                  }
                  <button class="icon-action-btn" type="button" data-action="edit" data-id="${escapeHtml(w.id)}">수정</button>
                  <button class="icon-action-btn" type="button" data-action="toggle-hide" data-id="${escapeHtml(w.id)}">
                    ${w.is_hidden ? '공개' : '숨김'}
                  </button>
                  <button class="icon-action-btn is-danger" type="button" data-action="delete" data-id="${escapeHtml(w.id)}">삭제</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join('');
    }

    this.renderBulkBar();
    this.syncSelectAllCheckbox();
    this.renderPagination(totalPages);
  }

  renderBulkBar() {
    const bar = document.getElementById('bulk-bar');
    const countText = document.getElementById('bulk-count-text');
    const count = this.state.selectedIds.size;
    if (bar) bar.hidden = count === 0;
    if (countText) countText.textContent = `${count}건 선택됨`;
  }

  syncSelectAllCheckbox() {
    const selectAll = document.getElementById('select-all-wishes');
    if (!selectAll) return;
    const items = this.getPagedWishes().items;
    if (items.length === 0) {
      selectAll.checked = false;
      selectAll.indeterminate = false;
      return;
    }
    const selectedOnPage = items.filter((i) => this.state.selectedIds.has(i.id)).length;
    selectAll.checked = selectedOnPage === items.length;
    selectAll.indeterminate = selectedOnPage > 0 && selectedOnPage < items.length;
  }

  renderPagination(totalPages) {
    const el = document.getElementById('wish-pagination');
    if (!el) return;
    if (totalPages <= 1) {
      el.innerHTML = '';
      return;
    }

    const cur = this.state.page;
    const buttons = [];
    buttons.push(
      `<button class="page-btn" type="button" data-page="${cur - 1}" ${cur <= 1 ? 'disabled' : ''}>‹</button>`
    );

    const start = Math.max(1, cur - 2);
    const end = Math.min(totalPages, cur + 2);
    for (let p = start; p <= end; p++) {
      buttons.push(
        `<button class="page-btn ${p === cur ? 'active' : ''}" type="button" data-page="${p}">${p}</button>`
      );
    }

    buttons.push(
      `<button class="page-btn" type="button" data-page="${cur + 1}" ${cur >= totalPages ? 'disabled' : ''}>›</button>`
    );

    el.innerHTML = buttons.join('');
    el.querySelectorAll('[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextPage = Number(btn.dataset.page);
        if (nextPage >= 1 && nextPage <= totalPages) {
          this.state.page = nextPage;
          this.renderWishesTable();
        }
      });
    });
  }

  /* =========================================================================
     연등 액션 (수정 / 숨김 / 삭제 / 등록 / CSV)
     ========================================================================= */
  async handleWishActionClick(e) {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const wish = this.state.wishes.find((w) => w.id === id);
    if (!wish) return;

    if (action === 'edit') {
      this.openWishEditor(wish);
    } else if (action === 'toggle-hide') {
      btn.disabled = true;
      try {
        const updated = await this.service.updateWish(wish.id, {
          is_hidden: !wish.is_hidden
        });
        this.replaceLocalWish(updated);
        this.renderAll();
        this.showToast(
          updated.is_hidden
            ? `🙈 '${updated.author}'님의 연등을 숨김 처리했습니다.`
            : `👁️ '${updated.author}'님의 연등을 다시 공개했습니다.`
        );
      } catch (err) {
        this.showToast(err?.message || '상태 변경에 실패했습니다.', { isError: true });
      } finally {
        btn.disabled = false;
      }
    } else if (action === 'delete') {
      this.openDeleteConfirm([wish.id]);
    }
  }

  replaceLocalWish(updated) {
    const idx = this.state.wishes.findIndex((w) => w.id === updated.id);
    if (idx >= 0) {
      this.state.wishes[idx] = { ...this.state.wishes[idx], ...updated };
    } else {
      this.state.wishes.unshift(updated);
    }
  }

  openWishEditor(wish) {
    const backdrop = document.getElementById('wish-editor-backdrop');
    const titleEl = document.getElementById('wish-editor-title');
    const idInput = document.getElementById('edit-wish-id');
    const spaceInput = document.getElementById('edit-wish-space');
    const authorInput = document.getElementById('edit-wish-author');
    const tagInput = document.getElementById('edit-wish-tag');
    const colorInput = document.getElementById('edit-wish-color');
    const hapjangInput = document.getElementById('edit-wish-hapjang');
    const textInput = document.getElementById('edit-wish-text');
    const hiddenInput = document.getElementById('edit-wish-hidden');
    const counter = document.getElementById('edit-char-counter');

    if (wish) {
      titleEl.textContent = '소원 연등 수정';
      idInput.value = wish.id;
      if (spaceInput) spaceInput.value = wish.space === 'sowonjeong' ? 'sowonjeong' : 'cheongpungsa';
      authorInput.value = wish.author || '';
      tagInput.value = TAG_LIST.includes(wish.tag) ? wish.tag : TAG_LIST[0];
      colorInput.value = COLOR_LABELS[wish.color] ? wish.color : 'amber';
      hapjangInput.value = String(wish.hapjang || 1);
      textInput.value = wish.text || '';
      hiddenInput.checked = Boolean(wish.is_hidden);
    } else {
      titleEl.textContent = '관리자 소원 연등 직접 등록';
      idInput.value = '';
      if (spaceInput) spaceInput.value = 'cheongpungsa';
      authorInput.value = '청풍사 지기';
      tagInput.value = '마음 평안';
      colorInput.value = 'amber';
      hapjangInput.value = '1';
      textInput.value = '';
      hiddenInput.checked = false;
    }

    if (counter) counter.textContent = `${textInput.value.length} / 200자`;
    backdrop.hidden = false;
    setTimeout(() => textInput.focus(), 60);
  }

  closeWishEditor() {
    const backdrop = document.getElementById('wish-editor-backdrop');
    if (backdrop) backdrop.hidden = true;
  }

  async handleWishEditorSubmit() {
    const saveBtn = document.getElementById('save-wish-editor-btn');
    const id = document.getElementById('edit-wish-id').value.trim();
    const payload = {
      space: document.getElementById('edit-wish-space')?.value || 'cheongpungsa',
      author: document.getElementById('edit-wish-author').value.trim(),
      tag: document.getElementById('edit-wish-tag').value,
      color: document.getElementById('edit-wish-color').value,
      hapjang: Number(document.getElementById('edit-wish-hapjang').value) || 1,
      text: document.getElementById('edit-wish-text').value.trim(),
      is_hidden: document.getElementById('edit-wish-hidden').checked
    };

    if (!payload.text) {
      this.showToast('소원 글귀를 입력해 주세요.', { isError: true });
      return;
    }

    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = '저장 중...';
    }

    try {
      if (id) {
        const updated = await this.service.updateWish(id, payload);
        this.replaceLocalWish(updated);
        this.showToast('연등 정보가 수정되었습니다.');
      } else {
        const created = await this.service.createWish(payload);
        this.state.wishes.unshift(created);
        this.showToast(`새 소원 연등이 ${getSpaceLabel(created.space)}에 등록되었습니다.`);
      }
      this.closeWishEditor();
      this.renderAll();
    } catch (err) {
      this.showToast(err?.message || '저장에 실패했습니다.', { isError: true });
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = '저장하기';
      }
    }
  }

  async handleBulkHidden(isHidden) {
    const ids = [...this.state.selectedIds];
    if (ids.length === 0) return;

    try {
      const updatedList = await this.service.setHiddenBulk(ids, isHidden);
      for (const item of updatedList) {
        this.replaceLocalWish(item);
      }
      this.state.selectedIds.clear();
      this.renderAll();
      this.showToast(
        isHidden
          ? `🙈 선택한 ${updatedList.length}건의 연등을 숨김 처리했습니다.`
          : `👁️ 선택한 ${updatedList.length}건의 연등을 다시 공개했습니다.`
      );
    } catch (err) {
      this.showToast(err?.message || '일괄 상태 변경에 실패했습니다.', { isError: true });
    }
  }

  openDeleteConfirm(ids) {
    const validIds = ids.filter(Boolean);
    if (validIds.length === 0) return;
    this.state.pendingDeleteIds = validIds;

    const descEl = document.getElementById('confirm-delete-desc');
    const previewEl = document.getElementById('confirm-delete-preview');
    const targets = this.state.wishes.filter((w) => validIds.includes(w.id));

    descEl.textContent =
      targets.length === 1
        ? '이 소원 연등을 DB에서 영구 삭제합니다. 현재 접속 중인 방문자 화면에서도 즉시 내려집니다.'
        : `선택한 ${targets.length}건의 소원 연등을 DB에서 영구 삭제합니다. 삭제 후에는 복구할 수 없습니다.`;

    previewEl.innerHTML = targets
      .slice(0, 5)
      .map(
        (w) =>
          `<div>• <strong>${escapeHtml(w.author)}</strong>: ${escapeHtml(
            w.text.length > 52 ? `${w.text.slice(0, 52)}…` : w.text
          )}</div>`
      )
      .join('') + (targets.length > 5 ? `<div>… 외 ${targets.length - 5}건</div>` : '');

    document.getElementById('confirm-delete-backdrop').hidden = false;
  }

  closeDeleteConfirm() {
    this.state.pendingDeleteIds = [];
    document.getElementById('confirm-delete-backdrop').hidden = true;
  }

  async executePendingDelete() {
    const ids = [...this.state.pendingDeleteIds];
    if (ids.length === 0) return;
    const btn = document.getElementById('execute-delete-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '삭제 중...';
    }

    try {
      const deletedIds = await this.service.deleteWishes(ids);
      const deletedSet = new Set(deletedIds);
      this.state.wishes = this.state.wishes.filter((w) => !deletedSet.has(w.id));
      for (const id of deletedIds) {
        this.state.selectedIds.delete(id);
      }
      this.closeDeleteConfirm();
      this.renderAll();
      this.showToast(`🗑️ ${deletedIds.length}건의 소원 연등을 영구 삭제했습니다.`);
    } catch (err) {
      this.showToast(err?.message || '삭제에 실패했습니다.', { isError: true });
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '영구 삭제';
      }
    }
  }

  exportFilteredCsv() {
    const rows = this.getFilteredWishes();
    if (rows.length === 0) {
      this.showToast('내보낼 연등 데이터가 없습니다.', { isError: true });
      return;
    }

    const csvEscape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const headers = ['ID', '위치', '등록일', '작성자', '갈래', '빛깔', '합장수', '상태', '소원글귀'];
    const lines = [
      headers.map(csvEscape).join(','),
      ...rows.map((w) =>
        [
          w.id,
          getSpaceLabel(w.space),
          w.date || toKstDateKey(w.created_at),
          w.author,
          w.tag,
          COLOR_LABELS[w.color] || w.color,
          w.hapjang,
          w.is_hidden ? '숨김' : '공개',
          w.text
        ]
          .map(csvEscape)
          .join(',')
      )
    ];

    // Excel 한글 호환용 UTF-8 BOM 포함
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `theforestay-wishes-${toKstDateKey(new Date().toISOString())}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    this.showToast(`⬇️ ${rows.length}건의 소원 연등을 CSV로 저장했습니다.`);
  }

  /* =========================================================================
     렌더링 — TAB 3: 실시간 산방 현황
     ========================================================================= */
  renderRoomsPanel() {
    const grid = document.getElementById('rooms-grid');
    if (!grid) return;

    if (this.state.rooms.length === 0) {
      grid.innerHTML = '<div class="panel-card empty-state">실시간 산방 채널에 연결하는 중입니다...</div>';
    } else {
      grid.innerHTML = this.state.rooms
        .map((room) => {
          const pct = Math.min(100, Math.round((room.count / room.maxCapacity) * 100));
          const statusLabel =
            room.status === 'live'
              ? 'Live'
              : room.status === 'connecting'
                ? '연결 중'
                : '오류';

          const visitorRows =
            room.visitors.length === 0
              ? '<p class="room-empty-note">현재 머무는 나그네가 없습니다.</p>'
              : `<div class="visitor-list">${room.visitors
                  .map((v) => {
                    const palette =
                      WANDERER_PALETTES[Math.abs(Number(v.paletteIdx) || 0) % WANDERER_PALETTES.length] ||
                      WANDERER_PALETTES[0];
                    let postureLabel = '산사 산책 중';
                    if (Number.isInteger(v.seatIndex)) {
                      postureLabel = `차경루 명상 · #${v.seatIndex + 1}방석`;
                    } else if (Number.isInteger(v.hallSeatIndex)) {
                      postureLabel = `청풍사 실내 · #${v.hallSeatIndex + 1}방석`;
                    } else if (v.posture === 'kneel') {
                      postureLabel = '좌선 명상 중';
                    }
                    const dur = formatDurationSince(v.joinedAt);
                    return `
                      <div class="visitor-row">
                        <div class="visitor-left">
                          <span class="robe-dot" style="background:${escapeHtml(palette.orbHex)}" title="${escapeHtml(palette.label)}"></span>
                          <span class="visitor-name">${escapeHtml(v.name || '산사 나그네')}</span>
                        </div>
                        <span class="visitor-state">${escapeHtml(postureLabel)}${dur ? ` · ${dur}` : ''}</span>
                      </div>
                    `;
                  })
                  .join('')}</div>`;

          return `
            <article class="room-card ${room.count > 0 ? 'has-visitors' : ''}">
              <div class="room-card-head">
                <h3 class="room-card-title">청풍명월 제 ${room.roomId}산방</h3>
                <span class="${room.count > 0 ? 'chip-live' : 'chip-muted'}">${room.count} / ${room.maxCapacity}명</span>
              </div>
              <div class="room-progress-bg">
                <div class="room-progress-fill" style="width: ${pct}%"></div>
              </div>
              ${visitorRows}
              <div class="room-card-foot">
                <span>채널 상태: ${statusLabel}</span>
                <a class="back-site-link" href="/?room=${room.roomId}" target="_blank" rel="noopener noreferrer">
                  제 ${room.roomId}산방 열기 ↗
                </a>
              </div>
            </article>
          `;
        })
        .join('');
    }

    // 로컬 멀티플레이 서버 카드
    const localCard = document.getElementById('local-server-card');
    const localTotal = document.getElementById('local-server-total');
    const localList = document.getElementById('local-rooms-list');
    if (localCard && this.state.localRooms) {
      localCard.hidden = false;
      if (localTotal) localTotal.textContent = `${this.state.localRooms.totalOnlineVisitors || 0}명`;
      if (localList) {
        localList.innerHTML = (this.state.localRooms.rooms || [])
          .map(
            (r) =>
              `<span class="chip-muted">로컬 제 ${r.roomId}산방: ${r.count} / ${r.maxCapacity}명</span>`
          )
          .join('');
      }
    } else if (localCard) {
      localCard.hidden = true;
    }
  }

  /* =========================================================================
     렌더링 — TAB: 통계 분석 (Analytics)
     ========================================================================= */
  getAnalyticsRangeDays() {
    if (this.state.statsRange === '7d') return 7;
    if (this.state.statsRange === '14d') return 14;
    if (this.state.statsRange === '30d') return 30;
    return null; // 'all'
  }

  getAnalyticsFilteredData() {
    const days = this.getAnalyticsRangeDays();
    let dayKeys = null;
    let allowedDaySet = null;

    if (days) {
      dayKeys = getLastNDaysKeys(days);
      allowedDaySet = new Set(dayKeys.map((d) => d.key));
    }

    const events = allowedDaySet
      ? this.state.events.filter((ev) => allowedDaySet.has(toKstDateKey(ev.created_at)))
      : [...this.state.events];

    const wishes = allowedDaySet
      ? this.state.wishes.filter((w) => allowedDaySet.has(toKstDateKey(w.created_at || w.date)))
      : [...this.state.wishes];

    if (!dayKeys) {
      // 'all' 기간: 최근 30일 또는 최초 기록일부터 최대 30일 버킷으로 표시
      dayKeys = getLastNDaysKeys(30);
    }

    return { days, dayKeys, events, wishes };
  }

  renderAnalyticsPanel() {
    const noticeEl = document.getElementById('analytics-events-notice');
    const subtitleEl = document.getElementById('analytics-range-subtitle');
    const { days, dayKeys, events, wishes } = this.getAnalyticsFilteredData();

    const rangeLabel = days ? `최근 ${days}일 (KST)` : '전체 누적 기간';
    if (subtitleEl) {
      subtitleEl.textContent = `${rangeLabel} 기준 · 운영 도메인 접속 시 익명 세션 단위로 자동 집계됩니다.`;
    }

    if (noticeEl) {
      if (!this.state.eventsTableReady) {
        noticeEl.hidden = false;
        noticeEl.textContent =
          '⚠️ Supabase에 site_events 테이블이 아직 생성되지 않았습니다. 설정 · SQL 가이드의 SQL을 실행하면 방문·이용 통계가 자동 집계됩니다.';
      } else if (this.state.events.length === 0) {
        noticeEl.hidden = false;
        noticeEl.textContent =
          '🌱 방문·이용 통계 집계가 준비되었습니다. 운영 사이트(theforestay.vercel.app)에 방문자가 들어오면 실시간으로 누적되며, 아래 소원 연등 심층 통계는 현재 DB 데이터로 즉시 표시됩니다.';
      } else {
        noticeEl.hidden = true;
      }
    }

    // 1. KPI 집계
    const visitEvents = events.filter((e) => e.event_type === 'visit');
    const uniqueVisitSessions = new Set(visitEvents.map((e) => e.session_id));
    const totalVisits = uniqueVisitSessions.size;
    const todayKey = toKstDateKey(new Date().toISOString());
    const todayVisits = new Set(
      visitEvents.filter((e) => toKstDateKey(e.created_at) === todayKey).map((e) => e.session_id)
    ).size;
    const avgDailyVisits = days ? (totalVisits / days).toFixed(1) : (totalVisits / Math.max(1, dayKeys.length)).toFixed(1);

    const actionCounts = {
      meditate: 0,
      bow: 0,
      bell: 0,
      wish_create: 0,
      hapjang: 0,
      tea_open: 0,
      tea_click: 0
    };
    for (const ev of events) {
      if (actionCounts[ev.event_type] !== undefined) {
        actionCounts[ev.event_type] += 1;
      }
    }
    const healingTotal =
      actionCounts.meditate + actionCounts.bow + actionCounts.bell + actionCounts.hapjang;

    const sowonCount = wishes.filter((w) => w.space === 'sowonjeong').length;
    const chagyeongCount = wishes.length - sowonCount;
    const wishHapjangSum = wishes.reduce((sum, w) => sum + (Number(w.hapjang) || 0), 0);
    const avgWishHapjang = wishes.length > 0 ? (wishHapjangSum / wishes.length).toFixed(1) : '0.0';

    const teaConv =
      actionCounts.tea_open > 0
        ? Math.round((actionCounts.tea_click / actionCounts.tea_open) * 100)
        : 0;

    document.getElementById('stat-visits').textContent = `${totalVisits.toLocaleString()}명`;
    document.getElementById('stat-visits-sub').textContent =
      `오늘 ${todayVisits}명 · 일평균 ${avgDailyVisits}명`;

    document.getElementById('stat-interactions').textContent = `${healingTotal.toLocaleString()}회`;
    document.getElementById('stat-interactions-sub').textContent =
      `명상 ${actionCounts.meditate} · 합장 ${actionCounts.bow + actionCounts.hapjang} · 풍경종 ${actionCounts.bell}`;

    document.getElementById('stat-wishes').textContent = `${wishes.length.toLocaleString()}개`;
    document.getElementById('stat-wishes-sub').textContent =
      `차경루 ${chagyeongCount} · 소원정 ${sowonCount} · 평균 합장 ${avgWishHapjang}`;

    document.getElementById('stat-tea').textContent = `${actionCounts.tea_open.toLocaleString()}회`;
    document.getElementById('stat-tea-sub').textContent =
      `송금 클릭 ${actionCounts.tea_click}회 (전환율 ${teaConv}%)`;

    // 2. 차트 및 상세 섹션 렌더링
    this.renderAnalyticsDailyChart(dayKeys, visitEvents, wishes);
    this.renderAnalyticsHourlyChart(visitEvents);
    this.renderAnalyticsDevices(visitEvents);
    this.renderAnalyticsReferrers(visitEvents);
    this.renderAnalyticsActions(actionCounts, totalVisits);
    this.renderAnalyticsSpaceAndWeekday(wishes);
    this.renderAnalyticsTagTable(wishes);
    this.renderAnalyticsTopWishes(wishes);
  }

  renderAnalyticsDailyChart(dayKeys, visitEvents, wishes) {
    const wrap = document.getElementById('analytics-daily-chart');
    if (!wrap) return;

    const visitMap = new Map(dayKeys.map((d) => [d.key, new Set()]));
    const wishMap = new Map(dayKeys.map((d) => [d.key, 0]));

    for (const ev of visitEvents) {
      const k = toKstDateKey(ev.created_at);
      if (visitMap.has(k)) visitMap.get(k).add(ev.session_id);
    }
    for (const w of wishes) {
      const k = toKstDateKey(w.created_at || w.date);
      if (wishMap.has(k)) wishMap.set(k, wishMap.get(k) + 1);
    }

    const visitVals = dayKeys.map((d) => visitMap.get(d.key).size);
    const wishVals = dayKeys.map((d) => wishMap.get(d.key));
    const maxVal = Math.max(1, ...visitVals, ...wishVals);

    const step = dayKeys.length > 16 ? 3 : dayKeys.length > 10 ? 2 : 1;
    wrap.style.gridTemplateColumns = `repeat(${dayKeys.length}, minmax(16px, 1fr))`;

    wrap.innerHTML = dayKeys
      .map((d, i) => {
        const v = visitVals[i];
        const w = wishVals[i];
        const vPct = v > 0 ? Math.max(7, Math.round((v / maxVal) * 100)) : 0;
        const wPct = w > 0 ? Math.max(7, Math.round((w / maxVal) * 100)) : 0;
        const showLabel = i === 0 || i === dayKeys.length - 1 || i % step === 0;
        return `
          <div class="dual-col" title="${d.key} · 방문 ${v}명 / 신규 연등 ${w}건">
            <div class="dual-bars">
              <div class="dual-track">
                <div class="${v > 0 ? 'dual-fill-visit' : 'dual-fill-zero'}" style="height: ${vPct}%"></div>
              </div>
              <div class="dual-track">
                <div class="${w > 0 ? 'dual-fill-wish' : 'dual-fill-zero'}" style="height: ${wPct}%"></div>
              </div>
            </div>
            <span class="bar-date">${showLabel ? d.shortLabel : ''}</span>
          </div>
        `;
      })
      .join('');
  }

  renderAnalyticsHourlyChart(visitEvents) {
    const wrap = document.getElementById('analytics-hourly-chart');
    const peakEl = document.getElementById('stat-peak-hour');
    if (!wrap) return;

    const hours = new Array(24).fill(0);
    for (const ev of visitEvents) {
      const d = new Date(ev.created_at);
      if (Number.isNaN(d.getTime())) continue;
      const kstHour = new Date(d.getTime() + 9 * 60 * 60 * 1000).getUTCHours();
      hours[kstHour] += 1;
    }

    const maxHourVal = Math.max(...hours);
    const peakIdx = maxHourVal > 0 ? hours.indexOf(maxHourVal) : -1;
    if (peakEl) {
      peakEl.textContent =
        peakIdx >= 0 ? `피크 ${String(peakIdx).padStart(2, '0')}시 (${maxHourVal}건)` : '데이터 대기 중';
    }

    const denom = Math.max(1, maxHourVal);
    wrap.innerHTML = hours
      .map((cnt, hr) => {
        const pct = cnt > 0 ? Math.max(8, Math.round((cnt / denom) * 100)) : 0;
        const cls = cnt === 0 ? 'hour-fill is-zero' : hr === peakIdx ? 'hour-fill is-peak' : 'hour-fill';
        const label = hr % 3 === 0 ? `${hr}` : '';
        return `
          <div class="hour-col" title="${String(hr).padStart(2, '0')}시: ${cnt}회 방문">
            <div class="hour-track">
              <div class="${cls}" style="height: ${pct}%"></div>
            </div>
            <span class="hour-label">${label}</span>
          </div>
        `;
      })
      .join('');
  }

  renderAnalyticsDevices(visitEvents) {
    const box = document.getElementById('analytics-device-box');
    if (!box) return;

    const sessionDevice = new Map();
    for (const ev of visitEvents) {
      if (!sessionDevice.has(ev.session_id)) {
        sessionDevice.set(ev.session_id, ev.device_type === 'mobile' ? 'mobile' : 'desktop');
      }
    }

    let desktop = 0;
    let mobile = 0;
    for (const dev of sessionDevice.values()) {
      if (dev === 'mobile') mobile += 1;
      else desktop += 1;
    }

    const total = desktop + mobile;
    const desktopPct = total > 0 ? Math.round((desktop / total) * 100) : 50;
    const mobilePct = total > 0 ? 100 - desktopPct : 50;

    box.innerHTML = `
      <div class="split-bar-track" aria-label="기기 비율">
        <div class="split-seg-primary" style="width: ${total > 0 ? desktopPct : 0}%"></div>
        <div class="split-seg-secondary" style="width: ${total > 0 ? mobilePct : 0}%"></div>
      </div>
      <div class="split-legend-grid">
        <div class="split-stat-card">
          <span class="split-stat-label"><span class="legend-dot dot-visit"></span>PC 데스크톱</span>
          <span class="split-stat-val">${desktop.toLocaleString()}명</span>
          <span class="split-stat-pct">${total > 0 ? `${desktopPct}%` : '대기 중'}</span>
        </div>
        <div class="split-stat-card">
          <span class="split-stat-label"><span class="legend-dot dot-wish"></span>모바일 · 태블릿</span>
          <span class="split-stat-val">${mobile.toLocaleString()}명</span>
          <span class="split-stat-pct">${total > 0 ? `${mobilePct}%` : '대기 중'}</span>
        </div>
      </div>
    `;
  }

  renderAnalyticsReferrers(visitEvents) {
    const listEl = document.getElementById('analytics-referrer-list');
    if (!listEl) return;

    const sessionRef = new Map();
    for (const ev of visitEvents) {
      if (!sessionRef.has(ev.session_id)) {
        sessionRef.set(ev.session_id, ev.referrer_host || 'direct');
      }
    }

    if (sessionRef.size === 0) {
      listEl.innerHTML = '<p class="room-empty-note">방문 기록이 쌓이면 유입 도메인 및 UTM 채널이 표시됩니다.</p>';
      return;
    }

    const counts = new Map();
    for (const ref of sessionRef.values()) {
      counts.set(ref, (counts.get(ref) || 0) + 1);
    }

    const total = sessionRef.size;
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

    listEl.innerHTML = top
      .map(([host, cnt]) => {
        const label = host === 'direct' ? '직접 방문 / 북마크' : host;
        const pct = Math.round((cnt / total) * 100);
        return `
          <div class="dist-row">
            <div class="dist-row-head">
              <span>${escapeHtml(label)}</span>
              <span>${cnt}명 (${pct}%)</span>
            </div>
            <div class="dist-bar-bg">
              <div class="dist-bar-fill is-blue" style="width: ${pct}%"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  renderAnalyticsActions(actionCounts, totalVisits) {
    const listEl = document.getElementById('analytics-action-list');
    if (!listEl) return;

    const entries = Object.entries(ACTION_EVENT_LABELS).map(([key, meta]) => ({
      key,
      label: `${meta.icon} ${meta.label}`,
      count: actionCounts[key] || 0
    }));

    const maxCnt = Math.max(1, ...entries.map((e) => e.count));
    listEl.innerHTML = entries
      .map((item) => {
        const widthPct = item.count > 0 ? Math.max(6, Math.round((item.count / maxCnt) * 100)) : 0;
        const rateText =
          totalVisits > 0 && item.count > 0
            ? ` · 방문대비 ${Math.round((item.count / totalVisits) * 100)}%`
            : '';
        return `
          <div class="dist-row">
            <div class="dist-row-head">
              <span>${item.label}</span>
              <span>${item.count.toLocaleString()}회${rateText}</span>
            </div>
            <div class="dist-bar-bg">
              <div class="dist-bar-fill is-jade" style="width: ${widthPct}%"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  renderAnalyticsSpaceAndWeekday(wishes) {
    const spaceBox = document.getElementById('analytics-space-box');
    const weekdayWrap = document.getElementById('analytics-weekday-chart');

    if (spaceBox) {
      const sowon = wishes.filter((w) => w.space === 'sowonjeong').length;
      const chagyeong = wishes.length - sowon;
      const total = wishes.length;
      const chPct = total > 0 ? Math.round((chagyeong / total) * 100) : 0;
      const swPct = total > 0 ? 100 - chPct : 0;

      spaceBox.innerHTML = `
        <div class="split-bar-track">
          <div class="split-seg-secondary" style="width: ${chPct}%"></div>
          <div class="split-seg-primary" style="width: ${swPct}%"></div>
        </div>
        <div class="split-legend-grid">
          <div class="split-stat-card">
            <span class="split-stat-label"><span class="legend-dot dot-wish"></span>차경루 처마</span>
            <span class="split-stat-val">${chagyeong.toLocaleString()}개</span>
            <span class="split-stat-pct">${total > 0 ? `${chPct}%` : '0%'}</span>
          </div>
          <div class="split-stat-card">
            <span class="split-stat-label"><span class="legend-dot dot-visit"></span>소원정</span>
            <span class="split-stat-val">${sowon.toLocaleString()}개</span>
            <span class="split-stat-pct">${total > 0 ? `${swPct}%` : '0%'}</span>
          </div>
        </div>
      `;
    }

    if (weekdayWrap) {
      const counts = new Array(7).fill(0); // 0=월 .. 6=일
      for (const w of wishes) {
        const key = toKstDateKey(w.created_at || w.date);
        if (!key) continue;
        const d = new Date(`${key}T00:00:00Z`);
        if (Number.isNaN(d.getTime())) continue;
        const jsDay = d.getUTCDay(); // 0=일, 1=월 ... 6=토
        const monIdx = (jsDay + 6) % 7;
        counts[monIdx] += 1;
      }

      const maxVal = Math.max(1, ...counts);
      weekdayWrap.innerHTML = WEEKDAY_LABELS.map((label, idx) => {
        const val = counts[idx];
        const pct = val > 0 ? Math.max(10, Math.round((val / maxVal) * 100)) : 0;
        return `
          <div class="bar-col" title="${label}요일: ${val}건">
            <span class="bar-count">${val > 0 ? val : ''}</span>
            <div class="bar-track">
              <div class="bar-fill ${val === 0 ? 'is-zero' : ''}" style="height: ${pct}%"></div>
            </div>
            <span class="bar-date">${label}</span>
          </div>
        `;
      }).join('');
    }
  }

  renderAnalyticsTagTable(wishes) {
    const tbody = document.getElementById('analytics-tag-tbody');
    if (!tbody) return;

    const map = new Map(TAG_LIST.map((tag) => [tag, { count: 0, hapjang: 0 }]));
    for (const w of wishes) {
      const tag = w.tag || '기타';
      if (!map.has(tag)) map.set(tag, { count: 0, hapjang: 0 });
      const rec = map.get(tag);
      rec.count += 1;
      rec.hapjang += Number(w.hapjang) || 0;
    }

    const total = wishes.length;
    const rows = [...map.entries()].sort((a, b) => b[1].count - a[1].count || b[1].hapjang - a[1].hapjang);

    tbody.innerHTML = rows
      .map(([tag, rec]) => {
        const pct = total > 0 ? Math.round((rec.count / total) * 100) : 0;
        const avg = rec.count > 0 ? (rec.hapjang / rec.count).toFixed(1) : '0.0';
        return `
          <tr>
            <td><strong>${escapeHtml(tag)}</strong></td>
            <td class="num">${rec.count.toLocaleString()}</td>
            <td class="num">${pct}%</td>
            <td class="num">${rec.hapjang.toLocaleString()}</td>
            <td class="num">${avg}</td>
          </tr>
        `;
      })
      .join('');
  }

  renderAnalyticsTopWishes(wishes) {
    const listEl = document.getElementById('analytics-top-wishes');
    if (!listEl) return;

    const top5 = wishes
      .filter((w) => !w.is_hidden)
      .sort((a, b) => (b.hapjang || 0) - (a.hapjang || 0) || new Date(b.created_at || 0) - new Date(a.created_at || 0))
      .slice(0, 5);

    if (top5.length === 0) {
      listEl.innerHTML = '<div class="empty-state">선택한 기간에 공개된 소원 연등이 없습니다.</div>';
      return;
    }

    listEl.innerHTML = top5
      .map((w, idx) => {
        const rank = idx + 1;
        const colorKey = COLOR_LABELS[w.color] ? w.color : 'amber';
        const wishUrl = `/?wish=${encodeURIComponent(w.id)}`;
        return `
          <div class="top-wish-row">
            <span class="rank-badge ${rank <= 3 ? `rank-${rank}` : ''}">${rank}</span>
            <div class="top-wish-body">
              <div class="top-wish-meta">
                <span class="lantern-dot color-${colorKey}"></span>
                <span>${escapeHtml(getSpaceLabel(w.space))}</span>
                <span>·</span>
                <span>${escapeHtml(w.tag)}</span>
                <span>·</span>
                <strong>${escapeHtml(w.author)}</strong>
                <span>·</span>
                <span>${escapeHtml(w.date || toKstDateKey(w.created_at))}</span>
              </div>
              <p class="top-wish-quote">${escapeHtml(w.text)}</p>
            </div>
            <div class="top-wish-right">
              <span class="hapjang-cell">🙏 ${Number(w.hapjang).toLocaleString()}</span>
              <a class="icon-action-btn" href="${wishUrl}" target="_blank" rel="noopener noreferrer">3D↗</a>
            </div>
          </div>
        `;
      })
      .join('');
  }

  exportAnalyticsCsv() {
    const { dayKeys, events, wishes } = this.getAnalyticsFilteredData();
    const daily = new Map(
      dayKeys.map((d) => [
        d.key,
        {
          date: d.key,
          visitSessions: new Set(),
          meditate: 0,
          bow: 0,
          bell: 0,
          hapjang: 0,
          teaOpen: 0,
          teaClick: 0,
          newWishes: 0
        }
      ])
    );

    for (const ev of events) {
      const k = toKstDateKey(ev.created_at);
      const rec = daily.get(k);
      if (!rec) continue;
      if (ev.event_type === 'visit') rec.visitSessions.add(ev.session_id);
      else if (ev.event_type === 'meditate') rec.meditate += 1;
      else if (ev.event_type === 'bow') rec.bow += 1;
      else if (ev.event_type === 'bell') rec.bell += 1;
      else if (ev.event_type === 'hapjang') rec.hapjang += 1;
      else if (ev.event_type === 'tea_open') rec.teaOpen += 1;
      else if (ev.event_type === 'tea_click') rec.teaClick += 1;
    }

    for (const w of wishes) {
      const k = toKstDateKey(w.created_at || w.date);
      const rec = daily.get(k);
      if (rec) rec.newWishes += 1;
    }

    const csvEscape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const headers = ['날짜(KST)', '방문세션', '신규연등', '명상하기', '합장인사', '연등합장', '풍경종', '후원열람', '후원클릭'];
    const lines = [
      headers.map(csvEscape).join(','),
      ...[...daily.values()].map((r) =>
        [
          r.date,
          r.visitSessions.size,
          r.newWishes,
          r.meditate,
          r.bow,
          r.hapjang,
          r.bell,
          r.teaOpen,
          r.teaClick
        ]
          .map(csvEscape)
          .join(',')
      )
    ];

    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `theforestay-analytics-${this.state.statsRange}-${toKstDateKey(new Date().toISOString())}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    this.showToast('⬇️ 일별 산사 이용 통계 CSV를 저장했습니다.');
  }

  /* =========================================================================
     유틸리티 (복사 · 토스트)
     ========================================================================= */
  async copyText(text, successMsg) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        this.showToast(successMsg);
        return;
      }
    } catch {
      // fallback
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      this.showToast(successMsg);
    } catch {
      this.showToast('복사에 실패했습니다. 직접 선택해 복사해 주세요.', { isError: true });
    }
  }

  showToast(message, { isError = false } = {}) {
    const el = document.getElementById('admin-toast');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('is-error', isError);
    el.classList.add('show');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, 3400);
  }
}

const app = new AdminApp();
app.start();
