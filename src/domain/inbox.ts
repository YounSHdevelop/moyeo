// src/domain/inbox.ts
// 앱 안 알림함 (2차 검수: 예외 처리 · 남이 바꾼 내 기록은 당사자에게 알린다). React · Firebase import 금지.
import { formatMonthDay } from "./date";
import { displayLabel } from "./activity";
import { josa, quoted } from "./josa";
import type { InboxItem } from "./types";

type NameOf = (uid: string | null | undefined) => string;
type InboxLike = Pick<InboxItem, "type" | "actorUid" | "targetLabel" | "data">;

/** 사이드바 알림 목록에 처음 불러올 개수 */
export const INBOX_PAGE = 30;

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** 알림 한 건을 문장으로: 민지님이 팀장으로서 “자료 조사”를 대신 완료했어요 (입원) */
export function describeInbox(item: InboxLike, nameOf: NameOf): string {
  return sentence(item, nameOf);
}

function sentence(item: InboxLike, nameOf: NameOf): string {
  const who = item.actorUid === "system" ? "" : `${nameOf(item.actorUid)}님이 `;
  const d = item.data;
  const label = item.targetLabel;
  const t = `“${label}”`;
  const why = str(d.reason) ? ` (${str(d.reason)})` : "";
  switch (item.type) {
    case "task.assigned":
      return `${who}${quoted(label, "을/를")} 나에게 배정했어요. 수락하거나 거절해 주세요.`;
    case "task.due_change": {
      const from = typeof d.from === "number" ? formatMonthDay(d.from) : "없음";
      const to = typeof d.to === "number" ? formatMonthDay(d.to) : "없음";
      return `${who}내 할 일 ${t}의 마감을 ${from}에서 ${to}${josa(to, "으로/로")} 바꿨어요${why}`;
    }
    case "task.leader_act":
      if (d.action === "reopen") return `${who}팀장으로서 ${t}의 완료를 취소했어요${why}.${graceText(d)}`;
      if (d.action === "complete") return `${who}팀장으로서 ${quoted(label, "을/를")} 대신 완료했어요${why}`;
      return `${who}팀장으로서 ${t}의 담당을 바꿨어요${why}`;
    case "task.dispute":
      return `${who}내가 완료한 ${t}에 이의를 제기했어요${why}. 다른 팀원 1명이 동의하면 완료가 취소돼요.`;
    case "task.dispute_agree":
      return `${who}${t}에 올라온 이의에 동의해 완료가 취소됐어요.${graceText(d)}`;
    case "task.restored": {
      const until = str(d.graceUntilText);
      return `다시 들어와서 ${t}의 담당이 돌아왔어요.${until ? ` 마감이 지났다면 ${until}까지 끝내면 경고 근거가 되지 않아요.` : ""}`;
    }
    case "meeting.absence_confirm": {
      const until = str(d.untilText);
      return `${who}${t}에서 내 불참을 확인했어요.${until ? ` 참석했다면 ${until}까지 직접 참석으로 표시해 주세요.` : ""}`;
    }
    case "case.proposed":
      return `내 경고가 올라왔어요. 다른 팀원 1명이 동의하면 해명 기간이 시작돼요.`;
    case "case.seconded":
      return `내 경고에 다른 팀원이 동의했어요. 해명 기간에 내 입장을 적을 수 있어요.`;
    case "case.vote_open":
      return `${displayLabel(label)}의 내보내기 투표가 열렸어요. 48시간 안에 투표해 주세요.`;
  }
}

/** 남이 완료를 취소했을 때 담당자에게 주는 유예 안내 (3차 확인 H1 · H2) */
function graceText(d: InboxLike["data"]): string {
  const until = str(d.graceUntilText);
  return until ? ` ${until}까지 다시 완료하면 경고 근거가 되지 않아요.` : "";
}

/** 알림을 눌렀을 때 갈 주소 */
export function inboxHref(teamId: string, item: Pick<InboxItem, "type" | "targetType" | "targetId">): string {
  const base = `/teams/${teamId}`;
  switch (item.targetType) {
    case "task":
      return `${base}/tasks/${item.targetId}`;
    case "meeting":
      return `${base}/meetings/${item.targetId}`;
    case "case":
      return `${base}/cases/${item.targetId}`;
    case "vote":
      return `${base}/votes/${item.targetId}`;
  }
}
