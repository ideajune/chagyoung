/**
 * hoNaming.js — 산사 나그네 호(號) 짓기 시스템 (16 × 16 = 256종 한자 두 글자 조합 SSOT)
 *
 * - 앞글자(자연·경물 16자) + 뒷글자(정취·여운 16자) 조합으로 256종의 고유한 호를 생성합니다.
 * - 익숙하고 운치 있는 대표 호를 우선순위(ORDERED_HO_NAMES)로 배치해 방 입장 순서대로 자연스럽게 배정합니다.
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
 * 제외할 호(號) 목록
 */
const EXCLUDED_HO_NAMES = new Set(['운수']);

/**
 * 익숙하고 멋진 대표 호(號) 우선순위 목록
 */
export const PREFERRED_HO_NAMES = [
  '청풍', '송월', '죽림', '매향', '백로', '벽계', '설월', '송림',
  '추월', '청계', '송풍', '석천', '청수', '단하', '연향', '설암',
  '운암', '한월', '담월', '은월', '청월', '백월', '매월', '죽향',
  '송암', '청암', '석암', '추풍', '청림', '운림', '벽파', '청파',
  '담수', '송천', '청천', '운계', '송계', '죽계', '설풍', '연파',
  '연당', '청당', '송정', '죽정', '한정', '청향', '송향', '담향',
  '추성', '송성', '죽성', '청성', '청로', '송로', '청하', '운하',
  '연하', '고등', '청등', '은재', '한재', '담재', '고암'
];

/**
 * 전체 255종 호(號) 목록 (익숙하고 멋진 이름 우선 정렬, 제외 호 미포함)
 */
const preferredSet = new Set(PREFERRED_HO_NAMES);
const remainingHoNames = [];
for (const a of HO_FIRST_CHARS) {
  for (const b of HO_SECOND_CHARS) {
    const combo = `${a.hangul}${b.hangul}`;
    if (!preferredSet.has(combo) && !EXCLUDED_HO_NAMES.has(combo)) {
      remainingHoNames.push(combo);
    }
  }
}
export const ALL_HO_NAMES = [...PREFERRED_HO_NAMES, ...remainingHoNames];

/**
 * 기존 28종 닉네임 -> 새 호(號) 자연 전환 대응표
 */
export const LEGACY_NAME_TO_HO = {
  '따뜻한 햇살': '단하',
  '작은 솔잎': '송림',
  '느긋한 구름': '운암',
  '운수': '운암',
  '편안한 나무': '청림',
  '고요한 바람': '청풍',
  '맑은 이슬': '백로',
  '포근한 안개': '운하',
  '잔잔한 물결': '청파',
  '은은한 달빛': '한월',
  '푸른 산들바람': '송풍',
  '보슬한 봄비': '청로',
  '고운 노을빛': '연하',
  '깊은 산새': '청성',
  '차분한 돌담': '석암',
  '단정한 연꽃': '연당',
  '그윽한 차향': '담향',
  '아득한 운해': '운림',
  '수줍은 들꽃': '매향',
  '넉넉한 바위': '석천',
  '투명한 여울': '벽계',
  '다정한 등불': '고등',
  '산뜻한 대숲': '죽림',
  '평온한 솔숲': '송암',
  '조용한 별빛': '은월',
  '담백한 한지': '담재',
  '선선한 처마': '송정',
  '맑은 풍경음': '송성',
  '온화한 새벽': '설월'
};

/**
 * 주어진 이름이 유효한 호(號) 규칙(앞글자 + 뒷글자)에 맞는지 검사합니다.
 */
export function isValidHoName(name) {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (trimmed.length !== 2 || EXCLUDED_HO_NAMES.has(trimmed)) return false;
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
 * 신규 방문자에게 익숙하고 멋진 상위 대표 호 중 하나를 선택합니다.
 */
export function pickRandomHoName(excludeSet = null) {
  const topPool = PREFERRED_HO_NAMES.slice(0, 24);
  if (!excludeSet || excludeSet.size === 0) {
    return topPool[Math.floor(Math.random() * topPool.length)];
  }
  const topCandidates = topPool.filter((n) => !excludeSet.has(n));
  if (topCandidates.length > 0) {
    return topCandidates[Math.floor(Math.random() * topCandidates.length)];
  }
  const fallback = ALL_HO_NAMES.find((n) => !excludeSet.has(n));
  return fallback || ALL_HO_NAMES[0];
}

/**
 * 방(산방) 안에서 중복되지 않는 호(號)를 익숙하고 멋진 이름 순으로 배정합니다.
 * 1) 희망 이름이 유효하고 중복이 아니면 그대로 유지
 * 2) 중복이거나 비어 있으면 ALL_HO_NAMES(익숙하고 멋진 대표 호 우선)에서 가장 앞선 미사용 호 선택
 */
export function pickUniqueHoName(takenSet, desiredName = '') {
  const normalized = migrateLegacyNameToHo(desiredName) || (typeof desiredName === 'string' ? desiredName.trim() : '');
  if (normalized && isValidHoName(normalized) && !takenSet.has(normalized)) {
    return normalized;
  }

  const preferred = ALL_HO_NAMES.find((n) => !takenSet.has(n));
  if (preferred) {
    return preferred;
  }

  return `${normalized || '청풍'} 객`;
}

/**
 * 두 접속자가 같은 호(號)를 가졌을 때 누가 양보(변경)할지 결정합니다.
 * - 먼저 입장한(joinedAt이 작은) 접속자가 기존 호를 유지합니다.
 * - joinedAt이 같으면 id 문자열이 작은 접속자가 유지합니다.
 */
export function shouldYieldNameCollision(selfPeer, otherPeer) {
  const selfJoined = Number(selfPeer?.joinedAt || 0);
  const otherJoined = Number(otherPeer?.joinedAt || 0);
  if (selfJoined !== otherJoined) {
    return selfJoined > otherJoined;
  }
  return String(selfPeer?.id || '') > String(otherPeer?.id || '');
}
