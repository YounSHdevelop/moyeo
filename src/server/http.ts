import "server-only";
// 응답 형식 · 오류 처리 공통 (8.1절). 모든 Route Handler는 withApi()로 감싼다.
//   ① 요청 수 제한 → ② 토큰 검증 → ③ 본문 검증 → ④ 팀원 · 역할 확인 → ⑤ 규칙 + 트랜잭션 → ⑥ 기록 → ⑦ { data }
// ①~④는 핸들러 안에서 rateLimit() · requireUser() · parseBody() · requireMember() 순서로 부른다.
import type { z } from "zod";
import { ApiError, ERROR_CODES, ERRORS_WITH_FIELDS, type ErrorBody, type ErrorCode } from "@/domain/errors";

export { ApiError };
export type { ErrorCode };

/** 성공 응답 { data } */
export function ok<T>(data: T, status = 200): Response {
  return Response.json({ data }, { status, headers: { "Cache-Control": "no-store" } });
}

/** 오류 응답 { error } — 500은 내부 내용을 숨기고 서버 로그에만 남긴다 */
export function fail(error: unknown, context?: { method?: string; path?: string }): Response {
  let apiError: ApiError;
  if (error instanceof ApiError) {
    apiError = error;
  } else if (isUnavailable(error)) {
    apiError = new ApiError("UNAVAILABLE");
  } else {
    console.error(`[api] ${context?.method ?? ""} ${context?.path ?? ""} 처리 중 오류`, error);
    apiError = new ApiError("INTERNAL");
  }
  const body: ErrorBody = { error: { code: apiError.code, message: apiError.message } };
  if (apiError.fields && (apiError.status === 422 || ERRORS_WITH_FIELDS.includes(apiError.code))) body.error.fields = apiError.fields;
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (apiError.status === 429) headers["Retry-After"] = String(apiError.retryAfterSec ?? 60);
  if (apiError.status === 503) headers["Retry-After"] = "30";
  return Response.json(body, { status: apiError.status, headers });
}

function isUnavailable(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  // gRPC UNAVAILABLE(14), ABORTED(10: 트랜잭션 경합이 재시도 한도를 넘음) — 잠시 뒤 다시 하면 되는 일시적 오류
  return code === 14 || code === "unavailable" || code === 10 || code === "aborted";
}

export function apiError(code: ErrorCode, message?: string): ApiError {
  return new ApiError(code, { message: message ?? ERROR_CODES[code].message });
}

/** 422 VALIDATION_FAILED + 필드별 문구 */
export function validationError(fields: Record<string, string>, message?: string): ApiError {
  return new ApiError("VALIDATION_FAILED", { fields, message });
}

/** zod 오류 → 필드별 첫 문구 */
export function zodFields(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.join(".") : "_";
    if (!fields[key]) fields[key] = issue.message;
  }
  return fields;
}

/** 값 검증 (경로 변수 · 쿼리 · 이미 읽은 본문) → 실패하면 422 */
export function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw validationError(zodFields(result.error));
  return result.data;
}

/**
 * 본문 JSON 파싱 + zod 검증. JSON이 깨졌으면 400, 값이 규칙에 안 맞으면 422.
 * 본문이 비어 있으면 {}로 본다 (본문 없는 POST · DELETE).
 */
export async function parseBody<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown = {};
  const text = await req.text();
  if (text.trim()) {
    try {
      raw = JSON.parse(text);
    } catch {
      throw apiError("BAD_REQUEST");
    }
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw apiError("BAD_REQUEST");
  return validate(schema, raw);
}

type RouteContext<P> = { params: Promise<P> };

/**
 * Route Handler 공통 래퍼: 오류를 { error } 응답으로 바꾸고, 경로 변수를 풀어 넘긴다.
 * 사용: export const POST = withApi<{ teamId: string }>(async (req, { params }) => { ... return ok(...) });
 */
export function withApi<P extends Record<string, string> = Record<string, never>>(
  handler: (req: Request, ctx: { params: P }) => Promise<Response>,
): (req: Request, ctx: RouteContext<P>) => Promise<Response> {
  return async (req, ctx) => {
    try {
      const params = ctx?.params ? await ctx.params : ({} as P);
      return await handler(req, { params });
    } catch (error) {
      return fail(error, { method: req.method, path: new URL(req.url).pathname });
    }
  };
}

/** 경로 변수로 받은 문서 ID 확인 (영문 · 숫자 · _ · - 1~128자). 아니면 404 — "/"로 다른 경로를 가리키는 것 방지 */
export function pathId(value: string | undefined): string {
  if (!value || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw apiError("NOT_FOUND");
  return value;
}
