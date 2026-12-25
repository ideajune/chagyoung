/**
 * WishStore — 소원 연등 목록 및 합장 기록 localStorage 저장소
 */

import { STORAGE_KEYS, INITIAL_WISHES } from '../config/constants.js';

const SEED_HAPJANG_VERSION = 2;

const LEGACY_KEYS = [
  'chakyeong_3d_wishes_v1',
  'chakyeong_3d_wishes_v2',
  'chakyeong_3d_hapjang_v1',
  'chakyeong_3d_hapjang_v2'
];

function sanitizeTempleTerms(str) {
  if (typeof str !== 'string') return str;
  return str
    .replace(/영주\s*부석사/g, '청풍사')
    .replace(/부석사/g, '청풍사')
    .replace(/무량수전/g, '청풍사')
    .replace(/무량한/g, '맑은')
    .replace(/안양루/g, '차경루')
    .replace(/안양문/g, '차경루')
    .replace(/소백산맥/g, '운해 능선')
    .replace(/소백산/g, '운해 능선');
}

export function normalizeWishSpace(space) {
  return space === 'sowonjeong' ? 'sowonjeong' : 'cheongpungsa';
}

function isSupportedWishSpace(space) {
  return !space || space === 'cheongpungsa' || space === 'buseoksa' || space === 'sowonjeong';
}

function sanitizeWishItem(wish) {
  if (!wish || typeof wish !== 'object') return wish;
  return {
    ...wish,
    space: normalizeWishSpace(wish.space),
    author: sanitizeTempleTerms(wish.author),
    tag: sanitizeTempleTerms(wish.tag),
    text: sanitizeTempleTerms(wish.text)
  };
}

export class WishStore {
  constructor() {
    this.purgeLegacyStorage();
    this.wishes = this.loadWishes();
    this.likedWishIds = this.loadLikedWishes();
    this.myWishIds = this.loadMyWishIds();
    this.myWishKeys = this.loadMyWishKeys();
    this.recentLocalWishTimes = new Map();
  }

  /* ---------- 주인 열쇠 (로그인 없이 다른 기기에서도 내 연등 인식) ----------
   * 작성 시 무작위 열쇠를 만들어 이 기기에만 보관하고, DB에는 SHA-256 해시만 저장.
   * '나에게 저장 링크'(?wish=ID&key=열쇠)로 열면 해시를 비교해 내 연등으로 자동 등록.
   */

  static createOwnerKey() {
    try {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      let bin = '';
      bytes.forEach((b) => {
        bin += String.fromCharCode(b);
      });
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } catch {
      return null;
    }
  }

  static async hashOwnerKey(key) {
    if (!key || !globalThis.crypto?.subtle) return null;
    try {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return null;
    }
  }

  static isValidOwnerKey(key) {
    return typeof key === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(key);
  }

