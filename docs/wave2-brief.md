# 2차 개발 공통 브리프 (기능 에이전트 3명)

`docs/dev-brief.md`를 먼저 읽고 따른다. 그 위에 아래가 추가된다.

## 현재 상태 (master에 병합 완료)
- 기반: 디자인 토큰·UI 컴포넌트·서버 헬퍼(withApi, requireMember, appendLog …)·apiClient·훅(useCollection/useDoc/useTeam/useApiMutation …)·팀/초대 API #1~13·팀 화면·seed 틀. 공용 API 목록은 아래 "공용 API" 참고. 실제 코드를 열어 시그니처를 확인하라.
- 도메인: `src/domain/date.ts · vote.ts · case.ts · report.ts`(단위 테스트 있음), `src/domain/kstDate.ts`(기반 에이전트가 만든 중복 날짜 모듈 — 새 코드는 `date.ts`를 우선 사용).
- 보안 규칙 `firestore.rules`는 원고 7.4 전체가 들어 있고 규칙 테스트 61개가 통과한다. **브라우저에서 Firestore에 쓸 때는 규칙이 요구하는 형식을 정확히 지켜야 한다**(아래 "규칙이 요구하는 쓰기 형식"). 규칙을 고쳐야 하면 규칙 테스트를 같이 고치고 통과시키고 보고한다.
- 테스트 명령: `npm test`(단위), `npm run test:rules`(규칙, 포트 8085), `npm run test:emu`(API 테스트, 포트 9199/8180 — 다른 에이전트와 겹치므로 아래 전용 포트를 써라).

## 포트 (에이전트끼리 겹치지 않게 — 반드시 지킬 것)
| 에이전트 | dev 서버 | auth | firestore | hub | logging | ui |
|---|---|---|---|---|---|---|
| tasks | 3201 | 9201 | 8201 | 4401 | 4501 | 끔 |
| votes | 3202 | 9202 | 8202 | 4402 | 4502 | 끔 |
| cases | 3203 | 9203 | 8203 | 4403 | 4503 | 끔 |
`firebase.<이름>.json`(예: firebase.tasks.json)을 만들어 위 포트로 에뮬레이터를 띄우고, dev 서버는 해당 포트 환경변수(`FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`, 브라우저용 `NEXT_PUBLIC_…` 에뮬레이터 포트 변수 — `src/lib/firebase/client.ts`가 읽는 이름을 확인)로 띄운다. API 테스트도 같은 포트로. 본인이 띄운 프로세스만 끝날 때 종료. 8080/9099/8085/8180/9199는 건드리지 말 것.

## 작업 위치
각자 git 워크트리(`C:/moyeo-<이름>`, 브랜치 `feat/<이름>`)에서 작업. node_modules는 워크트리마다 따로 설치돼 있다. 새 패키지가 필요하면 그 워크트리에서 설치하고 보고.

## 공용 파일 충돌 규칙
- `src/server/seed/`: 자기 모듈 파일만 추가(tasks.ts / meetings.ts / votes.ts / schedules.ts / cases.ts). 원고 4.4절 예시 데이터 그대로(오늘 = 2026-11-26 14:30 기준; 실제 현재 시각과의 관계는 seed/context의 kst()와 기존 team.ts 방식을 따른다).
- `src/server/teams.ts`의 `TODO(votes/cases)` 자리는 **건드리지 말고**, 자기 모듈에 `syncVotes(teamId, now)` / `syncCases(teamId, now)` / `onMemberLeft(tx 또는 teamId, uid, now)` 같은 함수를 export하고 보고하라. 병합 때 오케스트레이터가 연결한다.
- `src/server/cases.ts`의 `applyKickVoteResult(tx, teamId, vote, decision, now)`는 투표↔사건 계약이다. votes 에이전트는 kick 투표 마감 시 이 함수를 부르고(트랜잭션 읽기 순서 주의), cases 에이전트가 이 함수를 구현한다. 시그니처 변경 금지.
- `src/domain/schemas.ts`, `types.ts`, `globals.css`, UI 컴포넌트: 꼭 필요할 때 **추가만**.
- 사이드바·라우팅 틀은 이미 있다. 자기 메뉴의 "준비 중" page.tsx를 실제 화면으로 바꾼다. `export const instant = false` 줄은 유지.

