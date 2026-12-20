/**
 * hoNaming.js — 산사 나그네 호(號) 짓기 시스템 (16 × 16 = 256종 한자 두 글자 조합 SSOT)
 *
 * - 앞글자(자연·경물 16자) + 뒷글자(정취·여운 16자) 조합으로 256종의 고유한 호를 생성합니다.
 * - 클라이언트(브라우저)와 멀티플레이어 서버(Node.js) 양쪽에서 공통으로 사용합니다.
 */

export const HO_FIRST_CHARS = [
  { hangul: '송', hanja: '松', type: 'noun', phrase: '소나무와' },
  { hangul: '운', hanja: '雲', type: 'noun', phrase: '구름과' },
  { hangul: '설', hanja: '雪', type: 'noun', phrase: '눈과' },
  { hangul: '석', hanja: '石', type: 'noun', phrase: '바위와' },
  { hangul: '청', hanja: '淸', type: 'adj', phrase: '맑은' },
  { hangul: '죽', hanja: '竹', type: 'noun', phrase: '대나무와' },
  { hangul: '매', hanja: '梅', type: 'noun', phrase: '매화와' },
  { hangul: '연', hanja: '蓮', type: 'noun', phrase: '연꽃과' },
  { hangul: '단', hanja: '丹', type: 'noun', phrase: '단풍과' },
  { hangul: '벽', hanja: '碧', type: 'adj', phrase: '푸른' },
  { hangul: '백', hanja: '白', type: 'adj', phrase: '흰' },
  { hangul: '은', hanja: '隱', type: 'adj', phrase: '고요히 숨은' },
  { hangul: '한', hanja: '閑', type: 'adj', phrase: '한가로운' },
  { hangul: '담', hanja: '淡', type: 'adj', phrase: '담백한' },
  { hangul: '고', hanja: '古', type: 'adj', phrase: '오래된' },
  { hangul: '추', hanja: '秋', type: 'adj', phrase: '가을의' }
];

export const HO_SECOND_CHARS = [
  { hangul: '월', hanja: '月', noun: '달' },
  { hangul: '수', hanja: '水', noun: '물' },
  { hangul: '풍', hanja: '風', noun: '바람' },
  { hangul: '천', hanja: '泉', noun: '샘' },
  { hangul: '암', hanja: '庵', noun: '암자' },
  { hangul: '재', hanja: '齋', noun: '거처' },
  { hangul: '정', hanja: '亭', noun: '정자' },
  { hangul: '계', hanja: '溪', noun: '시내' },
  { hangul: '림', hanja: '林', noun: '숲' },
  { hangul: '향', hanja: '香', noun: '향기' },
  { hangul: '성', hanja: '聲', noun: '소리' },
  { hangul: '로', hanja: '露', noun: '이슬' },
  { hangul: '하', hanja: '霞', noun: '노을' },
  { hangul: '파', hanja: '波', noun: '물결' },
  { hangul: '등', hanja: '燈', noun: '등불' },
  { hangul: '당', hanja: '堂', noun: '전각' }
];

const FIRST_BY_HANGUL = new Map(HO_FIRST_CHARS.map((c) => [c.hangul, c]));
const SECOND_BY_HANGUL = new Map(HO_SECOND_CHARS.map((c) => [c.hangul, c]));

/**
 * 전체 256종 호(號) 목록
 */
export const ALL_HO_NAMES = [];
for (const a of HO_FIRST_CHARS) {
  for (const b of HO_SECOND_CHARS) {
    ALL_HO_NAMES.push(`${a.hangul}${b.hangul}`);
  }
}

/**
 * 기존 28종 닉네임 -> 새 호(號) 자연 전환 대응표
 */
