# 모여 — 대학 팀플 모임 서비스

> 정할 것은 투표로 빨리 정하고, 한 일은 기록으로 남긴다.

대학 팀플에서 **정해야 할 것**(언제 · 어디서 · 누가 · 무엇을)과 **남겨야 할 것**(누가 무엇을 했는가)이 단톡방 대화 속에 흩어지는 문제를 푸는 웹 서비스입니다. 고급웹프로그래밍 기말 텀프로젝트로 만들었고, 설계의 기준은 기획서 원고 [`docs/plan.md`](docs/plan.md)입니다.

![팀 대시보드](docs/screens/foundation-06-dashboard.png)

## 핵심 기능

| 영역 | 하는 일 |
|---|---|
| 팀 · 초대 | 팀 만들기, 초대 링크(미리보기 · 7일 만료 · 재발급), 팀마다 다른 닉네임 · 역할 이름, 팀장 위임, 나가기, 팀 삭제(72시간 유예) |
| 대시보드 | D-day · 진행률, 고정 공지, 내 할 일, 진행 중 투표, 팀원 현황, 최근 활동 |
| 역할분담 | 칸반 3열(드래그 + 키보드 · 메뉴 이동), 상세 패널 딥링크, 배정 수락/거절, 마감(남의 카드는 늦추기만), 링크 첨부, 의견, 검색 · 담당자 필터 |
| 투표 | 장소 · 안건 · 역할 투표, 익명/기명, 단일/복수, 후보 추가, 정족수, 동점 결선 · 추첨 — 집계와 마감 판정은 서버가 서버 시각으로 |
| 일정 · 회의록 | 가능한 시간 칠하기, 겹침 표시 · 추천 시간 → 팀장이 확정하면 회의가 생김, 참석 체크(잠금), 메모 충돌 감지, 결정 사항 → 할 일 |
| 기록 · 리포트 | 고칠 수 없는 활동 기록, 팀원별 기여도 표, 교수님 제출용 A4 인쇄 리포트 |
| 경고 · 추방 | 자동 근거(마감 지난 일 · 결석)가 있을 때만 발의 → 재청 → 소명 → 검토 → 추방 투표. 대상자는 추방 뒤에도 자기 사건 기록을 볼 수 있음 |

| 역할분담 | 투표 | 경고 사건 |
|---|---|---|
| ![칸반 보드](docs/screens/tasks-01-board.png) | ![장소 투표](docs/screens/votes-01-open-place.png) | ![사건 화면(팀원 시점)](docs/screens/cases-02-member.png) |
| **일정 겹쳐 보기** | **기여도 리포트** | **초대 수락(SSR)** |
| ![일정 격자](docs/screens/votes-07-schedule-overlap.png) | ![리포트](docs/screens/cases-05-report.png) | ![로그인 전 초대 화면](docs/screens/foundation-02-join-loggedout.png) |

화면 전체 목록은 [`docs/screens/`](docs/screens/)에 있습니다(Playwright로 찍은 1440×900 스크린샷).

## 기술 스택

| 영역 | 사용한 것 |
|---|---|
| 프레임워크 | Next.js 16.5 (App Router, `src/`, Turbopack), React 19.3, TypeScript strict |
| 스타일 | CSS 변수 디자인 토큰(`src/app/globals.css`) + CSS Modules, 글꼴 Pretendard, 아이콘 lucide-react |
| 데이터 · 인증 | Firebase Auth(구글 로그인) · Cloud Firestore(실시간 구독 `onSnapshot`), 서버는 firebase-admin |
| 검증 | zod 4 — 요청 본문 · 서버 응답 · Firestore 문서를 런타임에 검증 |
| 드래그 | @dnd-kit/core · sortable |
| 테스트 | Vitest(단위 · API · 보안 규칙), @firebase/rules-unit-testing, Playwright(화면 점검) |
| API 문서 | OpenAPI 3.1(`public/openapi.yaml`) + Swagger UI(`/api-docs`, swagger-ui-dist 자체 호스팅) |
| 배포(예정) | Vercel + 실제 Firebase 프로젝트 |

## 폴더 구조

