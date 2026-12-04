// 스크린샷용 예시 기록 (에뮬레이터 전용). FIXTURE_MODE:
//   base    — 원고 4.4의 할 일 13 · 회의 4 · 투표 7을 t1에 넣는다(할 일 · 회의 · 투표 시드가 이 워크트리에 없어서). k6에 사건 잠금.
//   voting  — c1을 추방 투표 중(11/29 09:00 열림 · 12/1 09:00 마감 · 3/4명 참여)으로 바꾼다.
//   nocase  — c1과 그 기록 · k6 잠금을 지운다 (화면에서 경고 올리기 → 재청 흐름을 직접 해 보기 위해).
//   passed  — 투표 가결 → 도윤 제외 상태로 바꾼다 (/me/cases 확인용).
import { Timestamp } from "firebase-admin/firestore";
import { it } from "vitest";
import { adminDb } from "@/server/admin";
import { caseToFirestore, voteToFirestore } from "@/server/cases";
import { caseSchema } from "@/domain/schemas";
import { snapToData } from "@/server/docs";
import { makeKickVote } from "@/domain/case";
import { kstMs } from "@/domain/date";
import { meetings, tasks, votes } from "../../tests/unit/fixtures/webp3";

/** 끝이 At인 숫자 필드를 Timestamp로 (중첩 포함) */
function toFs(value: unknown, key = "", top = true): unknown {
  if (typeof value === "number" && /At$/.test(key)) return Timestamp.fromMillis(value);
  if (Array.isArray(value)) return value.map((v) => toFs(v, "", false));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (!(top && k === "id")) out[k] = toFs(v, k, false);
    return out;
  }
  return value;
}

const MODE = process.env.FIXTURE_MODE ?? "base";

it(`fixtures: ${MODE}`, async () => {
  const db = adminDb();
  const team = db.collection("teams").doc("t1");
  if (MODE === "base") {
    const batch = db.batch();
    for (const t of tasks) batch.set(team.collection("tasks").doc(t.id), toFs(t.id === "k6" ? { ...t, caseLock: "c1" } : t) as Record<string, unknown>);
    for (const m of meetings) batch.set(team.collection("meetings").doc(m.id), toFs(m) as Record<string, unknown>);
    for (const v of votes) {
      // 공통 예시의 마감 투표 일부는 결과(result)가 비어 있다 → 득표 1위로 확정해 둔다 (투표 엔진이 마감 때 하는 일)
      const top = Math.max(...Object.values(v.tally));
      const filled =
        v.status === "closed" && v.result === null
          ? { ...v, result: { outcome: "decided" as const, winnerOptionIds: Object.keys(v.tally).filter((k) => v.tally[k] === top), finalizedAt: v.closesAt } }
          : v;
      batch.set(team.collection("votes").doc(v.id), toFs(filled) as Record<string, unknown>);
    }
    await batch.commit();
    return;
  }
  if (MODE === "nocase") {
    await team.collection("cases").doc("c1").delete();
    await team.collection("tasks").doc("k6").update({ caseLock: null });
    const logs = await team.collection("logs").where("type", "in", ["case.propose", "case.second"]).get();
    const batch = db.batch();
    logs.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    return;
  }
  const c = snapToData(await team.collection("cases").doc("c1").get(), caseSchema);
  if (!c) throw new Error("c1 없음 — 먼저 /api/dev/seed");
  const opened = kstMs(2026, 11, 29, 9, 0);
  const voters = ["u-minji", "u-seojun", "u-haeun", "u-me"];
  const kick = { ...makeKickVote(c, [...voters, c.targetUid], "u-minji", opened), votedUids: ["u-minji", "u-seojun", "u-haeun"] };
  if (MODE === "voting") {
    await team.collection("votes").doc("vk1").set(voteToFirestore(kick));
    await team.collection("cases").doc("c1").set(caseToFirestore({ ...c, status: "voting", voteId: "vk1" }));
    return;
  }
  if (MODE === "passed") {
    const closed = kstMs(2026, 12, 1, 9, 0);
    await team.collection("votes").doc("vk1").set(
      voteToFirestore({ ...kick, votedUids: voters, status: "closed", result: { outcome: "passed", winnerOptionIds: ["yes"], finalizedAt: closed } }),
    );
    await team.collection("cases").doc("c1").set(caseToFirestore({ ...c, status: "passed", voteId: "vk1", closedAt: closed }));
    await team.update({ memberUids: voters, removedUids: ["u-doyun"] });
    await team.collection("members").doc("u-doyun").update({ status: "removed", leftAt: Timestamp.fromMillis(closed) });
    return;
  }
  throw new Error(`모르는 FIXTURE_MODE ${MODE}`);
});
