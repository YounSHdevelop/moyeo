// src/domain/types.ts
export type Uid = string;
export type Ms = number; // epoch milliseconds (저장은 Firestore Timestamp)

/* ── 팀 ─────────────────────────────────────────── */
export type TeamStatus = "active" | "pendingDelete";

export interface PinnedNotice {
  text: string;            // 1~200자
  byUid: Uid;
  at: Ms;
  readBy: Uid[];
}

export interface Team {
  id: string;
  name: string;            // 2~20자
  course: string;          // 0~30자
  dueAt: Ms | null;        // 발표 · 마감일 (그날 23:59:59 KST)
  weeklyGoal: string;      // 0~60자
  leaderUid: Uid;
  memberUids: Uid[];       // 활동 중인 팀원만. 최대 8
  removedUids: Uid[];      // 추방된 사람 (재가입 차단)
  inviteCode: string;      // 예: "WEB37KQ2" (화면에는 "WEB3-7KQ2")
  inviteExpiresAt: Ms;
  pinnedNotice: PinnedNotice | null;
  status: TeamStatus;
  deleteAfter: Ms | null;        // pendingDelete일 때 삭제 예정 시각
  deleteRequestedBy: Uid | null;
  createdBy: Uid;
  createdAt: Ms;
  // ── 보안 리뷰 반영으로 추가 (서버만 씀, 예전 문서에는 없을 수 있음) ──
  /** 진행 중 사건 ID (한 팀 1건을 트랜잭션으로 보장 — 리뷰 L2) */
  activeCaseId?: string | null;
  /** 진행 중 사건의 대상자가 나간 뒤 재가입을 막는 시각 (uid → ms, 리뷰 H4) */
  rejoinBlockedUntil?: Record<Uid, Ms>;
  /** 추방된 사람 이메일(소문자)의 HMAC-SHA256 — 원문은 저장하지 않는다 (리뷰 H8) */
  removedEmailHashes?: string[];
  /** 발표일을 바꾸기 전 값과 바꾼 시각 (바꾼 뒤 24시간은 이전 값으로 "3일 전" 판정, 리뷰 H6) */
  dueAtPrev?: Ms | null;
  dueAtChangedAt?: Ms | null;
  /** 발표일을 바꿀 때마다 바뀌기 전 값과 바꾼 시각 (최근 20개, 2차 검수 N6: 최근 7일 중 가장 늦은 값으로 "3일 전" 판정) */
  dueAtHistory?: DueAtChange[];
  /** 삭제를 실행 중 (가입 · 복구가 이 표시를 보고 거부, 리뷰 M7) */
  deleting?: boolean;
}

export interface DueAtChange {
  /** 바뀌기 전 발표일 (null = 없음) */
  dueAt: Ms | null;
  /** 바꾼 시각 */
  replacedAt: Ms;
}

export type MemberStatus = "active" | "left" | "removed";

export interface Member {
  uid: Uid;                // 문서 ID와 같음
  nickname: string;        // 1~10자, 팀 안에서 유일
  roleLabel: string;       // 0~10자 ("프론트")
  role: "leader" | "member";
  status: MemberStatus;
  colorIndex: number;      // 0~7, 합류 순서
  joinedAt: Ms;
  leftAt: Ms | null;
  lastSeenAt: Ms;          // 안 읽은 활동 계산용
}

export interface Invite {
  code: string;            // 문서 ID
  teamId: string;
  teamName: string;
  course: string;
  expiresAt: Ms;
  active: boolean;
}

/* ── 할 일 ───────────────────────────────────────── */
export type TaskStatus = "todo" | "doing" | "done";
export type Acceptance = "none" | "self" | "pending" | "accepted";
// none: 담당 없음 / self: 본인이 맡음 / pending: 남이 배정, 수락 대기 / accepted: 수락함
export type LinkKind =
  | "gdrive" | "gdocs" | "gslides" | "gsheets"
  | "figma" | "github" | "notion" | "youtube" | "other";

