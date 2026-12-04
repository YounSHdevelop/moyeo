import "server-only";
// firebase-admin 초기화 (6.5절). 에뮬레이터 환경 변수가 있으면 에뮬레이터로, 없으면 서비스 계정으로 붙는다.
// admin SDK는 보안 규칙을 건너뛴다 — 권한 확인은 auth.ts의 require* 함수가 맡는다.
import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

function projectId(): string {
  return process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? process.env.GCLOUD_PROJECT ?? "demo-moyeo";
}

function hasEmulatorHosts(): boolean {
  return Boolean(process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST);
}

/**
 * 서버가 에뮬레이터에 붙어 있는가 (보안 리뷰 M5 · L3).
 * 세 가지가 모두 맞을 때만 참: NEXT_PUBLIC_USE_EMULATORS=true, 프로젝트 ID가 "demo-"로 시작(실제 프로젝트일 수 없음),
 * Firestore · Auth 에뮬레이터 주소가 둘 다 있음. 시연 시계 · 예시 데이터 · 요청 수 제한 끄기도 이 함수 하나로 판단한다.
 */
export function isEmulator(): boolean {
  return (
    process.env.NEXT_PUBLIC_USE_EMULATORS === "true" &&
    projectId().startsWith("demo-") &&
    Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST)
  );
}

/**
 * 에뮬레이터 모드가 아닌데 에뮬레이터 주소가 하나라도 남아 있으면 시작하지 않는다.
 * (FIREBASE_AUTH_EMULATOR_HOST만 남으면 admin SDK가 서명 없는 토큰을 받아들인다 — 보안 리뷰 M5)
 */
export function assertSafeEnvironment(): void {
  if (!isEmulator() && hasEmulatorHosts()) {
    throw new Error(
      "에뮬레이터 주소(FIRESTORE_EMULATOR_HOST · FIREBASE_AUTH_EMULATOR_HOST)가 설정돼 있지만 에뮬레이터 모드가 아니에요. " +
        "실제 환경이면 두 변수를 지우고, 에뮬레이터면 NEXT_PUBLIC_USE_EMULATORS=true와 demo- 프로젝트 ID를 함께 설정하세요.",
    );
  }
}

function serviceAccount(): Record<string, string> | null {
  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_B64;
  const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const raw = b64 ? Buffer.from(b64, "base64").toString("utf8") : json;
  if (!raw) return null;
  return JSON.parse(raw) as Record<string, string>;
}

let app: App | null = null;
let db: Firestore | null = null;

export function adminApp(): App {
  if (app) return app;
  assertSafeEnvironment();
  if (getApps().length) {
    app = getApp();
    return app;
  }
  const account = isEmulator() ? null : serviceAccount();
  app = account ? initializeApp({ credential: cert(account), projectId: account.project_id ?? projectId() }) : initializeApp({ projectId: projectId() });
  return app;
}

// 개발 서버에서는 화면 · Route Handler마다 이 모듈이 따로 묶여 `db` 변수가 여러 벌일 수 있지만,
// getFirestore(app)은 같은 객체를 돌려준다 → settings()는 프로세스에서 한 번만 (두 번 부르면 오류)
const settingsDone = new WeakSet<Firestore>();
const shared = globalThis as typeof globalThis & { __moyeoFirestoreSettings?: WeakSet<Firestore> };

export function adminDb(): Firestore {
  if (!db) {
    const instance = getFirestore(adminApp());
    const done = (shared.__moyeoFirestoreSettings ??= settingsDone);
    if (!done.has(instance)) {
      instance.settings({ ignoreUndefinedProperties: true });
      done.add(instance);
    }
    db = instance;
  }
  return db;
}

export function adminAuth(): Auth {
  return getAuth(adminApp());
}
