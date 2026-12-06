// zod 스키마 (기획서 8.5절) — 요청 본문 · 서버 응답 · Firestore 문서.
// 스키마 하나에서 타입(z.infer)과 런타임 검증을 함께 얻는다. React · Firebase를 import하지 않는다.
import { josa } from "./josa";
import { z } from "zod";
import type {
  Ballot,
  Case,
  CaseDefense,
  CaseEvidence,
  ConfirmedSlot,
  Decision,
  InboxItem,
  Invite,
  LinkAttachment,
  Log,
  LogType,
  Meeting,
  Member,
  NoteVersion,
  PinnedNotice,
  Schedule,
  ScheduleResponse,
  Task,
  TaskComment,
  Team,
  Vote,
  VoteOption,
  VoteResult,
} from "./types";

/* ── 공통 조각 ─────────────────────────────────────── */

/** 앞뒤 공백을 지운 뒤 길이 검사 (공백만 있는 값은 0자로 취급) */
export const trimmed = (min: number, max: number, label = "내용") =>
  z
    .string({ error: `${label}${josa(label, "을/를")} 입력해 주세요.` })
    .trim()
    .min(min, min <= 1 ? `${label}${josa(label, "을/를")} 입력해 주세요.` : `${label}${josa(label, "은/는")} ${min}자 이상 써 주세요.`)
    .max(max, `${label}${josa(label, "은/는")} ${max}자까지 쓸 수 있어요.`);

export const httpsUrl = z
  .string()
  .max(2000, "주소는 2000자까지 쓸 수 있어요.")
  .refine((v) => {
    try {
      return new URL(v).protocol === "https:";
    } catch {
      return false;
    }
  }, "https:// 로 시작하는 주소만 넣을 수 있어요.");

const ms = z.number().int();
const uid = z.string().min(1);

export const nicknameField = z
  .string({ error: "이 팀에서 쓸 이름을 입력해 주세요." })
  .trim()
  .min(1, "이 팀에서 쓸 이름을 입력해 주세요.")
  .max(10, "이름은 10자까지 쓸 수 있어요.");
export const roleLabelField = z.string().trim().max(10, "역할 이름은 10자까지 쓸 수 있어요.");
export const teamNameField = z
  .string({ error: "팀 이름을 입력해 주세요." })
  .trim()
  .min(1, "팀 이름을 입력해 주세요.")
  .min(2, "팀 이름은 2자 이상이에요.")
  .max(20, "팀 이름은 20자까지 쓸 수 있어요.");
export const courseField = z.string().trim().max(30, "과목은 30자까지 쓸 수 있어요.");

/* ── 요청 본문: 팀 · 초대 · 계정 (8.4 #3~#13) ──────────── */

/** #3 POST /api/invites/{code}/join */
export const joinInviteBody = z.object({ nickname: nicknameField });
export type JoinInviteBody = z.infer<typeof joinInviteBody>;

/** #4 POST /api/teams — dueAt은 그날 23:59:59 KST(ms). 과거인지는 서버 시각으로 따로 검사 */
export const createTeamBody = z.object({
  name: teamNameField,
  course: courseField.default(""),
  dueAt: ms.nullable().default(null),
  nickname: nicknameField,
});
export type CreateTeamBody = z.infer<typeof createTeamBody>;

/** #5 PATCH /api/teams/{teamId} */
export const updateTeamBody = z
  .object({
    name: teamNameField.optional(),
    course: courseField.optional(),
    dueAt: ms.nullable().optional(),
  })
  .refine((b) => b.name !== undefined || b.course !== undefined || b.dueAt !== undefined, "바꿀 내용을 입력해 주세요.");
export type UpdateTeamBody = z.infer<typeof updateTeamBody>;

/** #7 PATCH /api/teams/{teamId}/members/me */
export const updateMyProfileBody = z
  .object({ nickname: nicknameField.optional(), roleLabel: roleLabelField.optional() })
  .refine((b) => b.nickname !== undefined || b.roleLabel !== undefined, "바꿀 내용을 입력해 주세요.");
export type UpdateMyProfileBody = z.infer<typeof updateMyProfileBody>;

/** #8 POST /api/teams/{teamId}/leader */
export const transferLeaderBody = z.object({ toUid: uid });
export type TransferLeaderBody = z.infer<typeof transferLeaderBody>;

