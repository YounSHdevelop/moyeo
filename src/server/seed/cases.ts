import "server-only";
// 경고 사건 c1 (원고 4.4 화면 8): 민지 발의(11/25 10:12) · 서준 재청(11/25 13:40) · 대상 도윤 · 소명 기간(~11/28 (토) 23:59).
// 근거는 원고 4.4 표의 ID 규칙을 따른다 — 할 일 k1~k13은 "할 일 13개" 표의 순서(k6 = 자료 조사 정리,
// k7 = 발표 자료 디자인), 회의 m1~m4 = 1~4차 회의. 할 일 · 회의 문서는 tasks · meetings 시드가 만든다.
import { Timestamp } from "firebase-admin/firestore";
import { computeEvidence, createCase, defenseDueAt, reviewDueAt, type EvidenceMeeting, type EvidenceTask } from "@/domain/case";
import { endOfKstDay } from "@/domain/date";
import type { Case } from "@/domain/types";
import { caseLabel, caseToFirestore } from "../cases";
import type { SeedContext } from "./context";

/** 시드가 쓰는 ID (원고 4.4) */
export const SEED_CASE_ID = "c1";
export const SEED_EVIDENCE_TASK_ID = "k6"; // 자료 조사 정리
export const SEED_EVIDENCE_MEETING_IDS = ["m2", "m3", "m4"] as const;

export async function seed(ctx: SeedContext): Promise<Record<string, number>> {
  const { db, uid, kst } = ctx;
  const teamRef = db.collection("teams").doc(ctx.teamId.web3);

  const proposedAt = kst("2026-11-25T10:12");
  const secondedAt = kst("2026-11-25T13:40");

  // 근거는 재청 시점(11/25 13:40) 기록으로 서버와 같은 함수로 계산한다 (문구 · 형식이 실제 처리와 같게)
  const tasks: EvidenceTask[] = [
    {
      id: SEED_EVIDENCE_TASK_ID,
      title: "자료 조사 정리",
      status: "doing",
      assigneeUid: uid.doyun,
      acceptance: "accepted",
      acceptedAt: kst("2026-11-17T18:20"),
      dueAt: endOfKstDay(kst("2026-11-23T12:00")),
      archived: false,
      createdAt: kst("2026-11-13T17:10"),
    },
  ];
  const absentDoyun = (others: string[]) => {
    const a: Record<string, "present" | "absent"> = {};
    for (const u of others) a[u] = "present";
    a[uid.doyun] = "absent";
    return a;
  };
  const meetings: EvidenceMeeting[] = [
    { id: "m1", title: "1차 회의", heldAt: kst("2026-11-10T16:00"), attendance: { [uid.minji]: "present", [uid.seojun]: "present", [uid.haeun]: "present", [uid.doyun]: "present", [uid.me]: "present" }, attendanceLockAt: kst("2026-11-11T16:00") },
    { id: "m2", title: "2차 회의", heldAt: kst("2026-11-13T16:00"), attendance: { ...absentDoyun([uid.minji, uid.seojun, uid.me]), [uid.haeun]: "absent" }, attendanceLockAt: kst("2026-11-14T16:00") },
    { id: "m3", title: "3차 회의", heldAt: kst("2026-11-17T16:00"), attendance: absentDoyun([uid.minji, uid.seojun, uid.haeun, uid.me]), attendanceLockAt: kst("2026-11-18T16:00") },
    { id: "m4", title: "4차 회의", heldAt: kst("2026-11-20T16:00"), attendance: absentDoyun([uid.minji, uid.seojun, uid.haeun, uid.me]), attendanceLockAt: kst("2026-11-21T16:00") },
  ];
  const evidence = computeEvidence(tasks, meetings, [], secondedAt, uid.doyun);

  const proposed = createCase({
    id: SEED_CASE_ID,
    targetUid: uid.doyun,
    targetNickname: "도윤",
    proposerUid: uid.minji,
    reason: "맡은 자료 조사가 기한을 넘겼고, 단톡 연락에도 이틀째 답이 없어요.",
    evidence,
    now: proposedAt,
  });
  const defenseDue = defenseDueAt(secondedAt); // 11/28 (토) 23:59:59
  const c1: Case = {
    ...proposed,
    status: "defense",
    seconderUid: uid.seojun,
    defenseStartedAt: secondedAt,
    defenseDueAt: defenseDue,
    reviewDueAt: reviewDueAt(defenseDue),
  };

  const batch = db.batch();
  batch.set(teamRef.collection("cases").doc(c1.id), caseToFirestore(c1));
  const log = (type: "case.propose" | "case.second", actorUid: string, at: number) =>
    batch.set(teamRef.collection("logs").doc(), {
      type,
      actorUid,
      targetType: "case",
      targetId: c1.id,
      targetLabel: caseLabel(c1),
      data: { status: type === "case.propose" ? "proposed" : "defense", targetUid: c1.targetUid },
      createdAt: Timestamp.fromMillis(at),
    });
  log("case.propose", uid.minji, proposedAt);
  log("case.second", uid.seojun, secondedAt);

  // 근거 카드 잠금 (할 일 시드가 먼저 만들었으면)
  const k6 = await teamRef.collection("tasks").doc(SEED_EVIDENCE_TASK_ID).get();
  if (k6.exists) batch.update(k6.ref, { caseLock: c1.id });
  await batch.commit();
  return { cases: 1, evidence: evidence.length, locked: k6.exists ? 1 : 0 };
}