export interface LinkAttachment {
  id: string;
  url: string;             // https:// 만, 2000자 이하
  title: string;           // 1~60자
  kind: LinkKind;
  addedBy: Uid;
  addedAt: Ms;
}

export interface Task {
  id: string;
  title: string;           // 1~60자
  description: string;     // 0~1000자
  status: TaskStatus;
  order: number;           // 열 안 정렬 (앞뒤 카드 값의 중간값)
  assigneeUid: Uid | null;
  acceptance: Acceptance;
  assignedBy: Uid | null;
  assignedAt: Ms | null;
  acceptedAt: Ms | null;
  dueAt: Ms | null;        // 그날 23:59:59 KST
  links: LinkAttachment[]; // 최대 10
  commentCount: number;
  archived: boolean;
  caseLock: string | null; // 진행 중 사건의 근거이면 caseId (서버만 씀)
  sourceMeetingId: string | null;
  createdBy: Uid;
  createdAt: Ms;
  updatedAt: Ms;
  completedAt: Ms | null;
  lastLogId: string;       // 이 변경과 함께 저장된 기록의 ID (7.4절)
  // ── 보안 리뷰 반영으로 추가 (서버만 씀, 예전 문서에는 없을 수 있음) ──
  /** 완료 처리 시점의 담당자(본인이 맡은 일일 때만). 리포트 완료 수는 이 값으로 센다 (리뷰 C2) */
  completedBy?: Uid | null;
  /** 마지막으로 완료를 취소한 시각 · 사람 */
  reopenedAt?: Ms | null;
  reopenedBy?: Uid | null;
  // ── 2차 검수 반영으로 추가 (서버만 씀) ──
  /** 나갈 때 풀린 담당 (같은 사람이 다시 들어오면 복원, N1) */
  releasedFrom?: ReleasedAssignment | null;
  /** 기한이 지난 뒤 완료할 때 적은 결과 설명 (N3) */
  completionNote?: string | null;
  /** 완료에 대한 이의 (다른 팀원 1명이 동의하면 완료 취소, N3) */
  dispute?: TaskDispute | null;
  /** 이미 근거가 될 만큼 기한을 넘긴 일을 팀장이 넘겨받거나 대신 완료했을 때 원래 담당 — 근거는 그대로 남는다 (U1) */
  handover?: TaskHandover | null;
  // ── 3차 확인 반영으로 추가 (서버만 씀) ──
  /** 남(이의 합의 · 팀장)이 완료를 취소한 기록 — 근거 48시간 유예 · 근거 문구 (H1 · H2). 담당자가 직접 되돌리면 지운다 */
  externalReopen?: TaskExternalReopen | null;
  /** 이의 · 동의 · 팀장 완료 취소에 참여한 사람 (최근 14일, 사람 · 종류마다 마지막 1건) — 반복 제한 · 이해충돌 */
  oversightLog?: TaskOversightEntry[];
  /** 담당자 아닌 사람이 보관했는지 (M2: 기한 지난 남의 일을 보관해도 근거는 그대로) */
  archivedBy?: Uid | null;
  archivedAt?: Ms | null;
  /** 팀장이 지난 마감을 바꾼 마지막 기록 (M2: 근거 표의 참고 기록) */
  pastDueChange?: TaskPastDueChange | null;
  /** 나갔다 돌아와 담당이 복원된 시각 — 마감이 그 사이 지났으면 이때부터 24시간 유예 (M3) */
  restoredAt?: Ms | null;
}

export interface TaskExternalReopen {
  kind: "dispute" | "leader";
  at: Ms;
  /** 이의: [올린 사람, 동의한 사람] · 팀장: [팀장] */
  uids: Uid[];
  /** 취소된 완료가 기한 안이었나 (그러면 유예 안의 다시 완료는 늦은 완료 규칙 면제) */
  onTime: boolean;
}

export interface TaskOversightEntry {
  kind: "dispute" | "agree" | "leader_reopen";
  uid: Uid;
  at: Ms;
}

export interface TaskPastDueChange {
  by: Uid;
  from: Ms;
  to: Ms | null;
  at: Ms;
}