export const LEGACY_NAME_TO_HO = {
  '따뜻한 햇살': '단하',
  '작은 솔잎': '송림',
  '느긋한 구름': '운수',
  '편안한 나무': '한림',
  '고요한 바람': '청풍',
  '맑은 이슬': '백로',
  '포근한 안개': '운하',
  '잔잔한 물결': '담파',
  '은은한 달빛': '한월',
  '푸른 산들바람': '벽풍',
  '보슬한 봄비': '청로',
  '고운 노을빛': '연하',
  '깊은 산새': '은성',
  '차분한 돌담': '석암',
  '단정한 연꽃': '연당',
  '그윽한 차향': '담향',
  '아득한 운해': '운파',
  '수줍은 들꽃': '매향',
  '넉넉한 바위': '석정',
  '투명한 여울': '벽계',
  '다정한 등불': '고등',
  '산뜻한 대숲': '죽림',
  '평온한 솔숲': '송재',
  '조용한 별빛': '은월',
  '담백한 한지': '담재',
  '선선한 처마': '추정',
  '맑은 풍경음': '청성',
  '온화한 새벽': '설월'
};

/**
 * 주어진 이름이 유효한 호(號) 규칙(앞글자 + 뒷글자)에 맞는지 검사합니다.
 */
export function isValidHoName(name) {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (trimmed.length !== 2) return false;
  return FIRST_BY_HANGUL.has(trimmed[0]) && SECOND_BY_HANGUL.has(trimmed[1]);
}

/**
 * 기존 28종 닉네임이면 대응하는 호(號)로 변환하고, 이미 유효한 호면 그대로 반환합니다.
 */
export function migrateLegacyNameToHo(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  if (isValidHoName(trimmed)) return trimmed;
  if (Object.prototype.hasOwnProperty.call(LEGACY_NAME_TO_HO, trimmed)) {
    return LEGACY_NAME_TO_HO[trimmed];
  }
  return null;
}

/**
 * 호(號)의 한글·한자·뜻풀이 메타 정보를 반환합니다.
 * 유효한 호가 아니면 null을 반환합니다.
 */
export function describeHoName(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  if (trimmed.length !== 2) return null;
  const first = FIRST_BY_HANGUL.get(trimmed[0]);
  const second = SECOND_BY_HANGUL.get(trimmed[1]);
  if (!first || !second) return null;

  const hanja = `${first.hanja}${second.hanja}`;
  const meaning = `${first.phrase} ${second.noun}`;
  return {
    hangul: trimmed,
    hanja,
    display: `${trimmed}(${hanja})`,
    meaning,
    tooltip: `${hanja} · ${meaning}`
  };
}

/**
 * 무작위 호(號) 하나를 선택합니다.
 */
export function pickRandomHoName(excludeSet = null) {
  if (!excludeSet || excludeSet.size === 0) {
    return ALL_HO_NAMES[Math.floor(Math.random() * ALL_HO_NAMES.length)];
  }
  const candidates = ALL_HO_NAMES.filter((n) => !excludeSet.has(n));
  if (candidates.length === 0) {
    return ALL_HO_NAMES[Math.floor(Math.random() * ALL_HO_NAMES.length)];
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}

/**
 * 방(산방) 안에서 중복되지 않는 호(號)를 자연스럽게 배정합니다.
 * 1) 희망 이름이 비어 있지 않고 중복이 아니면 그대로 사용
 * 2) 희망 이름이 유효한 호이고 중복이면 같은 앞글자의 다른 뒷글자 조합 우선 선택
 * 3) 그래도 없으면 전체 256종 중 미사용 호 선택
 */
export function pickUniqueHoName(takenSet, desiredName = '') {
  const normalized = migrateLegacyNameToHo(desiredName) || (typeof desiredName === 'string' ? desiredName.trim() : '');
  if (normalized && !takenSet.has(normalized)) {
    return normalized;
  }

  if (normalized && isValidHoName(normalized)) {
    const firstChar = normalized[0];
    const sameFirst = HO_SECOND_CHARS
      .map((b) => `${firstChar}${b.hangul}`)
      .filter((candidate) => !takenSet.has(candidate));
    if (sameFirst.length > 0) {
      return sameFirst[Math.floor(Math.random() * sameFirst.length)];
    }
  }

  const unused = ALL_HO_NAMES.filter((n) => !takenSet.has(n));
  if (unused.length > 0) {
    return unused[Math.floor(Math.random() * unused.length)];
  }

  return `${normalized || '운수'} 객`;
}
