import "server-only";
// firebase-admin 초기화 (6.5절). 에뮬레이터 환경 변수가 있으면 에뮬레이터로, 없으면 서비스 계정으로 붙는다.
// admin SDK는 보안 규칙을 건너뛴다 — 권한 확인은 auth.ts의 require* 함수가 맡는다.
import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

/** 서버가 에뮬레이터에 붙어 있는가 (Firestore와 Auth 둘 다) */
export function isEmulator(): boolean {
  return Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
}

function projectId(): string {
  return process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? process.env.GCLOUD_PROJECT ?? "demo-moyeo";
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
  if (getApps().length) {
    app = getApp();
    return app;
  }
  const account = isEmulator() ? null : serviceAccount();
  app = account ? initializeApp({ credential: cert(account), projectId: account.project_id ?? projectId() }) : initializeApp({ projectId: projectId() });
  return app;
}

export function adminDb(): Firestore {
  if (!db) {
    db = getFirestore(adminApp());
    try {
      db.settings({ ignoreUndefinedProperties: true });
    } catch {
      // 개발 서버(webpack)는 경로마다 이 모듈을 따로 불러 같은 앱의 Firestore를 다시 받는다 — 이미 설정돼 있으면 그대로 쓴다
    }
  }
  return db;
}

export function adminAuth(): Auth {
  return getAuth(adminApp());
}
