# cha-leaderboard — 박서준 차차차 전 기기 공유 리더보드 (Cloudflare Worker + D1)

게임의 `src/lib/leaderboard.ts`가 호출하는 REST API 템플릿입니다.

## API 계약

| Method | Path | 설명 |
| --- | --- | --- |
| `GET` | `/scores?limit=20&units=m` | 점수 내림차순 상위 N개 (1~100, 기본 20). 응답: `[{ id, name, score, distance, maxCombo, date }]` |
| `POST` | `/scores` | `{ name, score, distance, maxCombo, date, distanceUnit }` 저장 → `201 { entry, rank }` |
| `PATCH` | `/scores/:id` | `{ name }` — 저장된 기록의 닉네임을 제자리에서 변경 → `200 { entry, rank }` |
| `GET` | `/health` | `{ ok: true }` |

- `distance`는 미터(m) 정수, `date`는 ISO-8601 문자열, `name`은 최대 12자.
- `distanceUnit`: `"m"`이면 미터, 생략하면 v3~v6 클라이언트의 시뮬 거리(1 km = 320). 오래된 행(`distance_unit = 'sim'`)은 `GET ...&units=m`에서 미터로 변환해 반환하고, 파라미터가 없으면 예전처럼 원본 값을 그대로 반환합니다.
- CORS: `https://pyw31337.github.io` 및 localhost 허용. 다른 도메인에서 쓸 땐 `worker.js`의 `ALLOWED_ORIGINS`에 추가.
- 게임 클라이언트는 API가 없거나 오프라인이어도 `localStorage`로 자동 폴백하고, 온라인이 되면 두 목록을 합쳐 중복 제거합니다.

## 배포

```sh
cd cha-leaderboard-worker
npx wrangler d1 create cha-leaderboard          # 출력된 database_id를 wrangler.toml에 붙여넣기
npx wrangler d1 execute cha-leaderboard --file=schema.sql --remote
npx wrangler deploy
```

이미 운영 중인 DB에는 `distance_unit` 컬럼만 추가하면 됩니다(기존 행은 `sim` 유지):

```sh
npx wrangler d1 execute cha-leaderboard --file=migrations/0001_distance_unit.sql --remote
npx wrangler deploy
```

배포 후 나온 URL(예: `https://cha-leaderboard.<subdomain>.workers.dev`)을
게임 빌드에 반영:

```sh
VITE_LEADERBOARD_API=https://cha-leaderboard.<subdomain>.workers.dev npx vite build --config vite.pages.config.ts
```

또는 `src/lib/leaderboard.ts`의 기본 상수 `LEADERBOARD_API_URL`만 바꿔도 됩니다.

## 로컬 테스트

```sh
npx wrangler d1 execute cha-leaderboard --file=schema.sql --local
npx wrangler dev
curl "http://127.0.0.1:8787/scores?limit=5&units=m"
curl -X POST http://127.0.0.1:8787/scores -H 'Content-Type: application/json' \
  -d '{"name":"박서준","score":12345,"distance":2450,"distanceUnit":"m","maxCombo":7,"date":"2026-12-24T12:00:00.000Z"}'
curl -X PATCH http://127.0.0.1:8787/scores/1 -H 'Content-Type: application/json' -d '{"name":"아빠"}'
```
