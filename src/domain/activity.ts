// src/domain/activity.ts
// 대시보드 "최근 활동"(3.2 B6) · 팀원 현황(B5)의 순수 로직. React · Firebase import 금지.
//
// describeLog: 기록 한 건을 사람이 읽는 문장으로. 할 일 · 회의 기록은 각 도메인의 문장 함수를 그대로 쓰고,
// 투표 · 사건 · 팀 · 일정 · 공지 기록은 여기서 만든다. 기록 data 모양은 src/server/*.ts의 appendLog 호출과
// 브라우저 서비스(src/services/*.ts)가 쓰는 값에 맞춘다.
//
// 사건 기록은 대상자 보호 원칙(3.4)을 따른다: 사유 · 소명 내용은 기록 data에 없고 문장에도 넣지 않는다.
// "도윤님에 대한 경고"처럼 사실 중심 낱말만 쓴다.
import { formatDateTime, isOverdue } from "./date";
import { describeMeetingLog } from "./meeting";
import { isCommitted } from "./report";
import { formatDayHeader, formatHour } from "./schedule";
import { describeTaskLog } from "./task";
import type { Log, Ms, Task, Uid } from "./types";

export type NameOf = (uid: string | null | undefined) => string;

/** 대시보드에서 처음 불러올 기록 수 · "더 보기" 한 번에 더 불러올 수 (B6) */
export const ACTIVITY_PAGE = 30;

/* ── 조사 (을/를 · 이/가 · 은/는 · 과/와 · (으)로) ───────────── */

type JosaPair = "을/를" | "이/가" | "은/는" | "과/와" | "으로/로";

/** 마지막 글자의 받침으로 조사를 고른다. 한글이 아니면 "을(를)"처럼 둘 다 적는다 */
export function josa(word: string, pair: JosaPair): string {
  const [withFinal, withoutFinal] = pair.split("/");
  // 끝의 문장부호 · 괄호는 건너뛴다 ("할까?" → "까")
  const last = word.trim().replace(/[^0-9A-Za-z가-힣]+$/, "").slice(-1);
  const code = last.charCodeAt(0);
  // 숫자는 읽는 소리로: 0영 1일 2이 3삼 4사 5오 6육 7칠 8팔 9구 (받침: ㅇ ㄹ - ㅁ - - ㄱ ㄹ ㄹ -)
  const DIGIT_FINAL = [21, 8, 0, 16, 0, 0, 1, 8, 8, 0];
  let final: number;
  if (/[0-9]/.test(last)) final = DIGIT_FINAL[Number(last)];
  else if (last && code >= 0xac00 && code <= 0xd7a3) final = (code - 0xac00) % 28;
  else return pair === "으로/로" ? "(으)로" : `${withFinal}(${withoutFinal})`;
  if (pair === "으로/로") return final === 0 || final === 8 ? "로" : "으로"; // ㄹ 받침은 "로"
  return final === 0 ? withoutFinal : withFinal;
}

/** 따옴표로 감싼 제목 + 조사: "와이어프레임"을 */
const quoted = (label: string, pair: JosaPair) => `"${label}"${josa(label, pair)}`;

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** 다른 도메인 문장의 "을(를)" · "(으)로"를 앞 글자에 맞게 하나로 고른다 */
export function fixJosa(sentence: string): string {
  return sentence
    .replace(/"([^"]+)"(을\(를\)|이\(가\)|은\(는\)|과\(와\))/g, (_m, word: string, pair: string) => {
      const p = (pair === "을(를)" ? "을/를" : pair === "이(가)" ? "이/가" : pair === "은(는)" ? "은/는" : "과/와") as JosaPair;
      return `"${word}"${josa(word, p)}`;
    })
    .replace(/([가-힣])\(으\)로/g, (_m, ch: string) => `${ch}${josa(ch, "으로/로")}`);
}

/* ── 기록 → 문장 ─────────────────────────────────────── */