/** #9 POST /api/teams/{teamId}/leave */
export const leaveTeamBody = z.object({ successorUid: uid.optional() });
export type LeaveTeamBody = z.infer<typeof leaveTeamBody>;

/** #10 DELETE /api/teams/{teamId} — 팀 이름을 그대로 입력 */
export const deleteTeamBody = z.object({ confirmName: z.string({ error: "팀 이름을 입력해 주세요." }) });
export type DeleteTeamBody = z.infer<typeof deleteTeamBody>;

/* ── 요청 본문: 투표 (8.4 #14~#18) ───────────────────── */

export const voteOptionInput = z.object({
  label: trimmed(1, 40, "선택지"),
  note: trimmed(0, 60, "메모").default(""),
  url: httpsUrl.nullable().default(null),
});
export type VoteOptionInput = z.infer<typeof voteOptionInput>;

/** #14 POST /api/teams/{teamId}/votes — closesAt 범위(1시간~14일 뒤)는 서버 시각으로 따로 검사 */
export const createVoteBody = z.object({
  type: z.enum(["place", "agenda", "role"]), // "kick"은 받지 않는다
  title: trimmed(1, 60, "제목"),
  description: trimmed(0, 300, "설명").default(""),
  options: z.array(voteOptionInput).min(2, "선택지는 2개 이상이에요.").max(10, "선택지는 10개까지예요."),
  multiple: z.boolean(),
  anonymous: z.boolean(),
  allowAddOption: z.boolean(),
  resultVisibility: z.enum(["always", "afterVote", "afterClose"]),
  closesAt: ms,
});
export type CreateVoteBody = z.infer<typeof createVoteBody>;

/** #15 PUT …/votes/{voteId}/ballot */
export const castBallotBody = z.object({ optionIds: z.array(z.string()).min(1).max(10) });
export type CastBallotBody = z.infer<typeof castBallotBody>;

/** #16 POST …/votes/{voteId}/options */
export const addOptionBody = voteOptionInput;
export type AddOptionBody = z.infer<typeof addOptionBody>;

/* ── 요청 본문: 경고 사건 (8.4 #19~#27) ─────────────── */

/** #19 GET …/cases/eligibility?targetUid= */
export const eligibilityQuery = z.object({ targetUid: uid });
export type EligibilityQuery = z.infer<typeof eligibilityQuery>;

/** #20 POST …/cases */
export const proposeCaseBody = z.object({ targetUid: uid, reason: trimmed(20, 300, "이유") });
export type ProposeCaseBody = z.infer<typeof proposeCaseBody>;

/** #22 PUT …/cases/{caseId}/defense */
export const defenseBody = z.object({ body: trimmed(1, 1000, "해명") });
export type DefenseBody = z.infer<typeof defenseBody>;

/** #27 GET /api/me/cases/{caseId}?teamId= */
export const meCaseQuery = z.object({ teamId: z.string().min(1) });
export type MeCaseQuery = z.infer<typeof meCaseQuery>;

/* ── Firestore 문서 (Timestamp → ms 변환 뒤 { id, ...data }) ─ */

export const pinnedNoticeSchema: z.ZodType<PinnedNotice> = z.object({
  text: z.string(),
  byUid: uid,
  at: ms,
  readBy: z.array(z.string()),
});

export const teamSchema: z.ZodType<Team> = z.object({
  id: z.string(),
  name: z.string(),
  course: z.string(),
  dueAt: ms.nullable(),
  weeklyGoal: z.string(),
  leaderUid: uid,
  memberUids: z.array(z.string()),
  removedUids: z.array(z.string()),
  inviteCode: z.string(),
  inviteExpiresAt: ms,
  pinnedNotice: pinnedNoticeSchema.nullable(),
  status: z.enum(["active", "pendingDelete"]),
  deleteAfter: ms.nullable(),
  deleteRequestedBy: z.string().nullable(),
  createdBy: z.string(),
  createdAt: ms,
  activeCaseId: z.string().nullable().optional(),
  rejoinBlockedUntil: z.record(z.string(), ms).optional(),
  removedEmailHashes: z.array(z.string()).optional(),
  dueAtPrev: ms.nullable().optional(),
  dueAtChangedAt: ms.nullable().optional(),
  dueAtHistory: z.array(z.object({ dueAt: ms.nullable(), replacedAt: ms })).optional(),
  deleting: z.boolean().optional(),
});

