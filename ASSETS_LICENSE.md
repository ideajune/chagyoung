# Assets License & Provenance Record

상용 배포를 위한 에셋 라이선스 및 출처 기록입니다.

## 1. 공식 오픈소스 라이브러리 (MIT License)
- `three@0.180.0` (https://threejs.org/) — MIT License

## 2. Poly Haven CC0 1.0 (퍼블릭 도메인 · 상업적 이용 자유)
| 프로젝트 경로 | Poly Haven 에셋 | 출처 URL | 라이선스 |
|---|---|---|---|
| `assets/models/pine.glb` | Pine Sapling Small | https://polyhaven.com/a/pine_sapling_small | CC0 1.0 |
| `assets/materials/wood/*` | Hinoki Planks | https://polyhaven.com/a/hinoki_planks | CC0 1.0 |
| `assets/materials/stone/*` | Concrete Wall 006 | https://polyhaven.com/a/concrete_wall_006 | CC0 1.0 |
| `assets/materials/rock/*` | Rock Boulder Dry | https://polyhaven.com/a/rock_boulder_dry | CC0 1.0 |
| `assets/materials/plaster/*` | Beige Wall 001 | https://polyhaven.com/a/beige_wall_001 | CC0 1.0 |
| `assets/materials/ground/*` | Gravelly Sand | https://polyhaven.com/a/gravelly_sand | CC0 1.0 |
| `assets/environment/woodland.jpg` | Forest Slope (2K 웹 최적화) | https://polyhaven.com/a/forest_slope | CC0 1.0 |

## 3. 배경음 (Freesound · 구역별 위치 기반 배경음)
웹용으로 가공(30Hz 저역 컷, 음량 정규화·리미터, 112kbps MP3 재인코딩)하여 사용합니다.

| 프로젝트 경로 | 사용 구역 | 원본 음원 / 제작자 | 출처 URL | 라이선스 |
|---|---|---|---|---|
| `assets/audio/courtyard-forest-birds.mp3` | 마당 · 차경루 (실내는 저역 통과 필터로 먹먹하게 재사용) | "forest-birds3a.WAV" by pborel — 앞 2.3초·뒤 2초 녹음기 잡음 구간 제거 | https://freesound.org/s/474342/ | CC0 1.0 |
| `assets/audio/yeonhwaji-stream.mp3` | 연화지 · 청풍교 | "stream2.wav" by gluckose | https://freesound.org/s/333987/ | CC0 1.0 |
| `assets/audio/wishgarden-night-insects.mp3` | 소원등 정원 | "Yeongdong Summer Night – Insect Chorus Soundscape" by Cheolmin_Lee | https://freesound.org/s/841277/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/) — **출처 표기 필수** |
| `assets/audio/wind-bell.mp3` | 처마끝 풍경종 (클릭 효과음) | "Wind_bell.mp3" by Taira Komori | https://freesound.org/s/212818/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/) — **출처 표기 필수** |

> CC BY 4.0 표기 문구:
> - "Yeongdong Summer Night – Insect Chorus Soundscape" by Cheolmin_Lee (https://freesound.org/s/841277/), licensed under CC BY 4.0. 변경 사항: 음량 정규화·필터·재인코딩.
> - "Wind_bell.mp3" by Taira Komori (https://freesound.org/s/212818/), licensed under CC BY 4.0.

## 4. 자체 제작 / 사용자 보유 에셋
- **산사 나그네 캐릭터 (`src/engine/MonkLoader.js`)**: 100% 자체 코드 제작 절차적 3D 캐릭터 (외부 GLB 의존 0%, 상용 배포 완전 자유)
- `assets/environment/mountain-vista.jpg`: 사용자 촬영/보유 이미지
- `청광사 내부 이미지.jpg`: 사용자 생성/보유 이미지
