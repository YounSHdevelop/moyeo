// API 테스트 도우미: 에뮬레이터 위에서 Route Handler 함수를 직접 부른다 (9.5 ②)
import { Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/server/admin";

export const EMULATOR = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
export const PROJECT_ID = process.env.GCLOUD_PROJECT ?? "demo-moyeo";

export function db() {
  return adminDb();
}

let seq = 0;

export interface TestUser {
  uid: string;
  token: string;
  email: string;
}

/** Auth 에뮬레이터에 새 계정을 만들고 ID 토큰을 받는다 */
export async function newUser(prefix = "u"): Promise<TestUser> {
  seq += 1;
  const email = `${prefix}${Date.now()}${seq}${Math.random().toString(36).slice(2, 6)}@test.dev`;
  const res = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "moyeo1234", returnSecureToken: true }),
  });
  const body = (await res.json()) as { idToken: string; localId: string };
  return { uid: body.localId, token: body.idToken, email };
}

// 어떤 경로 변수 모양의 핸들러든 받는다 (Promise<never>는 모든 Promise<P>에 대입 가능)
type AnyHandler = (req: Request, ctx: { params: Promise<never> }) => Promise<Response>;

export interface CallResult<T = Record<string, unknown>> {
  status: number;
  data: T;
  error: { code: string; message: string; fields?: Record<string, string> } | undefined;
  headers: Headers;
}

/** Route Handler 호출 */
export async function call<T = Record<string, unknown>>(
  handler: AnyHandler,
  opts: { method?: string; params?: Record<string, string>; body?: unknown; rawBody?: string; user?: TestUser | null; path?: string } = {},
): Promise<CallResult<T>> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.user) headers.Authorization = `Bearer ${opts.user.token}`;
  const body = opts.rawBody ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body));
  const req = new Request(`http://localhost${opts.path ?? "/api/test"}`, { method: opts.method ?? "POST", headers, body });
  const res = await handler(req, { params: Promise.resolve(opts.params ?? {}) as Promise<never> });
  const json = (await res.json()) as { data?: T; error?: CallResult["error"] };
  return { status: res.status, data: json.data as T, error: json.error, headers: res.headers };
}

export const ts = (ms: number) => Timestamp.fromMillis(ms);