export interface TaskHandover {
  uid: Uid;
  acceptedAt: Ms | null;
  dueAt: Ms;
  at: Ms;
}

export interface ReleasedAssignment {
  uid: Uid;
  acceptance: Acceptance;
  acceptedAt: Ms | null;
  assignedBy: Uid | null;
  assignedAt: Ms | null;
  /** 나간 시각 */
  at: Ms;
  /** 나갈 때의 마감 (3차 확인 M3: 그 사이 마감이 바뀌었는지) */
  dueAt?: Ms | null;
}

export interface TaskDispute {
  byUid: Uid;
  reason: string;          // 10~200자
  at: Ms;
}

export interface TaskComment {
  id: string;
  authorUid: Uid;
  body: string;            // 1~1000자, 삭제되면 ""
  createdAt: Ms;
  editedAt: Ms | null;
  deleted: boolean;
}

/* ── 투표 ────────────────────────────────────────── */
export type VoteType = "place" | "agenda" | "role" | "kick";
export type VoteStatus = "open" | "closed" | "void" | "cancelled";
export type ResultVisibility = "always" | "afterVote" | "afterClose";
export type VoteOutcome =
  | "decided"       // 최다 득표로 결정
  | "tie_runoff"    // 동점 → 결선 투표 생성됨
  | "draw"          // 결선도 동점 → 추첨으로 결정
  | "void_quorum"   // 정족수 미달
  | "void_empty"    // 0표
  | "passed"        // 추방 가결
  | "rejected";     // 추방 부결

export interface VoteOption {
  id: string;
  label: string;           // 1~40자
  note: string;            // 0~60자 ("무료 · 예약 필요")
  url: string | null;      // 지도 링크 등 (https만)
  addedBy: Uid;
}

export interface VoteResult {
  outcome: VoteOutcome;
  winnerOptionIds: string[];   // kick · void는 []
  finalizedAt: Ms;
}

export interface Vote {
  id: string;
  type: VoteType;
  title: string;           // 1~60자
  description: string;     // 0~300자
  options: VoteOption[];   // 2~10 (kick은 고정: "yes", "no")
  multiple: boolean;
  anonymous: boolean;
  allowAddOption: boolean;
  resultVisibility: ResultVisibility;
  quorum: number;          // 필요한 최소 참여자 수
  eligibleUids: Uid[];     // 만들 때의 투표권자
  votedUids: Uid[];        // 참여 여부 (선택 내용은 아님)
  tally: Record<string, number>; // optionId → 득표. afterClose이면 마감 전에는 {}
  closesAt: Ms;
  status: VoteStatus;
  result: VoteResult | null;
  round: 1 | 2;            // 2 = 결선
  parentVoteId: string | null;
  runoffVoteId: string | null;
  caseId: string | null;   // kick일 때
  createdBy: Uid;
  createdAt: Ms;
}

export interface Ballot {
  uid: Uid;                // 문서 ID와 같음
  optionIds: string[];
  updatedAt: Ms;
}

/* ── 일정 ────────────────────────────────────────── */
export interface ConfirmedSlot {
  date: string;            // "2026-12-03"
  startHour: number;       // 15
  endHour: number;         // 17
  meetingId: string;
  byUid: Uid;
  at: Ms;
}

export interface Schedule {
  id: string;
  title: string;           // "12월 첫째 주 회의 잡기"
  days: string[];          // 길이 7, "YYYY-MM-DD"
  startHour: number;       // 기본 9
  endHour: number;         // 기본 21 (끝 시각, 포함 안 함)
  closesAt: Ms;
  status: "open" | "confirmed" | "cancelled";
  confirmed: ConfirmedSlot | null;
  placeVoteId: string | null;
  createdBy: Uid;
  createdAt: Ms;
  lastLogId: string;       // 만들기 · 확정과 함께 저장된 기록의 ID (7.4절, Task.lastLogId와 같은 방식)
}

