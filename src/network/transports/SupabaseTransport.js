/**
 * SupabaseTransport — Supabase Realtime Presence/Broadcast 전송 어댑터 (Vercel 정적 배포 호환)
 */

import { NETWORK_CONFIG } from '../../config/networkConfig.js';
import { WANDERER_PALETTES } from '../../config/constants.js';
import { pickUniqueHoName, shouldYieldNameCollision } from '../../config/hoNaming.js';

export class SupabaseTransport {
  constructor(client) {
    this.client = client;
    this.mode = 'supabase';
    this.supabase = null;
    this.channel = null;
    this.roomSwitching = false;
    this.syncTimer = null;
    this.reconnectTimer = null;
    this._lastTrackKey = '';
    this._onVisibilityChange = null;
    this._paletteResolvedForRoom = false;
  }

  async loadSupabaseModule() {
    const cdnUrls = [
      'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm',
      'https://esm.sh/@supabase/supabase-js@2'
    ];
    for (const url of cdnUrls) {
      try {
        const mod = await import(url);
        if (mod?.createClient) return mod;
      } catch (err) {
        console.warn(`[Supabase] CDN 로드 실패 (${url}):`, err?.message || err);
      }
    }
    return null;
  }

  async connect() {
    try {
      const mod = await this.loadSupabaseModule();
      if (!mod?.createClient) return false;

      this.supabase = mod.createClient(
        NETWORK_CONFIG.supabaseUrl,
        NETWORK_CONFIG.supabaseAnonKey,
        {
          realtime: { params: { eventsPerSecond: 15 } }
        }
      );

      await this.joinRoom(this.client.roomId);
      this.client.connected = true;
      this.client.emitRoomUpdate();

      // Supabase Postgres wishes 테이블에서 기존 소원 연등 비동기 로드
      this.loadWishesFromDb();
      return true;
    } catch (err) {
      console.warn('Supabase 연결 실패, 대체 전송 계층으로 전환합니다:', err);
      return false;
    }
  }

  async loadWishesFromDb() {
    if (!this.supabase) return;
    try {
      let { data, error } = await this.supabase
        .from('wishes')
        .select('id, space, color, author, tag, text, date, hapjang, is_hidden')
        .eq('is_hidden', false)
        // 최신 200개를 가져온 뒤 오래된 순으로 되돌려 처마에 시간순으로 걸리게 함
        // (오름차순 + limit 시 201번째 이후 새 소원이 영영 로드되지 않던 버그 수정)
        .order('created_at', { ascending: false })
        .limit(200);

      // 관리자 스키마 마이그레이션 전(is_hidden 열 없음) 하위 호환 폴백
      if (error && /is_hidden/i.test(error.message || '')) {
        const fallback = await this.supabase
          .from('wishes')
          .select('id, space, color, author, tag, text, date, hapjang')
          .order('created_at', { ascending: false })
          .limit(200);
        data = fallback.data;
        error = fallback.error;
      }

      if (error) {
        console.warn('[Supabase] 소원 연등 로드 생략(테이블 미생성 등):', error.message);
        return;
      }
      if (Array.isArray(data)) {
        const visible = data.filter((item) => item && item.is_hidden !== true);
        this.client.callbacks.onWishesSync?.(visible.slice().reverse(), { authoritative: true });
      }
    } catch (err) {
      console.warn('[Supabase] 소원 연등 로드 오류:', err);
    }
  }

  async fetchWishById(wishId) {
    if (!this.supabase || !wishId) return null;
    let { data, error } = await this.supabase
      .from('wishes')
      .select('id, space, color, author, tag, text, date, hapjang, is_hidden')
      .eq('id', wishId)
      .maybeSingle();

    if (error && /is_hidden/i.test(error.message || '')) {
      const fallback = await this.supabase
        .from('wishes')
        .select('id, space, color, author, tag, text, date, hapjang')
        .eq('id', wishId)
        .maybeSingle();
      data = fallback.data;
      error = fallback.error;
    }

    if (error) {
      console.warn('[Supabase] 연등 단건 조회 실패:', error.message);
      return null;
    }
    if (data?.is_hidden === true) return null;
    return data || null;
  }

  /** 주인 열쇠 확인용: 해당 연등 1건의 owner_hash만 조회 (일괄 로드에는 포함하지 않음) */
  async fetchWishOwnerHash(wishId) {
    if (!this.supabase || !wishId) return null;
    const { data, error } = await this.supabase
      .from('wishes')
      .select('owner_hash')
      .eq('id', wishId)
      .maybeSingle();
    if (error) {
      console.warn('[Supabase] 주인 열쇠 조회 실패:', error.message);
      return null;
    }
    return data?.owner_hash || null;
  }

