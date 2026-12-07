// 시연용 계정 보호 — 실제 환경의 u-* 계정만 되돌리기 어려운 동작을 막는다 (에뮬레이터는 그대로)
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_ACCOUNT_MESSAGE, isDemoActionBlocked, isDemoUid } from "../../src/domain/demoAccount";
import { ApiError } from "../../src/domain/errors";
import { assertNotDemoAccount } from "../../src/server/demoGuard";

describe("isDemoUid", () => {
  it("u-로 시작하는 시드 계정만 시연용", () => {
    for (const uid of ["u-minji", "u-seojun", "u-haeun", "u-doyun", "u-me"]) expect(isDemoUid(uid)).toBe(true);
    for (const uid of ["Xy3kQ9abcDEF", "uminji", "U-minji", "", "minji-u-"]) expect(isDemoUid(uid)).toBe(false);
  });
});

describe("isDemoActionBlocked", () => {
  it("실제 환경 + 시연용 계정일 때만 막는다", () => {
    expect(isDemoActionBlocked("u-minji", false)).toBe(true);
    expect(isDemoActionBlocked("u-minji", true)).toBe(false);
    expect(isDemoActionBlocked("realGoogleUid123", false)).toBe(false);
    expect(isDemoActionBlocked("realGoogleUid123", true)).toBe(false);
  });
});

describe("assertNotDemoAccount", () => {
  afterEach(() => vi.unstubAllEnvs());

  function realEnv() {
    vi.stubEnv("NEXT_PUBLIC_USE_EMULATORS", "false");
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "moyeo-2895c");
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "");
    vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "");
  }

  it("실제 환경의 시연용 계정은 403 FORBIDDEN + 해요체 문구", () => {
    realEnv();
    let caught: unknown;
    try {
      assertNotDemoAccount("u-minji");
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).code).toBe("FORBIDDEN");
    expect((caught as ApiError).status).toBe(403);
    expect((caught as ApiError).message).toBe(DEMO_ACCOUNT_MESSAGE);
  });

  it("실제 환경의 일반 계정은 통과", () => {
    realEnv();
    expect(() => assertNotDemoAccount("realGoogleUid123")).not.toThrow();
  });

  it("에뮬레이터에서는 시연용 계정도 통과", () => {
    vi.stubEnv("NEXT_PUBLIC_USE_EMULATORS", "true");
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "demo-moyeo");
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080");
    vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099");
    expect(() => assertNotDemoAccount("u-minji")).not.toThrow();
  });
});

describe("막는 API 경로", () => {
  // 되돌리기 어려운 동작의 Route Handler가 모두 assertNotDemoAccount를 부르는지 (빠지면 배포 사이트에서 누구나 지울 수 있다)
  const guarded: Array<[string, string]> = [
    ["src/app/api/me/route.ts", "DELETE"], // 계정 삭제
    ["src/app/api/teams/[teamId]/route.ts", "DELETE"], // 팀 삭제
    ["src/app/api/teams/[teamId]/leave/route.ts", "POST"], // 팀 나가기
    ["src/app/api/teams/[teamId]/leader/route.ts", "POST"], // 팀장 넘기기
    ["src/app/api/teams/[teamId]/invite/route.ts", "POST"], // 초대 코드 재발급(이전 코드 무효)
    ["src/app/api/teams/[teamId]/cases/[caseId]/vote/route.ts", "POST"], // 내보내기 투표 열기
  ];
  it.each(guarded)("%s %s", async (file, method) => {
    const { readFile } = await import("node:fs/promises");
    const src = await readFile(file, "utf8");
    const body = src.slice(src.indexOf(`export const ${method}`));
    const handler = body.slice(0, body.indexOf("});") > 0 ? body.indexOf("});") : undefined);
    expect(handler).toMatch(/requireUser\(req\);\s*assertNotDemoAccount\(user\.uid\);/);
  });
});
