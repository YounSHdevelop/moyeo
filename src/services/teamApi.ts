// 팀 · 초대 · 계정 서버 호출 (6.8절, 8.4 #1~#13)
import {
  createTeamResponse,
  deleteMeResponse,
  deleteTeamResponse,
  healthResponse,
  invitePreviewResponse,
  joinInviteResponse,
  leaveTeamResponse,
  restoreTeamResponse,
  rotateInviteResponse,
  syncTeamResponse,
  transferLeaderResponse,
  updateMyProfileResponse,
  updateTeamResponse,
  type CreateTeamBody,
  type UpdateMyProfileBody,
  type UpdateTeamBody,
} from "@/domain/schemas";
import { api } from "./apiClient";

const enc = encodeURIComponent;

export const getHealth = () => api("GET", "/api/health", undefined, healthResponse, { public: true });

export const getInvitePreview = (code: string) =>
  api("GET", `/api/invites/${enc(code)}`, undefined, invitePreviewResponse, { public: true });

export const joinByInvite = (code: string, nickname: string) =>
  api("POST", `/api/invites/${enc(code)}/join`, { nickname }, joinInviteResponse);

export const createTeam = (body: CreateTeamBody) => api("POST", "/api/teams", body, createTeamResponse);

export const updateTeam = (teamId: string, body: UpdateTeamBody) =>
  api("PATCH", `/api/teams/${enc(teamId)}`, body, updateTeamResponse);

export const rotateInvite = (teamId: string) =>
  api("POST", `/api/teams/${enc(teamId)}/invite`, undefined, rotateInviteResponse);

export const updateMyProfile = (teamId: string, body: UpdateMyProfileBody) =>
  api("PATCH", `/api/teams/${enc(teamId)}/members/me`, body, updateMyProfileResponse);

export const transferLeader = (teamId: string, toUid: string) =>
  api("POST", `/api/teams/${enc(teamId)}/leader`, { toUid }, transferLeaderResponse);

export const leaveTeam = (teamId: string, successorUid?: string) =>
  api("POST", `/api/teams/${enc(teamId)}/leave`, successorUid ? { successorUid } : {}, leaveTeamResponse);

export const requestDelete = (teamId: string, confirmName: string) =>
  api("DELETE", `/api/teams/${enc(teamId)}`, { confirmName }, deleteTeamResponse);

export const cancelDelete = (teamId: string) =>
  api("POST", `/api/teams/${enc(teamId)}/restore`, undefined, restoreTeamResponse);

export const syncTeam = (teamId: string) => api("POST", `/api/teams/${enc(teamId)}/sync`, undefined, syncTeamResponse);

export const deleteAccount = () => api("DELETE", "/api/me", undefined, deleteMeResponse);
