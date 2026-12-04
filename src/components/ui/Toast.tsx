"use client";

import { CircleCheck, CircleAlert, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, type ReactNode } from "react";
import styles from "./Toast.module.css";

export type ToastKind = "success" | "error" | "info";

export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

type ToastAction =
  | { type: "PUSH"; toast: ToastItem }
  | { type: "DISMISS"; id: number }
  | { type: "EXPIRE"; id: number };

const MAX_TOASTS = 3;
const DURATION: Record<ToastKind, number> = { success: 3000, info: 3000, error: 6000 };

/** 토스트 목록 reducer (6.7절) — 한 번에 최대 3개, 넘치면 오래된 것부터 뺀다 */
export function toastReducer(state: ToastItem[], action: ToastAction): ToastItem[] {
  switch (action.type) {
    case "PUSH": {
      const next = [...state, action.toast];
      return next.length > MAX_TOASTS ? next.slice(next.length - MAX_TOASTS) : next;
    }
    case "DISMISS":
    case "EXPIRE":
      return state.filter((t) => t.id !== action.id);
  }
}

export interface ToastApi {
  /** 기본은 안내(info) */
  toast: (message: string, kind?: ToastKind) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, dispatch] = useReducer(toastReducer, []);
  const seq = useRef(0);

  const push = useCallback((message: string, kind: ToastKind = "info") => {
    seq.current += 1;
    dispatch({ type: "PUSH", toast: { id: seq.current, kind, message } });
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      toast: push,
      success: (m) => push(m, "success"),
      error: (m) => push(m, "error"),
      info: (m) => push(m, "info"),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className={styles.region} aria-live="polite" aria-relevant="additions">
        {toasts.map((t) => (
          <ToastView key={t.id} toast={t} onDismiss={() => dispatch({ type: "DISMISS", id: t.id })} onExpire={() => dispatch({ type: "EXPIRE", id: t.id })} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastView({ toast, onDismiss, onExpire }: { toast: ToastItem; onDismiss: () => void; onExpire: () => void }) {
  const expireRef = useRef(onExpire);
  useEffect(() => {
    expireRef.current = onExpire;
  });
  useEffect(() => {
    const timer = window.setTimeout(() => expireRef.current(), DURATION[toast.kind]);
    return () => window.clearTimeout(timer);
  }, [toast.kind]);

  const Icon = toast.kind === "success" ? CircleCheck : toast.kind === "error" ? CircleAlert : Info;
  return (
    <div className={[styles.toast, styles[toast.kind]].join(" ")} role={toast.kind === "error" ? "alert" : "status"}>
      <Icon size={18} strokeWidth={1.75} className={styles.icon} aria-hidden="true" />
      <p className={styles.message}>{toast.message}</p>
      {toast.kind === "error" ? (
        <button type="button" className={styles.close} onClick={onDismiss} aria-label="알림 닫기">
          <X size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast는 ToastProvider 안에서만 쓸 수 있어요.");
  return ctx;
}
