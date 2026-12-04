// 초대 코드 (3.2 A3, 9.2): 헷갈리는 글자(0 · O · 1 · I)를 뺀 32자 중 8자리. 저장은 "WEB37KQ2", 화면은 "WEB3-7KQ2"

export const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const INVITE_LENGTH = 8;
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const TEAM_CAPACITY = 8;
export const TEAM_LIMIT_PER_USER = 10;
/** 팀 삭제 유예 (3.2 A8) */
export const DELETE_GRACE_MS = 72 * 60 * 60 * 1000;

/** 사람이 입력한 코드("web3-7kq2", 공백 포함)를 저장 형식으로. 형식이 틀리면 null */
export function normalizeInviteCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== INVITE_LENGTH) return null;
  for (const ch of code) if (!INVITE_ALPHABET.includes(ch)) return null;
  return code;
}

/** "WEB37KQ2" → "WEB3-7KQ2" */
export function formatInviteCode(code: string): string {
  return code.length === INVITE_LENGTH ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** 0~31 난수 8개를 받아 코드로 (난수 출처는 호출한 쪽: 서버는 crypto) */
export function inviteCodeFromIndexes(indexes: number[]): string {
  return indexes.map((i) => INVITE_ALPHABET[i % INVITE_ALPHABET.length]).join("");
}
