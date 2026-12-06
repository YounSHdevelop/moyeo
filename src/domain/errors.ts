// 오류 코드 표 (기획서 8.3절) — 서버(http.ts)와 브라우저(apiClient.ts)가 같은 표를 쓴다.
// React · Firebase를 import하지 않는다.

export const ERROR_CODES = {
  BAD_REQUEST: { status: 400, message: "요청을 처리하지 못했어요. 다시 시도해 주세요." },
  UNAUTHENTICATED: { status: 401, message: "로그인이 만료됐어요. 다시 로그인해 주세요." },
  /** 추가: 계정 삭제처럼 최근 로그인이 필요한 작업 (8.4 #13의 401) */
  RECENT_LOGIN_REQUIRED: { status: 401, message: "안전을 위해 다시 로그인한 뒤 시도해 주세요." },
  FORBIDDEN: { status: 403, message: "이 작업을 할 권한이 없어요." },
  REMOVED_MEMBER: { status: 403, message: "이 팀에는 다시 들어올 수 없어요." },
  /** 추가(보안 리뷰 H4): 진행 중 경고의 대상자가 나간 뒤 바로 다시 들어옴 */
  REJOIN_BLOCKED: { status: 403, message: "지금은 이 팀에 다시 들어올 수 없어요. 경고 절차가 끝나고 7일이 지난 뒤 다시 시도해 주세요." },
  NOT_ELIGIBLE: { status: 403, message: "이번 투표의 투표권이 없어요." },
  NOT_FOUND: { status: 404, message: "찾을 수 없어요." },
  TEAM_FULL: { status: 409, message: "팀이 가득 찼어요." },
  TEAM_LIMIT: { status: 409, message: "참여할 수 있는 팀은 10개까지예요." },
  NICKNAME_TAKEN: { status: 409, message: "이미 쓰는 이름이에요." },
  TEAM_PENDING_DELETE: { status: 409, message: "삭제 예정인 팀이에요. 삭제를 취소한 뒤 다시 시도해 주세요." },
  LAST_MEMBER: { status: 409, message: "마지막 팀원은 나갈 수 없어요. 팀을 삭제해 주세요." },
  /** 추가: 위임받을 사람이 그 사이 나감 (3.2 A6) */
  MEMBER_LEFT: { status: 409, message: "그 사이 팀을 나간 팀원이에요." },
  VOTE_CLOSED: { status: 409, message: "마감된 투표예요." },
  VOTE_HAS_BALLOTS: { status: 409, message: "이미 투표한 사람이 있어 취소할 수 없어요." },
  VOTE_NOT_ENDED: { status: 409, message: "아직 마감 전이에요." },
  CASE_ACTIVE_EXISTS: { status: 409, message: "이미 진행 중인 경고가 있어요." },
  CASE_COOLDOWN: { status: 409, message: "아직 새 경고를 올릴 수 없어요." },
  CASE_TOO_LATE: { status: 409, message: "발표 3일 전부터는 새 경고를 올릴 수 없어요." },
  CASE_WRONG_STATE: { status: 409, message: "지금 단계에서는 할 수 없어요." },
  /** 추가(보안 리뷰): 회의 메모를 다른 사람이 먼저 저장함 (내가 읽은 버전이 최신이 아님) */
  NOTES_CONFLICT: { status: 409, message: "다른 사람이 먼저 수정했어요. 내 내용을 복사한 뒤 최신 내용을 불러와 주세요." },
  /** 추가(보안 리뷰): 결정 사항을 다른 사람이 먼저 할 일로 만듦 (fields.taskId) */
  DECISION_LINKED: { status: 409, message: "이미 할 일로 만든 결정 사항이에요." },
  TEAM_TOO_SMALL: { status: 409, message: "내보내기 투표는 팀원이 4명 이상일 때만 열 수 있어요." },
  INVITE_EXPIRED: { status: 410, message: "만료된 초대예요. 팀장에게 새 링크를 받아 주세요." },
  VALIDATION_FAILED: { status: 422, message: "입력을 확인해 주세요." },
  INVALID_OPTION: { status: 422, message: "지금은 없는 선택지예요." },
  CASE_NO_EVIDENCE: { status: 422, message: "경고를 올릴 수 있는 기록이 없어요." },
  RATE_LIMITED: { status: 429, message: "요청이 너무 많아요. 1분 뒤에 다시 시도해 주세요." },
  INTERNAL: { status: 500, message: "문제가 생겼어요. 잠시 뒤 다시 시도해 주세요." },
  /** 추가: Firestore 일시 장애 (8.3의 503) */
  UNAVAILABLE: { status: 503, message: "연결이 불안정해요. 잠시 뒤 다시 시도해 주세요." },
  /** 브라우저 전용: fetch 자체가 실패 (9.6) */
  NETWORK: { status: 0, message: "연결을 확인해 주세요." },
} as const satisfies Record<string, { status: number; message: string }>;

export type ErrorCode = keyof typeof ERROR_CODES;

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ERROR_CODES, value);
}

/** API 오류. 서버는 던져서 { error } 응답으로, 브라우저는 응답을 이 객체로 바꿔 던진다 */
export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fields?: Record<string, string>;
  /** 429일 때 몇 초 뒤 다시 시도할 수 있는지 */
  readonly retryAfterSec?: number;

  constructor(
    code: ErrorCode,
    options: { message?: string; fields?: Record<string, string>; retryAfterSec?: number; status?: number } = {},
  ) {
    super(options.message ?? ERROR_CODES[code].message);
    this.name = "ApiError";
    this.code = code;
    this.status = options.status ?? ERROR_CODES[code].status;
    this.fields = options.fields;
    this.retryAfterSec = options.retryAfterSec;
  }
}

/** 422 말고도 fields(부가 정보)를 응답에 싣는 오류 — 메모 충돌(byUid · latestVersion), 결정 사항 연결(taskId) */
export const ERRORS_WITH_FIELDS: readonly ErrorCode[] = ["NOTES_CONFLICT", "DECISION_LINKED"];

/** 응답 본문의 오류 형식 (8.1) */
export interface ErrorBody {
  error: { code: string; message: string; fields?: Record<string, string> };
}