```
src/
├─ app/                     App Router — 폴더가 곧 주소 (원고 4.2절 표와 1:1)
│  ├─ page.tsx              랜딩 (SSG)
│  ├─ (public)/             login · join/[code](SSR) · privacy · api-docs (SSG)
│  ├─ (app)/                teams · teams/[teamId]/{tasks,votes,schedule,meetings,report,cases,settings} · me
│  └─ api/**/route.ts       서버 API 29개 (원고 8.4절 #1~#28 + GET /api/me/cases)
├─ components/              ui(표현 전용) · layout · tasks · votes · schedule · meetings · report · case · team · auth
├─ hooks/                   useCollection · useDoc · useTeam · useTasks · useVotes · useCases … (ViewModel 역할)
├─ services/                브라우저 서비스 레이어: apiClient(토큰 · 응답 검증) · taskService · voteApi …
├─ domain/                  순수 함수와 타입 (React · Firebase import 없음): types · schemas · vote · case · report · date …
├─ server/                  서버 전용(server-only): admin · auth · http(withApi) · rateLimit · logs · teams · votes · cases · seed/
└─ lib/                     firebase/client.ts(에뮬레이터 분기) · serverClock
public/openapi.yaml         API 명세
firestore.rules             보안 규칙 (원고 7.4절)
tests/                      unit/ · api/ · rules/
scripts/                    test-emu.mjs(API 테스트 실행) · screens*.mjs(스크린샷 · 여러 계정 흐름 점검)
docs/                       plan.md(기획서) · dev-brief.md · wave2-brief.md(개발 브리프) · ai-log.md(AI 활용 기록) · screens/
```

계층은 **컴포넌트 → hooks → services(브라우저) / server(서버) → domain** 한 방향입니다. 컴포넌트 안에서 `fetch`나 Firestore를 직접 부르지 않습니다.

## 실행 방법 (에뮬레이터, 로컬)

실제 Firebase 프로젝트 없이 **Firebase 에뮬레이터만으로** 모든 기능이 동작합니다.

**필요한 것**: Node.js 20.9 이상(개발은 24에서 확인), Java(JDK) 21 이상 — Firebase 에뮬레이터가 Java로 돌아갑니다

```bash
# 1. 의존성 설치
npm ci

# 2. 환경 변수 (에뮬레이터 값이 이미 들어 있음)
cp .env.local.example .env.local

# 3. 에뮬레이터 켜기 (Auth 9099 · Firestore 8080 · 에뮬레이터 UI 4000) — 터미널 하나를 계속 씀
npx firebase-tools@15 emulators:start --only auth,firestore

# 4. 개발 서버 — 다른 터미널에서
npm run dev

# 5. 예시 데이터 넣기 (테스트 계정 5개 + "웹프 3조" 할 일 13 · 투표 7 · 일정 1 · 회의 4 · 사건 1)
curl -X POST http://localhost:3000/api/dev/seed
```

http://localhost:3000/login 에서 **"테스트 계정으로 로그인"**(에뮬레이터일 때만 보임)을 누르면 됩니다.

| 계정 | 이메일 | "웹프 3조"에서 |
|---|---|---|
| 민지 | `minji@test.dev` | 팀장 · 기획 |
| 서준 | `seojun@test.dev` | 백엔드 |
| 하은 | `haeun@test.dev` | 디자인 |
| 도윤 | `doyun@test.dev` | 조사 · 경고 사건(c1)의 대상자 |
| 나 | `me@test.dev` | 프론트 (두 번째 팀 "DB 2조"의 팀장) |

비밀번호는 모두 **`moyeo1234`** 입니다.

- 예시 데이터는 기획서 4.4절의 "오늘"(2026-11-26 목 14:30)에 맞춰져 있습니다. 원고 그대로의 단계(사건의 소명 기간 등)로 보고 싶으면 dev 서버를 `MOYEO_DEMO_NOW="2026-11-26T14:30"`으로 켜세요. 에뮬레이터에서만 적용되고, 서버가 켜진 순간을 그 시각으로 보고 이어서 흐릅니다.
- `/api/dev/seed`는 에뮬레이터가 아니면 404입니다. 다시 부르면 예시 데이터를 지우고 새로 넣습니다.
- API 명세는 http://localhost:3000/api-docs 에서 볼 수 있습니다(토큰 받는 법도 그 페이지 위쪽에 있음).

