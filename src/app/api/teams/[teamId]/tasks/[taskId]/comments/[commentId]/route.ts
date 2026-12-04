// PATCH, DELETE /api/teams/{teamId}/tasks/{taskId}/comments/{commentId} — 팀원 (보안 리뷰: 브라우저 직접 쓰기 → 서버)
import { editCommentBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, parseBody, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { deleteComment, editComment } from "@/server/tasks";

export const PATCH = withApi<{ teamId: string; taskId: string; commentId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, editCommentBody);
  return ok(await editComment(user.uid, pathId(params.teamId), pathId(params.taskId), pathId(params.commentId), body.body, serverNow()));
});

export const DELETE = withApi<{ teamId: string; taskId: string; commentId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await deleteComment(user.uid, pathId(params.teamId), pathId(params.taskId), pathId(params.commentId), serverNow()));
});
