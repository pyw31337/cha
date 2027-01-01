# CC0 실사 에셋 출처 (박서준 차차차 — 비 오는 도시)

번들 경로: `public/cc0/` → 배포 URL `https://pyw31337.github.io/cha/cc0/...` (`pub("cc0/...")` 로 참조)

이 폴더의 모든 에셋은 **CC0 1.0 Universal (공개 도메인)** 로 배포되는 무료 에셋이며, 게임 번들에 로컬로 포함된다(외부 hotlink 없음).
다운로드·검증일: 2026-12-31. **2027-01-01 압축 개편**: 원본(1K JPG 15장 + 2K HDRI 6.76MB + 1K PNG 잎 카드)을 512² WebP 텍스처 · 512×256 RGBE HDRI · 512² WebP 알파 잎 카드로 축소·재압축해 합계 약 10.8MB → **약 1.24MB (88% 절감)**. 아래 표의 `원본` 열은 출처 확인용 원본 파일명이고, 번들에는 압축본(`*_512.webp`, `vignaioli_night_512.hdr`, `leaf_cluster_card_512.webp`)이 들어 있다.

## 라이선스 근거
- **Poly Haven** — 모든 에셋 CC0: https://polyhaven.com/license (CC0 1.0 Universal, 출처 표기 의무 없음 — 여기 기록은 자발적 출처임)
- **ambientCG** — 모든 에셋 CC0 1.0: https://docs.ambientcg.com/license/

## HDRI (환경맵 + 배경 하늘)
| 파일 | 원본 | 출처 | 라이선스 |
|---|---|---|---|
| `hdri/vignaioli_night_512.hdr` (512×256 RGBE) | Vignaioli Night (2K HDR) | https://polyhaven.com/a/vignaioli_night · https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/vignaioli_night_2k.hdr | CC0 1.0 (Poly Haven) |
- 밤비 오는 유럽 구시가지 광장(젖은 바닥·따뜻한 가로등·상점 불빛) HDRI. `scene.environment`(PMREM)와 스카이돔 배경 하늘에 적용.

## PBR 텍스처 세트 (Poly Haven, 원본 1K JPG: `diff` 알베도 · `nor_gl` OpenGL 노멀 · `arm` AO/Roughness/Metalness → 번들 512² WebP)
| 세트 | 용도 | 출처 | 파일 |
|---|---|---|---|
| `asphalt_02/` | 젖은 도로 아스팔트(균열·골재) 알베도 합성, 노멀, 러프니스 | https://polyhaven.com/a/asphalt_02 | `asphalt_02_diff_512.webp`, `asphalt_02_nor_gl_512.webp`, `asphalt_02_arm_512.webp` (원본 `*_1k.jpg`) |
| `concrete_pavement_02/` | 보도 콘크리트 블록·연석 | https://polyhaven.com/a/concrete_pavement_02 | `concrete_pavement_02_diff_512.webp`, `..._nor_gl_512.webp`, `..._arm_512.webp` (원본 `*_1k.jpg`) |
| `concrete_tile_facade/` | 건물 외벽 파사드(콘크리트 타일, 트라이플래너) | https://polyhaven.com/a/concrete_tile_facade | `concrete_tile_facade_diff_512.webp`, `..._nor_gl_512.webp`, `..._arm_512.webp` (원본 `*_1k.jpg`) |
| `corrugated_iron_02/` | 다크 메탈릭 고속도로 가드레일 | https://polyhaven.com/a/corrugated_iron_02 | `corrugated_iron_02_diff_512.webp`, `..._nor_gl_512.webp`, `..._arm_512.webp` (원본 `*_1k.jpg`) |
| `bark_brown_01/` | 가로수 나무껍질 | https://polyhaven.com/a/bark_brown_01 | `bark_brown_01_diff_512.webp`, `..._nor_gl_512.webp`, `..._arm_512.webp` (원본 `*_1k.jpg`) |

원본 URL 패턴: `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/<id>/<id>_<map>_1k.jpg` (map = `diff` | `nor_gl` | `arm`).
압축본 규격: 512×512 WebP — `diff`/`arm` 품질 80(arm 82), `nor_gl` 품질 90.

## 잎 클러스터 알파 카드 (ambientCG CC0 합성)
| 파일 | 원본 소스 | 출처 |
|---|---|---|
| `foliage/leaf_cluster_card_512.webp` (512² RGBA WebP, 알파 유지) | Leaf001(넓은잎) + Leaf003(깃꼴 겹잎) 사진 텍스처의 Color·Opacity 맵을 여러 장 겹쳐 합성한 1024² RGBA 잎 카드(원본 `leaf_cluster_card.png`) | https://ambientcg.com/a/Leaf001 · https://ambientcg.com/a/Leaf003 (zip: `Leaf001_1K-JPG.zip`, `Leaf003_1K-JPG.zip`) |
- 가로수 수관을 막대사탕 구체 대신 입체감 있는 잎 카드 6장 교차 배치로 구성하는 데 사용.
- 합성 스크립트: 원본 사진을 회전·축소·밝기 변주하여 타원형 수관 클러스터로 합성 후 가장자리 페이드.

## 라이선스 확인 메모
- Poly Haven / ambientCG 모두 사이트 라이선스 페이지에서 전 에셋 CC0 1.0을 명시(2026-12-31 확인).
- 상용 게임 리핑 모델·출처 불명 에셋·Genesis GV80 실사 GLB는 사용하지 않았다. 차량은 기존 자체 고폴리 모델에 HDRI 환경맵 + PBR 클리어코트를 적용했다.