export const memberSchema: z.ZodType<Member> = z.object({
  uid,
  nickname: z.string(),
  roleLabel: z.string(),
  role: z.enum(["leader", "member"]),
  status: z.enum(["active", "left", "removed"]),
  colorIndex: z.number().int(),
  joinedAt: ms,
  leftAt: ms.nullable(),
  lastSeenAt: ms,
});

export const inviteSchema: z.ZodType<Invite> = z.object({
  code: z.string(),
  teamId: z.string(),
  teamName: z.string(),
  course: z.string(),
  expiresAt: ms,
  active: z.boolean(),
});

export const linkAttachmentSchema: z.ZodType<LinkAttachment> = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string(),
  kind: z.enum(["gdrive", "gdocs", "gslides", "gsheets", "figma", "github", "notion", "youtube", "other"]),
  addedBy: z.string(),
  addedAt: ms,
});

export const taskSchema: z.ZodType<Task> = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  status: z.enum(["todo", "doing", "done"]),
  order: z.number(),
  assigneeUid: z.string().nullable(),
  acceptance: z.enum(["none", "self", "pending", "accepted"]),
  assignedBy: z.string().nullable(),
  assignedAt: ms.nullable(),
  acceptedAt: ms.nullable(),
  dueAt: ms.nullable(),
  links: z.array(linkAttachmentSchema),
  commentCount: z.number().int(),
  archived: z.boolean(),
  caseLock: z.string().nullable(),
  sourceMeetingId: z.string().nullable(),
  createdBy: z.string(),
  createdAt: ms,
  updatedAt: ms,
  completedAt: ms.nullable(),
  lastLogId: z.string(),
  completedBy: z.string().nullable().optional(),
  reopenedAt: ms.nullable().optional(),
  reopenedBy: z.string().nullable().optional(),
  releasedFrom: z
    .object({
      uid: z.string(),
      acceptance: z.enum(["none", "self", "pending", "accepted"]),
      acceptedAt: ms.nullable(),
      assignedBy: z.string().nullable(),
      assignedAt: ms.nullable(),
      at: ms,
      dueAt: ms.nullable().optional(),
    })
    .nullable()
    .optional(),
  completionNote: z.string().nullable().optional(),
  dispute: z.object({ byUid: z.string(), reason: z.string(), at: ms }).nullable().optional(),
  handover: z.object({ uid: z.string(), acceptedAt: ms.nullable(), dueAt: ms, at: ms }).nullable().optional(),
  externalReopen: z
    .object({ kind: z.enum(["dispute", "leader"]), at: ms, uids: z.array(z.string()), onTime: z.boolean() })
    .nullable()
    .optional(),
  oversightLog: z.array(z.object({ kind: z.enum(["dispute", "agree", "leader_reopen"]), uid: z.string(), at: ms })).optional(),
  archivedBy: z.string().nullable().optional(),
  archivedAt: ms.nullable().optional(),
  pastDueChange: z.object({ by: z.string(), from: ms, to: ms.nullable(), at: ms }).nullable().optional(),
  restoredAt: ms.nullable().optional(),
});

export const taskCommentSchema: z.ZodType<TaskComment> = z.object({
  id: z.string(),
  authorUid: z.string(),
  body: z.string(),
  createdAt: ms,
  editedAt: ms.nullable(),
  deleted: z.boolean(),
});

export const voteOptionSchema: z.ZodType<VoteOption> = z.object({
  id: z.string(),
  label: z.string(),
  note: z.string(),
  url: z.string().nullable(),
  addedBy: z.string(),
});

export const voteResultSchema: z.ZodType<VoteResult> = z.object({
  outcome: z.enum(["decided", "tie_runoff", "draw", "void_quorum", "void_empty", "passed", "rejected"]),
  winnerOptionIds: z.array(z.string()),
  finalizedAt: ms,
});

