import "server-only";
// 일정 1건 (원고 4.4 화면 4): "12월 첫째 주 회의 잡기", 11/30(월) ~ 12/6(일) · 10~19시, 5명 중 4명 입력(도윤 미입력).
// 겹침: 목 15·16시 = 4 / 화 13~14시 = 3 / 수 18시 = 3 / 월 10~11시 = 2 / 금 15~16시 = 2 / 토 14~16시 = 1
import { Timestamp } from "firebase-admin/firestore";
import { DAY, endOfKstDay, slotKey } from "@/domain/date";
import type { SeedContext, SeedUserKey } from "./context";

export const SEED_SCHEDULE_ID = "s1";

const DAYS = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];
const [MON, TUE, WED, THU, FRI, SAT] = DAYS;

const slots = (date: string, ...hours: number[]) => hours.map((h) => slotKey(date, h));

/** 사람별 가능한 시간 */
const AVAILABLE: Partial<Record<SeedUserKey, string[]>> = {
  minji: [...slots(THU, 15, 16), ...slots(TUE, 13, 14), ...slots(MON, 10, 11)],
  seojun: [...slots(THU, 15, 16), ...slots(WED, 18), ...slots(MON, 10, 11), ...slots(SAT, 14, 15, 16)],
  haeun: [...slots(THU, 15, 16), ...slots(TUE, 13, 14), ...slots(WED, 18), ...slots(FRI, 15, 16)],
  me: [...slots(THU, 15, 16), ...slots(TUE, 13, 14), ...slots(WED, 18), ...slots(FRI, 15, 16)],
};

export async function seed(ctx: SeedContext): Promise<Record<string, number>> {
  const { db, kst, uid } = ctx;
  const teamRef = db.collection("teams").doc(ctx.teamId.web3);
  const ref = teamRef.collection("schedules").doc(SEED_SCHEDULE_ID);
  const logRef = teamRef.collection("logs").doc();
  const createdAt = kst("2026-11-26T09:00");
  // 원고 마감은 11월 29일 (일). 시연 때도 입력할 수 있게 지금 기준 사흘 뒤 밤까지는 열어 둔다
  const closesAt = Math.max(kst("2026-11-29T23:59") + 59_999, endOfKstDay(ctx.now + 3 * DAY));

  const batch = db.batch();
  batch.set(ref, {
    title: "12월 첫째 주 회의 잡기",
    days: DAYS.map(ctx.day),
    startHour: 10,
    endHour: 20,
    closesAt: Timestamp.fromMillis(closesAt),
    status: "open",
    confirmed: null,
    placeVoteId: "v6",
    createdBy: uid.minji,
    createdAt: Timestamp.fromMillis(createdAt),
    lastLogId: logRef.id,
  });
  batch.set(logRef, {
    type: "schedule.create",
    actorUid: uid.minji,
    targetType: "schedule",
    targetId: SEED_SCHEDULE_ID,
    targetLabel: "12월 첫째 주 회의 잡기",
    data: { days: 7 },
    createdAt: Timestamp.fromMillis(createdAt),
  });
  let i = 0;
  for (const [key, list] of Object.entries(AVAILABLE) as [SeedUserKey, string[]][]) {
    i += 1;
    batch.set(ref.collection("responses").doc(uid[key]), {
      uid: uid[key],
      slots: list.map((key) => `${ctx.day(key.slice(0, 10))}${key.slice(10)}`).sort(),
      none: false,
      updatedAt: Timestamp.fromMillis(createdAt + i * 2 * 60 * 60 * 1000),
    });
  }
  await batch.commit();
  return { schedules: 1, responses: i };
}
