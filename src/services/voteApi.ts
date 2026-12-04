// 투표 서버 호출 (6.8절, 8.4 #14~#18). 투표 문서 · 용지 · 집계는 브라우저가 직접 쓸 수 없다 (7.4 ③ ④)
import {
  addOptionResponse,
  cancelVoteResponse,
  castBallotResponse,
  closeVoteResponse,
  createVoteResponse,
  type AddOptionBody,
  type CreateVoteBody,
} from "@/domain/schemas";
import { api } from "./apiClient";

const enc = encodeURIComponent;
const base = (teamId: string) => `/api/teams/${enc(teamId)}/votes`;

/** #14 투표 만들기 (type "kick"은 서버가 422) */
export const createVote = (teamId: string, body: CreateVoteBody) => api("POST", base(teamId), body, createVoteResponse);

/** #15 투표하기 · 표 바꾸기 */
export const castBallot = (teamId: string, voteId: string, optionIds: string[]) =>
  api("PUT", `${base(teamId)}/${enc(voteId)}/ballot`, { optionIds }, castBallotResponse);

/** #16 후보 추가 */
export const addOption = (teamId: string, voteId: string, body: AddOptionBody) =>
  api("POST", `${base(teamId)}/${enc(voteId)}/options`, body, addOptionResponse);

/** #17 마감 뒤 결과 확정 (이미 닫혔으면 같은 결과) */
export const closeVote = (teamId: string, voteId: string) =>
  api("POST", `${base(teamId)}/${enc(voteId)}/close`, undefined, closeVoteResponse);

/** #18 취소 (만든 사람, 아무도 투표하기 전) */
export const cancelVote = (teamId: string, voteId: string) =>
  api("DELETE", `${base(teamId)}/${enc(voteId)}`, undefined, cancelVoteResponse);