export const voteSchema: z.ZodType<Vote> = z.object({
  id: z.string(),
  type: z.enum(["place", "agenda", "role", "kick"]),
  title: z.string(),
  description: z.string(),
  options: z.array(voteOptionSchema),
  multiple: z.boolean(),
  anonymous: z.boolean(),
  allowAddOption: z.boolean(),
  resultVisibility: z.enum(["always", "afterVote", "afterClose"]),
  quorum: z.number().int(),
  eligibleUids: z.array(z.string()),
  votedUids: z.array(z.string()),
  tally: z.record(z.string(), z.number()),
  closesAt: ms,
  status: z.enum(["open", "closed", "void", "cancelled"]),
  result: voteResultSchema.nullable(),
  round: z.union([z.literal(1), z.literal(2)]),
  parentVoteId: z.string().nullable(),
  runoffVoteId: z.string().nullable(),
  caseId: z.string().nullable(),
  createdBy: z.string(),
  createdAt: ms,
});

export const ballotSchema: z.ZodType<Ballot> = z.object({
  uid,
  optionIds: z.array(z.string()),
  updatedAt: ms,
});

export const confirmedSlotSchema: z.ZodType<ConfirmedSlot> = z.object({
  date: z.string(),
  startHour: z.number().int(),
  endHour: z.number().int(),
  meetingId: z.string(),
  byUid: z.string(),
  at: ms,
});

export const scheduleSchema: z.ZodType<Schedule> = z.object({
  id: z.string(),
  title: z.string(),
  days: z.array(z.string()),
  startHour: z.number().int(),
  endHour: z.number().int(),
  closesAt: ms,
  status: z.enum(["open", "confirmed", "cancelled"]),
  confirmed: confirmedSlotSchema.nullable(),
  placeVoteId: z.string().nullable(),
  createdBy: z.string(),
  createdAt: ms,
  lastLogId: z.string(),
});

export const scheduleResponseSchema: z.ZodType<ScheduleResponse> = z.object({
  uid,
  slots: z.array(z.string()),
  none: z.boolean(),
  updatedAt: ms,
});

export const decisionSchema: z.ZodType<Decision> = z.object({
  id: z.string(),
  text: z.string(),
  assigneeUid: z.string().nullable(),
  dueAt: ms.nullable(),
  taskId: z.string().nullable(),
});

export const meetingSchema: z.ZodType<Meeting> = z.object({
  id: z.string(),
  title: z.string(),
  heldAt: ms,
  endAt: ms.nullable(),
  place: z.string(),
  attendance: z.record(z.string(), z.enum(["present", "absent"])),
  attendanceLockAt: ms,
  notes: z.string(),
  notesVersion: z.number().int(),
  decisions: z.array(decisionSchema),
  scheduleId: z.string().nullable(),
  createdBy: z.string(),
  createdAt: ms,
  updatedAt: ms,
  lastLogId: z.string(),
  backdated: z.boolean().optional(),
  attendanceMarks: z.record(z.string(), z.object({ by: z.string(), at: ms })).optional(),
  absenceConfirms: z.record(z.string(), z.record(z.string(), ms)).optional(),
});

export const caseEvidenceSchema: z.ZodType<CaseEvidence> = z.object({
  kind: z.enum(["task_overdue", "meeting_absence"]),
  key: z.string(),
  refId: z.string(),
  label: z.string(),
  detail: z.string(),
  at: ms,
});

export const caseDefenseSchema: z.ZodType<CaseDefense> = z.object({ body: z.string(), updatedAt: ms });

export const caseSchema: z.ZodType<Case> = z.object({
  id: z.string(),
  targetUid: z.string(),
  targetNickname: z.string(),
  proposerUid: z.string(),
  seconderUid: z.string().nullable(),
  reason: z.string(),
  evidence: z.array(caseEvidenceSchema),
  status: z.enum(["proposed", "defense", "review", "voting", "passed", "rejected", "resolved", "withdrawn", "lapsed", "target_left"]),
  proposedAt: ms,
  secondDueAt: ms,
  defenseStartedAt: ms.nullable(),
  defenseDueAt: ms.nullable(),
  reviewDueAt: ms.nullable(),
  defense: caseDefenseSchema.nullable(),
  voteId: z.string().nullable(),
  closedAt: ms.nullable(),
  cooldownUntil: ms.nullable(),
  memberSnapshot: z.array(z.string()).optional(),
  teamDueAtAtProposal: ms.nullable().optional(),
  lapseReason: z.enum(["expired", "evidence_gone"]).nullable().optional(),
});

