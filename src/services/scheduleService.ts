// 일정 (6.8절): Firestore에 직접 쓴다. 보안 규칙이 요구하는 형식(7.4) 그대로 —
// 만들기 · 확정은 같은 writeBatch에 새 기록을 함께, 가능한 시간은 내 응답 문서만.
import { collection, doc, getCountFromServer, serverTimestamp, setDoc, updateDoc, writeBatch, type Firestore } from "firebase/firestore";
import { DAY } from "@/domain/date";
import type { LogType, Uid } from "@/domain/types";
import { getClientDb } from "@/lib/firebase/client";
import { toTimestamp } from "./converters";

const teamDoc = (db: Firestore, teamId: string) => doc(db, "teams", teamId);
const schedulesOf = (db: Firestore, teamId: string) => collection(teamDoc(db, teamId), "schedules");
const logsOf = (db: Firestore, teamId: string) => collection(teamDoc(db, teamId), "logs");
const meetingsOf = (db: Firestore, teamId: string) => collection(teamDoc(db, teamId), "meetings");

function logDoc(type: LogType, actorUid: Uid, targetType: "schedule" | "meeting", targetId: string, targetLabel: string, data: Record<string, string | number | boolean | null> = {}) {
  return { type, actorUid, targetType, targetId, targetLabel: targetLabel.slice(0, 100), data, createdAt: serverTimestamp() };
}

export interface NewSchedule {
  title: string; // 1~40자
  days: string[]; // 7개 "YYYY-MM-DD"
  startHour: number;
  endHour: number;
  closesAt: number;
}

/** 일정 만들기 + schedule.create 기록 (한 묶음). 새 일정 ID를 돌려준다 */
export async function createSchedule(teamId: string, uid: Uid, input: NewSchedule): Promise<string> {
  const db = getClientDb();
  const ref = doc(schedulesOf(db, teamId));
  const logRef = doc(logsOf(db, teamId));
  const batch = writeBatch(db);
  batch.set(ref, {
    title: input.title,
    days: input.days,
    startHour: input.startHour,
    endHour: input.endHour,
    closesAt: toTimestamp(input.closesAt),
    status: "open",
    confirmed: null,
    placeVoteId: null,
    createdBy: uid,
    createdAt: serverTimestamp(),
    lastLogId: logRef.id,
  });
  batch.set(logRef, logDoc("schedule.create", uid, "schedule", ref.id, input.title, { days: input.days.length }));
  await batch.commit();
  return ref.id;
}

/** 내 가능한 시간 저장 (드래그가 끝났을 때 한 번). none이면 "이번 주는 전부 안 돼요" */
export async function saveMySlots(teamId: string, scheduleId: string, uid: Uid, slots: string[], none = false): Promise<void> {
  const db = getClientDb();
  await setDoc(doc(schedulesOf(db, teamId), scheduleId, "responses", uid), {
    uid,
    slots: none ? [] : [...slots].sort(),
    none,
    updatedAt: serverTimestamp(),
  });
}

export interface ConfirmInput {
  scheduleTitle: string;
  date: string;
  startHour: number;
  endHour: number;
  startMs: number;
  endMs: number;
  /** 새 회의 제목 (1~40자) · 장소 (0~40자) */
  meetingTitle: string;
  place: string;
}

/**
 * 확정 (D3): 한 묶음에 일정 확정 + schedule.confirm 기록 + 새 회의 + meeting.create 기록.
 * 새 회의 ID를 돌려준다.
 */
export async function confirmSlot(teamId: string, scheduleId: string, uid: Uid, input: ConfirmInput): Promise<string> {
  const db = getClientDb();
  const scheduleRef = doc(schedulesOf(db, teamId), scheduleId);
  const meetingRef = doc(meetingsOf(db, teamId));
  const logS = doc(logsOf(db, teamId));
  const logM = doc(logsOf(db, teamId));
  const batch = writeBatch(db);
  batch.update(scheduleRef, {
    status: "confirmed",
    confirmed: {
      date: input.date,
      startHour: input.startHour,
      endHour: input.endHour,
      meetingId: meetingRef.id,
      byUid: uid,
      at: serverTimestamp(),
    },
    lastLogId: logS.id,
  });
  batch.set(
    logS,
    logDoc("schedule.confirm", uid, "schedule", scheduleId, input.scheduleTitle, {
      date: input.date,
      startHour: input.startHour,
      endHour: input.endHour,
      meetingId: meetingRef.id,
    }),
  );
  batch.set(meetingRef, {
    title: input.meetingTitle.slice(0, 40),
    heldAt: toTimestamp(input.startMs),
    endAt: toTimestamp(input.endMs),
    place: input.place.slice(0, 40),
    attendance: {},
    attendanceLockAt: toTimestamp(input.startMs + DAY),
    notes: "",
    notesVersion: 0,
    decisions: [],
    scheduleId,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastLogId: logM.id,
  });
  batch.set(logM, logDoc("meeting.create", uid, "meeting", meetingRef.id, input.meetingTitle, { scheduleId, heldAt: input.startMs }));
  await batch.commit();
  return meetingRef.id;
}

/** 장소 투표 연결 (일정마다 한 번만 — 보안 규칙) */
export async function linkPlaceVote(teamId: string, scheduleId: string, voteId: string): Promise<void> {
  const db = getClientDb();
  await updateDoc(doc(schedulesOf(db, teamId), scheduleId), { placeVoteId: voteId });
}

/** 지금까지 만든 회의 수 (확정할 때 "N차 회의" 제목용) */
export async function countMeetings(teamId: string): Promise<number> {
  const db = getClientDb();
  const snap = await getCountFromServer(meetingsOf(db, teamId));
  return snap.data().count;
}
