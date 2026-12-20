/**
 * PlayerProfileStore — 로컬 나그네 호(號) 및 도포 팔레트 영속 저장소
 */

import {
  STORAGE_KEYS,
  WANDERER_PALETTES
} from '../config/constants.js';
import {
  migrateLegacyNameToHo,
  pickRandomHoName
} from '../config/hoNaming.js';

export function loadWandererProfile() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.WANDERER_PROFILE);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed.name === 'string' && typeof parsed.paletteIdx === 'number') {
        const migratedHo = migrateLegacyNameToHo(parsed.name);
        if (migratedHo) {
          const profile = {
            name: migratedHo,
            paletteIdx: parsed.v2Palette ? Math.abs(parsed.paletteIdx) % WANDERER_PALETTES.length : 0,
            userPickedPalette: Boolean(parsed.userPickedPalette),
            v2Palette: true
          };
          if (migratedHo !== parsed.name) {
            saveWandererProfile(profile);
          }
          return profile;
        }
      }
    }
  } catch {
    // localStorage 접근 불가 시 폴백
  }

  const randomPaletteIdx = Math.floor(Math.random() * WANDERER_PALETTES.length);
  const initial = {
    name: pickRandomHoName(),
    paletteIdx: randomPaletteIdx,
    userPickedPalette: false,
    v2Palette: true
  };
  saveWandererProfile(initial);
  return initial;
}

export function saveWandererProfile(profile) {
  try {
    const payload = { ...profile, v2Palette: true };
    localStorage.setItem(STORAGE_KEYS.WANDERER_PROFILE, JSON.stringify(payload));
  } catch {
    // ignore
  }
}