export const LOG_TYPES = [
  "task.create", "task.edit", "task.status", "task.assign", "task.accept",
  "task.decline", "task.due", "task.link_add", "task.link_remove",
  "task.archive", "task.restore", "comment.add", "comment.delete",
  "schedule.create", "schedule.confirm",
  "meeting.create", "meeting.attendance", "meeting.edit", "notice.set",
  "team.create", "team.edit", "team.delete_request", "team.delete_cancel",
  "member.join", "member.leave", "member.removed", "leader.transfer",
  "invite.rotate", "vote.create", "vote.option_add", "vote.close", "vote.cancel",
  "case.propose", "case.second", "case.defense", "case.withdraw",
  "case.resolved", "case.lapsed", "case.vote_open", "case.passed",
  "case.rejected", "case.target_left",
  "notice.clear", "member.rename",
  "task.leader_act", "task.dispute", "task.dispute_agree", "task.dispute_withdraw",
] as const satisfies readonly LogType[];

export const logSchema: z.ZodType<Log> = z.object({
  id: z.string(),
  type: z.enum(LOG_TYPES),
  actorUid: z.string(),
  targetType: z.enum(["team", "member", "task", "vote", "schedule", "meeting", "case"]),
  targetId: z.string(),
  targetLabel: z.string(),
  data: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  createdAt: ms,
});

export const INBOX_TYPES = [
  "task.assigned", "task.due_change", "task.leader_act", "task.dispute", "task.dispute_agree", "task.restored",
  "meeting.absence_confirm", "case.proposed", "case.seconded", "case.vote_open",
] as const satisfies readonly InboxItem["type"][];

export const noteVersionSchema: z.ZodType<NoteVersion> = z.object({
  id: z.string(),
  notes: z.string(),
  version: z.number().int(),
  savedAt: ms,
  replacedBy: z.string(),
});

export const inboxItemSchema: z.ZodType<InboxItem> = z.object({
  id: z.string(),
  type: z.enum(INBOX_TYPES),
  actorUid: z.string(),
  targetType: z.enum(["task", "meeting", "case", "vote"]),
  targetId: z.string(),
  targetLabel: z.string(),
  data: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  createdAt: ms,
  read: z.boolean(),
});

/* ── 서버 응답의 data (apiClient가 검증) ─────────────── */

/** #1 GET /api/health */
export const healthResponse = z.object({ ok: z.literal(true), emulator: z.boolean(), now: z.number() });
/** #2 GET /api/invites/{code} */
export const invitePreviewResponse = z.object({
  teamName: z.string(),
  course: z.string(),
  memberCount: z.number().int(),
  capacity: z.number().int(),
});
export type InvitePreview = z.infer<typeof invitePreviewResponse>;
/** #3 */
export const joinInviteResponse = z.object({ teamId: z.string(), joined: z.boolean() });
/** #4 */
export const createTeamResponse = z.object({ teamId: z.string(), inviteCode: z.string() });
/** #5 */
export const updateTeamResponse = z.object({ teamId: z.string() });
/** #6 */
export const rotateInviteResponse = z.object({ inviteCode: z.string(), inviteExpiresAt: ms });
/** #7 */
export const updateMyProfileResponse = z.object({ uid: z.string() });
/** #8 */
export const transferLeaderResponse = z.object({ leaderUid: z.string() });
/** #9 */
export const leaveTeamResponse = z.object({ left: z.literal(true), newLeaderUid: z.string().nullable() });
/** #10 */
export const deleteTeamResponse = z.union([
  z.object({ status: z.literal("pendingDelete"), deleteAfter: ms }),
  z.object({ status: z.literal("deleted") }),
]);
/** #11 */
export const restoreTeamResponse = z.object({ status: z.literal("active") });
/** #12 */
export const syncTeamResponse = z.object({ status: z.enum(["active", "pendingDelete", "deleted"]) });
/** #13 */
export const deleteMeResponse = z.object({ deleted: z.literal(true) });

