"use client";

// 쓰던 의견 · 메모를 브라우저(localStorage)에 임시 저장 (6.7 useLocalDraft, C7 · E3). 새로고침해도 남는다.
import { useCallback, useEffect, useRef, useState } from "react";

function read(key: string | null): string {
  if (!key || typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function write(key: string, value: string) {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // 저장 공간이 없거나 막혀 있으면 임시 저장만 건너뛴다
  }
}

/**
 * [값, 바꾸기, 지우기]. delayMs마다(기본 바로) localStorage에 쓴다. key가 바뀌면 그 key의 값을 다시 읽는다.
 * key가 null이면 임시 저장하지 않는다.
 */
export function useLocalDraft(key: string | null, delayMs = 0): [string, (v: string) => void, () => void] {
  const [state, setState] = useState(() => ({ key, value: read(key) }));
  // key가 바뀌면 렌더 중에 다시 읽는다 (렌더 중 상태 맞추기 패턴)
  let current = state;
  if (state.key !== key) {
    current = { key, value: read(key) };
    setState(current);
  }
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (!key) return;
    if (delayMs <= 0) {
      write(key, current.value);
      return;
    }
    timer.current = window.setTimeout(() => write(key, current.value), delayMs);
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, [key, current.value, delayMs]);

  const set = useCallback((v: string) => setState((s) => ({ ...s, value: v })), []);
  const clear = useCallback(() => {
    setState((s) => ({ ...s, value: "" }));
    if (key) write(key, "");
  }, [key]);
  return [current.value, set, clear];
}

/** 임시 저장본만 읽기 (메모 편집기가 처음 열릴 때) */
export function readLocalDraft(key: string): string {
  return read(key);
}

export function clearLocalDraft(key: string): void {
  if (typeof window !== "undefined") write(key, "");
}
