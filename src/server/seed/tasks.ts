import "server-only";
// 예시 할 일 13개 (기획서 4.4 "할 일 13개" 표 그대로, 오늘 = 2026-11-26 (목) 14:30).
// 규칙 검사를 거치지 않는 admin 쓰기지만 형식은 브라우저가 쓰는 것과 같다: 카드마다 기록 문서를 함께 쓰고
// lastLogId = 마지막 기록 ID. 기록 data는 taskService와 같은 모양({from, to} · {assigneeUid} · {count} …).
import { Timestamp, type WriteBatch } from "firebase-admin/firestore";
import { dueAtFromDateKey } from "@/domain/date";
import { linkKindFromUrl } from "@/domain/task";
import type { Acceptance, LogType, TaskStatus } from "@/domain/types";
import type { SeedContext } from "./context";

type LogValue = string | number | boolean | null;

interface SeedLog {
  type: LogType;
  by: string;
  at: string; // "2026-11-20T17:30"
  data?: Record<string, LogValue>;
}

interface SeedLink {
  title: string;
  url: string;
  by: string;
  at: string;
}

interface SeedComment {
  id: string;
  by: string;
  at: string;
  body: string;
}

interface SeedTask {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  assignee: string;
  acceptance: Acceptance;
  createdBy: string;
  createdAt: string;
  acceptedAt?: string; // accepted일 때
  due: string | null; // "2026-11-25"
  completedAt?: string;
  links?: SeedLink[];
  comments?: SeedComment[];
  sourceMeetingId?: string;
  caseLock?: string;
  /** 만들기 뒤 기록 (만들기 기록은 자동) */
  history?: SeedLog[];
}

function due(dateKey: string | null): number | null {
  if (!dateKey) return null;
  const v = dueAtFromDateKey(dateKey);
  if (v === null) throw new Error(`잘못된 날짜 ${dateKey}`);
  return v;
}

