// src/domain/josa.ts
// 받침에 맞는 조사 고르기. 화면 문구에 "을(를)" 같은 병기를 쓰지 않으려고 모아 둔다. React · Firebase import 금지.

export type JosaPair = "을/를" | "이/가" | "은/는" | "과/와" | "으로/로" | "이에요/예요" | "이라/라" | "이랑/랑";

/** 숫자는 읽는 소리의 받침: 0영 1일 2이 3삼 4사 5오 6육 7칠 8팔 9구 */
const DIGIT_FINAL = [21, 8, 0, 16, 0, 0, 1, 8, 8, 0];

/**
 * 영문 끝 토큰의 받침을 짐작한다.
 * - 대문자 2자 이상(PPT · DB · MVP · URL)은 알파벳 글자 이름으로 읽는다.
 *   이름이 받침으로 끝나는 글자는 L(엘, ㄹ) · M(엠) · N(엔) · R(알, ㄹ)뿐이다.
 * - 그 밖의 단어는 흔한 읽기: ng → ㅇ(Meeting), le → ㄹ(Google), l → ㄹ, m · n · k · p · t · b · c → 받침 있음
 */
function latinFinal(token: string): number {
  if (token.length >= 2 && token === token.toUpperCase()) {
    const c = token.slice(-1);
    if (c === "L" || c === "R") return 8;
    if (c === "M") return 16;
    if (c === "N") return 4;
    return 0;
  }
  const w = token.toLowerCase();
  if (w.endsWith("ng")) return 21;
  if (w.endsWith("le")) return 8;
  const c = w.slice(-1);
  if (c === "l") return 8;
  if ("mnkptbc".includes(c)) return 1;
  return 0;
}

/** 단어 끝 글자의 받침 번호(0이면 받침 없음, 8이면 ㄹ) */
export function finalOf(word: string): number {
  // 끝의 문장부호 · 괄호 · 따옴표는 건너뛴다 ("할까?" → "까")
  const last = word.trim().replace(/[^0-9A-Za-z가-힣]+$/, "").slice(-1);
  if (!last) return 0;
  const cleaned = word.trim().replace(/[^0-9A-Za-z가-힣]+$/, "");
  const code = last.charCodeAt(0);
  if (/[0-9]/.test(last)) return DIGIT_FINAL[Number(last)];
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28;
  if (/[A-Za-z]/.test(last)) return latinFinal(cleaned.match(/[A-Za-z]+$/)?.[0] ?? last);
  return 0;
}

/** 마지막 글자의 받침으로 조사를 고른다: josa("회의", "이/가") → "가" */
export function josa(word: string, pair: JosaPair): string {
  const [withFinal, withoutFinal] = pair.split("/");
  const final = finalOf(word);
  if (pair === "으로/로") return final === 0 || final === 8 ? "로" : "으로"; // ㄹ 받침은 "로"
  return final === 0 ? withoutFinal : withFinal;
}

/** 단어 + 조사: withJosa("회의", "을/를") → "회의를" */
export const withJosa = (word: string, pair: JosaPair): string => `${word}${josa(word, pair)}`;

/** 큰따옴표로 감싼 제목 + 조사: quoted("와이어프레임", "을/를") → “와이어프레임”을 */
export const quoted = (label: string, pair: JosaPair): string => `“${label}”${josa(label, pair)}`;
