# 개발 공통 브리프 (모든 개발 에이전트 필독)

서비스 "모여" — 대학 팀플 모임 웹 서비스. 기말 텀프로젝트(고급웹프로그래밍) 제출용이자 실제로 써도 흠잡을 곳 없는 수준이 목표.
**설계의 기준은 `C:/moyeo/docs/plan.md`(기획서 원고, 2447줄)** 이다. 맡은 부분의 해당 절을 반드시 직접 읽고 그대로 구현한다. 원고와 다르게 해야 할 이유가 생기면 구현은 합리적으로 하고, 최종 보고에 "원고와 다른 점"으로 적는다.

## 확정 환경
- Next.js 16.5 (App Router, `src/`, Turbopack), React 19.3, TypeScript strict. **이 Next.js는 학습 데이터와 다를 수 있다. 코드를 쓰기 전에 `node_modules/next/dist/docs/`에서 쓰려는 기능(route handler, params가 Promise인지, layout, loading/error/not-found, server/client component, metadata 등)을 확인하라.**
- **Tailwind 없음.** 원고 11.2절의 Tailwind 언급은 무시. 스타일은 `src/app/globals.css`의 CSS 변수(원고 5장 토큰) + 컴포넌트별 CSS Modules(`*.module.css`). 인라인 style 남발 금지.
- 글꼴 Pretendard: `<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">` 를 root layout `<head>`에.
- 아이콘은 `lucide-react`만. 이모지 아이콘 금지.
- 설치된 라이브러리: firebase 13, firebase-admin 14, zod 4, lucide-react, @dnd-kit/core·sortable, vitest, @playwright/test. 새 패키지가 꼭 필요하면 `npm i`(peer 충돌 시 원인 해결, --force 금지) 하고 보고에 적는다. 단, 워크트리(C:/moyeo-*)에서는 node_modules가 C:/moyeo와 공유(정션)이므로 설치는 C:/moyeo에서 하고 보고할 것.
- Firebase는 **에뮬레이터 전용**으로 개발: 프로젝트 ID `demo-moyeo`, Auth 9099, Firestore 8080 (`firebase.json`, `.env.local`). 실행: `npx firebase-tools@15 emulators:start --only auth,firestore` (Java 있음). 한 번만 실행하려면 `npx firebase-tools@15 emulators:exec --only auth,firestore "<명령>"`.
  - 다른 에이전트가 이미 에뮬레이터를 띄웠을 수 있다. 포트가 사용 중이면 그대로 재사용하거나, 테스트는 `emulators:exec`로 돌린다. 남이 띄운 프로세스를 죽이지 말 것.
- 서버(Route Handler)는 firebase-admin. 환경변수 `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`가 있으면 에뮬레이터로 붙는다.
- 로그인: 구글 로그인(GoogleAuthProvider, 에뮬레이터에서도 동작). **에뮬레이터일 때만** 로그인 화면에 "테스트 계정으로 로그인"(이메일/비번, 예: minji@test.dev / 서준·하은·도윤·나 등)을 보여 E2E 테스트와 시연이 가능하게 한다.
- 시간대는 한국(Asia/Seoul). 날짜 계산은 `src/domain/date.ts`에 모은다.

## 코드 규칙 (원고 6장)
- 계층: 컴포넌트 → hooks → services(브라우저) / server(서버 전용, `import "server-only"`) / domain(순수 함수·타입, React·Firebase import 금지).
- `src/domain/types.ts`는 원고 7.2절 그대로 이미 들어 있다. 필드 이름을 바꾸지 말 것. 부족하면 추가만.
- `any` 금지. 외부 입력(요청 본문, Firestore 문서)은 zod로 런타임 검증.
- API 응답 형식·오류 코드는 원고 8.1·8.3·8.4절 그대로.
- UI 문구는 원고 4장 문구(해요체) 그대로. 빈 상태·로딩(skeleton)·오류·권한 없음 상태를 모든 화면에 만든다.
- 접근성: 원고 5.8절. 키보드 조작, 보이는 포커스, 드래그 대안(메뉴로 이동), aria-live, 대비 4.5:1, 클릭 영역 최소 40px.
- PC(1280~1440px) 기준 레이아웃: 사이드바 + 본문 + 오른쪽 상세 패널. 좁은 화면에서도 깨지지 않게(보조).

## 작업 방식
- 기능 단위로 잘게 커밋(한국어 메시지, 예: "투표 API: 투표하기·마감"). push 금지.
- 끝내기 전에 반드시: `npx tsc --noEmit` 오류 0, `npm run lint` 오류 0, 맡은 테스트 통과, `npm run build` 성공(워크트리에서도). 실패를 숨기지 말고 보고.
- 다른 에이전트 담당 파일은 고치지 않는다. 공용 파일(globals.css, types.ts, schemas.ts, firestore.rules, Sidebar 등)을 꼭 고쳐야 하면 최소한으로, 보고에 정확히 적는다.
- 최종 보고(한국어, 짧게): 만든 것 / 검증 결과(명령과 결과) / 원고와 다른 점 / 남은 문제.