export function seedTaskList(ctx: Pick<SeedContext, "uid">): SeedTask[] {
  const { minji, seojun, haeun, doyun, me } = ctx.uid;
  const doneHistory = (by: string, doingAt: string, doneAt: string): SeedLog[] => [
    { type: "task.status", by, at: doingAt, data: { from: "todo", to: "doing" } },
    { type: "task.status", by, at: doneAt, data: { from: "doing", to: "done" } },
  ];
  return [
    /* ── 할 일 (3) ── */
    {
      id: "k1",
      title: "발표 대본 초안",
      description: "발표 5분 분량. 화면 시연 순서에 맞춰 써 주세요.",
      status: "todo",
      assignee: doyun,
      acceptance: "pending", // 11/20 회의에서 배정, 불참 → 수락 대기
      createdBy: minji,
      createdAt: "2026-11-20T17:30",
      due: "2026-11-25",
      sourceMeetingId: "m4",
    },
    {
      id: "k2",
      title: "발표 자료 3~5쪽",
      description: "화면 구성 · 기술 스택 부분.",
      status: "todo",
      assignee: me,
      acceptance: "self",
      createdBy: me,
      createdAt: "2026-11-21T10:00",
      due: "2026-12-05",
    },
    {
      id: "k3",
      title: "DB 구조 문서화",
      description: "컬렉션 구조와 보안 규칙 요약을 한 장으로.",
      status: "todo",
      assignee: minji,
      acceptance: "self",
      createdBy: minji,
      createdAt: "2026-11-20T17:30",
      due: "2026-12-02",
      sourceMeetingId: "m4",
    },
    /* ── 진행 중 (4) ── */
    {
      id: "k4",
      title: "로그인 화면 구현",
      description: "구글 로그인 버튼 + 테스트 계정 로그인.",
      status: "doing",
      assignee: me,
      acceptance: "self",
      createdBy: me,
      createdAt: "2026-11-18T10:00",
      due: "2026-11-27",
      history: [{ type: "task.status", by: me, at: "2026-11-19T09:30", data: { from: "todo", to: "doing" } }],
    },
    {
      id: "k5",
      title: "Firestore 구조 설계",
      description: "컬렉션 · 문서 구조와 인덱스.",
      status: "doing",
      assignee: seojun,
      acceptance: "self",
      createdBy: seojun,
      createdAt: "2026-11-18T11:00",
      due: "2026-11-29",
      links: [
        { title: "컬렉션 구조도", url: "https://docs.google.com/document/d/moyeo-firestore-structure", by: seojun, at: "2026-11-26T14:02" },
        { title: "보안 규칙 초안", url: "https://github.com/moyeo-team/moyeo/blob/main/firestore.rules", by: seojun, at: "2026-11-26T14:02" },
      ],
      history: [
        { type: "task.status", by: seojun, at: "2026-11-18T15:00", data: { from: "todo", to: "doing" } },
        // 대시보드 최근 활동: "오늘 14:02 · 서준님이 "Firestore 구조 설계"에 링크 2개를 올렸어요"
        { type: "task.link_add", by: seojun, at: "2026-11-26T14:02", data: { title: "컬렉션 구조도", count: 2 } },
      ],
    },
    {
      id: "k6",
      title: "자료 조사 정리",
      description: "비슷한 서비스 3개 비교표.",
      status: "doing",
      assignee: doyun,
      acceptance: "accepted", // 11/17 수락 · 기한 3일 지남
      createdBy: minji,
      createdAt: "2026-11-17T16:30",
      acceptedAt: "2026-11-17T18:00",
      due: "2026-11-23",
      sourceMeetingId: "m3",
      caseLock: "c1", // 경고 사건 c1의 근거 (사건 시드가 같은 값을 쓴다)
      history: [
        { type: "task.accept", by: doyun, at: "2026-11-17T18:00" },
        { type: "task.status", by: doyun, at: "2026-11-18T10:00", data: { from: "todo", to: "doing" } },
      ],
    },
    {
      id: "k7",
      title: "발표 자료 디자인",
      description: "표지 + 본문 10쪽 내외. 파랑 계열 통일.",
      status: "doing",
      assignee: haeun,
      acceptance: "accepted",
      createdBy: minji,
      createdAt: "2026-11-20T17:30",
      acceptedAt: "2026-11-20T19:00",
      due: "2026-12-05",
      sourceMeetingId: "m4",
      links: [
        { title: "발표_초안", url: "https://docs.google.com/presentation/d/moyeo-presentation-draft", by: haeun, at: "2026-11-22T14:00" },
        { title: "표지 시안", url: "https://www.figma.com/design/moyeo-cover", by: haeun, at: "2026-11-24T16:20" },
      ],
      comments: [
        { id: "k7c1", by: minji, at: "2026-11-25T19:40", body: "3쪽 그래프 색 좀 더 진하게 하면 좋을 듯!" },
        { id: "k7c2", by: seojun, at: "2026-11-25T21:05", body: "DB 구조도 한 장 넣어 주세요. 제가 그림 올려 둘게요." },
        { id: "k7c3", by: haeun, at: "2026-11-26T11:40", body: "둘 다 반영할게요!" },
      ],
      history: [
        { type: "task.accept", by: haeun, at: "2026-11-20T19:00" },
        { type: "task.status", by: haeun, at: "2026-11-21T10:00", data: { from: "todo", to: "doing" } },
        { type: "task.link_add", by: haeun, at: "2026-11-22T14:00", data: { title: "발표_초안", count: 1 } },
        { type: "task.link_add", by: haeun, at: "2026-11-24T16:20", data: { title: "표지 시안", count: 1 } },
      ],
    },
    /* ── 완료 (6) ── */
    {
      id: "k8",
      title: "와이어프레임",
      description: "주요 화면 8개.",
      status: "done",
      assignee: haeun,
      acceptance: "self",
      createdBy: haeun,
      createdAt: "2026-11-14T10:00",
      due: "2026-11-25",
      completedAt: "2026-11-25T22:15",
      history: doneHistory(haeun, "2026-11-16T13:00", "2026-11-25T22:15"),
    },
    {
      id: "k9",
      title: "주제 선정 보고서",
      description: "",
      status: "done",
      assignee: minji,
      acceptance: "self",
      createdBy: minji,
      createdAt: "2026-11-05T10:00",
      due: "2026-11-10",
      completedAt: "2026-11-09T20:00",
      history: doneHistory(minji, "2026-11-06T10:00", "2026-11-09T20:00"),
    },
    {
      id: "k10",
      title: "Firebase 프로젝트 생성",
      description: "",
      status: "done",
      assignee: seojun,
      acceptance: "self",
      createdBy: seojun,
      createdAt: "2026-11-09T10:00",
      due: "2026-11-13",
      completedAt: "2026-11-12T15:00",
      history: doneHistory(seojun, "2026-11-10T11:00", "2026-11-12T15:00"),
    },
    {
      id: "k11",
      title: "요구사항 정리",
      description: "",
      status: "done",
      assignee: me,
      acceptance: "self",
      createdBy: me,
      createdAt: "2026-11-09T11:00",
      due: "2026-11-14",
      completedAt: "2026-11-14T18:00",
      history: doneHistory(me, "2026-11-10T20:00", "2026-11-14T18:00"),
    },
    {
      id: "k12",
      title: "팀 규칙 정하기",
      description: "",
      status: "done",
      assignee: minji,
      acceptance: "self",
      createdBy: minji,
      createdAt: "2026-11-03T11:00",
      due: "2026-11-06",
      completedAt: "2026-11-06T21:00",
      history: doneHistory(minji, "2026-11-04T10:00", "2026-11-06T21:00"),
    },
    {
      id: "k13",
      title: "GitHub 저장소 만들기",
      description: "",
      status: "done",
      assignee: seojun,
      acceptance: "self",
      createdBy: seojun,
      createdAt: "2026-11-09T12:00",
      due: "2026-11-11",
      completedAt: "2026-11-11T13:00",
      history: doneHistory(seojun, "2026-11-10T09:00", "2026-11-11T13:00"),
    },
  ];
}