  async joinRoom(targetRoomId) {
    if (!this.supabase) return;
    if (this.channel) {
      await this.supabase.removeChannel(this.channel);
      this.channel = null;
    }

    const c = this.client;
    c.roomId = targetRoomId;
    const channel = this.supabase.channel(`cheongpungsa-room-${targetRoomId}`, {
      config: {
        presence: { key: c.selfId },
        broadcast: { self: false, ack: false }
      }
    });
    this.channel = channel;

    const sendMyLatestState = () => {
      if (!this.channel || this.channel !== channel) return;
      const snapshot = {
        id: c.selfId,
        name: c.selfState.name,
        paletteIdx: c.selfState.paletteIdx,
        x: Math.round((c.selfState.x || 0) * 100) / 100,
        z: Math.round((c.selfState.z || 0) * 100) / 100,
        yaw: Math.round((c.selfState.yaw || 0) * 100) / 100,
        posture: c.selfState.posture,
        seatIndex: c.selfState.seatIndex,
        hallSeatIndex: c.selfState.hallSeatIndex,
        joinedAt: c.selfState.joinedAt,
        sessionEpoch: c.selfState.sessionEpoch,
        stateSeq: c.selfState.stateSeq || 1
      };
      channel.send({
        type: 'broadcast',
        event: 'peer_state',
        payload: snapshot
      });
    };

    const pruneStalePeers = () => {
      const nowPerf = performance.now();
      const timeoutMs = 25000;
      const presenceKeys = new Set(Object.keys(channel.presenceState() || {}));
      let removedAny = false;
      for (const [peerId, peer] of c.peers.entries()) {
        // Presence에 여전히 살아있는 접속자는 삭제하지 않음
        if (presenceKeys.has(peerId)) continue;
        if (peer?.updatedAt && nowPerf - peer.updatedAt > timeoutMs) {
          c.peers.delete(peerId);
          c.callbacks.onPeerLeft?.(peerId, peer);
          removedAny = true;
        }
      }
      if (removedAny) {
        c.emitRoomUpdate();
      }
    };

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        const peerEntries = [];
        for (const [key, presences] of Object.entries(state)) {
          if (Array.isArray(presences) && presences.length > 0) {
            peerEntries.push({ ...presences[0], id: key });
          }
        }

        // 방 정원(61명) 초과 입장 시 자동으로 다음 산방으로 이동 (최대 99방 상한 + 재진입 가드)
        if (peerEntries.length > c.maxCapacity && !this.roomSwitching && targetRoomId < 99) {
          const sorted = [...peerEntries].sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
          const myRank = sorted.findIndex((p) => p.id === c.selfId);
          if (myRank >= c.maxCapacity) {
            this.roomSwitching = true;
            this.joinRoom(targetRoomId + 1)
              .catch(() => {})
              .finally(() => {
                this.roomSwitching = false;
              });
            return;
          }
        }

        const otherPeers = peerEntries.filter((p) => p.id !== c.selfId);
        c.syncPeersSnapshot(otherPeers, {
          preserveRecentBroadcastMs: 12000
        });
        this.resolveNameCollision(otherPeers);
        // 최초 입장 시 방 안에 이미 있는 접속자들과 옷 색상이 겹치면 미사용(최소 사용) 색상으로 자동 전환
        if (!this._paletteResolvedForRoom && otherPeers.length > 0) {
          this._paletteResolvedForRoom = true;
          const total = WANDERER_PALETTES.length || 4;
          const counts = new Array(total).fill(0);
          for (const p of otherPeers) {
            if (Number.isInteger(p.paletteIdx)) {
              counts[Math.abs(p.paletteIdx) % total] += 1;
            }
          }
          const curIdx = Math.abs(Number(c.selfState.paletteIdx) || 0) % total;
          const minCnt = Math.min(...counts);
          if (counts[curIdx] > minCnt) {
            const distinctIdx = counts.findIndex((cnt) => cnt === minCnt);
            if (distinctIdx >= 0 && distinctIdx !== curIdx) {
              c.selfState.paletteIdx = distinctIdx;
              c.callbacks.onAssignedProfile?.({ paletteIdx: distinctIdx });
              c.publishSelfState({ paletteIdx: distinctIdx }, true);
            }
          }
        }
        c.emitRoomUpdate();
      })
      .on('presence', { event: 'join' }, ({ key }) => {
        // 신규 접속자가 들어오면 가만히 있던 기존 접속자도 즉시 자신의 현재 위치·자세·좌석을 전송
        if (key && key !== c.selfId) {
          sendMyLatestState();
        }
      })
      .on('broadcast', { event: 'request_sync' }, ({ payload }) => {
        if (payload && payload.senderId && payload.senderId !== c.selfId) {
          sendMyLatestState();
        }
      })
      .on('broadcast', { event: 'peer_state' }, ({ payload }) => {
        if (payload && payload.id && payload.id !== c.selfId) {
          const prev = c.peers.get(payload.id) || {};
          const sameEpoch =
            Boolean(prev.sessionEpoch && payload.sessionEpoch) &&
            prev.sessionEpoch === payload.sessionEpoch;
          const prevSeq = Number(prev.stateSeq || 0);
          const nextSeq = Number(payload.stateSeq || 0);
          if (sameEpoch && prevSeq > 0 && nextSeq > 0 && nextSeq < prevSeq) {
            return;
          }
          const merged = {
            ...prev,
            ...payload,
            sessionEpoch: payload.sessionEpoch || prev.sessionEpoch || '',
            stateSeq: sameEpoch ? Math.max(prevSeq, nextSeq) : nextSeq || 1,
            updatedAt: performance.now(),
            lastBroadcastAt: performance.now()
          };
          const isNew = !c.peers.has(payload.id);
          c.peers.set(payload.id, merged);
          if (isNew) {
            c.callbacks.onPeerJoined?.(merged);
            c.emitRoomUpdate();
          } else {
            c.callbacks.onPeerUpdated?.(merged);
          }
          this.resolveNameCollision([merged]);
        }
      })
      .on('broadcast', { event: 'peer_leave' }, ({ payload }) => {
        const departedId = payload?.peerId;
        if (departedId && departedId !== c.selfId && c.peers.has(departedId)) {
          const departed = c.peers.get(departedId);
          c.peers.delete(departedId);
          c.callbacks.onPeerLeft?.(departedId, departed);
          c.emitRoomUpdate();
        }
      })
      .on('broadcast', { event: 'peer_action' }, ({ payload }) => {
        if (payload && payload.peerId && payload.peerId !== c.selfId) {
          c.callbacks.onPeerAction?.(payload.peerId, payload.actionType, payload.payload || {});
        }
      })
      .on('broadcast', { event: 'wish_event' }, ({ payload }) => {
        if (!payload || payload.senderId === c.selfId) return;
        if (payload.kind === 'add' && payload.wish) {
          c.callbacks.onRemoteWishAdded?.(payload.wish);
        } else if (payload.kind === 'hapjang' && payload.wishId) {
          c.callbacks.onRemoteWishHapjang?.(payload.wishId, payload.hapjang);
        } else if (payload.kind === 'update' && payload.wish) {
          c.callbacks.onRemoteWishUpdated?.(payload.wish);
        } else if (payload.kind === 'delete' && payload.wishId) {
          c.callbacks.onRemoteWishRemoved?.(payload.wishId);
        }
      });

    await new Promise((resolve, reject) => {
      let settled = false;
      const subTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Supabase channel subscribe timeout'));
        }
      }, 15000);

      channel.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
          }
          clearTimeout(subTimer);
          try {
            // 최초 접속뿐만 아니라 모바일/네트워크 재연결 시에도 항상 Presence 재등록 + 상태 동기화
            await channel.track({ ...c.selfState });
            channel.send({
              type: 'broadcast',
              event: 'request_sync',
              payload: { senderId: c.selfId }
            });
            sendMyLatestState();
            if (this.syncTimer) clearInterval(this.syncTimer);
            this.syncTimer = setInterval(() => {
              sendMyLatestState();
              pruneStalePeers();
            }, 4500);
            c.connected = true;
            c.emitRoomUpdate();
            if (!settled) {
              settled = true;
              resolve();
            }
          } catch (err) {
            if (!settled) {
              settled = true;
              reject(err);
            }
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          if (!settled) {
            settled = true;
            clearTimeout(subTimer);
            reject(new Error(`Supabase channel status: ${status}`));
            return;
          }
          // 초기 연결 이후 네트워크 단절 시 자동 재입장
          if (!c.intentionalClose && this.channel === channel && !this.reconnectTimer) {
            this.reconnectTimer = setTimeout(() => {
              this.reconnectTimer = null;
              if (!c.intentionalClose) {
                this.joinRoom(c.roomId).catch(() => {});
              }
            }, 2500);
          }
        }
      });
    });

    this.channel = channel;

    if (typeof document !== 'undefined') {
      if (this._onVisibilityChange) {
        document.removeEventListener('visibilitychange', this._onVisibilityChange);
      }
      this._onVisibilityChange = () => {
        if (document.visibilityState === 'visible' && !c.intentionalClose) {
          if (this.channel?.state === 'joined') {
            this.channel.send({
              type: 'broadcast',
              event: 'request_sync',
              payload: { senderId: c.selfId }
            });
            sendMyLatestState();
          } else {
            this.joinRoom(c.roomId).catch(() => {});
          }
        }
      };
      document.addEventListener('visibilitychange', this._onVisibilityChange);
    }
  }

  resolveNameCollision(extraPeers = []) {
    const c = this.client;
    const myName = c.selfState?.name;
    if (!myName) return;

    const peerMap = new Map();
    for (const [id, p] of c.peers.entries()) {
      if (id !== c.selfId && p) peerMap.set(id, p);
    }
    for (const p of extraPeers) {
      if (p && p.id && p.id !== c.selfId) {
        peerMap.set(p.id, { ...peerMap.get(p.id), ...p });
      }
    }

    let mustYield = false;
    const taken = new Set();
    for (const p of peerMap.values()) {
      if (p.name) {
        taken.add(p.name);
        if (p.name === myName && shouldYieldNameCollision(c.selfState, p)) {
          mustYield = true;
        }
      }
    }

    if (!mustYield) return;

    taken.add(myName);
    const nextName = pickUniqueHoName(taken, '');
    if (nextName && nextName !== myName) {
      c.selfState.name = nextName;
      c.callbacks.onAssignedProfile?.({ name: nextName });
      c.publishSelfState({ name: nextName }, true);
    }
  }

  disconnect() {
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (typeof document !== 'undefined' && this._onVisibilityChange) {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
      this._onVisibilityChange = null;
    }
    if (this.channel && this.supabase) {
      try {
        this.channel.send({
          type: 'broadcast',
          event: 'peer_leave',
          payload: { peerId: this.client.selfId }
        });
        this.channel.untrack().catch(() => {});
        this.supabase.removeChannel(this.channel);
      } catch {
        // ignore
      }
      this.channel = null;
    }
  }

  sendState(state, forceImmediate) {
    if (!this.channel) return;
    this.channel.send({
      type: 'broadcast',
      event: 'peer_state',
      payload: state
    });
    // Presence(track)는 과도한 Presence diff 유발을 막기 위해 자세·좌석·프로필 변경 시에만 갱신
    const trackKey = `${state.posture}|${state.seatIndex}|${state.hallSeatIndex}|${state.paletteIdx}|${state.name}`;
    if (forceImmediate || trackKey !== this._lastTrackKey) {
      this._lastTrackKey = trackKey;
      this.channel.track(state).catch(() => {});
    }
  }

  requestSeat() {
    return null;
  }

  releaseSeat() {
    this.client.publishSelfState({ seatIndex: null, hallSeatIndex: null }, true);
  }

  sendAction(actionType, payload) {
    if (!this.channel) return;
    this.channel.send({
      type: 'broadcast',
      event: 'peer_action',
      payload: { peerId: this.client.selfId, actionType, payload }
    });
  }

  publishWishAdded(wish, { ownerHash = null } = {}) {
    if (this.channel) {
      this.channel.send({
        type: 'broadcast',
        event: 'wish_event',
        payload: { kind: 'add', senderId: this.client.selfId, wish }
      });
    }
    if (this.supabase && wish?.id) {
      const row = {
        id: wish.id,
        space: wish.space === 'sowonjeong' ? 'sowonjeong' : 'cheongpungsa',
        color: wish.color || 'amber',
        author: String(wish.author || '산사 나그네').slice(0, 30),
        tag: String(wish.tag || '마음 평안').slice(0, 30),
        text: String(wish.text || '').slice(0, 200),
        date: wish.date || '',
        hapjang: 1
      };
      const validHash = typeof ownerHash === 'string' && /^[0-9a-f]{64}$/.test(ownerHash);

      const insertRow = async (withOwner) => {
        const { error } = await this.supabase
          .from('wishes')
          .insert(withOwner ? { ...row, owner_hash: ownerHash } : row);
        if (!error) return;
        // owner_hash 열이 아직 없으면(마이그레이션 전) 열쇠 없이 저장해 연등 유실 방지
        if (withOwner && /owner_hash/i.test(error.message || '')) {
          console.warn('[Supabase] owner_hash 열 없음 → 주인 열쇠 없이 저장합니다.');
          await insertRow(false);
          return;
        }
        console.warn('[Supabase] 소원 저장 실패:', error.message);
      };
      insertRow(validHash).catch(() => {});
    }
  }

  publishWishHapjang(wishId, hapjang) {
    if (this.channel) {
      this.channel.send({
        type: 'broadcast',
        event: 'wish_event',
        payload: { kind: 'hapjang', senderId: this.client.selfId, wishId, hapjang }
      });
    }
    if (this.supabase && wishId) {
      this.supabase
        .rpc('increment_wish_hapjang', { target_wish_id: wishId })
        .then(({ error }) => {
          if (error) {
            console.warn('[Supabase] 합장 수 저장 실패:', error.message);
          }
        })
        .catch(() => {});
    }
  }

  async switchRoom(roomNum) {
    await this.joinRoom(roomNum);
    return { ok: true, roomId: this.client.roomId };
  }
}
