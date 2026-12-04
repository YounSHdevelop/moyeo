// 서버 호출 공통 (6.8절).
// createApiClient(getToken)이 토큰을 얻는 함수와 "진행 중인 토큰 갱신 Promise"를 클로저 안에 가둔다.
// 밖에서는 토큰을 직접 만질 수 없고, 여러 요청이 동시에 401을 받아도 갱신은 한 번만 일어난다.
import { z } from "zod";
import { ApiError, ERROR_CODES, isErrorCode } from "@/domain/errors";

export { ApiError };

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** forceRefresh가 true면 새 토큰을 받아 온다. 로그인 안 했으면 null */
export type TokenGetter = (forceRefresh: boolean) => Promise<string | null>;

export interface ApiRequestOptions {
  /** 로그인 없이 부르는 공개 엔드포인트 (#1, #2) */
  public?: boolean;
  signal?: AbortSignal;
}

export type ApiFn = <T>(
  method: HttpMethod,
  path: string,
  body: unknown,
  schema: z.ZodType<T>,
  options?: ApiRequestOptions,
) => Promise<T>;

const errorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    fields: z.record(z.string(), z.string()).optional(),
  }),
});

/** 서버가 토큰을 거절했을 때 window에 보내는 이벤트 이름 */
export const SESSION_EXPIRED_EVENT = "moyeo:session-expired";

export function createApiClient(getToken: TokenGetter, fetchImpl: typeof fetch = (...args) => fetch(...args)): ApiFn {
  let refreshing: Promise<string | null> | null = null; // 진행 중인 갱신 (Private State)

  function refreshToken(): Promise<string | null> {
    if (!refreshing) {
      refreshing = getToken(true).finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  }

  async function send(method: HttpMethod, path: string, body: unknown, token: string | null, signal?: AbortSignal) {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json; charset=utf-8";
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
      return await fetchImpl(path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") throw e;
      throw new ApiError("NETWORK");
    }
  }

  return async function api<T>(
    method: HttpMethod,
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
    options: ApiRequestOptions = {},
  ): Promise<T> {
    const token = options.public ? null : refreshing ? await refreshing : await getToken(false);
    let res = await send(method, path, body, token, options.signal);

    // 토큰 만료: 새 토큰으로 한 번만 다시 시도 (9.1 #28). 최근 로그인 필요는 다시 시도해도 같으므로 제외
    if (res.status === 401 && !options.public) {
      const code = await peekErrorCode(res);
      if (code !== "RECENT_LOGIN_REQUIRED") {
        const fresh = await refreshToken();
        if (fresh) res = await send(method, path, body, fresh, options.signal);
      } else {
        throw new ApiError("RECENT_LOGIN_REQUIRED");
      }
    }

    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new ApiError(res.ok ? "INTERNAL" : statusToCode(res.status));
    }

    if (!res.ok) {
      // 새 토큰으로도 401이면 로그인이 풀린 것: 화면 공통 창(SessionExpiredDialog)에 알린다
      if (res.status === 401 && !options.public && typeof window !== "undefined") {
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      }
      const parsed = errorBodySchema.safeParse(json);
      if (!parsed.success) throw new ApiError(statusToCode(res.status));
      const { code, message, fields } = parsed.data.error;
      const retryAfter = Number(res.headers.get("Retry-After"));
      throw new ApiError(isErrorCode(code) ? code : statusToCode(res.status), {
        message,
        fields,
        status: res.status,
        retryAfterSec: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
      });
    }

    // 명세와 다른 응답은 버그이므로 화면에 쓰지 않는다 (8.5)
    const parsed = z.object({ data: schema }).safeParse(json);
    if (!parsed.success) {
      console.error(`[api] ${method} ${path} 응답 형식이 명세와 달라요.`, parsed.error.issues);
      throw new ApiError("INTERNAL");
    }
    return parsed.data.data;
  };
}

async function peekErrorCode(res: Response): Promise<string | null> {
  try {
    const parsed = errorBodySchema.safeParse(await res.clone().json());
    return parsed.success ? parsed.data.error.code : null;
  } catch {
    return null;
  }
}

function statusToCode(status: number): keyof typeof ERROR_CODES {
  switch (status) {
    case 400:
      return "BAD_REQUEST";
    case 401:
      return "UNAUTHENTICATED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 429:
      return "RATE_LIMITED";
    case 503:
      return "UNAVAILABLE";
    default:
      return "INTERNAL";
  }
}

/** 오류를 사용자 문구로 (토스트 · 입력칸 아래) */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return ERROR_CODES.INTERNAL.message;
}

let defaultClient: ApiFn | null = null;

/** 앱 전체가 쓰는 기본 클라이언트: 현재 로그인한 사용자의 ID 토큰을 붙인다 */
export const api: ApiFn = (method, path, body, schema, options) => {
  if (!defaultClient) {
    defaultClient = createApiClient(async (forceRefresh) => {
      const { getClientAuth } = await import("@/lib/firebase/client");
      const user = getClientAuth().currentUser;
      return user ? user.getIdToken(forceRefresh) : null;
    });
  }
  return defaultClient(method, path, body, schema, options);
};
