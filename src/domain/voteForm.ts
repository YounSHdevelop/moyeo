// src/domain/voteForm.ts
// 투표 만들기 양식 상태 (6.7절 voteFormReducer). 종류를 바꾸면 기본값이 함께 바뀐다.
// 순수 함수만 둔다. React · Firebase import 금지.
import { HOUR, DAY } from "./date";
import type { ResultVisibility, Vote } from "./types";
import { VOTE_MAX_OPTIONS, VOTE_MIN_OPTIONS } from "./vote";

export type VoteFormType = "place" | "agenda" | "role";

export interface VoteFormOption {
  key: string;
  label: string;
  note: string;
  url: string;
}

export interface VoteFormState {
  type: VoteFormType;
  title: string;
  description: string;
  options: VoteFormOption[];
  multiple: boolean;
  anonymous: boolean;
  allowAddOption: boolean;
  resultVisibility: ResultVisibility;
  /** 지금부터 마감까지 (만들 때 서버로 보내는 closesAt = 지금 + 이 값) */
  durationMs: number;
  /** 필드별 오류 문구: "title" · "options" · "options.0.label" · "closesAt" */
  errors: Record<string, string>;
  nextKey: number;
}

type ScalarField = "title" | "description" | "multiple" | "anonymous" | "allowAddOption" | "resultVisibility" | "durationMs";

export type VoteFormAction =
  | { type: "SET_TYPE"; voteType: VoteFormType }
  | { type: "SET_FIELD"; field: ScalarField; value: string | boolean | number }
  | { type: "ADD_OPTION" }
  | { type: "REMOVE_OPTION"; key: string }
  | { type: "EDIT_OPTION"; key: string; field: "label" | "note" | "url"; value: string }
  | { type: "VALIDATE" }
  | { type: "SET_ERRORS"; errors: Record<string, string> }
  | { type: "RESET"; state: VoteFormState };

/** 마감 선택지 (1시간~14일, 기본 24시간) */
export const DURATION_CHOICES: readonly number[] = [1 * HOUR, 3 * HOUR, 12 * HOUR, 1 * DAY, 2 * DAY, 3 * DAY, 7 * DAY, 14 * DAY];
export const DEFAULT_DURATION = 1 * DAY;

/** 종류별 기본값 (3.3 표) */
export function typeDefaults(type: VoteFormType): Pick<VoteFormState, "multiple" | "anonymous" | "allowAddOption" | "resultVisibility"> {
  switch (type) {
    case "place":
      return { multiple: false, anonymous: false, allowAddOption: true, resultVisibility: "always" };
    case "agenda":
      return { multiple: false, anonymous: false, allowAddOption: true, resultVisibility: "always" };
    case "role":
      return { multiple: false, anonymous: false, allowAddOption: false, resultVisibility: "always" };
  }
}

function blankOption(key: number): VoteFormOption {
  return { key: `k${key}`, label: "", note: "", url: "" };
}

export function initialVoteForm(type: VoteFormType = "agenda", from?: Vote | null): VoteFormState {
  if (from && from.type !== "kick") {
    const options = from.options.map((o, i) => ({ key: `k${i}`, label: o.label, note: o.note, url: o.url ?? "" }));
    return {
      type: from.type,
      title: from.title,
      description: from.description,
      options,
      multiple: from.multiple,
      anonymous: from.anonymous,
      allowAddOption: from.allowAddOption,
      resultVisibility: from.resultVisibility,
      durationMs: DEFAULT_DURATION,
      errors: {},
      nextKey: options.length,
    };
  }
  return {
    type,
    title: "",
    description: "",
    options: [blankOption(0), blankOption(1)],
    ...typeDefaults(type),
    durationMs: DEFAULT_DURATION,
    errors: {},
    nextKey: 2,
  };
}

const isHttps = (v: string) => {
  try {
    return new URL(v).protocol === "https:";
  } catch {
    return false;
  }
};