export interface ScheduleResponse {
  uid: Uid;                // 문서 ID와 같음
  slots: string[];         // "2026-12-03T15"
  none: boolean;           // "이번 주는 전부 안 돼요"
  updatedAt: Ms;
}

/* ── 회의 ────────────────────────────────────────── */
export interface Decision {
  id: string;
  text: string;            // 1~100자
  assigneeUid: Uid | null;
  dueAt: Ms | null;
  taskId: string | null;   // 할 일로 만들었으면 그 ID
}

export interface Meeting {
  id: string;
  title: string;           // 1~40자
  heldAt: Ms;
  endAt: Ms | null;
  place: string;           // 0~40자
  attendance: Record<Uid, "present" | "absent">;
  attendanceLockAt: Ms;    // heldAt + 24시간. 이후 참석 기록 수정 불가
  notes: string;           // 0~5000자
  notesVersion: number;    // 메모를 저장할 때마다 +1 (동시 수정 충돌 감지)
  decisions: Decision[];   // 최대 20
  scheduleId: string | null;
  createdBy: Uid;
  createdAt: Ms;
  updatedAt: Ms;
  lastLogId: string;       // 만들기 · 참석 · 시각 변경과 함께 저장된 기록의 ID (7.4절)
  // ── 보안 리뷰 반영으로 추가 (서버만 씀, 예전 문서에는 없을 수 있음) ──
  /** 만든 시각보다 1시간 넘게 지난 시각으로 만든 "기록용" 회의 — 경고 근거에서 뺀다 (리뷰 C1) */
  backdated?: boolean;
  /** 참석 표시를 마지막으로 누가 언제 했는지 (uid → { by, at }) */
  attendanceMarks?: Record<Uid, AttendanceMark>;
  /** 불참 확인: 대상 uid → (확인한 사람 uid → 시각). 남의 참석은 이것만 할 수 있다 (2차 검수 N2) */
  absenceConfirms?: Record<Uid, Record<Uid, Ms>>;
}

export interface AttendanceMark {
  by: Uid;
  at: Ms;
}

/* ── 경고 사건 ───────────────────────────────────── */
export type CaseStatus =
  | "proposed"     // 발의됨, 재청 대기 (48시간)
  | "defense"      // 소명 기간
  | "review"       // 검토 기간 (7일)
  | "voting"       // 추방 투표 중 (48시간)
  | "passed"       // 가결 (추방)
  | "rejected"     // 부결
  | "resolved"     // 해소됨
  | "withdrawn"    // 발의자 철회
  | "lapsed"       // 소멸 (재청 없음 / 검토 기간 경과)
  | "target_left"; // 대상자 탈퇴로 종료

export type EvidenceKind = "task_overdue" | "meeting_absence";

export interface CaseEvidence {
  kind: EvidenceKind;
  key: string;             // 재사용 방지 키: "task:{taskId}" | "meeting:{meetingId}"
  refId: string;           // taskId 또는 meetingId
  label: string;           // "자료 조사 정리" | "3차 회의"
  detail: string;          // "11/17 수락 · 기한 11/23 · 미완료"
  at: Ms;                  // 기한 또는 회의 시각
}

export interface CaseDefense {
  body: string;            // 1~1000자
  updatedAt: Ms;
}

export interface Case {
  id: string;
  targetUid: Uid;
  targetNickname: string;  // 당시 이름
  proposerUid: Uid;
  seconderUid: Uid | null;
  reason: string;          // 20~300자
  evidence: CaseEvidence[];  // 재청 시점에 고정
  status: CaseStatus;
  proposedAt: Ms;
  secondDueAt: Ms;         // proposedAt + 48시간
  defenseStartedAt: Ms | null;
  defenseDueAt: Ms | null; // 재청 + 72시간이 속한 날의 23:59:59 KST
  reviewDueAt: Ms | null;  // defenseDueAt + 7일
  defense: CaseDefense | null;
  voteId: string | null;
  closedAt: Ms | null;
  cooldownUntil: Ms | null; // closedAt + 7일 (passed 제외, 재청 전에 끝난 사건 제외)
  // ── 보안 리뷰 반영으로 추가 (예전 문서에는 없을 수 있음) ──
  /** 발의 시점의 팀원 — 재청 자격 · 추방 투표권 · 4명 판정은 이 목록 ∩ 지금 팀원 (리뷰 H5) */
  memberSnapshot?: Uid[];
  /** 발의 시점의 팀 발표일 (리뷰 H6, 기록용) */
  teamDueAtAtProposal?: Ms | null;
  /** 재청 전에 소멸한 이유 — 근거가 사라져서(대상자가 해소 등)면 발의자 쿨다운이 없다 (3차 확인 M1) */
  lapseReason?: "expired" | "evidence_gone" | null;
}