## 화면 품질 기준 (흠잡을 곳 없게)
- 원고 4.4절 해당 화면의 구성·예시 데이터·문구를 그대로 재현. seed 후 그 화면이 원고 묘사대로 보여야 한다.
- 모든 상태: 로딩(Skeleton), 빈 상태(EmptyState + 행동 버튼), 오류(재시도), 권한 없음, 오프라인 중 쓰기 실패 시 롤백 + 토스트.
- 키보드만으로 모든 조작 가능, 드래그의 대안(메뉴/버튼), 포커스 보임, aria-live 알림.
- 끝내기 전에 Playwright(Chrome, `channel: "chrome"`, 1440×900)로 자기 화면들을 seed 데이터로 찍어 `docs/screens/<이름>-*.png`에 저장하고 **직접 이미지를 열어 보고** 어색한 정렬·잘림·겹침·빈 공간·대비를 고친다. 기존 `scripts/screens.mjs` 방식을 참고.
- 실제 사용 흐름을 두 계정 이상으로 검증(예: 민지가 만들고 도윤이 받는다).

## 규칙이 요구하는 쓰기 형식 (도메인 에이전트 보고 요약)
- 모든 시각 필드는 `serverTimestamp()`.
- 기록 문서 `teams/{t}/logs/{새ID}` = `{type, actorUid: 나, targetType, targetId, targetLabel(≤100자), data(map ≤20키), createdAt: serverTimestamp()}`. type↔targetType: task.*/comment.* → "task", schedule.* → "schedule", meeting.* → "meeting", notice.set → "team". 기록만 따로 쓰기는 거부됨.
- 할 일 만들기·수정: 같은 writeBatch에 카드 + 새 기록, 카드에 `lastLogId = 새 기록 ID`, `updatedAt`. 만들기 기록은 `task.create`(수정 기록엔 못 씀). 순서만 바꿀 때(order+updatedAt)는 기록 없이 가능. 만들기 시 `createdBy = 나, caseLock: null, commentCount: 0, archived: false`.
- 담당: 없음 → `acceptance:"none"` + 배정 필드 null / 나 → `"self"`, assignedBy 나, assignedAt·acceptedAt = serverTimestamp() / 남 → `"pending"`, assignedAt = serverTimestamp(), acceptedAt null. 수락은 담당자 본인이 `"accepted"` + acceptedAt. 거절은 담당 없음으로.
- 완료: `status:"done"`이면 completedAt = serverTimestamp(), 완료에서 빼면 null. 남의 카드 마감은 늦추기만(self 포함 앞당기기 금지). 사건 근거 카드(caseLock)는 담당 변경 불가. 보관·복구는 만든 사람이나 담당자만.
- 의견 추가: 같은 묶음에 `comments/{id}` = `{authorUid: 나, body 1~1000, createdAt, editedAt: null, deleted: false}` + 카드 `commentCount+1`·새 lastLogId·updatedAt + `comment.add` 기록. 수정: `{body, editedAt}`. 삭제: `{body:"", deleted:true, editedAt}` + 카드 lastLogId + `comment.delete` 기록.
- 일정 만들기: lastLogId + `schedule.create` 기록. 확정: 한 묶음에 일정 `{status:"confirmed", confirmed:{date,startHour,endHour,meetingId,byUid,at}, lastLogId}` + `schedule.confirm` 기록 + 새 `meetings/{meetingId}` + `meeting.create` 기록. 가능 시간: `schedules/{s}/responses/{내uid}` = `{uid, slots ≤200, none, updatedAt}`, 일정 open일 때만, none이면 slots 빈 배열.
- 회의 만들기: `attendance:{}`, `notesVersion:0`, `attendanceLockAt = heldAt + 24h`, lastLogId + `meeting.create` 기록. 수정은 항상 updatedAt. 참석은 시작~잠금 사이만, lastLogId + `meeting.attendance` 기록. 시각 변경은 시작 전만, heldAt·attendanceLockAt 함께 + `meeting.edit` 기록. 메모는 `notesVersion = 읽은 값 + 1`.
- 공지: `pinnedNotice = {text 1~200, byUid 나, at, readBy:[나]}`. 내 `members/{나}.lastSeenAt`만 쓰기 가능.
- 브라우저 쓰기 금지(서버 전용): teams 생성·삭제, members 생성·삭제, votes, ballots, private, cases, invites, rateLimits. `votes/{id}/private/tally`는 읽기도 금지.

## 끝낼 때
dev-brief의 검증(tsc·lint·`npm test`·자기 API/규칙 테스트·`npm run build`) 통과, 잘게 커밋, 작업 트리 깨끗하게. 보고: 만든 것 / 검증 결과 / 원고와 다른 점 / 오케스트레이터가 병합 때 연결할 것(export 함수, sync 연결점) / 남은 문제.
