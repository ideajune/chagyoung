/**
 * hoNaming.js — 산사 나그네 순우리말 이름 체계 (96종 친숙하고 고운 우리말 SSOT)
 *
 * - 한자어 없이 누구나 바로 떠올릴 수 있는 짧고 고운 순우리말 96종을 우선순위 순으로 제공합니다.
 * - 방 안 중복 해소, NPC 이름 배정, 삿갓 위 이름표 뜻풀이 툴팁에 클라이언트·서버 공통으로 사용합니다.
 */

export const PURE_KOREAN_NAMES = [
  { name: '윤슬', meaning: '햇빛이나 달빛에 비쳐 반짝이는 잔물결' },
  { name: '솔바람', meaning: '소나무 숲 사이로 불어오는 맑은 바람' },
  { name: '달무리', meaning: '달 둘레에 둥글게 서리는 은은한 빛' },
  { name: '물안개', meaning: '연못과 계곡 위로 피어오르는 안개' },
  { name: '산울림', meaning: '산자락을 타고 멀리 퍼지는 맑은 울림' },
  { name: '풀내음', meaning: '이슬 머금은 풀잎에서 풍기는 향기' },
  { name: '구름결', meaning: '하늘에 잔잔히 흐르는 구름의 결' },
  { name: '새벽별', meaning: '동트기 전 하늘을 지키는 맑은 별' },
  { name: '노을빛', meaning: '해 질 녘 산마루를 물들이는 빛깔' },
  { name: '이슬비', meaning: '소리 없이 포근하게 내리는 보슬비' },
  { name: '별무리', meaning: '밤하늘에 다정히 모여 빛나는 별들' },
  { name: '단비', meaning: '마른 땅과 마음을 적셔 주는 반가운 비' },
  { name: '꽃샘', meaning: '봄꽃이 피기 전 찾아오는 서늘한 바람' },
  { name: '차향기', meaning: '찻잔에서 은은하게 피어오르는 향기' },
  { name: '여울', meaning: '맑은 물이 돌 위를 감돌며 흐르는 곳' },
  { name: '소나기', meaning: '한여름 산사를 시원하게 씻어 주는 비' },
  { name: '가람', meaning: '예부터 큰 강을 부르던 순우리말' },
  { name: '아람', meaning: '햇살에 잘 익어 저절로 벌어진 가을 열매' },
  { name: '하늬바람', meaning: '서쪽 하늘에서 불어오는 선선한 바람' },
  { name: '꽃구름', meaning: '노을에 물들어 꽃처럼 피어난 구름' },
  { name: '바람결', meaning: '볼을 스치고 지나가는 부드러운 바람' },
  { name: '햇무리', meaning: '해 둘레에 둥글게 나타나는 빛의 고리' },
  { name: '산들바람', meaning: '나뭇잎을 살랑 흔드는 가벼운 바람' },
  { name: '달빛', meaning: '고요한 산사 마당에 내려앉은 달의 빛' },
  { name: '솔잎', meaning: '푸른 소나무에 돋은 향기로운 잎' },
  { name: '들꽃', meaning: '산길 옆에 소박하게 피어난 야생화' },
  { name: '산새', meaning: '깊은 숲속에서 맑게 노래하는 새' },
  { name: '처마끝', meaning: '풍경이 매달려 바람을 맞는 기와 끝' },
  { name: '눈꽃', meaning: '나뭇가지마다 하얗게 내려앉은 눈송이' },
  { name: '안개꽃', meaning: '안개처럼 하얗고 여리게 피어나는 꽃' },
  { name: '별빛', meaning: '어두운 밤길을 조용히 비추는 별의 빛' },
  { name: '물결', meaning: '바람에 밀려 잔잔히 일렁이는 수면' },
  { name: '햇살', meaning: '구름 사이로 따뜻하게 쏟아지는 빛줄기' },
  { name: '새벽녘', meaning: '어둠이 물러가고 아침이 열리는 시간' },
  { name: '해질녘', meaning: '하루가 저물며 하늘이 붉어지는 때' },
  { name: '초승달', meaning: '밤하늘에 가늘고 곱게 뜬 초저녁 달' },
  { name: '보름달', meaning: '산사 지붕 위로 둥글고 환하게 뜬 달' },
  { name: '그믐달', meaning: '새벽녘 하늘에 수줍게 남은 작은 달' },
  { name: '산마루', meaning: '등성이에서 가장 높게 솟은 산의 어깨' },
  { name: '숲길', meaning: '나무 그늘이 드리워진 고요한 오솔길' },
  { name: '돌담', meaning: '둥근 돌을 차곡차곡 쌓아 올린 낮은 담' },
  { name: '오솔길', meaning: '혼자 걷기 좋게 구불구불 이어진 작은 길' },
  { name: '샘물', meaning: '바위틈에서 쉼 없이 솟아나는 맑은 물' },
  { name: '옹달샘', meaning: '숲속 깊은 곳에 고여 있는 작은 샘' },
  { name: '꽃잎', meaning: '봄바람을 타고 사뿐히 내려앉는 꽃의 잎' },
  { name: '단풍잎', meaning: '가을빛으로 곱게 물든 나뭇잎' },
  { name: '낙엽', meaning: '계절을 건너 땅에 내려앉은 마른 잎' },
  { name: '솔향', meaning: '소나무 숲을 걸을 때 감도는 그윽한 향' },
  { name: '대숲', meaning: '바람이 불면 사각사각 소리 내는 대나무 숲' },
  { name: '구름다리', meaning: '안개 낀 계곡 위로 놓인 아득한 다리' },
  { name: '무지개', meaning: '비 갠 뒤 산 너머로 걸리는 일곱 빛깔' },
  { name: '은하수', meaning: '밤하늘을 가로지르는 별들의 강물' },
  { name: '미리내', meaning: '은하수를 뜻하는 아름다운 순우리말' },
  { name: '나래', meaning: '하늘을 향해 펼치는 자유로운 날개' },
  { name: '다솜', meaning: '애틋한 사랑을 뜻하는 옛 우리말' },
  { name: '마루', meaning: '산의 꼭대기이자 집 안의 넓은 툇마루' },
  { name: '보라빛', meaning: '해 질 녘 하늘 끝자락에 번지는 빛깔' },
  { name: '쪽빛', meaning: '맑은 가을 하늘처럼 깊고 푸른 빛' },
  { name: '연두빛', meaning: '봄에 막 돋아난 새싹의 여린 초록빛' },
  { name: '옥빛', meaning: '맑은 계곡물처럼 투명한 푸른빛' },
  { name: '새싹', meaning: '겨울을 이겨 내고 처음 고개 든 잎' },
  { name: '도토리', meaning: '참나무 아래 데굴데굴 굴러다니는 열매' },
  { name: '솔방울', meaning: '소나무 가지에서 떨어지는 정겨운 방울' },
  { name: '연꽃', meaning: '맑은 연못 위에 단정히 피어나는 꽃' },
  { name: '들국화', meaning: '가을 산길에 은은한 향을 퍼뜨리는 꽃' },
  { name: '매화', meaning: '눈 속에서도 가장 먼저 봄을 알리는 꽃' },
  { name: '목련', meaning: '봄볕 아래 우아하게 피어나는 하얀 꽃' },
  { name: '산수유', meaning: '이른 봄 노랗게 산자락을 밝히는 꽃' },
  { name: '진달래', meaning: '봄산에 연분홍빛으로 피어나는 꽃' },
  { name: '억새', meaning: '가을바람에 은빛으로 일렁이는 풀' },
  { name: '갈대', meaning: '물가에서 바람을 따라 춤추는 풀' },
  { name: '반딧불', meaning: '여름밤 숲속을 조용히 밝히는 작은 빛' },
  { name: '풀벌레', meaning: '가을밤 풀숲에서 들려오는 정겨운 소리' },
  { name: '종소리', meaning: '산사 마당에 길고 깊게 퍼지는 범종 울림' },
  { name: '풍경소리', meaning: '처마 끝에서 바람이 빚어내는 맑은 소리' },
  { name: '물소리', meaning: '계곡 바위를 타고 흐르는 시원한 소리' },
  { name: '빗소리', meaning: '처마에서 뚝뚝 떨어지는 차분한 소리' },
  { name: '눈송이', meaning: '겨울 하늘에서 소리 없이 내리는 눈' },
  { name: '서리꽃', meaning: '추운 아침 나뭇가지에 피어나는 얼음꽃' },
  { name: '봄바람', meaning: '얼었던 마음을 녹여 주는 포근한 바람' },
  { name: '가을바람', meaning: '하늘을 높고 맑게 열어 주는 선선한 바람' },
  { name: '겨울별', meaning: '차가운 밤공기 속에서 더욱 또렷한 별' },
  { name: '낮달', meaning: '파란 낮 하늘에 희미하게 떠 있는 달' },
  { name: '첫눈', meaning: '그해 겨울 가장 먼저 내려오는 반가운 눈' },
  { name: '함박눈', meaning: '솜뭉치처럼 탐스럽게 펑펑 내리는 눈' },
  { name: '여우비', meaning: '햇볕이 난 날 잠깐 뿌리고 지나가는 비' },
  { name: '보슬비', meaning: '안개처럼 가늘고 조용히 내리는 비' },
  { name: '가랑비', meaning: '보슬비보다 조금 굵게 잔잔히 내리는 비' },
  { name: '봄비', meaning: '새싹을 깨우며 촉촉이 내리는 봄의 비' },
  { name: '가을비', meaning: '단풍을 더욱 짙게 물들이는 차분한 비' },
  { name: '산안개', meaning: '능선을 감싸며 천천히 흐르는 안개' },
  { name: '구름바다', meaning: '산 아래로 끝없이 펼쳐진 하얀 운해' },
  { name: '초록빛', meaning: '여름 산을 가득 채우는 싱그러운 빛깔' },
  { name: '금빛노을', meaning: '서쪽 하늘을 찬란히 물들이는 저녁빛' },
  { name: '맑은샘', meaning: '마음을 비추듯 투명하게 흐르는 샘' },
  { name: '산바람', meaning: '산봉우리를 넘어 불어오는 시원한 바람' }
];