/* ── 활동 기록 ───────────────────────────────────── */
export type LogType =
  // 브라우저가 한 묶음으로 쓰는 것
  | "task.create" | "task.edit" | "task.status" | "task.assign" | "task.accept"
  | "task.decline" | "task.due" | "task.link_add" | "task.link_remove"
  | "task.archive" | "task.restore" | "comment.add" | "comment.delete"
  | "schedule.create" | "schedule.confirm"
  | "meeting.create" | "meeting.attendance" | "meeting.edit" | "notice.set"
  // 서버만 쓰는 것 (보안 리뷰 이후에는 위 종류도 전부 서버가 쓴다)
  | "notice.clear" | "member.rename"
  // 2차 검수 반영 (팀장 대행 · 이의 제기)
  | "task.leader_act" | "task.dispute" | "task.dispute_agree" | "task.dispute_withdraw"
  | "team.create" | "team.edit" | "team.delete_request" | "team.delete_cancel"
  | "member.join" | "member.leave" | "member.removed" | "leader.transfer"
  | "invite.rotate" | "vote.create" | "vote.option_add" | "vote.close" | "vote.cancel"
  | "case.propose" | "case.second" | "case.defense" | "case.withdraw"
  | "case.resolved" | "case.lapsed" | "case.vote_open" | "case.passed"
  | "case.rejected" | "case.target_left";

export interface Log {
  id: string;
  type: LogType;
  actorUid: Uid | "system"; // 기한 경과 같은 자동 처리는 "system"
  targetType: "team" | "member" | "task" | "vote" | "schedule" | "meeting" | "case";
  targetId: string;
  targetLabel: string;      // 당시 제목 ("발표 자료 디자인")
  data: Record<string, string | number | boolean | null>; // 예: { from: "todo", to: "doing" }
  createdAt: Ms;            // 서버 시각
}

/* ── 알림함 (2차 검수: 앱 안 알림함 MVP) ───────────── */
export type InboxType =
  | "task.assigned"          // 남이 나에게 배정
  | "task.due_change"        // 남이 내 카드 마감을 바꿈
  | "task.leader_act"        // 팀장이 내 카드를 대신 처리
  | "task.dispute"           // 내 완료에 이의
  | "task.dispute_agree"     // 이의에 동의 → 내 완료 취소
  | "task.restored"          // 다시 들어와 담당이 복원됨 (3차 확인 M3)
  | "meeting.absence_confirm" // 남이 내 불참을 확인
  | "case.proposed"          // 나에 대한 경고가 올라옴
  | "case.seconded"          // 재청 → 소명 기간 시작
  | "case.vote_open";        // 추방 투표 열림 (투표권자)

/** 회의 메모의 이전 버전 (teams/{t}/meetings/{m}/noteVersions/{id}) — 서버가 저장할 때 바로 전 내용을 보관 (2차 검수 N8) */
export interface NoteVersion {
  id: string;
  notes: string;
  version: number;
  savedAt: Ms;
  replacedBy: Uid;
}

export interface InboxItem {
  id: string;
  type: InboxType;
  actorUid: Uid | "system";
  targetType: "task" | "meeting" | "case" | "vote";
  targetId: string;
  targetLabel: string;     // 당시 제목
  data: Record<string, string | number | boolean | null>;
  createdAt: Ms;
  read: boolean;
}