export async function seed(ctx: SeedContext): Promise<Record<string, number>> {
  const { db, kst } = ctx;
  const teamRef = db.collection("teams").doc(ctx.teamId.web3);
  const batch: WriteBatch = db.batch();
  const list = seedTaskList(ctx);
  const ts = (at: string) => Timestamp.fromMillis(kst(at));
  let logCount = 0;
  let commentCount = 0;

  const orderIn: Record<TaskStatus, number> = { todo: 0, doing: 0, done: 0 };

  for (const t of list) {
    orderIn[t.status] += 1;
    const taskRef = teamRef.collection("tasks").doc(t.id);

    // 기록 (만들기 → 그 뒤 변경 → 의견), 시간 순
    const logs: SeedLog[] = [
      { type: "task.create" as const, by: t.createdBy, at: t.createdAt, data: { status: "todo", assigneeUid: t.assignee } },
      ...(t.history ?? []),
      ...(t.comments ?? []).map<SeedLog>((c) => ({ type: "comment.add", by: c.by, at: c.at, data: { commentId: c.id } })),
    ].sort((a, b) => kst(a.at) - kst(b.at));
    let lastLogId = "";
    for (const l of logs) {
      const logRef = teamRef.collection("logs").doc();
      batch.set(logRef, {
        type: l.type,
        actorUid: l.by,
        targetType: "task",
        targetId: t.id,
        targetLabel: t.title,
        data: l.data ?? {},
        createdAt: ts(l.at),
      });
      lastLogId = logRef.id;
      logCount += 1;
    }

    for (const c of t.comments ?? []) {
      batch.set(taskRef.collection("comments").doc(c.id), {
        authorUid: c.by,
        body: c.body,
        createdAt: ts(c.at),
        editedAt: null,
        deleted: false,
      });
      commentCount += 1;
    }

    const assignedAt = ts(t.createdAt);
    const acceptedAt = t.acceptance === "pending" ? null : t.acceptance === "accepted" ? ts(t.acceptedAt ?? t.createdAt) : assignedAt;
    const updatedAt = logs.length ? ts(logs[logs.length - 1].at) : ts(t.createdAt);
    batch.set(taskRef, {
      title: t.title,
      description: t.description,
      status: t.status,
      order: orderIn[t.status] * 1024,
      assigneeUid: t.assignee,
      acceptance: t.acceptance,
      assignedBy: t.createdBy,
      assignedAt,
      acceptedAt,
      dueAt: t.due ? Timestamp.fromMillis(due(ctx.day(t.due)) as number) : null,
      links: (t.links ?? []).map((l, i) => ({
        id: `${t.id}-l${i + 1}`,
        url: l.url,
        title: l.title,
        kind: linkKindFromUrl(l.url),
        addedBy: l.by,
        addedAt: ts(l.at),
      })),
      commentCount: (t.comments ?? []).length,
      archived: false,
      caseLock: t.caseLock ?? null,
      sourceMeetingId: t.sourceMeetingId ?? null,
      createdBy: t.createdBy,
      createdAt: ts(t.createdAt),
      updatedAt,
      completedAt: t.completedAt ? ts(t.completedAt) : null,
      lastLogId,
    });
  }

  await batch.commit();
  return { tasks: list.length, taskLogs: logCount, comments: commentCount };
}