const ENTRY_BY_NAME = new Map(PURE_KOREAN_NAMES.map((entry) => [entry.name, entry]));

export const ALL_HO_NAMES = PURE_KOREAN_NAMES.map((entry) => entry.name);
export const PREFERRED_HO_NAMES = ALL_HO_NAMES.slice(0, 32);

/**
 * 주어진 이름이 유효한 순우리말 이름 목록에 속하는지 검사합니다.
 */
export function isValidHoName(name) {
  if (typeof name !== 'string') return false;
  return ENTRY_BY_NAME.has(name.trim());
}

/**
 * 이미 유효한 순우리말 이름이면 그대로 반환하고, 이전 체계(한자 호·구 닉네임)이면 null을 반환해 새 이름으로 전환합니다.
 */
export function migrateLegacyNameToHo(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  return ENTRY_BY_NAME.has(trimmed) ? trimmed : null;
}

/**
 * 이름의 뜻풀이 메타 정보를 반환합니다. (한자 없이 깔끔한 순우리말 + 뜻풀이 툴팁)
 */
export function describeHoName(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  const entry = ENTRY_BY_NAME.get(trimmed);
  if (!entry) return null;

  return {
    hangul: entry.name,
    hanja: '',
    display: entry.name,
    meaning: entry.meaning,
    tooltip: entry.meaning
  };
}

/**
 * 신규 방문자에게 익숙하고 고운 상위 대표 순우리말 중 하나를 선택합니다.
 */
export function pickRandomHoName(excludeSet = null) {
  const topPool = ALL_HO_NAMES.slice(0, 24);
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
 * 방(산방) 안에서 중복되지 않는 순우리말 이름을 익숙하고 멋진 순으로 배정합니다.
 */
export function pickUniqueHoName(takenSet, desiredName = '') {
  const normalized = migrateLegacyNameToHo(desiredName);
  if (normalized && !takenSet.has(normalized)) {
    return normalized;
  }

  const preferred = ALL_HO_NAMES.find((n) => !takenSet.has(n));
  if (preferred) {
    return preferred;
  }

  return `${normalized || '윤슬'} 나그네`;
}

/**
 * 두 접속자가 같은 이름을 가졌을 때 누가 양보(변경)할지 결정합니다.
 * - 먼저 입장한(joinedAt이 작은) 접속자가 기존 이름을 유지합니다.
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