## 테스트

| 명령 | 내용 | 에뮬레이터 |
|---|---|---|
| `npm test` | 단위 테스트(도메인 순수 함수 · reducer · 스키마 · apiClient) + 명세 대조. API 테스트는 에뮬레이터가 없으면 건너뜀 | 필요 없음 |
| `npm run test:emu` | 전체 + **API 테스트**(Route Handler를 에뮬레이터 위에서 호출, 정상 · 오류 코드별). 테스트 전용 포트 9199 · 8180을 띄웠다가 정리 | 자동으로 띄움 |
| `npm run test:rules` | **Firestore 보안 규칙** 허용 · 거부 테스트 (포트 8085) | 자동으로 띄움 |
| `npx vitest run tests/api/openapi.test.ts` | `public/openapi.yaml` ↔ 실제 라우트 1:1, 명세 예시 ↔ zod 스키마, 오류 예시 ↔ 오류 표 | 필요 없음 |
| `npm run typecheck` · `npm run lint` | TypeScript · ESLint | — |
| `npm run build` | 프로덕션 빌드 | — |
| `node scripts/screens.mjs` 등 | Playwright(Chrome)로 화면 스크린샷 · 여러 계정 흐름 점검 → `docs/screens/` (dev 서버 · 에뮬레이터 · seed 필요) | 필요 |

## 실제 Firebase · Vercel 연결 (원고 11.6절 요약)

코드는 바꾸지 않고 **환경 변수만** 바꿉니다.

1. Firebase 콘솔에서 프로젝트 만들기(무료 Spark 요금제)
2. Authentication → 로그인 방법 → **Google** 켜기
3. Firestore 데이터베이스 만들기 (위치 서울 `asia-northeast3`, 프로덕션 모드)
4. 웹 앱 등록 → 설정 값(API 키 · Auth 도메인 · 프로젝트 ID · 앱 ID) 확인
5. 서비스 계정 → 새 비공개 키(JSON) 생성 → Base64로 변환해 `FIREBASE_SERVICE_ACCOUNT_B64`에 (**저장소에 올리지 않기**)
6. 보안 규칙 · 인덱스 올리기: `npx firebase-tools@15 deploy --only firestore:rules,firestore:indexes --project <프로젝트 ID>`
7. Vercel에 GitHub 저장소 연결 → 환경 변수 입력 → 배포
   - `NEXT_PUBLIC_FIREBASE_PROJECT_ID` · `NEXT_PUBLIC_FIREBASE_API_KEY` · `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` · `NEXT_PUBLIC_FIREBASE_APP_ID` = 콘솔 값
   - `FIREBASE_SERVICE_ACCOUNT_B64` = 5번 값 (비밀, `NEXT_PUBLIC_` 붙이지 않음)
   - `MOYEO_HASH_SECRET` = 32자 이상 임의 문자열 (비밀, 추방된 사람의 이메일 해시용). **없으면 추방 투표 열기가 503**으로 막힌다
   - `NEXT_PUBLIC_USE_EMULATORS` · `FIRESTORE_EMULATOR_HOST` · `FIREBASE_AUTH_EMULATOR_HOST`는 **넣지 않음**
8. Authentication → 설정 → 승인된 도메인에 Vercel 주소 추가
9. 배포 주소에서 두 계정으로 전체 흐름 확인

### 실제 DB 시연 데이터 넣기

배포된 사이트에 원고 4.4의 예시 팀("웹프 3조" t1 · "DB 2조" t2)을 넣고, t1에 시연용 초대 링크를 겁니다.

```bash
node scripts/seed-prod.mjs --dry-run   # 쓸 문서 수 · 지울 예전 예시 문서 수만 보기
node scripts/seed-prod.mjs             # 실제로 넣기 → 마지막 줄에 초대 링크
node scripts/seed-prod.mjs --with-passwords   # 위 + 시드 계정 5개에 이메일 · 비밀번호(시연용 계정 로그인)
node scripts/seed-prod.mjs --users-only       # 팀 데이터는 그대로 두고 시드 계정(Auth u-*)의 이메일 · 비밀번호 · 이름만 맞추기
```

