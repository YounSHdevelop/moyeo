// 경고 사건 서버 호출 (6.8절, 8.4 #19~#27). 투표하기 · 마감은 투표 API(#15 · #17)를 그대로 부른다.
import {
  castBallotResponse,
  closeCaseResponse,
  closeVoteResponse,
  defenseResponse,
  eligibilityResponse,
  meCaseResponse,
  myCasesResponse,
  openKickVoteResponse,
  proposeCaseResponse,
  secondCaseResponse,
  syncCaseResponse,
  withdrawCaseResponse,
} from "@/domain/schemas";
import { KICK_NO, KICK_YES } from "@/domain/vote";
import { api } from "./apiClient";

const enc = encodeURIComponent;
const casePath = (teamId: string, caseId: string) => `/api/teams/${enc(teamId)}/cases/${enc(caseId)}`;

/** #19 경고 올리기 가능 여부 · 자동 근거 · 참고 기록 */
export const getEligibility = (teamId: string, targetUid: string) =>
  api("GET", `/api/teams/${enc(teamId)}/cases/eligibility?targetUid=${enc(targetUid)}`, undefined, eligibilityResponse);

/** #20 발의 */
export const proposeCase = (teamId: string, targetUid: string, reason: string) =>
  api("POST", `/api/teams/${enc(teamId)}/cases`, { targetUid, reason }, proposeCaseResponse);

/** #21 재청 */
export const secondCase = (teamId: string, caseId: string) => api("POST", `${casePath(teamId, caseId)}/second`, undefined, secondCaseResponse);

/** #22 소명 저장 */
export const saveDefense = (teamId: string, caseId: string, body: string) =>
  api("PUT", `${casePath(teamId, caseId)}/defense`, { body }, defenseResponse);

/** #23 철회 */
export const withdrawCase = (teamId: string, caseId: string) =>
  api("POST", `${casePath(teamId, caseId)}/withdraw`, undefined, withdrawCaseResponse);

/** #24 종결 */
export const closeCase = (teamId: string, caseId: string) => api("POST", `${casePath(teamId, caseId)}/close`, undefined, closeCaseResponse);

/** #25 추방 투표 열기 */
export const openKickVote = (teamId: string, caseId: string) =>
  api("POST", `${casePath(teamId, caseId)}/vote`, undefined, openKickVoteResponse);

/** #26 동기화 (시간 경과 · 근거 해소 · 투표 결과 반영) */
export const syncCase = (teamId: string, caseId: string) => api("POST", `${casePath(teamId, caseId)}/sync`, undefined, syncCaseResponse);

/** #27 내 사건 기록 (추방 · 탈퇴 뒤에도) */
export const getMyCase = (caseId: string, teamId: string) =>
  api("GET", `/api/me/cases/${enc(caseId)}?teamId=${enc(teamId)}`, undefined, meCaseResponse);

/** (추가) 나에 대한 사건 목록 */
export const listMyCases = () => api("GET", "/api/me/cases", undefined, myCasesResponse);

/** #15 추방 투표하기 — 찬성 / 반대 (투표 API 계약 그대로) */
export const castKickBallot = (teamId: string, voteId: string, choice: "yes" | "no") =>
  api("PUT", `/api/teams/${enc(teamId)}/votes/${enc(voteId)}/ballot`, { optionIds: [choice === "yes" ? KICK_YES : KICK_NO] }, castBallotResponse);

/** #17 마감 처리 — 마감 시각이 지난 뒤 처음 본 화면이 요청 (멱등) */
export const closeVote = (teamId: string, voteId: string) =>
  api("POST", `/api/teams/${enc(teamId)}/votes/${enc(voteId)}/close`, undefined, closeVoteResponse);
