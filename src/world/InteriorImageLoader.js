/**
 * InteriorImageLoader — 청풍사 내부 기준 이미지 단일 로드 & 메모리 캐시
 * (CheongpungInteriorBuilder 병풍 + MuryangsujeonBuilder 우물천창에서 중복 요청 방지)
 */

const INTERIOR_IMAGE_URL = 'assets/interior/cheongpung-interior.webp?v=20261219-p1';
let cachedPromise = null;

export function loadCheongpungInteriorImage() {
  if (cachedPromise) return cachedPromise;

  cachedPromise = new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      if (iw && ih) {
        resolve(img);
      } else {
        reject(new Error('Invalid interior image dimensions'));
      }
    };
    img.onerror = (err) => {
      cachedPromise = null;
      reject(err);
    };
    img.src = INTERIOR_IMAGE_URL;
  });

  return cachedPromise;
}
