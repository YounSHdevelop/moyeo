import "server-only";
// 예시 회의 4건 (기획서 4.4 화면 6): 1차 11/10 5/5 · 2차 11/13 3/5(하은 · 도윤 불참) · 3차 11/17 4/5 · 4차 11/20 4/5(도윤 불참).
// 4차 회의 메모와 결정 사항 4줄(3줄은 할 일 k7 · k3 · k1에 연결, "시연 영상 녹화"는 아직 할 일로 만들기 전).
// 규칙 검사를 거치지 않는 admin 쓰기지만 형식은 meetingService와 같다: attendanceLockAt = heldAt + 24h,
// 기록(meeting.create · meeting.attendance · meeting.edit)을 함께 쓰고 lastLogId = 마지막 기록 ID.
import { Timestamp, type WriteBatch } from "firebase-admin/firestore";
import { dueAtFromDateKey } from "@/domain/date";
import { ATTENDANCE_LOCK_MS } from "@/domain/meeting";
import type { LogType } from "@/domain/types";
import type { SeedContext } from "./context";

type LogValue = string | number | boolean | null;

interface SeedDecision {
  id: string;
  text: string;
  assignee: string | null;
  due: string | null;
  taskId: string | null;
}

interface SeedMeeting {
  id: string;
  title: string;
  heldAt: string;
  endAt: string;
  place: string;
  absent: string[];
  notes: string;
  decisions: SeedDecision[];
}

export function seedMeetingList(ctx: Pick<SeedContext, "uid">): SeedMeeting[] {
  const { minji, haeun, doyun } = ctx.uid;
  return [
    {
      id: "m1",
      title: "1차 회의",
      heldAt: "2026-11-10T16:00",
      endAt: "2026-11-10T17:00",
      place: "중앙도서관 스터디룸 3",
      absent: [],
      notes: "· 주제: 팀플 관리 서비스로 확정\n· 회의는 화 · 금 16시\n· 역할: 민지 기획 · 서준 백엔드 · 하은 디자인 · 도윤 조사 · 윤서 프론트",
      decisions: [],
    },
    {
      id: "m2",
      title: "2차 회의",
      heldAt: "2026-11-13T16:00",
      endAt: "2026-11-13T16:50",
      place: "온라인 (디스코드)",
      absent: [haeun, doyun],
      notes: "· Firebase 프로젝트 · GitHub 저장소 만들기 끝\n· 요구사항 정리는 다음 회의 전까지",
      decisions: [],
    },
    {
      id: "m3",
      title: "3차 회의",
      heldAt: "2026-11-17T16:00",
      endAt: "2026-11-17T17:00",
      place: "중앙도서관 스터디룸 3",
      absent: [doyun],
      notes: "· 와이어프레임 초안 확인\n· 비슷한 서비스 조사는 도윤이 맡기로 (불참, 단톡으로 전달)",
      decisions: [{ id: "m3d1", text: "자료 조사 정리", assignee: doyun, due: "2026-11-23", taskId: "k6" }],
    },
    {
      id: "m4",
      title: "4차 회의 · 중간 점검",
      heldAt: "2026-11-20T16:00",
      endAt: "2026-11-20T17:10",
      place: "중앙도서관 스터디룸 3",
      absent: [doyun],
      notes: "· 화면 구현은 다음 주 금요일까지 1차 완성\n· 발표 자료는 파랑 계열로 통일\n· 도윤 연락 안 됨. 자료 조사는 일단 기다리기로",
      decisions: [
        { id: "m4d1", text: "발표 자료 디자인", assignee: haeun, due: "2026-12-05", taskId: "k7" },
        { id: "m4d2", text: "DB 구조 문서화", assignee: minji, due: "2026-12-02", taskId: "k3" },
        { id: "m4d3", text: "발표 대본 초안", assignee: doyun, due: "2026-11-25", taskId: "k1" },
        { id: "m4d4", text: "시연 영상 녹화", assignee: null, due: "2026-12-08", taskId: null },
      ],
    },
  ];
}