  loadMyWishKeys() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.MY_WISH_KEYS) || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      // ignore
    }
    return {};
  }

  getMyWishKey(wishId) {
    const key = this.myWishKeys[wishId];
    return WishStore.isValidOwnerKey(key) ? key : null;
  }

  setMyWishKey(wishId, key) {
    if (!wishId || !WishStore.isValidOwnerKey(key)) return;
    this.myWishKeys[wishId] = key;
    try {
      localStorage.setItem(STORAGE_KEYS.MY_WISH_KEYS, JSON.stringify(this.myWishKeys));
    } catch {
      // ignore
    }
  }

  loadMyWishIds() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.MY_WISHES);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) return parsed.filter((id) => typeof id === 'string');
    } catch {
      // ignore
    }
    return [];
  }

  saveMyWishIds() {
    try {
      localStorage.setItem(STORAGE_KEYS.MY_WISHES, JSON.stringify(this.myWishIds));
    } catch {
      // ignore
    }
  }

  isMine(wishId) {
    return this.myWishIds.includes(wishId);
  }

  /** 내 연등으로 등록 (작성 시 자동, 주인 열쇠 링크 확인 시 자동) */
  addMyWishId(wishId) {
    if (!wishId || this.isMine(wishId)) return false;
    this.myWishIds.push(wishId);
    this.saveMyWishIds();
    return true;
  }

  removeMyWishId(wishId) {
    const next = this.myWishIds.filter((id) => id !== wishId);
    if (next.length === this.myWishIds.length) return false;
    this.myWishIds = next;
    this.saveMyWishIds();
    return true;
  }

  /** 현재 처마에 걸려 있는 내 연등 목록 (최근 작성순) */
  getMyWishes() {
    return this.myWishIds
      .map((id) => this.getWishById(id))
      .filter(Boolean)
      .reverse();
  }

  purgeLegacyStorage() {
    try {
      for (const key of LEGACY_KEYS) {
        localStorage.removeItem(key);
      }
    } catch {
      // ignore storage errors
    }
  }

  loadWishes() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.WISHES);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter((w) => isSupportedWishSpace(w?.space));
          if (filtered.length > 0) {
            const seedMap = new Map(INITIAL_WISHES.map((s) => [s.id, s]));
            let updatedAny = false;

            const refreshed = filtered.map((w) => {
              const seed = seedMap.get(w.id);
              if (seed) {
                const needsHapjangReset = w.seedVersion !== SEED_HAPJANG_VERSION;
                if (
                  w.author !== seed.author ||
                  w.text !== seed.text ||
                  w.date !== seed.date ||
                  w.space !== 'cheongpungsa' ||
                  needsHapjangReset
                ) {
                  updatedAny = true;
                  return {
                    ...w,
                    space: 'cheongpungsa',
                    author: seed.author,
                    text: seed.text,
                    date: seed.date,
                    hapjang: needsHapjangReset ? seed.hapjang : w.hapjang,
                    seedVersion: SEED_HAPJANG_VERSION
                  };
                }
                return w;
              }
              const cleaned = sanitizeWishItem(w);
              if (
                cleaned.author !== w.author ||
                cleaned.text !== w.text ||
                cleaned.tag !== w.tag ||
                cleaned.space !== w.space
              ) {
                updatedAny = true;
              }
              return cleaned;
            });

            const existingIds = new Set(refreshed.map((w) => w.id));
            const mergedDefaults = [];
            for (const seed of INITIAL_WISHES) {
              if (!existingIds.has(seed.id)) {
                mergedDefaults.push({ ...seed, seedVersion: SEED_HAPJANG_VERSION });
              }
            }
            if (mergedDefaults.length > 0 || updatedAny) {
              const userCustom = refreshed.filter((w) => !String(w.id).startsWith('cp-'));
              const savedSeeds = refreshed.filter((w) => String(w.id).startsWith('cp-'));
              const combined = [...savedSeeds, ...mergedDefaults, ...userCustom];
              try {
                localStorage.setItem(STORAGE_KEYS.WISHES, JSON.stringify(combined));
              } catch {
                // ignore storage write errors
              }
              return combined;
            }
            return refreshed;
          }
        }
      }
    } catch (err) {
      console.warn('LocalStorage fallback:', err);
    }
    return INITIAL_WISHES.map((w) => ({ ...w, seedVersion: SEED_HAPJANG_VERSION }));
  }

  saveWishes() {
    try {
      localStorage.setItem(STORAGE_KEYS.WISHES, JSON.stringify(this.wishes));
    } catch {
      // ignore storage quota / privacy mode errors
    }
  }

  loadLikedWishes() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.HAPJANG);
      if (raw) return new Set(JSON.parse(raw));
    } catch {
      // ignore
    }
    return new Set();
  }

  saveLikedWishes() {
    try {
      localStorage.setItem(STORAGE_KEYS.HAPJANG, JSON.stringify([...this.likedWishIds]));
    } catch {
      // ignore
    }
  }

  getWishes() {
    return this.wishes.filter((w) => isSupportedWishSpace(w?.space));
  }

  getWishesBySpace(space) {
    const target = normalizeWishSpace(space);
    return this.getWishes().filter((w) => normalizeWishSpace(w.space) === target);
  }

  getWishById(wishId) {
    return this.wishes.find((w) => w.id === wishId) || null;
  }

  isLiked(wishId) {
    return this.likedWishIds.has(wishId);
  }

  addWish({ space, color, author, tag, text }) {
    const now = new Date();
    const dateStr = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(
      now.getDate()
    ).padStart(2, '0')}`;

    const newWish = {
      id: `wish-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      space: normalizeWishSpace(space),
      color: color || 'amber',
      author: String(author || '산사 나그네').trim() || '산사 나그네',
      tag: tag || '마음 평안',
      text: String(text || '').trim(),
      date: dateStr,
      hapjang: 1
    };

    this.wishes.push(newWish);
    this.recentLocalWishTimes.set(newWish.id, Date.now());
    this.saveWishes();
    this.addMyWishId(newWish.id);
    const ownerKey = WishStore.createOwnerKey();
    if (ownerKey) this.setMyWishKey(newWish.id, ownerKey);
    return newWish;
  }

  removeWish(wishId) {
    if (!wishId) return false;
    const prevLen = this.wishes.length;
    this.wishes = this.wishes.filter((w) => w.id !== wishId);
    if (this.wishes.length === prevLen) return false;
    this.recentLocalWishTimes.delete(wishId);
    this.saveWishes();
    return true;
  }

  applyRemoteWishUpdated(wish) {
    if (!wish || typeof wish !== 'object' || !wish.id) return { changed: false, removed: false };
    if (wish.is_hidden === true) {
      const removed = this.removeWish(wish.id);
      return { changed: removed, removed };
    }

    const cleaned = sanitizeWishItem({
      ...wish,
      hapjang: Math.max(1, Number(wish.hapjang) || 1)
    });
    const idx = this.wishes.findIndex((item) => item.id === cleaned.id);
    if (idx >= 0) {
      this.wishes[idx] = { ...this.wishes[idx], ...cleaned };
      this.saveWishes();
      return { changed: true, removed: false, wish: this.wishes[idx] };
    }
    this.wishes.push(cleaned);
    this.saveWishes();
    return { changed: true, removed: false, wish: cleaned };
  }

  incrementHapjang(wishId) {
    const wish = this.getWishById(wishId);
    if (!wish) return null;

    wish.hapjang += 1;
    this.likedWishIds.add(wish.id);
    this.saveWishes();
    this.saveLikedWishes();
    return wish;
  }

  syncFromServer(remoteWishes, { authoritative = false } = {}) {
    if (!Array.isArray(remoteWishes)) return false;
    if (!authoritative && remoteWishes.length === 0) return false;

    const visibleRemote = remoteWishes.filter((item) => item && item.id && item.is_hidden !== true);
    const mergedMap = new Map();

    // 원격 목록에 기본 소원(cp-*)이 없으면(Supabase 등) 로컬 기본 소원을 맨 앞에 유지
    const remoteIds = new Set(visibleRemote.map((item) => item.id));
    for (const localWish of this.wishes) {
      if (!localWish || !String(localWish.id).startsWith('cp-')) continue;
      if (!remoteIds.has(localWish.id)) {
        mergedMap.set(localWish.id, sanitizeWishItem({ ...localWish }));
      }
    }

    for (const item of visibleRemote) {
      mergedMap.set(item.id, sanitizeWishItem({ ...item }));
    }

    const now = Date.now();
    // 로컬에만 있던 사용자 작성 소원 처리:
    // - authoritative(Supabase DB 정본 응답)일 때는 방금(20초 이내) 작성 중인 내 연등만 보존하여
    //   관리자가 삭제/숨김 처리한 연등이 localStorage 캐시에 잔존하지 않도록 함
    for (const localWish of this.wishes) {
      if (!localWish || !localWish.id) continue;
      if (mergedMap.has(localWish.id)) {
        const remoteItem = mergedMap.get(localWish.id);
        remoteItem.hapjang = Math.max(
          Number(remoteItem.hapjang) || 1,
          Number(localWish.hapjang) || 1
        );
      } else if (!String(localWish.id).startsWith('cp-')) {
        if (!authoritative) {
          mergedMap.set(localWish.id, sanitizeWishItem({ ...localWish }));
        } else {
          const addedAt = this.recentLocalWishTimes.get(localWish.id);
          if (addedAt && now - addedAt < 20000) {
            mergedMap.set(localWish.id, sanitizeWishItem({ ...localWish }));
          }
        }
      }
    }

    this.wishes = [...mergedMap.values()];
    this.saveWishes();
    return true;
  }

  applyRemoteWishAdded(wish) {
    if (!wish || typeof wish !== 'object' || !wish.id) return null;
    if (this.getWishById(wish.id)) return null;

    const cleaned = sanitizeWishItem({
      ...wish,
      hapjang: Math.max(1, Number(wish.hapjang) || 1)
    });
    this.wishes.push(cleaned);
    this.saveWishes();
    return cleaned;
  }

  applyRemoteHapjang(wishId, hapjangCount) {
    const wish = this.getWishById(wishId);
    if (!wish) return null;

    const nextCount = Number(hapjangCount);
    wish.hapjang = Number.isFinite(nextCount)
      ? Math.max(wish.hapjang, nextCount)
      : wish.hapjang + 1;
    this.saveWishes();
    return wish;
  }
}
