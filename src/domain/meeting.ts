// src/domain/meeting.ts
// 회의록 순수 로직 (3.2 E · 4.4 화면 6). React · Firebase import 금지.
import { z } from "zod";
import { HOUR, kstDateKeyToMs } from "./date";
import { trimmed } from "./schemas";
import type { Log, Meeting, Ms, Uid } from "./types";

export const ATTENDANCE_LOCK_MS: Ms = 24 * HOUR; // 시작 뒤 24시간 동안만 수정 (E2)
export const NOTES_MAX = 5000;
export const DECISIONS_MAX = 20;
export const MEETING_LIMIT = 200; // 한 팀 회의 최대 (보안 리뷰 M9: 문서 수 폭주 방지)
export const DECISION_TEXT_MAX = 100;
export const MEETING_TITLE_MAX = 40;
export const PLACE_MAX = 40;
/** 메모 임시 저장 간격 (E3) */
export const NOTES_DRAFT_INTERVAL_MS = 3000;

/* ── 단계 · 목록 ──────────────────────────────────────── */

/** upcoming: 시작 전(예정, 참석 체크 불가) / open: 시작 ~ 잠금 사이 / locked: 잠김 */
export type MeetingPhase = "upcoming" | "open" | "locked";

export function meetingPhase(m: Pick<Meeting, "heldAt" | "attendanceLockAt">, now: Ms): MeetingPhase {
  if (now < m.heldAt) return "upcoming";
  if (now < m.attendanceLockAt) return "open";
  return "locked";
}

export function attendanceLockAt(heldAt: Ms): Ms {
  return heldAt + ATTENDANCE_LOCK_MS;
}

/** 만든 시각보다 이만큼 넘게 지난 시각으로 만든 회의는 "기록용"(backdated) — 경고 근거에서 뺀다 (보안 리뷰 C1) */
export const BACKDATE_TOLERANCE_MS: Ms = HOUR;
/** 남이 내 참석을 바꾼 뒤 내가 고칠 수 있게 보장하는 시간 (보안 리뷰 C1 방향 ③) */
export const SELF_CORRECTION_MS: Ms = 12 * HOUR;

export function isBackdated(heldAt: Ms, createdAt: Ms): boolean {
  return heldAt < createdAt - BACKDATE_TOLERANCE_MS;
}

/**
 * 이 사람의 참석 기록이 잠기는 시각.
 * 기본은 회의 잠금(시작 + 24시간). 다른 팀원이 이 사람의 참석을 바꿨으면, 본인이 고칠 수 있게
 * 그 시각 + 12시간까지는 본인만 고칠 수 있고 그때 잠긴다 (잠금 직전에 몰래 "불참"으로 뒤집는 것 방지).
 */
export function personalLockAt(m: Pick<Meeting, "attendanceLockAt" | "attendanceMarks">, uid: Uid): Ms {
  const mark = m.attendanceMarks?.[uid];
  if (!mark || mark.by === uid) return m.attendanceLockAt;
  return Math.max(m.attendanceLockAt, mark.at + SELF_CORRECTION_MS);
}

/** 예정(가까운 순) · 지난(최근 순) */
export function splitMeetings<T extends Pick<Meeting, "heldAt">>(meetings: readonly T[], now: Ms): { upcoming: T[]; past: T[] } {
  const upcoming = meetings.filter((m) => m.heldAt > now).sort((a, b) => a.heldAt - b.heldAt);
  const past = meetings.filter((m) => m.heldAt <= now).sort((a, b) => b.heldAt - a.heldAt);
  return { upcoming, past };
}

export interface AttendanceSummary {
  present: number;
  total: number;
  absentUids: Uid[];
  /** 아직 표시하지 않은 사람 */
  unmarkedUids: Uid[];
}

/** 참석 요약 — 지금 팀원 기준 + 기록에 있는 사람(나간 사람 포함) */
export function attendanceSummary(m: Pick<Meeting, "attendance">, memberUids: readonly Uid[]): AttendanceSummary {
  const uids = Array.from(new Set([...memberUids, ...Object.keys(m.attendance)]));
  const absentUids = uids.filter((u) => m.attendance[u] === "absent");
  const unmarkedUids = uids.filter((u) => m.attendance[u] === undefined);
  const present = uids.filter((u) => m.attendance[u] === "present").length;
  return { present, total: uids.length, absentUids, unmarkedUids };
}

