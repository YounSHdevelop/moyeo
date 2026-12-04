// zod 스키마 (기획서 8.5절) — 요청 본문 · 서버 응답 · Firestore 문서.
// 스키마 하나에서 타입(z.infer)과 런타임 검증을 함께 얻는다. React · Firebase를 import하지 않는다.
import { z } from "zod";
import type {
  Ballot,
  Case,
  CaseDefense,
  CaseEvidence,
  ConfirmedSlot,
  Decision,
  Invite,
  LinkAttachment,
  Log,
  LogType,
  Meeting,
  Member,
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
    .string({ error: `${label}을(를) 입력해 주세요.` })
    .trim()
    .min(min, min <= 1 ? `${label}을(를) 입력해 주세요.` : `${label}은(는) ${min}자 이상이에요.`)
    .max(max, `${label}은(는) ${max}자까지예요.`);

export const httpsUrl = z
  .string()
  .max(2000, "주소는 2000자까지예요.")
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
  .max(10, "이름은 10자까지예요.");
export const roleLabelField = z.string().trim().max(10, "역할 이름은 10자까지예요.");
export const teamNameField = z
  .string({ error: "팀 이름을 입력해 주세요." })
  .trim()
  .min(1, "팀 이름을 입력해 주세요.")
  .min(2, "팀 이름은 2자 이상이에요.")
  .max(20, "팀 이름은 20자까지예요.");
export const courseField = z.string().trim().max(30, "과목은 30자까지예요.");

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
  note: trimmed(0, 60, "설명").default(""),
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
export const proposeCaseBody = z.object({ targetUid: uid, reason: trimmed(20, 300, "사유") });
export type ProposeCaseBody = z.infer<typeof proposeCaseBody>;

/** #22 PUT …/cases/{caseId}/defense */
export const defenseBody = z.object({ body: trimmed(1, 1000, "소명") });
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
