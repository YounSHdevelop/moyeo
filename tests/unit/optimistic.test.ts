// 낙관적 화면 반영 (서버 API로 옮긴 쓰기의 6.10 대체)
import { afterEach, describe, expect, it } from "vitest";
import {
  applyOptimistic,
  caughtUpAt,
  confirmOptimistic,
  optimisticInsert,
  optimisticPatch,
  resetOptimistic,
  rollbackOptimistic,
  withOptimistic,
} from "@/lib/optimistic";

const P = "teams/t1/tasks";
type D = { id: string; status: string; updatedAt: number };
const snap: D[] = [
  { id: "a", status: "todo", updatedAt: 100 },
  { id: "b", status: "doing", updatedAt: 100 },
];

describe("낙관적 반영", () => {
  afterEach(() => resetOptimistic());

  it("보낸 직후 바뀐 값이 보이고 저장 중으로 표시된다", () => {
    optimisticPatch(P, "a", { status: "done" });
    const o = applyOptimistic(P, snap);
    expect(o.docs.find((d) => d.id === "a")?.status).toBe("done");
    expect([...o.pendingIds]).toEqual(["a"]);
    expect(applyOptimistic("teams/t2/tasks", snap).docs).toBe(snap);
  });

  it("서버가 거부하면 원래 값으로 되돌린다", async () => {
    const t = optimisticPatch(P, "a", { status: "done" });
    await expect(withOptimistic([t], () => Promise.reject(new Error("403")))).rejects.toThrow("403");
    expect(applyOptimistic(P, snap).docs[0].status).toBe("todo");
  });

  it("받아들인 뒤 스냅숏이 서버 updatedAt을 따라잡으면 더 덮지 않는다", () => {
    const t = optimisticPatch(P, "a", { status: "done" });
    confirmOptimistic(t, caughtUpAt(200));
    expect(applyOptimistic(P, snap).docs[0].status).toBe("done"); // 아직 옛 스냅숏
    const fresh = [{ id: "a", status: "doing", updatedAt: 200 }, snap[1]];
    expect(applyOptimistic(P, fresh).docs[0].status).toBe("doing"); // 서버 값이 이긴다
    rollbackOptimistic(t);
  });

  it("새 문서는 스냅숏에 같은 ID가 오기 전까지만 끼워 보인다", () => {
    optimisticInsert(P, { id: "c", status: "todo", updatedAt: 0 });
    expect(applyOptimistic(P, snap).docs.map((d) => d.id)).toEqual(["a", "b", "c"]);
    const withC = [...snap, { id: "c", status: "todo", updatedAt: 300 }];
    const o = applyOptimistic(P, withC);
    expect(o.docs).toHaveLength(3);
    expect(o.pendingIds.size).toBe(0);
  });
});