type LogLike = Pick<Log, "type" | "actorUid" | "targetLabel" | "data">;

const TEAM_FIELD_LABEL: Record<string, string> = {
  name: "팀 이름",
  course: "과목",
  dueAt: "발표일",
  weeklyGoal: "이번 주 목표",
};

function describeVoteLog(log: LogLike, who: string): string {
  const d = log.data;
  const label = log.targetLabel;
  const kick = d.voteType === "kick" || d.type === "kick";
  switch (log.type) {
    case "vote.create":
      if (kick) return `${who} ${quoted(label, "을/를")} 열었어요`;
      if (d.round === 2) return `${quoted(label, "이/가")} 동점이라 결선 투표가 열렸어요`;
      return `${who} 투표 ${quoted(label, "을/를")} 만들었어요`;
    case "vote.option_add": {
      const option = str(d.label);
      return option ? `${who} "${label}"에 선택지 ${quoted(option, "을/를")} 더했어요` : `${who} "${label}"에 선택지를 더했어요`;
    }
    case "vote.close": {
      const winner = str(d.winner);
      switch (d.outcome) {
        case "decided":
          return winner ? `${quoted(label, "이/가")} 마감됐어요 · 결과 "${winner}"` : `${quoted(label, "이/가")} 마감됐어요`;
        case "draw":
          return winner ? `${quoted(label, "이/가")} 마감됐어요 · 동점이라 추첨으로 "${winner}"` : `${quoted(label, "이/가")} 추첨으로 마감됐어요`;
        case "tie_runoff":
          return `${quoted(label, "이/가")} 동점으로 마감돼 결선을 열었어요`;
        case "void_quorum":
          return `${quoted(label, "이/가")} 참여 인원이 모자라 무효가 됐어요`;
        case "void_empty":
          return `${quoted(label, "이/가")} 아무도 투표하지 않아 무효가 됐어요`;
        case "passed":
          return `${quoted(label, "이/가")} 가결로 마감됐어요`;
        case "rejected":
          return `${quoted(label, "이/가")} 부결로 마감됐어요`;
        default:
          return `${quoted(label, "이/가")} 마감됐어요`;
      }
    }
    case "vote.cancel":
      if (d.reason === "target_left") return `${quoted(label, "이/가")} 대상자가 팀을 나가 취소됐어요`;
      if (log.actorUid === "system") return `${quoted(label, "이/가")} 취소됐어요`;
      return `${who} 투표 ${quoted(label, "을/를")} 취소했어요`;
    default:
      return `${quoted(label, "이/가")} 바뀌었어요`;
  }
}

/** 사건 기록 — 사유 · 소명 내용은 넣지 않는다 (3.4 대상자 보호) */
function describeCaseLog(log: LogLike, who: string): string {
  const label = log.targetLabel || "경고";
  const system = log.actorUid === "system";
  switch (log.type) {
    case "case.propose":
      return `${who} ${label}${josa(label, "을/를")} 올렸어요`;
    case "case.second":
      return `${who} ${label}에 동의했어요`;
    case "case.defense":
      return `${who} ${label}에 소명을 남겼어요`;
    case "case.withdraw":
      if (log.data.reason === "proposer_left") return `발의한 사람이 팀을 나가 ${label}${josa(label, "이/가")} 철회됐어요`;
      return `${who} ${label}${josa(label, "을/를")} 철회했어요`;
    case "case.resolved":
      return system ? `근거가 된 일이 끝나 ${label}${josa(label, "이/가")} 풀렸어요` : `${who} ${label}${josa(label, "을/를")} 종결했어요`;
    case "case.lapsed":
      return `기한이 지나 ${label}${josa(label, "이/가")} 끝났어요`;
    case "case.vote_open":
      return `${who} ${label}의 추방 투표를 열었어요`;
    case "case.passed":
      return `${label}의 추방 투표가 가결됐어요`;
    case "case.rejected":
      return `${label}의 추방 투표가 부결됐어요`;
    case "case.target_left":
      return `대상자가 팀을 나가 ${label}${josa(label, "이/가")} 끝났어요`;
    default:
      return `${label}${josa(label, "이/가")} 바뀌었어요`;
  }
}