/** 다음 회의 번호 ("5차 회의") — 지금까지 회의 수 + 1 */
export function nextMeetingTitle(count: number): string {
  return `${count + 1}차 회의`;
}

/** "4차 회의 · 중간 점검" → "4차" (목록에서 짧게) */
export function shortMeetingTitle(title: string): string {
  const m = /^(\d+차)\s*회의/.exec(title);
  return m ? `${m[1]}` : title;
}

/* ── 입력 검증 ────────────────────────────────────────── */

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const meetingFormSchema = z
  .object({
    title: trimmed(1, MEETING_TITLE_MAX, "제목"),
    date: z.string().refine((v) => kstDateKeyToMs(v) !== null, "날짜를 골라 주세요."),
    startTime: z.string().regex(TIME_RE, "시작 시각을 골라 주세요."),
    endTime: z.union([z.literal(""), z.string().regex(TIME_RE, "끝 시각 형식이 맞지 않아요.")]),
    place: trimmed(0, PLACE_MAX, "장소"),
  })
  .refine((v) => v.endTime === "" || v.endTime > v.startTime, { message: "끝 시각은 시작 시각보다 뒤여야 해요.", path: ["endTime"] });
export type MeetingFormInput = z.input<typeof meetingFormSchema>;

/** 날짜 + "HH:MM" → ms (한국 시간) */
export function kstDateTimeToMs(date: string, time: string): Ms | null {
  const start = kstDateKeyToMs(date);
  const m = TIME_RE.exec(time);
  if (start === null || !m) return null;
  return start + Number(m[1]) * HOUR + Number(m[2]) * 60_000;
}

export interface MeetingTimes {
  heldAt: Ms;
  endAt: Ms | null;
}

/** 양식 값 → 저장할 값. 오류는 칸별 문구 */
export function parseMeetingForm(
  input: MeetingFormInput,
): { ok: true; value: { title: string; place: string } & MeetingTimes } | { ok: false; errors: Partial<Record<keyof MeetingFormInput, string>> } {
  const parsed = meetingFormSchema.safeParse(input);
  if (!parsed.success) {
    const errors: Partial<Record<keyof MeetingFormInput, string>> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof MeetingFormInput | undefined;
      if (key && !errors[key]) errors[key] = issue.message;
    }
    return { ok: false, errors };
  }
  const v = parsed.data;
  const heldAt = kstDateTimeToMs(v.date, v.startTime) as Ms;
  const endAt = v.endTime ? kstDateTimeToMs(v.date, v.endTime) : null;
  return { ok: true, value: { title: v.title, place: v.place, heldAt, endAt } };
}

export const decisionInputSchema = z.object({
  text: trimmed(1, DECISION_TEXT_MAX, "결정 사항"),
  assigneeUid: z.string().nullable(),
  dueAt: z.number().int().nullable(),
});
export type DecisionInput = z.infer<typeof decisionInputSchema>;

/* ── 기록 문구 ────────────────────────────────────────── */

type NameOf = (uid: string | null | undefined) => string;

/**
 * data 형식(meetingService가 쓰는 값):
 *  meeting.create {heldAt, fromSchedule} · meeting.attendance {uid, to} · meeting.edit {fields}
 */
export function describeMeetingLog(log: Pick<Log, "type" | "actorUid" | "data" | "targetLabel">, nameOf: NameOf): string {
  const who = log.actorUid === "system" ? "자동 처리로" : `${nameOf(log.actorUid)}님이`;
  const d = log.data;
  switch (log.type) {
    case "meeting.create":
      return `${who} "${log.targetLabel}"을(를) 만들었어요`;
    case "meeting.attendance": {
      const target = typeof d.uid === "string" ? nameOf(d.uid) : "";
      const to = d.to === "present" ? "참석" : d.to === "absent" ? "불참" : "미정";
      return `${who} "${log.targetLabel}"에서 ${target}님을 ${to}(으)로 표시했어요`;
    }
    case "meeting.edit":
      return `${who} "${log.targetLabel}"을(를) 수정했어요`;
    default:
      return `${who} "${log.targetLabel}"을(를) 바꿨어요`;
  }
}

