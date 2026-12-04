import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ApiError, createApiClient } from "@/services/apiClient";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

describe("apiClient", () => {
  it("성공 응답의 data를 zod로 검증해 돌려준다", async () => {
    const fetchImpl = vi.fn(async () => json(200, { data: { teamId: "t1" } }));
    const api = createApiClient(async () => "token", fetchImpl);
    await expect(api("POST", "/api/x", {}, z.object({ teamId: z.string() }))).resolves.toEqual({ teamId: "t1" });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token");
  });

  it("명세와 다른 응답은 INTERNAL", async () => {
    const api = createApiClient(async () => "t", async () => json(200, { data: { wrong: 1 } }));
    await expect(api("GET", "/x", undefined, z.object({ teamId: z.string() }))).rejects.toMatchObject({ code: "INTERNAL" });
  });

  it("오류 응답을 ApiError(code, message, fields)로", async () => {
    const api = createApiClient(
      async () => "t",
      async () => json(422, { error: { code: "VALIDATION_FAILED", message: "입력을 확인해 주세요.", fields: { name: "짧아요" } } }),
    );
    const err = await api("POST", "/x", {}, z.object({})).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: "VALIDATION_FAILED", status: 422, fields: { name: "짧아요" } });
  });

  it("동시에 여러 요청이 401을 받아도 토큰 갱신은 한 번만", async () => {
    let fresh = false;
    const getToken = vi.fn(async (force: boolean) => {
      if (force) {
        await new Promise((r) => setTimeout(r, 10));
        fresh = true;
        return "new";
      }
      return fresh ? "new" : "old";
    });
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string>).Authorization;
      return auth === "Bearer new" ? json(200, { data: { ok: true } }) : json(401, { error: { code: "UNAUTHENTICATED", message: "만료" } });
    });
    const api = createApiClient(getToken, fetchImpl as unknown as typeof fetch);
    const schema = z.object({ ok: z.boolean() });
    const results = await Promise.all([api("GET", "/a", undefined, schema), api("GET", "/b", undefined, schema), api("GET", "/c", undefined, schema)]);
    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(getToken.mock.calls.filter(([force]) => force)).toHaveLength(1);
  });

  it("fetch 자체가 실패하면 NETWORK", async () => {
    const api = createApiClient(async () => "t", async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(api("GET", "/x", undefined, z.object({}))).rejects.toMatchObject({ code: "NETWORK" });
  });
});
