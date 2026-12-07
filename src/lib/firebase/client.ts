// 브라우저용 Firebase SDK 초기화 (6.5절). 에뮬레이터 환경 변수가 있으면 로컬 에뮬레이터로 붙는다.
// 서버 코드에서는 쓰지 않는다 (서버는 src/server/admin.ts).
import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";

/** 에뮬레이터로 개발 중인가 (NEXT_PUBLIC_USE_EMULATORS=true, 원고 표기 NEXT_PUBLIC_USE_EMULATOR=1도 허용) */
export const USE_EMULATORS =
  process.env.NEXT_PUBLIC_USE_EMULATORS === "true" || process.env.NEXT_PUBLIC_USE_EMULATOR === "1";

/** 배포 사이트에서도 시연용 계정 버튼을 보여 줄까 (NEXT_PUBLIC_DEMO_LOGIN=true, 실제 DB의 시드 계정 u-* 로 로그인) */
export const DEMO_LOGIN = process.env.NEXT_PUBLIC_DEMO_LOGIN === "true";

const AUTH_EMULATOR_URL = `http://${process.env.NEXT_PUBLIC_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099"}`;
const FIRESTORE_EMULATOR = (process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "demo-key",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "demo-moyeo.firebaseapp.com",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "demo-moyeo",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "demo-app",
};

let auth: Auth | null = null;
let db: Firestore | null = null;

export function getFirebaseApp(): FirebaseApp {
  return getApps().length ? getApp() : initializeApp(config);
}

export function getClientAuth(): Auth {
  if (!auth) {
    auth = getAuth(getFirebaseApp());
    if (USE_EMULATORS) connectAuthEmulator(auth, AUTH_EMULATOR_URL, { disableWarnings: true });
  }
  return auth;
}

export function getClientDb(): Firestore {
  if (!db) {
    db = getFirestore(getFirebaseApp());
    if (USE_EMULATORS) connectFirestoreEmulator(db, FIRESTORE_EMULATOR[0], Number(FIRESTORE_EMULATOR[1] ?? 8080));
  }
  return db;
}
