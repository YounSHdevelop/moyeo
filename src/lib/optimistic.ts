// 낙관적 화면 반영 (6.10) — 보안 리뷰 뒤 쓰기를 서버(API)로 옮기면서, 예전에 Firestore SDK의 "지연 보정"이
// 해 주던 일을 대신한다. 쓰기를 보내기 전에 바꿀 값을 여기에 올려 두면 구독 훅(useTaskList · useCollection)이
// 스냅숏 위에 덮어 보여 준다. 서버가 거부하면 rollback으로 바로 원래 값으로, 성공하면 구독이 서버 값을 받을 때까지
// (caughtUp) 덮어 두었다가 더 이상 덮지 않는다. 안전장치로 확정 뒤 15초가 지나면 지운다.
// React · Firebase를 import하지 않는다 (구독 훅이 useSyncExternalStore로 version을 본다).

type Data = Record<string, unknown>;
type Doc = { id: string } & Data;

interface Entry {
  token: number;
  /** 컬렉션 경로 "teams/t1/tasks" */
  path: string;
  id: string;
  kind: "patch" | "insert";
  data: Data;
  /** 서버가 받아들인 뒤: 스냅숏의 문서가 이 조건을 만족하면 더 덮지 않는다 */
  caughtUp: ((doc: Doc) => boolean) | null;
}

const CONFIRMED_TTL_MS = 15_000;

let entries: Entry[] = [];
let seq = 0;
let version = 0;
const listeners = new Set<() => void>();

function emit() {
  version += 1;
  for (const l of listeners) l();
}

export function subscribeOptimistic(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function optimisticVersion(): number {
  return version;
}

/** 문서 일부를 바꿔 보여 준다 (예: 카드를 다른 열로) */
export function optimisticPatch(path: string, id: string, data: Data): number {
  seq += 1;
  entries = [...entries, { token: seq, path, id, kind: "patch", data, caughtUp: null }];
  emit();
  return seq;
}

/** 아직 없는 문서를 보여 준다 (예: 새 카드 · 새 의견) — 같은 ID 문서가 스냅숏에 오면 그쪽을 쓴다 */
export function optimisticInsert<T extends { id: string }>(path: string, doc: T): number {
  seq += 1;
  entries = [...entries, { token: seq, path, id: doc.id, kind: "insert", data: doc as unknown as Data, caughtUp: (d) => d.id === doc.id }];
  emit();
  return seq;
}

/** 서버가 거부함 → 바로 원래 값으로 */
export function rollbackOptimistic(token: number): void {
  const before = entries.length;
  entries = entries.filter((e) => e.token !== token);
  if (entries.length !== before) emit();
}

/**
 * 서버가 받아들임. caughtUp을 주면 스냅숏이 그 조건을 만족할 때부터 덮지 않는다.
 * (할 일 · 회의는 "스냅숏의 updatedAt ≥ 서버가 돌려준 updatedAt")
 */
export function confirmOptimistic(token: number, caughtUp?: (doc: Doc) => boolean): void {
  const entry = entries.find((e) => e.token === token);
  if (!entry) return;
  if (caughtUp) entry.caughtUp = caughtUp;
  else if (!entry.caughtUp) entry.caughtUp = () => true;
  emit();
  setTimeout(() => rollbackOptimistic(token), CONFIRMED_TTL_MS);
}

/** "스냅숏의 updatedAt이 서버가 돌려준 값 이상이면 따라잡음" */
export function caughtUpAt(updatedAt: number): (doc: Doc) => boolean {
  return (doc) => typeof doc.updatedAt === "number" && doc.updatedAt >= updatedAt;
}

export interface Overlaid<T> {
  docs: T[];
  /** 아직 서버 값으로 따라잡지 못한(저장 중) 문서 ID */
  pendingIds: Set<string>;
}

/**
 * 스냅숏 위에 낙관적 변경을 덮는다 (순수 함수 — 상태를 바꾸지 않는다).
 * 확정된 변경 중 스냅숏이 이미 따라잡은 것은 덮지 않는다.
 */
export function applyOptimistic<T extends { id: string }>(path: string, docs: readonly T[]): Overlaid<T> {
  const mine = entries.filter((e) => e.path === path);
  if (mine.length === 0) return { docs: docs as T[], pendingIds: new Set() };
  const byId = new Map<string, T>(docs.map((d) => [d.id, d]));
  const order = docs.map((d) => d.id);
  const pendingIds = new Set<string>();
  for (const e of mine) {
    const server = byId.get(e.id) as Doc | undefined;
    const snapshotDoc = docs.find((d) => d.id === e.id) as Doc | undefined;
    if (e.caughtUp && snapshotDoc && e.caughtUp(snapshotDoc)) continue;
    if (e.kind === "insert") {
      if (snapshotDoc) continue; // 서버 문서가 왔으면 그쪽
      byId.set(e.id, e.data as unknown as T);
      if (!order.includes(e.id)) order.push(e.id);
    } else {
      if (!server) continue;
      byId.set(e.id, { ...server, ...e.data } as unknown as T);
    }
    pendingIds.add(e.id);
  }
  return { docs: order.map((id) => byId.get(id) as T), pendingIds };
}

/**
 * 낙관적 반영 + 서버 호출을 한 번에: 보내기 전에 덮고, 실패하면 되돌리고 오류를 그대로 던진다.
 * send가 돌려준 값으로 caughtUp 조건을 만든다.
 */
export async function withOptimistic<R>(
  tokens: number[],
  send: () => Promise<R>,
  caughtUp?: (result: R) => ((doc: Doc) => boolean) | undefined,
): Promise<R> {
  try {
    const result = await send();
    const cond = caughtUp?.(result);
    for (const t of tokens) confirmOptimistic(t, cond);
    return result;
  } catch (e) {
    for (const t of tokens) rollbackOptimistic(t);
    throw e;
  }
}

/** 테스트용: 모두 지운다 */
export function resetOptimistic(): void {
  entries = [];
  emit();
}