function describeTeamLog(log: LogLike, who: string, nameOf: NameOf): string {
  const d = log.data;
  const label = log.targetLabel;
  switch (log.type) {
    case "team.create":
      return `${who} 팀 ${quoted(label, "을/를")} 만들었어요`;
    case "team.edit": {
      const fields = (str(d.fields) ?? "")
        .split(",")
        .map((f) => TEAM_FIELD_LABEL[f.trim()])
        .filter(Boolean);
      return fields.length ? `${who} ${fields.join(" · ")}${josa(fields[fields.length - 1], "을/를")} 바꿨어요` : `${who} 팀 정보를 바꿨어요`;
    }
    case "team.delete_request": {
      const after = num(d.deleteAfter);
      return after ? `${who} 팀 삭제를 요청했어요 (${formatDateTime(after)}에 삭제)` : `${who} 팀 삭제를 요청했어요`;
    }
    case "team.delete_cancel":
      return `${who} 팀 삭제를 취소했어요`;
    case "member.join":
      return d.rejoin === true ? `${who} 팀에 다시 들어왔어요` : `${who} 팀에 들어왔어요`;
    case "member.leave":
      return `${label || nameOf(log.actorUid)}님이 팀을 나갔어요`;
    case "member.removed":
      return `${label || "팀원"}님이 추방 투표 결과로 팀에서 제외됐어요`;
    case "leader.transfer": {
      const to = str(d.to);
      const toName = to ? nameOf(to) : label;
      if (d.auto === true || log.actorUid === "system") return `${toName}님이 팀장을 이어받았어요`;
      return `${who} ${toName}님에게 팀장을 넘겼어요`;
    }
    case "invite.rotate":
      return `${who} 초대 링크를 새로 만들었어요`;
    case "notice.set":
      return `${who} 고정 공지를 바꿨어요`;
    case "notice.clear":
      return `${who} 고정 공지를 내렸어요`;
    case "member.rename": {
      const from = str(d.from);
      const to = str(d.to);
      return from && to ? `${from}님이 이름을 ${to}${josa(to, "으로/로")} 바꿨어요` : `${who} 이름을 바꿨어요`;
    }
    default:
      return `${who} 팀 정보를 바꿨어요`;
  }
}

function describeScheduleLog(log: LogLike, who: string): string {
  const d = log.data;
  const label = log.targetLabel;
  if (log.type === "schedule.confirm") {
    const date = str(d.date);
    const start = num(d.startHour);
    const end = num(d.endHour);
    if (date && start !== null && end !== null) {
      return `${who} ${quoted(label, "을/를")} ${formatDayHeader(date)} ${formatHour(start)}~${formatHour(end)}${josa(formatHour(end), "으로/로")} 확정했어요`;
    }
    return `${who} ${quoted(label, "을/를")} 확정했어요`;
  }
  return `${who} 일정 ${quoted(label, "을/를")} 만들었어요`;
}

/**
 * 기록 한 건 → 문장 (대시보드 최근 활동). 예:
 *  "서준님이 "Firestore 구조 설계"에 링크 2개를 올렸어요"
 *  "민지님이 도윤님에 대한 경고를 올렸어요"
 * actorUid "system"(시간 경과 같은 자동 처리)은 사람 이름 없이 일어난 일만 적는다.
 */
export function describeLog(log: LogLike, nameOf: NameOf): string {
  const who = log.actorUid === "system" ? "자동으로" : `${nameOf(log.actorUid)}님이`;
  const t = log.type;
  if (t.startsWith("task.") || t.startsWith("comment.")) return fixJosa(describeTaskLog(log, nameOf, true));
  if (t.startsWith("meeting.")) return fixJosa(describeMeetingLog(log, nameOf));
  if (t.startsWith("vote.")) return describeVoteLog(log, who);
  if (t.startsWith("case.")) return describeCaseLog(log, who);
  if (t.startsWith("schedule.")) return describeScheduleLog(log, who);
  return describeTeamLog(log, who, nameOf);
}

