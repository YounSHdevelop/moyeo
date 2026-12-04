"use client";

// 로그인 사용자 전역 상태 (6.7절 AuthContext). onAuthStateChanged를 구독하고, 정리 함수에서 해제한다.
import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
  type User,
} from "firebase/auth";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getClientAuth } from "@/lib/firebase/client";

export type AuthStatus = "loading" | "in" | "out";

export interface AuthState {
  user: User | null;
  status: AuthStatus;
  /** 구글 로그인(팝업). 팝업이 막히면 FirebaseError(auth/popup-blocked)를 던진다 */
  signIn: () => Promise<void>;
  /** 팝업이 막혔을 때 쓰는 리다이렉트 방식 */
  signInWithRedirectFlow: () => Promise<void>;
  /** 에뮬레이터 전용 테스트 계정 로그인 */
  signInWithTestAccount: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** 사용자가 직접 로그아웃했는지 (AuthGate가 로그인 화면 대신 첫 화면으로 보낸다) */
  signedOutByUser: boolean;
  /** 계정 삭제 전 최근 로그인 확인: 구글 계정이면 팝업으로 다시 로그인. 할 수 없으면 false */
  reauthenticate: () => Promise<boolean>;
}

const AuthContext = createContext<AuthState | null>(null);

function googleProvider() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return provider;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [signedOutByUser, setSignedOutByUser] = useState(false);

  useEffect(() => {
    const auth = getClientAuth();
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setStatus(u ? "in" : "out");
      if (u) setSignedOutByUser(false);
    });
    // 리다이렉트 로그인에서 돌아온 경우 결과를 처리한다 (오류는 조용히 무시: 로그인 화면에 그대로 머문다)
    getRedirectResult(auth).catch(() => undefined);
    return unsubscribe;
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      status,
      signIn: async () => {
        await signInWithPopup(getClientAuth(), googleProvider());
      },
      signInWithRedirectFlow: async () => {
        await signInWithRedirect(getClientAuth(), googleProvider());
      },
      signInWithTestAccount: async (email, password) => {
        await signInWithEmailAndPassword(getClientAuth(), email, password);
      },
      signOut: async () => {
        setSignedOutByUser(true);
        await fbSignOut(getClientAuth());
      },
      signedOutByUser,
      reauthenticate: async () => {
        const current = getClientAuth().currentUser;
        if (!current || !current.providerData.some((p) => p.providerId === "google.com")) return false;
        await reauthenticateWithPopup(current, googleProvider());
        return true;
      },
    }),
    [user, status, signedOutByUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth는 AuthProvider 안에서만 쓸 수 있어요.");
  return ctx;
}