- 서비스 계정은 `.env.vercel.local`(`vercel env pull`)의 `FIREBASE_SERVICE_ACCOUNT_B64`를 쓰고, 에뮬레이터 환경 변수는 지우고 시작합니다.
- 실제 환경엔 시연 시계가 없으므로 원고 날짜를 **하루 단위로** 옮겨 원고의 "오늘 14:30"이 실행 시점 직전의 14:30이 되게 합니다(마감 · 소명 기간 · 진행 중 투표가 원고 그대로 보임). 며칠 지나면 다시 실행하세요.
- 지우고 다시 쓰는 범위는 `teams/t1` · `teams/t2`(하위 문서 포함) · 두 팀의 초대 코드 · `users/u-*` · Auth `u-*`뿐이고, 다른 팀은 수정 시각까지 그대로인지 확인합니다. **다시 넣으면 t1에서 생긴 기록(초대로 들어온 사람의 가입 포함)은 지워집니다.** 초대 코드(만료 2027-02-28)는 다시 넣어도 그대로 유지됩니다.
- **배포 사이트에서 시연용 계정으로 로그인**: Vercel 환경 변수 `NEXT_PUBLIC_DEMO_LOGIN=true`면 로그인 화면에 시연용 계정 버튼(민지 · 서준 · 하은 · 도윤 · 윤서)이 보입니다. 이메일/비밀번호 로그인이라 Firebase Authentication에서 **이메일/비밀번호** 제공업체를 켜고, 시드 계정에 비밀번호를 넣어야 합니다(`--with-passwords` 또는 `--users-only`). 옵션 없이 다시 넣어도 Auth 계정은 이름만 바뀌고 이미 넣은 이메일 · 비밀번호는 그대로 남습니다. 발표가 끝나면 `NEXT_PUBLIC_DEMO_LOGIN`을 지우고 다시 배포하면 버튼이 사라집니다.

## 강의 이론 적용

억지로 붙이지 않고 실제 설계 결정과 이어진 것만 33개 항목으로 정리했습니다 → [기획서 10장 "강의 이론 적용표"](docs/plan.md#10-강의-이론-적용표)

몇 가지만 꼽으면:

| 이론 (주차) | 이 서비스에서 |
|---|---|
| Cookie · Session · Token (2주) | 서버리스에는 세션을 둘 곳이 없어 Firebase ID 토큰을 `Authorization: Bearer`로 |
| HTTP 상태 코드 (2주) | 401 · 403 · 404(팀원이 아니면 숨김) · 409 · 410 · 422 · 429를 상황별로 — [`/api-docs`](public/openapi.yaml) |
| CSR · SSR · SSG (12주) | 랜딩 · API 문서 SSG / 초대 화면 SSR / 팀 공간 CSR(실시간 구독) |
| Route Handler (12주) | 공정성이 필요한 작업(가입 · 투표 집계 · 경고 사건)만 서버 API 29개로 |
| 런타임 검증, `any` 금지 (9주) | 요청 · 응답 · Firestore 문서를 zod로 검증, 타입은 스키마에서 뽑음 |
| Swagger · 테스트 (14주) | OpenAPI 명세 + 명세 대조 테스트, 정상 · 오류 API 테스트, 보안 규칙 테스트 |

## 문서

- [`docs/plan.md`](docs/plan.md) — 총 기획서(문제 정의 · 기능 명세 · 화면 · 디자인 시스템 · 아키텍처 · 데이터 모델 · API · 품질 · 개발 계획)
- [`public/openapi.yaml`](public/openapi.yaml) · `/api-docs` — API 명세
- [`docs/ai-log.md`](docs/ai-log.md) — AI 활용 기록(보고서용)
- [`docs/dev-brief.md`](docs/dev-brief.md) · [`docs/wave2-brief.md`](docs/wave2-brief.md) — 개발 에이전트에게 준 브리프
