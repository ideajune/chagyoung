/**
 * adminService.js — The Forestay 관리자 인증, Supabase 소원 연등 CRUD, 실시간 산방 관찰 서비스
 */

import { NETWORK_CONFIG } from '../config/networkConfig.js';
import { MAX_VISITORS_PER_ROOM } from '../config/worldConfig.js';

const SUPABASE_CDN_URLS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm',
  'https://esm.sh/@supabase/supabase-js@2'
];

export function buildAdminSetupSql(email = '') {
  const cleanEmail = String(email || '').trim().toLowerCase().replace(/'/g, "''");
  const insertLine = cleanEmail
    ? `insert into public.admin_users (email, note)\nvalues ('${cleanEmail}', '대표 관리자')\non conflict (email) do nothing;`
    : `-- 아래 이메일을 본인 계정으로 수정 후 주석을 해제해 실행하세요\n-- insert into public.admin_users (email, note)\n-- values ('admin@example.com', '대표 관리자')\n-- on conflict (email) do nothing;`;

  return `-- 청풍명월 차경루 (The Forestay) 관리자 스키마 & RLS 정책
alter table public.wishes add column if not exists owner_hash text;
alter table public.wishes add column if not exists is_hidden boolean not null default false;

create index if not exists idx_wishes_is_hidden_created_at
  on public.wishes (is_hidden, created_at desc);

create table if not exists public.admin_users (
  email text primary key check (email = lower(trim(email)) and char_length(email) > 3),
  role text not null default 'admin',
  note text not null default '',
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;
revoke all on table public.admin_users from public, anon;
revoke insert, update, delete, truncate, references, trigger on table public.admin_users from authenticated;
grant select on table public.admin_users to authenticated;

drop policy if exists "admin_users_select_self" on public.admin_users;
create policy "admin_users_select_self"
  on public.admin_users for select to authenticated
  using (lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', '')));

create or replace function public.is_sansa_admin()
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1 from public.admin_users a
      where lower(a.email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
    );
$$;

revoke all on function public.is_sansa_admin() from public, anon;
grant execute on function public.is_sansa_admin() to authenticated;

alter table public.wishes enable row level security;
grant select, insert on table public.wishes to anon;
grant select, insert, update, delete on table public.wishes to authenticated;

drop policy if exists "wishes_select_public" on public.wishes;
drop policy if exists "wishes_select_anon" on public.wishes;
create policy "wishes_select_anon"
  on public.wishes for select to anon
  using (is_hidden = false);

drop policy if exists "wishes_select_authenticated" on public.wishes;
create policy "wishes_select_authenticated"
  on public.wishes for select to authenticated
  using (is_hidden = false or (select public.is_sansa_admin()));

drop policy if exists "wishes_insert_public" on public.wishes;
drop policy if exists "wishes_insert_anon" on public.wishes;
create policy "wishes_insert_anon"
  on public.wishes for insert to anon
  with check (space in ('cheongpungsa', 'sowonjeong') and hapjang = 1 and is_hidden = false and char_length(trim(text)) > 0);

drop policy if exists "wishes_insert_authenticated" on public.wishes;
create policy "wishes_insert_authenticated"
  on public.wishes for insert to authenticated
  with check (
    (space in ('cheongpungsa', 'sowonjeong') and hapjang = 1 and is_hidden = false and char_length(trim(text)) > 0)
    or (select public.is_sansa_admin())
  );

drop policy if exists "wishes_update_admin" on public.wishes;
create policy "wishes_update_admin"
  on public.wishes for update to authenticated
  using ((select public.is_sansa_admin()))
  with check ((select public.is_sansa_admin()));

drop policy if exists "wishes_delete_admin" on public.wishes;
create policy "wishes_delete_admin"
  on public.wishes for delete to authenticated
  using ((select public.is_sansa_admin()));

-- 방문·이용 통계 이벤트 테이블 (익명 세션 집계, 열람·삭제는 관리자 전용)
create table if not exists public.site_events (
  id bigint generated always as identity primary key,
  session_id text not null check (char_length(session_id) between 6 and 64),
  event_type text not null check (
    event_type in ('visit', 'meditate', 'bow', 'bell', 'wish_create', 'hapjang', 'tea_open', 'tea_click')
  ),
  device_type text not null default 'desktop' check (device_type in ('desktop', 'mobile')),
  referrer_host text not null default 'direct' check (char_length(referrer_host) <= 120),
  space text not null default 'cheongpungsa' check (space in ('cheongpungsa', 'sowonjeong')),
  meta text not null default '' check (char_length(meta) <= 120),
  created_at timestamptz not null default now()
);

create index if not exists idx_site_events_created_at on public.site_events (created_at desc);
create index if not exists idx_site_events_type_created_at on public.site_events (event_type, created_at desc);

alter table public.site_events enable row level security;
revoke all on table public.site_events from public, anon;
revoke update, delete, truncate, references, trigger on table public.site_events from authenticated;
grant insert on table public.site_events to anon, authenticated;
grant select, delete on table public.site_events to authenticated;

drop policy if exists "site_events_insert_anon" on public.site_events;
create policy "site_events_insert_anon"
  on public.site_events for insert to anon
  with check (
    event_type in ('visit', 'meditate', 'bow', 'bell', 'wish_create', 'hapjang', 'tea_open', 'tea_click')
    and device_type in ('desktop', 'mobile')
    and char_length(session_id) between 6 and 64
  );

drop policy if exists "site_events_insert_authenticated" on public.site_events;
create policy "site_events_insert_authenticated"
  on public.site_events for insert to authenticated
  with check (
    event_type in ('visit', 'meditate', 'bow', 'bell', 'wish_create', 'hapjang', 'tea_open', 'tea_click')
    and device_type in ('desktop', 'mobile')
    and char_length(session_id) between 6 and 64
  );

drop policy if exists "site_events_select_admin" on public.site_events;
create policy "site_events_select_admin"
  on public.site_events for select to authenticated
  using ((select public.is_sansa_admin()));

drop policy if exists "site_events_delete_admin" on public.site_events;
create policy "site_events_delete_admin"
  on public.site_events for delete to authenticated
  using ((select public.is_sansa_admin()));

${insertLine}`;
}

export class AdminService {
  constructor() {
    this.supabase = null;
    this.roomChannels = new Map();
    this.roomStates = new Map();
    this.onRoomsChanged = null;
    this.hasIsHiddenColumn = true;
  }

  getSupabaseHost() {
    try {
      return new URL(NETWORK_CONFIG.supabaseUrl).host;
    } catch {
      return NETWORK_CONFIG.supabaseUrl || '-';
    }
  }

  getMaxRoomCapacity() {
    return MAX_VISITORS_PER_ROOM;
  }

  async loadSupabaseSdk() {
    for (const url of SUPABASE_CDN_URLS) {
      try {
        const mod = await import(url);
        if (mod?.createClient) return mod;
      } catch (err) {
        console.warn(`[Admin] Supabase SDK 로드 재시도 (${url}):`, err?.message || err);
      }
    }
    throw new Error('Supabase SDK를 불러오지 못했습니다. 네트워크 상태를 확인해 주세요.');
  }

  async init() {
    if (this.supabase) return this.supabase;
    if (!NETWORK_CONFIG.supabaseUrl || !NETWORK_CONFIG.supabaseAnonKey) {
      throw new Error('Supabase 연결 설정(networkConfig.js)이 비어 있습니다.');
    }
    const mod = await this.loadSupabaseSdk();
    this.supabase = mod.createClient(
      NETWORK_CONFIG.supabaseUrl,
      NETWORK_CONFIG.supabaseAnonKey,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
          storageKey: 'cheongpungsa_admin_auth_v1'
        },
        realtime: {
          params: { eventsPerSecond: 10 }
        }
      }
    );
    return this.supabase;
  }

  onAuthStateChange(handler) {
    if (!this.supabase) return () => {};
    const { data } = this.supabase.auth.onAuthStateChange((event, session) => {
      handler(event, session);
    });
    return () => data?.subscription?.unsubscribe?.();
  }

  async getCurrentSession() {
    await this.init();
    const { data, error } = await this.supabase.auth.getSession();
    if (error) throw error;
    return data?.session || null;
  }

  async signIn(email, password) {
    await this.init();
    const { data, error } = await this.supabase.auth.signInWithPassword({
      email: String(email || '').trim(),
      password: String(password || '')
    });
    if (error) {
      if (/invalid login credentials/i.test(error.message || '')) {
        throw new Error('이메일 또는 비밀번호가 올바르지 않습니다.');
      }
      if (/email not confirmed/i.test(error.message || '')) {
        throw new Error('이메일 인증이 완료되지 않은 계정입니다. Supabase Users에서 Auto Confirm 상태를 확인하세요.');
      }
      throw new Error(error.message || '로그인에 실패했습니다.');
    }
    return data?.session || null;
  }

  async signOut() {
    this.stopRoomMonitor();
    if (!this.supabase) return;
    await this.supabase.auth.signOut();
  }

  async verifyAdminAccess() {
    await this.init();
    const { data, error } = await this.supabase.rpc('is_sansa_admin');
    if (error) {
      const msg = String(error.message || '');
      const code = String(error.code || '');
      if (
        code === 'PGRST202' ||
        code === '42883' ||
        /is_sansa_admin/i.test(msg) ||
        /could not find the function/i.test(msg)
      ) {
        return {
          ok: false,
          reason: 'schema_missing',
          schemaReady: false,
          message: 'Supabase에 아직 관리자 스키마(admin_schema.sql)가 적용되지 않았습니다.'
        };
      }
      return {
        ok: false,
        reason: 'error',
        schemaReady: false,
        message: msg || '관리자 권한 확인 중 오류가 발생했습니다.'
      };
    }

    if (data === true) {
      return { ok: true, reason: 'ok', schemaReady: true };
    }

    return {
      ok: false,
      reason: 'not_admin',
      schemaReady: true,
      message: '로그인은 성공했지만 관리자 목록(admin_users)에 등록되지 않은 계정입니다.'
    };
  }

  /* =========================================================================
     소원 연등 CRUD (Supabase Postgres)
     ========================================================================= */
  async fetchAllWishes() {
    await this.init();
    let { data, error } = await this.supabase
      .from('wishes')
      .select('id, space, color, author, tag, text, date, hapjang, is_hidden, owner_hash, created_at')
      .order('created_at', { ascending: false })
      .limit(1000);

    if (error && /(is_hidden|owner_hash)/i.test(error.message || '')) {
      this.hasIsHiddenColumn = !/is_hidden/i.test(error.message || '');
      const fallback = await this.supabase
        .from('wishes')
        .select('id, space, color, author, tag, text, date, hapjang, created_at')
        .order('created_at', { ascending: false })
        .limit(1000);
      data = fallback.data;
      error = fallback.error;
    } else if (!error) {
      this.hasIsHiddenColumn = true;
    }

    if (error) {
      throw new Error(`소원 연등 조회 실패: ${error.message}`);
    }

    return (data || []).map((row) => ({
      ...row,
      is_hidden: Boolean(row.is_hidden),
      hapjang: Math.max(1, Number(row.hapjang) || 1)
    }));
  }

  /* =========================================================================
     방문 · 이용 통계 이벤트 조회 (public.site_events)
     ========================================================================= */
  async fetchSiteEvents({ maxRows = 5000 } = {}) {
    await this.init();
    const pageSize = 1000;
    const allEvents = [];
    let offset = 0;

    while (offset < maxRows) {
      const end = Math.min(offset + pageSize - 1, maxRows - 1);
      const { data, error } = await this.supabase
        .from('site_events')
        .select('id, session_id, event_type, device_type, referrer_host, space, meta, created_at')
        .order('created_at', { ascending: false })
        .range(offset, end);

      if (error) {
        const msg = String(error.message || '');
        const code = String(error.code || '');
        if (code === '42P01' || code === 'PGRST205' || /site_events/i.test(msg)) {
          return { events: [], tableReady: false };
        }
        throw new Error(`통계 이벤트 조회 실패: ${msg}`);
      }

      const batch = data || [];
      allEvents.push(...batch);
      if (batch.length < pageSize) break;
      offset += pageSize;
    }

    return { events: allEvents, tableReady: true };
  }

  async createWish({ space = 'cheongpungsa', color, author, tag, text, hapjang = 1, is_hidden = false }) {
    await this.init();
    const now = new Date();
    const dateStr = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(
      now.getDate()
    ).padStart(2, '0')}`;

    const row = {
      id: `wish-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      space: space === 'sowonjeong' ? 'sowonjeong' : 'cheongpungsa',
      color: ['amber', 'lotus', 'jade', 'moon'].includes(color) ? color : 'amber',
      author: String(author || '청풍사 지기').trim().slice(0, 30) || '청풍사 지기',
      tag: String(tag || '마음 평안').trim().slice(0, 30) || '마음 평안',
      text: String(text || '').trim().slice(0, 200),
      date: dateStr,
      hapjang: Math.max(1, Math.floor(Number(hapjang) || 1)),
      is_hidden: Boolean(is_hidden)
    };

    if (!row.text) {
      throw new Error('소원 글귀를 입력해 주세요.');
    }

    const { data, error } = await this.supabase
      .from('wishes')
      .insert(row)
      .select('id, space, color, author, tag, text, date, hapjang, is_hidden, owner_hash, created_at')
      .single();

    if (error) {
      throw new Error(`연등 등록 실패: ${error.message}`);
    }

    if (!data.is_hidden) {
      this.broadcastWishEvent({ kind: 'add', wish: data });
    }
    return data;
  }

  async updateWish(wishId, patch) {
    await this.init();
    const payload = {};
    if (patch.space === 'cheongpungsa' || patch.space === 'sowonjeong') {
      payload.space = patch.space;
    }
    if (typeof patch.author === 'string') payload.author = patch.author.trim().slice(0, 30);
    if (typeof patch.tag === 'string') payload.tag = patch.tag.trim().slice(0, 30);
    if (typeof patch.text === 'string') payload.text = patch.text.trim().slice(0, 200);
    if (['amber', 'lotus', 'jade', 'moon'].includes(patch.color)) payload.color = patch.color;
    if (Number.isFinite(Number(patch.hapjang))) {
      payload.hapjang = Math.max(1, Math.floor(Number(patch.hapjang)));
    }
    if (typeof patch.is_hidden === 'boolean') payload.is_hidden = patch.is_hidden;

    const { data, error } = await this.supabase
      .from('wishes')
      .update(payload)
      .eq('id', wishId)
      .select('id, space, color, author, tag, text, date, hapjang, is_hidden, owner_hash, created_at');

    if (error) {
      throw new Error(`연등 수정 실패: ${error.message}`);
    }
    if (!data || data.length === 0) {
      throw new Error('연등이 수정되지 않았습니다. 관리자 RLS 정책을 확인해 주세요.');
    }

    const updated = data[0];
    this.broadcastWishEvent({ kind: 'update', wish: updated });
    return updated;
  }

  async setHiddenBulk(wishIds, isHidden) {
    await this.init();
    const ids = [...new Set(wishIds)].filter(Boolean);
    if (ids.length === 0) return [];

    const { data, error } = await this.supabase
      .from('wishes')
      .update({ is_hidden: Boolean(isHidden) })
      .in('id', ids)
      .select('id, space, color, author, tag, text, date, hapjang, is_hidden, owner_hash, created_at');

    if (error) {
      throw new Error(`상태 변경 실패: ${error.message}`);
    }
    if (!data || data.length === 0) {
      throw new Error('변경된 항목이 없습니다. 관리자 RLS 정책을 확인해 주세요.');
    }

    for (const item of data) {
      this.broadcastWishEvent({ kind: 'update', wish: item });
    }
    return data;
  }

  async deleteWishes(wishIds) {
    await this.init();
    const ids = [...new Set(wishIds)].filter(Boolean);
    if (ids.length === 0) return [];

    const { data, error } = await this.supabase
      .from('wishes')
      .delete()
      .in('id', ids)
      .select('id');

    if (error) {
      throw new Error(`연등 삭제 실패: ${error.message}`);
    }
    if (!data || data.length === 0) {
      throw new Error('삭제된 항목이 없습니다. 관리자 RLS 정책을 확인해 주세요.');
    }

    for (const row of data) {
      this.broadcastWishEvent({ kind: 'delete', wishId: row.id });
    }
    return data.map((r) => r.id);
  }

  broadcastWishEvent(eventPayload) {
    if (!this.supabase || this.roomChannels.size === 0) return;
    const payload = {
      senderId: 'sansa-admin-console',
      ...eventPayload
    };

    for (const [roomId, channel] of this.roomChannels.entries()) {
      const room = this.roomStates.get(roomId);
      // 최소 제1산방과 현재 접속자가 있는 모든 산방 채널로 실시간 전파
      if (roomId === 1 || (room && room.visitors.length > 0)) {
        try {
          channel.send({
            type: 'broadcast',
            event: 'wish_event',
            payload
          });
        } catch {
          // ignore broadcast errors
        }
      }
    }
  }

  /* =========================================================================
     실시간 산방 관찰자 (Presence Subscribe Only — 방문자 수에 영향 없음)
     ========================================================================= */
  startRoomMonitor(roomCount = 5, onUpdate = null) {
    this.stopRoomMonitor();
    this.onRoomsChanged = onUpdate;
    if (!this.supabase) return;

    const count = Math.max(1, Math.min(10, Number(roomCount) || 5));
    for (let roomId = 1; roomId <= count; roomId++) {
      this.subscribeRoomObserver(roomId);
    }
  }

  subscribeRoomObserver(roomId) {
    const channelName = `cheongpungsa-room-${roomId}`;
    const roomRecord = {
      roomId,
      status: 'connecting',
      visitorsMap: new Map(),
      visitors: [],
      updatedAt: Date.now()
    };
    this.roomStates.set(roomId, roomRecord);

    const emit = () => {
      roomRecord.visitors = [...roomRecord.visitorsMap.values()].sort(
        (a, b) => (a.joinedAt || 0) - (b.joinedAt || 0)
      );
      roomRecord.updatedAt = Date.now();
      this.onRoomsChanged?.(this.getRoomsSnapshot());
    };

    const channel = this.supabase.channel(channelName, {
      config: {
        broadcast: { self: false, ack: false }
      }
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState() || {};
        const nextMap = new Map();
        for (const [key, entries] of Object.entries(state)) {
          if (Array.isArray(entries) && entries.length > 0) {
            const latest = entries[0];
            const prev = roomRecord.visitorsMap.get(key) || {};
            nextMap.set(key, {
              ...prev,
              ...latest,
              id: key
            });
          }
        }
        roomRecord.visitorsMap = nextMap;
        emit();
      })
      .on('broadcast', { event: 'peer_state' }, ({ payload }) => {
        if (!payload?.id) return;
        const prev = roomRecord.visitorsMap.get(payload.id);
        if (prev) {
          roomRecord.visitorsMap.set(payload.id, { ...prev, ...payload });
          emit();
        }
      })
      .on('broadcast', { event: 'peer_leave' }, ({ payload }) => {
        if (payload?.peerId && roomRecord.visitorsMap.has(payload.peerId)) {
          roomRecord.visitorsMap.delete(payload.peerId);
          emit();
        }
      });

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        roomRecord.status = 'live';
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        roomRecord.status = 'error';
      } else if (status === 'CLOSED') {
        roomRecord.status = 'closed';
      }
      emit();
    });

    this.roomChannels.set(roomId, channel);
  }

  getRoomsSnapshot() {
    const list = [];
    for (const roomId of [...this.roomStates.keys()].sort((a, b) => a - b)) {
      const rec = this.roomStates.get(roomId);
      list.push({
        roomId: rec.roomId,
        status: rec.status,
        visitors: rec.visitors,
        count: rec.visitors.length,
        maxCapacity: MAX_VISITORS_PER_ROOM,
        updatedAt: rec.updatedAt
      });
    }
    return list;
  }

  stopRoomMonitor() {
    if (this.supabase) {
      for (const channel of this.roomChannels.values()) {
        try {
          this.supabase.removeChannel(channel);
        } catch {
          // ignore
        }
      }
    }
    this.roomChannels.clear();
    this.roomStates.clear();
  }

  async fetchLocalServerRooms() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    try {
      const res = await fetch('/api/rooms', {
        cache: 'no-store',
        signal: controller.signal
      });
      if (!res.ok) return null;
      const json = await res.json();
      if (!json || !Array.isArray(json.rooms)) return null;
      return json;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