/* ── 메모 편집 상태 (useReducer, E3 동시 수정 충돌) ─────── */

/**
 * clean: 서버 값 그대로 / dirty: 고치는 중 / saving: 저장 중
 * conflict: 내가 읽은 뒤 남이 먼저 저장함 → 덮어쓰지 않고 알림("민지님이 먼저 수정했어요")
 */
export type NotesStatus = "clean" | "dirty" | "saving" | "conflict";

export interface NotesState {
  status: NotesStatus;
  /** 입력칸의 글 */
  draft: string;
  /** 내가 읽은(고치기 시작한) 서버 값과 버전 — 저장할 때 baseVersion + 1 */
  baseNotes: string;
  baseVersion: number;
  /** 지금 서버의 최신 값 (구독) */
  remoteNotes: string;
  remoteVersion: number;
  /** 충돌을 낸 사람 uid (알 수 없으면 null) */
  conflictBy: Uid | null;
}

export type NotesAction =
  /** 구독 값이 들어옴 */
  | { type: "REMOTE"; notes: string; version: number }
  | { type: "EDIT"; text: string }
  /** 브라우저 임시 저장본을 되살림 (서버와 다를 때만) */
  | { type: "RESTORE_DRAFT"; text: string; baseVersion: number }
  | { type: "SAVE_START" }
  | { type: "SAVE_OK"; version: number }
  | { type: "SAVE_CONFLICT"; by: Uid | null }
  | { type: "SAVE_ERROR" }
  /** "최신 내용 불러오기": 내 글을 버리고 서버 값으로 */
  | { type: "LOAD_LATEST" }
  /** 고치던 것 취소 */
  | { type: "DISCARD" };

export function initialNotesState(notes: string, version: number): NotesState {
  return {
    status: "clean",
    draft: notes,
    baseNotes: notes,
    baseVersion: version,
    remoteNotes: notes,
    remoteVersion: version,
    conflictBy: null,
  };
}

export function notesReducer(state: NotesState, action: NotesAction): NotesState {
  switch (action.type) {
    case "REMOTE": {
      const next = { ...state, remoteNotes: action.notes, remoteVersion: action.version };
      // 고치는 중이 아니면 최신 값을 그대로 따른다
      if (state.status === "clean") {
        return { ...next, draft: action.notes, baseNotes: action.notes, baseVersion: action.version };
      }
      // 고치는 중에 남이 저장하면 아직은 알리지 않고, 저장할 때 충돌로 처리한다 (같은 내용이면 기준만 맞춤)
      if (state.status === "dirty" && action.notes === state.draft) {
        return { ...next, status: "clean", baseNotes: action.notes, baseVersion: action.version };
      }
      return next;
    }
    case "EDIT": {
      if (state.status === "saving") return { ...state, draft: action.text };
      if (state.status === "conflict") return { ...state, draft: action.text };
      return { ...state, draft: action.text, status: action.text === state.baseNotes ? "clean" : "dirty" };
    }
    case "RESTORE_DRAFT":
      if (action.text === state.remoteNotes) return state;
      return { ...state, draft: action.text, baseVersion: action.baseVersion, status: "dirty" };
    case "SAVE_START":
      // 이미 남이 먼저 저장했다는 것을 알고 있으면 보내지 않고 바로 충돌
      if (state.remoteVersion !== state.baseVersion) return { ...state, status: "conflict", conflictBy: null };
      return { ...state, status: "saving" };
    case "SAVE_OK":
      return { ...state, status: "clean", baseNotes: state.draft, baseVersion: action.version, remoteNotes: state.draft, remoteVersion: Math.max(state.remoteVersion, action.version) };
    case "SAVE_CONFLICT":
      return { ...state, status: "conflict", conflictBy: action.by };
    case "SAVE_ERROR":
      return { ...state, status: "dirty" };
    case "LOAD_LATEST":
    case "DISCARD":
      return { ...state, status: "clean", draft: state.remoteNotes, baseNotes: state.remoteNotes, baseVersion: state.remoteVersion, conflictBy: null };
  }
}