/** 기록이 가리키는 화면 (없으면 null). base = "/teams/t1" */
export function logHref(log: Pick<Log, "type" | "targetType" | "targetId" | "data">, base: string): string | null {
  const id = encodeURIComponent(log.targetId);
  switch (log.targetType) {
    case "task":
      return `${base}/tasks/${id}`;
    case "meeting":
      return `${base}/meetings/${id}`;
    case "schedule":
      return `${base}/schedule`;
    case "case":
      return `${base}/cases/${id}`;
    case "vote": {
      const caseId = str(log.data.caseId);
      // 추방 투표는 사건 화면에서 다룬다
      if (caseId && (log.data.type === "kick" || log.data.voteType === "kick" || log.type === "vote.cancel")) return `${base}/cases/${encodeURIComponent(caseId)}`;
      return `${base}/votes/${id}`;
    }
    default:
      return null;
  }
}

/** 내가 마지막으로 본 뒤 생긴 기록인가 (안 읽음 점). 내가 한 일은 점을 찍지 않는다 */
export function isUnread(log: Pick<Log, "createdAt" | "actorUid">, lastSeenAt: Ms | null, myUid: Uid | null): boolean {
  if (lastSeenAt === null) return false;
  if (myUid !== null && log.actorUid === myUid) return false;
  return log.createdAt > lastSeenAt;
}

/* ── 팀원 현황 (B5) ───────────────────────────────────── */

export interface MemberStatusCounts {
  /** 본인이 맡은 일 중 기한 지남 (미완료) */
  overdue: number;
  /** 수락 대기 */
  pending: number;
  /** 할 일 열 (기한 지남 · 수락 대기 제외) */
  todo: number;
  /** 진행 중 열 (기한 지남 제외) */
  doing: number;
  done: number;
}

/**
 * 팀원 한 명의 현황 개수. 한 일은 한 칸에만 센다(합이 맡은 일 수와 같게):
 * 수락 대기 → 기한 지남(수락한 일만, 3.4 규칙 2) → 열(할 일 · 진행 중 · 완료). 보관한 일은 세지 않는다.
 * 예(원고 4.4): 도윤 = 기한 지남 1 · 수락 대기 1 / 나 = 할 일 1 · 진행 1 · 완료 1
 */
export function memberStatusCounts(
  uid: Uid,
  tasks: readonly Pick<Task, "assigneeUid" | "acceptance" | "status" | "dueAt" | "archived">[],
  now: Ms,
): MemberStatusCounts {
  const c: MemberStatusCounts = { overdue: 0, pending: 0, todo: 0, doing: 0, done: 0 };
  for (const t of tasks) {
    if (t.archived || t.assigneeUid !== uid) continue;
    if (t.acceptance === "pending") c.pending += 1;
    else if (t.status !== "done" && isCommitted(t) && isOverdue(t.dueAt, now)) c.overdue += 1;
    else c[t.status] += 1;
  }
  return c;
}

/** 현황 한 줄 조각: [{ key, label: "기한 지남 1" }, …] (0인 칸은 뺀다) */
export function memberStatusParts(c: MemberStatusCounts): { key: keyof MemberStatusCounts; label: string; count: number }[] {
  const order: [keyof MemberStatusCounts, string][] = [
    ["overdue", "기한 지남"],
    ["pending", "수락 대기"],
    ["todo", "할 일"],
    ["doing", "진행"],
    ["done", "완료"],
  ];
  return order.filter(([k]) => c[k] > 0).map(([key, name]) => ({ key, label: `${name} ${c[key]}`, count: c[key] }));
}