/** #14 */
export const createVoteResponse = z.object({ voteId: z.string() });
/** #15 */
export const castBallotResponse = z.object({ voteId: z.string(), optionIds: z.array(z.string()), autoClosed: z.boolean() });
/** #16 */
export const addOptionResponse = z.object({ optionId: z.string() });
/** #17 */
export const closeVoteResponse = z.object({
  status: z.enum(["open", "closed", "void", "cancelled"]),
  result: voteResultSchema.nullable(),
  runoffVoteId: z.string().nullable(),
});
/** #18 */
export const cancelVoteResponse = z.object({ status: z.literal("cancelled") });

/** #19 */
export const eligibilityResponse = z.object({
  allowed: z.boolean(),
  reasonCode: z.string().nullable(),
  availableAt: ms.nullable(),
  evidence: z.array(caseEvidenceSchema),
  notes: z.array(z.string()),
});
/** #20 */
export const proposeCaseResponse = z.object({ caseId: z.string(), status: z.literal("proposed"), secondDueAt: ms });
/** #21 */
export const secondCaseResponse = z.object({ status: z.literal("defense"), defenseDueAt: ms });
/** #22 */
export const defenseResponse = z.object({ updatedAt: ms });
/** #23 */
export const withdrawCaseResponse = z.object({ status: z.literal("withdrawn"), cooldownUntil: ms });
/** #24 */
export const closeCaseResponse = z.object({ status: z.literal("resolved"), cooldownUntil: ms });
/** #25 */
export const openKickVoteResponse = z.object({ voteId: z.string(), closesAt: ms });
/** #26 */
export const syncCaseResponse = z.object({ status: z.string() });
/** #27 */
export const meCaseResponse = z.object({
  case: caseSchema,
  teamName: z.string(),
  voteOutcome: z.string().nullable(),
  /** (추가) 발의자 · 재청자 · 대상자의 팀 안 이름 — 나간 뒤에는 팀원 문서를 읽을 수 없어서 */
  names: z.record(z.string(), z.string()).default({}),
});
/** (추가) GET /api/me/cases — 나에 대한 사건 목록 */
export const myCasesResponse = z.object({
  cases: z.array(
    z.object({
      caseId: z.string(),
      teamId: z.string(),
      teamName: z.string(),
      status: z.enum(["proposed", "defense", "review", "voting", "passed", "rejected", "resolved", "withdrawn", "lapsed", "target_left"]),
      proposedAt: ms,
      closedAt: ms.nullable(),
      member: z.boolean(),
    }),
  ),
});

/* ── 요청 본문 · 응답: 할 일 · 회의 · 일정 · 공지 ─────────────
 * 보안 리뷰(docs/review/fable-review.md C1~C3) 뒤 근거 · 기여도에 쓰이는 쓰기를 서버로 옮겼다.
 * 브라우저는 이 본문을 보내고, 서버가 권한 · 형식 · 기록(종류 · from/to · 대상 이름)을 만든다. */

/** 브라우저가 미리 정한 문서 ID (패널을 먼저 열 수 있게). 영문 · 숫자 · _ · - 1~64자 */
const docIdField = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "문제가 생겼어요. 화면을 다시 불러온 뒤 시도해 주세요.");
const orderField = z.number({ error: "문제가 생겼어요. 화면을 다시 불러온 뒤 시도해 주세요." }).finite("문제가 생겼어요. 화면을 다시 불러온 뒤 시도해 주세요.");
const taskStatusField = z.enum(["todo", "doing", "done"]);
const taskDescription = z.string().trim().max(1000, "설명은 1000자까지 쓸 수 있어요.");

/** POST /api/teams/{teamId}/tasks — 만들자마자 완료로는 둘 수 없다 (2차 검수 L4: 완료 수 부풀리기) */
export const createTaskBody = z.object({
  id: docIdField.optional(),
  title: trimmed(1, 60, "제목"),
  description: taskDescription.default(""),
  assigneeUid: uid.nullable().default(null),
  dueAt: ms.nullable().default(null),
  status: z.enum(["todo", "doing"], { error: "새 할 일은 “시작 전”이나 “진행 중”으로만 만들 수 있어요." }).default("todo"),
  order: orderField,
});
export type CreateTaskBody = z.infer<typeof createTaskBody>;

/** PATCH /api/teams/{teamId}/tasks/{taskId} — 제목 · 설명 */
export const editTaskBody = z
  .object({ title: trimmed(1, 60, "제목").optional(), description: taskDescription.optional() })
  .refine((b) => b.title !== undefined || b.description !== undefined, "바꿀 내용을 입력해 주세요.");
