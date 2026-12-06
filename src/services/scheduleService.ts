// 일정 (6.8절). 보안 리뷰(docs/review/fable-review.md C3) 뒤로 쓰기는 서버 API로 보낸다 —
// 만들기 · 확정(회의 만들기 포함) · 가능한 시간 저장 · 장소 투표 연결을 서버가 확인하고 기록과 함께 저장한다.
// 함수 모양은 예전과 같게 두어 화면 코드는 그대로 쓴다. 가능한 시간은 화면(paintReducer)이 먼저 그려 두고 실패하면 되돌린다.
import { collection, doc, getCountFromServer, type Firestore } from "firebase/firestore";
import {
  scheduleConfirmResponse,
  scheduleSlotsResponse,
  scheduleWriteResponse,
} from "@/domain/schemas";
import type { Uid } from "@/domain/types";
import { getClientAuth, getClientDb } from "@/lib/firebase/client";
import { api } from "./apiClient";

const enc = encodeURIComponent;
const teamDoc = (db: Firestore, teamId: string) => doc(db, "teams", teamId);
const meetingsOf = (db: Firestore, teamId: string) => collection(teamDoc(db, teamId), "meetings");
const scheduleUrl = (teamId: string, scheduleId?: string) => `/api/teams/${enc(teamId)}/schedules${scheduleId ? `/${enc(scheduleId)}` : ""}`;

export interface NewSchedule {
  title: string; // 1~40자
  days: string[]; // 7개 "YYYY-MM-DD"
  startHour: number;
  endHour: number;
  /** 입력 마감 (없으면 서버가 max(첫날 전날 23:59, 지금 + 24시간)) */
  closesAt?: number;
}

/** 일정 만들기 + schedule.create 기록 (서버). 새 일정 ID를 돌려준다 */
export async function createSchedule(teamId: string, _uid: Uid, input: NewSchedule): Promise<string> {
  const r = await api("POST", scheduleUrl(teamId), input, scheduleWriteResponse);
  return r.scheduleId;
}

/** 내 가능한 시간 저장 (드래그가 끝났을 때 한 번). none이면 "이번 주는 전부 안 돼요" */
export async function saveMySlots(teamId: string, scheduleId: string, _uid: Uid, slots: string[], none = false): Promise<void> {
  await api("PUT", `${scheduleUrl(teamId, scheduleId)}/responses/me`, { slots: none ? [] : [...slots].sort(), none }, scheduleSlotsResponse);
}

/** 화면을 떠날 때 쓸 로그인 토큰을 미리 받아 둔다 (떠나는 순간에는 기다릴 수 없어서). 로그인 안 했으면 null */
export async function prepareExitToken(): Promise<string | null> {
  const user = getClientAuth().currentUser;
  return user ? user.getIdToken() : null;
}

/**
 * 화면을 떠날 때(새로고침 · 탭 닫기 · 다른 앱으로) 아직 저장 안 된 칸을 바로 보낸다.
 * saveMySlots와 같은 주소 · 본문이고, 페이지가 닫혀도 끝까지 가도록 keepalive로 보낸다. 응답은 기다리지 않는다.
 */
export function saveMySlotsOnExit(teamId: string, scheduleId: string, token: string, slots: readonly string[]): void {
  try {
    void fetch(`${scheduleUrl(teamId, scheduleId)}/responses/me`, {
      method: "PUT",
      keepalive: true,
      headers: { Accept: "application/json", "Content-Type": "application/json; charset=utf-8", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ slots: [...slots].sort(), none: false }),
    }).catch(() => undefined);
  } catch {
    // 떠나는 중이라 알릴 곳이 없다
  }
}

export interface ConfirmInput {
  scheduleTitle: string;
  date: string;
  startHour: number;
  endHour: number;
  /** 화면 표시용 (서버는 date · 시각으로 다시 계산한다) */
  startMs: number;
  endMs: number;
  /** 새 회의 제목 (1~40자) · 장소 (0~40자) */
  meetingTitle: string;
  place: string;
}

/** 확정 (D3): 서버가 한 트랜잭션에서 일정 확정 + 기록 + 새 회의 + 기록. 새 회의 ID를 돌려준다 */
export async function confirmSlot(teamId: string, scheduleId: string, _uid: Uid, input: ConfirmInput): Promise<string> {
  const r = await api(
    "POST",
    `${scheduleUrl(teamId, scheduleId)}/confirm`,
    { date: input.date, startHour: input.startHour, endHour: input.endHour, meetingTitle: input.meetingTitle.trim().slice(0, 40), place: input.place.trim().slice(0, 40) },
    scheduleConfirmResponse,
  );
  return r.meetingId;
}

/** 장소 투표 연결 (일정마다 한 번만 — 서버가 확인) */
export async function linkPlaceVote(teamId: string, scheduleId: string, voteId: string): Promise<void> {
  await api("PUT", `${scheduleUrl(teamId, scheduleId)}/place-vote`, { voteId }, scheduleWriteResponse);
}

/** 지금까지 만든 회의 수 (확정할 때 "N차 회의" 제목용) */
export async function countMeetings(teamId: string): Promise<number> {
  const db = getClientDb();
  const snap = await getCountFromServer(meetingsOf(db, teamId));
  return snap.data().count;
}
