// Firestore 값 → 앱 값 변환 (브라우저 · 서버 공용, Firebase를 import하지 않는다).
// Timestamp(브라우저 SDK · admin SDK 모두 toMillis()를 가짐)를 숫자(ms)로 바꾼다. 중첩 객체 · 배열까지.

interface TimestampLike {
  toMillis: () => number;
}

function isTimestampLike(value: unknown): value is TimestampLike {
  return typeof value === "object" && value !== null && typeof (value as { toMillis?: unknown }).toMillis === "function";
}

export function normalizeTimestamps(value: unknown): unknown {
  if (isTimestampLike(value)) return value.toMillis();
  if (Array.isArray(value)) return value.map(normalizeTimestamps);
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = normalizeTimestamps(v);
    return out;
  }
  return value;
}