export type EditTaskBody = z.infer<typeof editTaskBody>;

/** 기한이 지난 수락한 일을 완료할 때의 결과 설명 (결과물 링크가 없으면 필수, 2차 검수 N3) */
export const COMPLETION_NOTE_MIN = 20;
export const COMPLETION_NOTE_MAX = 300;
const completionNoteField = trimmed(COMPLETION_NOTE_MIN, COMPLETION_NOTE_MAX, "결과 설명");

/** POST …/tasks/{taskId}/move — 완료에서 되돌릴 때는 reason 필수 */
export const moveTaskBody = z.object({
  status: taskStatusField,
  order: orderField,
  reason: trimmed(1, 100, "되돌리는 이유").optional(),
  note: completionNoteField.optional(),
});
export type MoveTaskBody = z.infer<typeof moveTaskBody>;

/** PUT …/tasks/{taskId}/assignee */
export const assignTaskBody = z.object({ assigneeUid: uid.nullable() });
export type AssignTaskBody = z.infer<typeof assignTaskBody>;

/** POST …/tasks/{taskId}/decline */
export const declineTaskBody = z.object({ reason: trimmed(1, 100, "거절하는 이유") });
export type DeclineTaskBody = z.infer<typeof declineTaskBody>;

/** PUT …/tasks/{taskId}/due — 이미 지난 마감을 바꾸는 팀장은 reason 필수 (2차 검수 N4) */
export const taskDueBody = z.object({ dueAt: ms.nullable(), reason: trimmed(2, 100, "바꾸는 이유").optional() });
export type TaskDueBody = z.infer<typeof taskDueBody>;

/** POST …/tasks/{taskId}/leader-action — 팀장 대행 (2차 검수 U1 · N3) */
export const leaderActionBody = z
  .object({
    action: z.enum(["reassign", "reopen", "complete"]),
    reason: trimmed(5, 200, "이유"),
    /** reassign일 때 새 담당 (팀장 본인이면 바로 맡음, 다른 팀원이면 수락 대기) */
    assigneeUid: uid.optional(),
    /** complete일 때 결과 설명 (결과물 링크가 없고 기한이 지났으면 필수) */
    note: completionNoteField.optional(),
  })
  .refine((b) => b.action !== "reassign" || b.assigneeUid !== undefined, { message: "새 담당을 골라 주세요.", path: ["assigneeUid"] });
export type LeaderActionBody = z.infer<typeof leaderActionBody>;

/** POST …/tasks/{taskId}/dispute — 완료에 이의 제기 */
export const disputeBody = z.object({ reason: trimmed(10, 200, "이의 내용") });
export type DisputeBody = z.infer<typeof disputeBody>;

/** POST …/tasks/{taskId}/links */
export const addLinkBody = z.object({
  url: z.string().trim().min(1, "주소를 입력해 주세요.").pipe(httpsUrl),
  title: trimmed(1, 60, "제목"),
});
export type AddLinkBody = z.infer<typeof addLinkBody>;

/** POST …/tasks/{taskId}/comments */
export const addCommentBody = z.object({ id: docIdField.optional(), body: trimmed(1, 1000, "의견") });
export type AddCommentBody = z.infer<typeof addCommentBody>;

/** PATCH …/comments/{commentId} */
export const editCommentBody = z.object({ body: trimmed(1, 1000, "의견") });
export type EditCommentBody = z.infer<typeof editCommentBody>;

/** POST /api/teams/{teamId}/meetings */
export const createMeetingBody = z
  .object({
    id: docIdField.optional(),
    title: trimmed(1, 40, "제목"),
    heldAt: ms,
    endAt: ms.nullable().default(null),
    place: trimmed(0, 40, "장소").default(""),
  })
  .refine((b) => b.endAt === null || b.endAt > b.heldAt, { message: "끝 시각은 시작 시각보다 뒤여야 해요.", path: ["endAt"] });
export type CreateMeetingBody = z.infer<typeof createMeetingBody>;

/** PATCH …/meetings/{meetingId} — 제목 · 장소 · 일시 */
export const editMeetingBody = z
  .object({
    title: trimmed(1, 40, "제목").optional(),
    place: trimmed(0, 40, "장소").optional(),
    heldAt: ms.optional(),
    endAt: ms.nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), "바꿀 내용을 입력해 주세요.");
