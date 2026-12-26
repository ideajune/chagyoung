/**
 * AnalyticsTracker — 청풍명월 차경루 초경량 익명 방문·이용 통계 기록기
 *
 * - 개인 식별 정보(IP·계정·쿠키)를 수집하지 않고 sessionStorage 기반 익명 세션 ID만 사용합니다.
 * - Supabase PostgREST(/rest/v1/site_events)로 비동기 전송하며, 실패 시 조용히 무시하여 3D 체험을 방해하지 않습니다.
 */

import { NETWORK_CONFIG } from '../config/networkConfig.js';

const SID_KEY = 'cheongpungsa_analytics_sid_v1';
const VISITED_KEY = 'cheongpungsa_analytics_visited_v1';
const ALLOWED_EVENTS = new Set([
  'visit',
  'meditate',
  'bow',
  'bell',
  'wish_create',
  'hapjang',
  'tea_open',
  'tea_click'
]);

function getOrCreateSessionId() {
  try {
    const existing = sessionStorage.getItem(SID_KEY);
    if (existing && existing.length >= 6) return existing;
    const sid =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `s-${crypto.randomUUID().slice(0, 14)}`
        : `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(SID_KEY, sid);
    return sid;
  } catch {
    return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

function detectDeviceType() {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|KakaoTalk/i.test(ua)) return 'mobile';
  if (navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua)) return 'mobile';
  if (typeof window !== 'undefined' && window.innerWidth <= 820) return 'mobile';
  return 'desktop';
}

function detectReferrerHost() {
  try {
    const params = new URLSearchParams(window.location.search);
    const utmSource = (params.get('utm_source') || '').trim().toLowerCase().slice(0, 48);
    if (utmSource) return `utm:${utmSource}`;

    const ref = document.referrer || '';
    if (!ref) return 'direct';
    const refHost = new URL(ref).hostname.toLowerCase().replace(/^www\./, '');
    const selfHost = window.location.hostname.toLowerCase().replace(/^www\./, '');
    if (!refHost || refHost === selfHost) return 'direct';
    return refHost.slice(0, 120);
  } catch {
    return 'direct';
  }
}

function shouldTrackEnvironment() {
  try {
    if (!NETWORK_CONFIG.supabaseUrl || !NETWORK_CONFIG.supabaseAnonKey) return false;
    const host = window.location.hostname.toLowerCase();
    const forceTrack = new URLSearchParams(window.location.search).get('track') === '1';
    if (!forceTrack && (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

class SansaAnalyticsTracker {
  constructor() {
    this.sessionId = null;
    this.deviceType = null;
    this.referrerHost = null;
    this.lastSentAtByType = new Map();
  }

  ensureContext() {
    if (!this.sessionId) this.sessionId = getOrCreateSessionId();
    if (!this.deviceType) this.deviceType = detectDeviceType();
    if (!this.referrerHost) this.referrerHost = detectReferrerHost();
  }

  trackVisit() {
    if (!shouldTrackEnvironment()) return;
    try {
      if (sessionStorage.getItem(VISITED_KEY) === '1') return;
      sessionStorage.setItem(VISITED_KEY, '1');
    } catch {
      // ignore storage restrictions
    }
    this.track('visit');
  }

  track(eventType, { space = 'cheongpungsa', meta = '' } = {}) {
    if (!ALLOWED_EVENTS.has(eventType)) return;
    if (!shouldTrackEnvironment()) return;

    const now = Date.now();
    const prevAt = this.lastSentAtByType.get(eventType) || 0;
    if (eventType !== 'visit' && now - prevAt < 1500) return;
    this.lastSentAtByType.set(eventType, now);

    this.ensureContext();

    const payload = {
      session_id: this.sessionId,
      event_type: eventType,
      device_type: this.deviceType,
      referrer_host: this.referrerHost,
      space: space === 'sowonjeong' ? 'sowonjeong' : 'cheongpungsa',
      meta: String(meta || '').slice(0, 120)
    };

    const endpoint = `${NETWORK_CONFIG.supabaseUrl.replace(/\/+$/, '')}/rest/v1/site_events`;
    try {
      fetch(endpoint, {
        method: 'POST',
        headers: {
          apikey: NETWORK_CONFIG.supabaseAnonKey,
          Authorization: `Bearer ${NETWORK_CONFIG.supabaseAnonKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        },
        body: JSON.stringify(payload),
        keepalive: true
      }).catch(() => {});
    } catch {
      // silent fail
    }
  }
}

export const analyticsTracker = new SansaAnalyticsTracker();
