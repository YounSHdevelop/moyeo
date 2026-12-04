// 할 일 API (보안 리뷰 뒤 브라우저 직접 쓰기 → 서버). 예전 규칙 테스트(tests/rules/tasks · taskService)의 기능 확인을 옮겼다.
import { afterEach, describe, expect, it } from "vitest";
import { POST as acceptRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/accept/route";
import { POST as archiveRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/archive/route";
import { PUT as assigneeRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/assignee/route";
import { DELETE as deleteCommentRoute, PATCH as editCommentRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/comments/[commentId]/route";
import { POST as addCommentRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/comments/route";
import { POST as declineRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/decline/route";
import { PUT as dueRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/due/route";
import { DELETE as removeLinkRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/links/[linkId]/route";
import { POST as addLinkRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/links/route";
import { POST as moveRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/move/route";
import { POST as restoreRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/restore/route";
import { PATCH as editRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/route";
import { POST as createRoute } from "@/app/api/teams/[teamId]/tasks/route";
import { DAY } from "@/domain/date";
import { taskSchema } from "@/domain/schemas";
import type { Task } from "@/domain/types";
import { normalizeTimestamps } from "@/lib/normalize";
import { call, db, EMULATOR, newUser, ts, type TestUser } from "./helpers";
import { makeTeam, resetServerNow, type TeamFixture } from "./team-fixture";

async function readTask(f: TeamFixture, id: string): Promise<Task> {
  const s = await db().doc(`teams/${f.teamId}/tasks/${id}`).get();
  return taskSchema.parse(normalizeTimestamps({ id: s.id, ...s.data() }));
}
async function lastLog(f: TeamFixture, id: string) {
  const t = await readTask(f, id);
  return (await db().doc(`teams/${f.teamId}/logs/${t.lastLogId}`).get()).data();
}
const create = (f: TeamFixture, by: TestUser, body: Record<string, unknown>) =>
  call<{ taskId: string }>(createRoute, { user: by, params: { teamId: f.teamId }, body: { order: 1, ...body } });
const p = (f: TeamFixture, taskId: string, extra: Record<string, string> = {}) => ({ teamId: f.teamId, taskId, ...extra });

describe.skipIf(!EMULATOR)("할 일 API", () => {
  afterEach(() => resetServerNow());

  it("만들기: 담당 없음 · 나(self) · 남(pending), 기록과 lastLogId가 맞다. 팀원이 아니면 404", async () => {
    const f = await makeTeam();
    const a = await create(f, f.u.minji, { id: "kA", title: "자료 조사" });
    expect(a.status).toBe(201);
    expect(a.data.taskId).toBe("kA");
    const b = await create(f, f.u.minji, { title: "발표 자료", assigneeUid: f.u.minji.uid });
    const c = await create(f, f.u.minji, { title: "발표 대본", assigneeUid: f.u.doyun.uid, description: "5분" });
    expect((await readTask(f, b.data.taskId)).acceptance).toBe("self");
    expect(await readTask(f, c.data.taskId)).toMatchObject({ acceptance: "pending", assigneeUid: f.u.doyun.uid, assignedBy: f.u.minji.uid, acceptedAt: null });
    expect(await lastLog(f, "kA")).toMatchObject({ type: "task.create", actorUid: f.u.minji.uid, targetId: "kA", targetLabel: "자료 조사" });
    // 같은 ID 재시도는 그대로, 남의 ID는 거부
    expect((await create(f, f.u.minji, { id: "kA", title: "자료 조사" })).status).toBe(201);
    expect((await create(f, f.u.seojun, { id: "kA", title: "가로채기" })).status).toBe(422);
    const outsider = await newUser("out");
    expect((await create(f, outsider, { title: "x" })).status).toBe(404);
    // 팀원 아닌 담당 · 형식이 틀린 값은 422
    expect((await create(f, f.u.minji, { title: "x", assigneeUid: outsider.uid })).status).toBe(422);
    expect((await call(createRoute, { user: f.u.minji, params: { teamId: f.teamId }, rawBody: '{"title":"x","order":NaN}' })).status).toBe(400);
  });

  it("상태: 담당자만 옮기고, 완료하면 completedBy 고정, 되돌리기는 완료한 담당자만 · 사유 필수 · 기록에 사유", async () => {
    const f = await makeTeam();
    const k = (await create(f, f.u.doyun, { title: "조사", assigneeUid: f.u.doyun.uid })).data.taskId;
    const move = (by: TestUser, body: Record<string, unknown>) => call(moveRoute, { user: by, params: p(f, k), body });
    expect((await move(f.u.seojun, { status: "doing", order: 2 })).status).toBe(403);
    expect((await move(f.u.doyun, { status: "done", order: 2 })).status).toBe(200);
    let t = await readTask(f, k);
    expect(t).toMatchObject({ status: "done", completedBy: f.u.doyun.uid });
    expect(t.completedAt).not.toBeNull();
    expect(await lastLog(f, k)).toMatchObject({ type: "task.status", data: { from: "todo", to: "done" } });
    // 남이 되돌리기 거부 (C2), 담당자도 사유 없이는 422
    expect((await move(f.u.seojun, { status: "doing", order: 2, reason: "다시 봐야 해요" })).status).toBe(403);
    expect((await move(f.u.doyun, { status: "doing", order: 2 })).status).toBe(422);
    expect((await move(f.u.doyun, { status: "doing", order: 2, reason: "표가 빠졌어요" })).status).toBe(200);
    t = await readTask(f, k);
    expect(t).toMatchObject({ status: "doing", completedAt: null, completedBy: null, reopenedBy: f.u.doyun.uid });
    expect(t.reopenedAt).not.toBeNull();
    expect(await lastLog(f, k)).toMatchObject({ data: { from: "done", to: "doing", reason: "표가 빠졌어요" } });
    // 같은 열 안 순서만: 기록 없이
    const before = t.lastLogId;
    expect((await move(f.u.doyun, { status: "doing", order: 9 })).status).toBe(200);
    t = await readTask(f, k);
    expect(t.order).toBe(9);
    expect(t.lastLogId).toBe(before);
    // 담당 없는 카드는 누구나
    const open = (await create(f, f.u.minji, { title: "공용" })).data.taskId;
    expect((await call(moveRoute, { user: f.u.haeun, params: p(f, open), body: { status: "doing", order: 1 } })).status).toBe(200);
  });

  it("배정 → 담당자만 수락, 거절하면 담당 없음 · 사유 기록", async () => {
    const f = await makeTeam();
    const k = (await create(f, f.u.minji, { title: "대본", assigneeUid: f.u.doyun.uid })).data.taskId;
    expect((await call(acceptRoute, { user: f.u.seojun, params: p(f, k) })).status).toBe(403);
    expect((await call(acceptRoute, { user: f.u.doyun, params: p(f, k) })).status).toBe(200);
    expect((await readTask(f, k)).acceptance).toBe("accepted");
    const k2 = (await create(f, f.u.minji, { title: "자료", assigneeUid: f.u.haeun.uid })).data.taskId;
    expect((await call(declineRoute, { user: f.u.haeun, params: p(f, k2), body: { reason: "다른 과제와 겹쳐요" } })).status).toBe(200);
    expect(await readTask(f, k2)).toMatchObject({ assigneeUid: null, acceptance: "none" });
    expect(await lastLog(f, k2)).toMatchObject({ type: "task.decline", data: { reason: "다른 과제와 겹쳐요" } });
  });

  it("담당 바꾸기: 확정된 담당은 본인만, 완료 카드는 불가, 기록에 from · to", async () => {
    const f = await makeTeam();
    const k = (await create(f, f.u.doyun, { title: "조사", assigneeUid: f.u.doyun.uid })).data.taskId;
    const assign = (by: TestUser, to: string | null) => call(assigneeRoute, { method: "PUT", user: by, params: p(f, k), body: { assigneeUid: to } });
    expect((await assign(f.u.seojun, f.u.seojun.uid)).status).toBe(403);
    expect((await assign(f.u.doyun, f.u.seojun.uid)).status).toBe(200);
    expect(await readTask(f, k)).toMatchObject({ assigneeUid: f.u.seojun.uid, acceptance: "pending", assignedBy: f.u.doyun.uid });
    expect(await lastLog(f, k)).toMatchObject({ type: "task.assign", data: { from: f.u.doyun.uid, to: f.u.seojun.uid } });
    // pending이면 누구나 다시 배정 가능 → 나에게면 self
    expect((await assign(f.u.haeun, f.u.haeun.uid)).status).toBe(200);
    expect((await readTask(f, k)).acceptance).toBe("self");
    await call(moveRoute, { user: f.u.haeun, params: p(f, k), body: { status: "done", order: 1 } });
    expect((await assign(f.u.haeun, f.u.minji.uid)).status).toBe(409);
  });

  it("마감: 남의 확정 카드는 늦추기만, 담당자는 앞당기기 가능 · 이미 지난 자기 마감은 못 미룬다 (H2)", async () => {
    const f = await makeTeam();
    const now = Date.now();
    const k = (await create(f, f.u.doyun, { title: "조사", assigneeUid: f.u.doyun.uid, dueAt: now + 3 * DAY })).data.taskId;
    const due = (by: TestUser, dueAt: number | null) => call(dueRoute, { method: "PUT", user: by, params: p(f, k), body: { dueAt } });
    expect((await due(f.u.minji, now + DAY)).status).toBe(403);
    expect((await due(f.u.minji, now + 5 * DAY)).status).toBe(200);
    expect(await lastLog(f, k)).toMatchObject({ type: "task.due", data: { from: now + 3 * DAY, to: now + 5 * DAY } });
    expect((await due(f.u.doyun, now + 2 * DAY)).status).toBe(200);
    // 이미 지난 내 마감
    await db().doc(`teams/${f.teamId}/tasks/${k}`).update({ dueAt: ts(now - DAY) });
    const late = await due(f.u.doyun, now + 30 * DAY);
    expect(late.status).toBe(409);
    expect((await call(assigneeRoute, { method: "PUT", user: f.u.doyun, params: p(f, k), body: { assigneeUid: null } })).status).toBe(409);
    expect((await call(archiveRoute, { user: f.u.doyun, params: p(f, k) })).status).toBe(409);
  });

  it("제목 · 설명 고치기 기록, 링크: https만 · 올린 사람은 서버가 · 내 링크만 지우기 (M3)", async () => {
    const f = await makeTeam();
    const k = (await create(f, f.u.minji, { title: "조사" })).data.taskId;
    expect((await call(editRoute, { method: "PATCH", user: f.u.seojun, params: p(f, k), body: { title: "조사 (최종)", description: "표 포함" } })).status).toBe(200);
    expect(await lastLog(f, k)).toMatchObject({ type: "task.edit", data: { fields: "title,description", fromTitle: "조사", toTitle: "조사 (최종)" } });
    const bad = await call(addLinkRoute, { user: f.u.seojun, params: p(f, k), body: { url: "javascript:alert(1)", title: "결과물" } });
    expect(bad.status).toBe(422);
    expect((await call(addLinkRoute, { user: f.u.seojun, params: p(f, k), body: { url: "https://docs.google.com/document/d/a", title: "문서", addedBy: f.u.doyun.uid } })).status).toBe(200);
    const link = (await readTask(f, k)).links[0];
    expect(link).toMatchObject({ addedBy: f.u.seojun.uid, kind: "gdocs" });
    expect((await call(addLinkRoute, { user: f.u.minji, params: p(f, k), body: { url: "https://docs.google.com/document/d/a/", title: "같은 문서" } })).status).toBe(422);
    expect((await call(removeLinkRoute, { method: "DELETE", user: f.u.minji, params: p(f, k, { linkId: link.id }) })).status).toBe(403);
    expect((await call(removeLinkRoute, { method: "DELETE", user: f.u.seojun, params: p(f, k, { linkId: link.id }) })).status).toBe(200);
    expect((await readTask(f, k)).links).toHaveLength(0);
  });

  it("보관 · 복구는 만든 사람 · 담당자만", async () => {
    const f = await makeTeam();
    const k = (await create(f, f.u.minji, { title: "정리" })).data.taskId;
    expect((await call(archiveRoute, { user: f.u.seojun, params: p(f, k) })).status).toBe(403);
    expect((await call(archiveRoute, { user: f.u.minji, params: p(f, k) })).status).toBe(200);
    expect((await readTask(f, k)).archived).toBe(true);
    expect((await call(moveRoute, { user: f.u.minji, params: p(f, k), body: { status: "doing", order: 1 } })).status).toBe(409);
    expect((await call(restoreRoute, { user: f.u.seojun, params: p(f, k) })).status).toBe(403);
    expect((await call(restoreRoute, { user: f.u.minji, params: p(f, k) })).status).toBe(200);
  });

  it("사건 근거 카드(caseLock): 보관 · 담당 · 마감 바꾸기 거부, 링크 없이 완료 거부 · 링크 뒤 완료 가능, 남은 되돌리기 불가", async () => {
    const f = await makeTeam();
    const k = (await create(f, f.u.doyun, { title: "근거", assigneeUid: f.u.doyun.uid, dueAt: Date.now() + DAY })).data.taskId;
    await db().doc(`teams/${f.teamId}/tasks/${k}`).update({ caseLock: "c1", dueAt: ts(Date.now() - 3 * DAY) });
    expect((await call(archiveRoute, { user: f.u.doyun, params: p(f, k) })).status).toBe(409);
    expect((await call(assigneeRoute, { method: "PUT", user: f.u.doyun, params: p(f, k), body: { assigneeUid: f.u.seojun.uid } })).status).toBe(409);
    expect((await call(dueRoute, { method: "PUT", user: f.u.minji, params: p(f, k), body: { dueAt: null } })).status).toBe(409);
    expect((await call(moveRoute, { user: f.u.doyun, params: p(f, k), body: { status: "done", order: 1 } })).status).toBe(409);
    await call(addLinkRoute, { user: f.u.doyun, params: p(f, k), body: { url: "https://github.com/a/b", title: "결과물" } });
    expect((await call(moveRoute, { user: f.u.doyun, params: p(f, k), body: { status: "done", order: 1 } })).status).toBe(200);
    expect((await call(moveRoute, { user: f.u.minji, params: p(f, k), body: { status: "doing", order: 1, reason: "다시" } })).status).toBe(403);
    const link = (await readTask(f, k)).links[0];
    expect((await call(removeLinkRoute, { method: "DELETE", user: f.u.doyun, params: p(f, k, { linkId: link.id }) })).status).toBe(409);
  });

  it("의견: 추가(commentCount +1, 기록) · 내 의견만 고치기 · 지우기(자리 표시 + 기록)", async () => {
    const f = await makeTeam();
    const k = (await create(f, f.u.minji, { title: "의견" })).data.taskId;
    const add = await call<{ commentId: string }>(addCommentRoute, { user: f.u.seojun, params: p(f, k), body: { id: "cm1", body: "표 2번 확인할게요" } });
    expect(add.status).toBe(201);
    expect((await readTask(f, k)).commentCount).toBe(1);
    expect(await lastLog(f, k)).toMatchObject({ type: "comment.add", data: { commentId: "cm1" } });
    const cp = p(f, k, { commentId: "cm1" });
    expect((await call(editCommentRoute, { method: "PATCH", user: f.u.minji, params: cp, body: { body: "남의 의견" } })).status).toBe(403);
    expect((await call(editCommentRoute, { method: "PATCH", user: f.u.seojun, params: cp, body: { body: "확인했어요" } })).status).toBe(200);
    expect((await call(deleteCommentRoute, { method: "DELETE", user: f.u.seojun, params: cp })).status).toBe(200);
    const c = (await db().doc(`teams/${f.teamId}/tasks/${k}/comments/cm1`).get()).data();
    expect(c).toMatchObject({ body: "", deleted: true });
    expect(await lastLog(f, k)).toMatchObject({ type: "comment.delete" });
    expect((await call(deleteCommentRoute, { method: "DELETE", user: f.u.seojun, params: cp })).status).toBe(409);
  });

  it("경로 변수에 / 같은 문자가 있으면 404 (다른 문서를 가리키지 못하게)", async () => {
    const f = await makeTeam();
    const r = await call(moveRoute, { user: f.u.minji, params: { teamId: f.teamId, taskId: "a/b" }, body: { status: "doing", order: 1 } });
    expect(r.status).toBe(404);
  });
});