export async function seed(ctx: SeedContext): Promise<Record<string, number>> {
  const { db, kst, uid } = ctx;
  const teamRef = db.collection("teams").doc(ctx.teamId.web3);
  const batch: WriteBatch = db.batch();
  const ts = (ms: number) => Timestamp.fromMillis(ms);
  const roster = [uid.minji, uid.seojun, uid.haeun, uid.doyun, uid.me];
  const list = seedMeetingList(ctx);
  let logCount = 0;

  for (const m of list) {
    const heldAt = kst(m.heldAt);
    const createdAt = heldAt - 2 * 24 * 60 * 60 * 1000; // 이틀 전에 잡은 회의
    const meetingRef = teamRef.collection("meetings").doc(m.id);
    // 2차 검수 N2: 참석은 각자 본인이 표시하고, 오지 않은 사람은 참석한 민지 · 서준이 "불참 확인"(2명)
    const present = roster.filter((u) => !m.absent.includes(u));
    const confirmers = [uid.minji, uid.seojun];
    const attendance: Record<string, "present" | "absent"> = {};
    const attendanceMarks: Record<string, { by: string; at: ReturnType<typeof ts> }> = {};
    const absenceConfirms: Record<string, Record<string, ReturnType<typeof ts>>> = {};
    const logs: { type: LogType; at: number; actor: string; data: Record<string, LogValue> }[] = [
      { type: "meeting.create", at: createdAt, actor: uid.minji, data: { heldAt, fromSchedule: false } },
    ];
    present.forEach((u, i) => {
      const at = heldAt + (2 + i) * 60 * 1000;
      attendance[u] = "present";
      attendanceMarks[u] = { by: u, at: ts(at) };
      logs.push({ type: "meeting.attendance", at, actor: u, data: { uid: u, from: null, to: "present", kind: "self" } });
    });
    m.absent.forEach((u, i) => {
      absenceConfirms[u] = {};
      confirmers.forEach((c, j) => {
        const at = heldAt + (50 + i * 2 + j) * 60 * 1000;
        absenceConfirms[u][c] = ts(at);
        logs.push({ type: "meeting.attendance", at, actor: c, data: { uid: u, to: "absent", kind: "confirm" } });
      });
    });
    logs.push({ type: "meeting.edit", at: kst(m.endAt) + 5 * 60 * 1000, actor: uid.minji, data: { fields: "notes" } });
    let lastLogId = "";
    for (const l of logs) {
      const logRef = teamRef.collection("logs").doc();
      batch.set(logRef, {
        type: l.type,
        actorUid: l.actor,
        targetType: "meeting",
        targetId: m.id,
        targetLabel: m.title,
        data: l.data,
        createdAt: ts(l.at),
      });
      lastLogId = logRef.id;
      logCount += 1;
    }

    batch.set(meetingRef, {
      title: m.title,
      heldAt: ts(heldAt),
      endAt: ts(kst(m.endAt)),
      place: m.place,
      attendance,
      attendanceMarks,
      absenceConfirms,
      backdated: false,
      attendanceLockAt: ts(heldAt + ATTENDANCE_LOCK_MS),
      notes: m.notes,
      notesVersion: 1,
      decisions: m.decisions.map((d) => ({
        id: d.id,
        text: d.text,
        assigneeUid: d.assignee,
        dueAt: d.due ? ts(dueAtFromDateKey(ctx.day(d.due)) as number) : null,
        taskId: d.taskId,
      })),
      scheduleId: null,
      createdBy: uid.minji,
      createdAt: ts(createdAt),
      updatedAt: ts(logs[logs.length - 1].at),
      lastLogId,
    });
  }

  await batch.commit();
  return { meetings: list.length, meetingLogs: logCount };
}