/** 입력 검증 → 필드별 문구 (서버 422 fields와 같은 키) */
export function validateVoteForm(s: VoteFormState): Record<string, string> {
  const e: Record<string, string> = {};
  const title = s.title.trim();
  if (!title) e.title = "제목을 입력해 주세요.";
  else if (title.length > 60) e.title = "제목은 60자까지 쓸 수 있어요.";
  if (s.description.trim().length > 300) e.description = "설명은 300자까지 쓸 수 있어요.";
  if (s.options.length < VOTE_MIN_OPTIONS) e.options = "선택지는 2개 이상이에요.";
  if (s.options.length > VOTE_MAX_OPTIONS) e.options = "선택지는 10개까지예요.";
  const seen = new Map<string, number>();
  s.options.forEach((o, i) => {
    const label = o.label.trim();
    if (!label) e[`options.${i}.label`] = "선택지를 입력하거나 지워 주세요.";
    else if (label.length > 40) e[`options.${i}.label`] = "선택지는 40자까지 쓸 수 있어요.";
    else {
      const norm = label.toLocaleLowerCase("ko");
      if (seen.has(norm)) e[`options.${i}.label`] = "같은 선택지가 이미 있어요.";
      else seen.set(norm, i);
    }
    if (o.note.trim().length > 60) e[`options.${i}.note`] = "메모는 60자까지 쓸 수 있어요.";
    if (o.url.trim() && !isHttps(o.url.trim())) e[`options.${i}.url`] = "https:// 로 시작하는 주소만 넣을 수 있어요.";
  });
  return e;
}

export function voteFormReducer(state: VoteFormState, action: VoteFormAction): VoteFormState {
  switch (action.type) {
    case "SET_TYPE":
      if (action.voteType === state.type) return state;
      return { ...state, type: action.voteType, ...typeDefaults(action.voteType) };
    case "SET_FIELD": {
      const errors = { ...state.errors };
      delete errors[action.field === "durationMs" ? "closesAt" : action.field];
      return { ...state, [action.field]: action.value, errors };
    }
    case "ADD_OPTION":
      if (state.options.length >= VOTE_MAX_OPTIONS) return state;
      return { ...state, options: [...state.options, blankOption(state.nextKey)], nextKey: state.nextKey + 1 };
    case "REMOVE_OPTION": {
      if (state.options.length <= VOTE_MIN_OPTIONS) return state;
      const options = state.options.filter((o) => o.key !== action.key);
      // 줄 번호가 바뀌므로 선택지 오류는 다시 검사할 때 새로 만든다
      const errors = Object.fromEntries(Object.entries(state.errors).filter(([k]) => !k.startsWith("options")));
      return { ...state, options, errors };
    }
    case "EDIT_OPTION": {
      const idx = state.options.findIndex((o) => o.key === action.key);
      if (idx < 0) return state;
      const options = state.options.map((o) => (o.key === action.key ? { ...o, [action.field]: action.value } : o));
      const errors = { ...state.errors };
      delete errors[`options.${idx}.${action.field}`];
      return { ...state, options, errors };
    }
    case "VALIDATE":
      return { ...state, errors: validateVoteForm(state) };
    case "SET_ERRORS":
      return { ...state, errors: action.errors };
    case "RESET":
      return action.state;
  }
}

/** 양식 → #14 요청 본문. 1시간짜리는 요청이 도착하는 사이 1시간 미만이 되지 않게 2분 여유 */
export function voteFormToBody(s: VoteFormState, now: number) {
  const pad = s.durationMs <= HOUR ? 2 * 60 * 1000 : 0;
  return {
    type: s.type,
    title: s.title.trim(),
    description: s.description.trim(),
    options: s.options.map((o) => ({ label: o.label.trim(), note: o.note.trim(), url: o.url.trim() ? o.url.trim() : null })),
    multiple: s.multiple,
    anonymous: s.anonymous,
    allowAddOption: s.allowAddOption,
    resultVisibility: s.resultVisibility,
    closesAt: now + Math.min(s.durationMs + pad, 14 * DAY - 60 * 1000),
  };
}