export type EditMeetingBody = z.infer<typeof editMeetingBody>;

/** PUT …/meetings/{meetingId}/attendance/{uid} */
export const attendanceBody = z.object({ value: z.enum(["present", "absent"]) });
export type AttendanceBody = z.infer<typeof attendanceBody>;

/** PUT …/meetings/{meetingId}/notes — 내가 읽은 버전(baseVersion)에서 +1로만 저장 */
export const saveNotesBody = z.object({
  notes: z.string().max(5000, "메모는 5000자까지 쓸 수 있어요."),
  baseVersion: z.number().int().min(0),
});
export type SaveNotesBody = z.infer<typeof saveNotesBody>;

/** POST …/meetings/{meetingId}/decisions · PATCH …/decisions/{decisionId} */
export const decisionBody = z.object({
  text: trimmed(1, 100, "결정 사항"),
  assigneeUid: uid.nullable().default(null),
  dueAt: ms.nullable().default(null),
});
export type DecisionBody = z.infer<typeof decisionBody>;

/** POST …/decisions/{decisionId}/task */
export const decisionToTaskBody = z.object({ order: orderField });
export type DecisionToTaskBody = z.infer<typeof decisionToTaskBody>;

const dateKeyField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "날짜 형식이 맞지 않아요.");
const hourField = z.number().int().min(0).max(24);

/** POST /api/teams/{teamId}/schedules */
export const createScheduleBody = z
  .object({
    title: trimmed(1, 40, "제목"),
    days: z.array(dateKeyField).length(7, "날짜는 7일이에요."),
    startHour: hourField,
    endHour: hourField,
    /** 입력 마감 (선택). 없으면 서버가 max(첫날 전날 23:59, 지금 + 24시간) */
    closesAt: ms.optional(),
  })
  .refine((b) => b.startHour < b.endHour, { message: "끝 시각은 시작 시각보다 뒤여야 해요.", path: ["endHour"] });
export type CreateScheduleBody = z.infer<typeof createScheduleBody>;

/** PUT …/schedules/{scheduleId}/responses/me — 칸은 "YYYY-MM-DDTHH" */
export const scheduleResponseBody = z.object({
  slots: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}$/, "문제가 생겼어요. 화면을 다시 불러온 뒤 시도해 주세요.")).max(200, "칸이 너무 많아요."),
  none: z.boolean().default(false),
});
export type ScheduleResponseBody = z.infer<typeof scheduleResponseBody>;

/** POST …/schedules/{scheduleId}/confirm */
export const confirmScheduleBody = z
  .object({
    date: dateKeyField,
    startHour: hourField,
    endHour: hourField,
    meetingTitle: trimmed(1, 40, "회의 제목"),
    place: trimmed(0, 40, "장소").default(""),
  })
  .refine((b) => b.startHour < b.endHour, { message: "끝 시각은 시작 시각보다 뒤여야 해요.", path: ["endHour"] });
export type ConfirmScheduleBody = z.infer<typeof confirmScheduleBody>;

/** PUT …/schedules/{scheduleId}/place-vote */
export const placeVoteBody = z.object({ voteId: docIdField });
export type PlaceVoteBody = z.infer<typeof placeVoteBody>;

/** PUT /api/teams/{teamId}/notice */
export const noticeBody = z.object({ text: trimmed(1, 200, "공지") });
export type NoticeBody = z.infer<typeof noticeBody>;

export const taskWriteResponse = z.object({ taskId: z.string(), updatedAt: ms });
export const commentWriteResponse = z.object({ commentId: z.string() });
export const meetingWriteResponse = z.object({ meetingId: z.string(), updatedAt: ms });
export const notesSaveResponse = z.object({ notesVersion: z.number().int() });
export const decisionWriteResponse = z.object({ decisionId: z.string() });
export const decisionTaskResponse = z.object({ taskId: z.string() });
export const scheduleWriteResponse = z.object({ scheduleId: z.string() });
export const scheduleConfirmResponse = z.object({ scheduleId: z.string(), meetingId: z.string() });
export const scheduleSlotsResponse = z.object({ updatedAt: ms });
export const noticeResponse = z.object({ pinned: z.boolean() });
