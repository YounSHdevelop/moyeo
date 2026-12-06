"use client";

// 투표 만들기 양식 (4.4 화면 5 "패널 대체 상태", 6.7 voteFormReducer). 검증 오류는 각 입력칸 바로 아래에.
// 투표 패널(?new=place|agenda|role)과 일정 화면의 "장소 투표 만들기" 창이 함께 쓴다.
// 종류 · 원본이 바뀌면 부르는 쪽이 key를 바꿔 새로 그린다.
import { ChevronRight, Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useReducer, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { formatDateTime, formatDuration, formatTime, kstDayIndex } from "@/domain/date";
import type { Vote } from "@/domain/types";
import { majorityOf, VOTE_MAX_OPTIONS } from "@/domain/vote";
import {
  DURATION_CHOICES,
  initialVoteForm,
  validateVoteForm,
  voteFormReducer,
  voteFormToBody,
  type VoteFormType,
} from "@/domain/voteForm";
import { useApiMutation } from "@/hooks/useApiMutation";
import { useNow } from "@/hooks/useNow";
import { useOnline } from "@/hooks/useOnline";
import { useTeam } from "@/hooks/useTeam";
import { ApiError } from "@/services/apiClient";
import { createVote } from "@/services/voteApi";
import styles from "./VoteForm.module.css";
import { nowMs } from "@/services/serverClock";

// 역할 투표는 아직 화면에서 고르지 않는다 (같은 내용으로 다시 열 때만 보인다)
const TYPES: { value: VoteFormType; label: string }[] = [
  { value: "place", label: "장소" },
  { value: "agenda", label: "안건" },
  { value: "role", label: "역할" },
];
const PICKABLE: readonly VoteFormType[] = ["place", "agenda"];

const TITLE_PLACEHOLDER: Record<VoteFormType, string> = {
  place: "예: 이번 주 회의 어디서 할까?",
  agenda: "예: 시연 영상은 누가 녹화할까?",
  role: "예: 발표 자료는 누가 맡을까?",
};

export interface VoteFormProps {
  initialType?: VoteFormType;
  /** 같은 내용으로 다시 열기 (무효 · 취소된 투표) */
  from?: Vote | null;
  /** 종류를 고정 (일정 화면의 장소 투표) */
  fixedType?: VoteFormType;
  onCreated: (voteId: string) => void | Promise<void>;
  onCancel: () => void;
  /** 제목 태그 (패널: h2 / 창 안: 제목 없음) */
  heading?: boolean;
  /** 제출 버튼 줄을 화면 아래에 붙인다 (투표 화면 오른쪽 패널) */
  stickyFooter?: boolean;
}

function closesLabel(durationMs: number, now: number): string {
  const at = now + durationMs;
  const diffDays = kstDayIndex(at) - kstDayIndex(now);
  const when = diffDays === 0 ? `오늘 ${formatTime(at)}` : diffDays === 1 ? `내일 ${formatTime(at)}` : formatDateTime(at);
  return `${when} (${formatDuration(durationMs)} 뒤)`;
}

export function VoteForm({ initialType = "agenda", from, fixedType, onCreated, onCancel, heading = true, stickyFooter = false }: VoteFormProps) {
  const { teamId, team, members } = useTeam();
  const toast = useToast();
  const online = useOnline();
  const now = useNow(60_000);
  const formId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [state, dispatch] = useReducer(voteFormReducer, undefined, () => initialVoteForm(fixedType ?? initialType, from));
  const mutation = useApiMutation((body: ReturnType<typeof voteFormToBody>) => createVote(teamId, body), { throwOnError: true });

  useEffect(() => {
    if (heading) headingRef.current?.focus();
  }, [heading]);

  const errors = state.errors;
  const n = members.length;
  const pendingDelete = team.status !== "active";

  function focusFirstError(e: Record<string, string>) {
    const first = Object.keys(e)[0];
    if (!first) return;
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-field="${first}"] input, [data-field="${first}"] select, [data-field="${first}"]`)?.focus();
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const found = validateVoteForm(state);
    dispatch({ type: "SET_ERRORS", errors: found });
    if (Object.keys(found).length) {
      focusFirstError(found);
      return;
    }
    try {
      const r = await mutation.run(voteFormToBody(state, nowMs()));
      if (!r) return;
      toast.success("투표를 만들었어요.");
      await onCreated(r.voteId);
    } catch (err) {
      if (err instanceof ApiError && err.fields) {
        dispatch({ type: "SET_ERRORS", errors: err.fields });
        focusFirstError(err.fields);
      }
    }
  }

  const isRole = state.type === "role";

  return (
    <form className={styles.form} onSubmit={submit} noValidate aria-labelledby={heading ? `${formId}-h` : undefined}>
      {heading ? (
        <h2 id={`${formId}-h`} ref={headingRef} tabIndex={-1} className={styles.heading}>
          {from ? "같은 내용으로 다시 열기" : "투표 만들기"}
        </h2>
      ) : null}

      {!fixedType ? (
        <fieldset className={styles.segmentField}>
          <legend className={styles.label}>종류</legend>
          <div className={styles.segment}>
            {TYPES.filter((t) => PICKABLE.includes(t.value) || t.value === state.type).map((t) => (
              <label key={t.value} className={styles.segmentItem}>
                <input
                  type="radio"
                  name={`${formId}-type`}
                  value={t.value}
                  checked={state.type === t.value}
                  onChange={() => dispatch({ type: "SET_TYPE", voteType: t.value })}
                />
                <span>{t.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      <div data-field="title">
        <TextField
          label="제목"
          value={state.title}
          maxLength={60}
          showCount
          placeholder={TITLE_PLACEHOLDER[state.type]}
          error={errors.title}
          onChange={(e) => dispatch({ type: "SET_FIELD", field: "title", value: e.target.value })}
        />
      </div>

      <fieldset className={styles.optionsField} aria-describedby={errors.options ? `${formId}-oerr` : `${formId}-ohelp`}>
        <legend className={styles.label}>
          선택지 <span className={styles.count}>{state.options.length}/{VOTE_MAX_OPTIONS}</span>
        </legend>
        <p id={`${formId}-ohelp`} className={styles.help}>
          2~10개까지 넣을 수 있어요. 표가 들어온 뒤에는 고칠 수 없어요.
        </p>
        <ol className={styles.options}>
          {state.options.map((o, i) => (
            <li key={o.key} className={styles.option}>
              <div className={styles.optionRow}>
                <div className={styles.optionMain} data-field={`options.${i}.label`}>
                  <TextField
                    label={`선택지 ${i + 1}`}
                    value={o.label}
                    maxLength={40}
                    error={errors[`options.${i}.label`]}
                    onChange={(e) => dispatch({ type: "EDIT_OPTION", key: o.key, field: "label", value: e.target.value })}
                  />
                </div>
                <Button
                  variant="ghost"
                  iconOnly
                  className={styles.remove}
                  aria-label={`${i + 1}번 선택지 지우기`}
                  disabled={state.options.length <= 2}
                  onClick={() => dispatch({ type: "REMOVE_OPTION", key: o.key })}
                  icon={<Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />}
                />
              </div>
              {state.type === "place" ? (
                <div className={styles.optionExtra}>
                  <div data-field={`options.${i}.note`}>
                    <TextField
                      label="메모"
                      optional
                      value={o.note}
                      maxLength={60}
                      placeholder="예: 무료, 예약 필요"
                      error={errors[`options.${i}.note`]}
                      onChange={(e) => dispatch({ type: "EDIT_OPTION", key: o.key, field: "note", value: e.target.value })}
                    />
                  </div>
                  <div data-field={`options.${i}.url`}>
                    <TextField
                      label="지도 링크"
                      optional
                      value={o.url}
                      inputMode="url"
                      placeholder="https://"
                      error={errors[`options.${i}.url`]}
                      onChange={(e) => dispatch({ type: "EDIT_OPTION", key: o.key, field: "url", value: e.target.value })}
                    />
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
        {errors.options ? (
          <p id={`${formId}-oerr`} className={styles.error} role="alert">
            {errors.options}
          </p>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          className={styles.addOption}
          disabled={state.options.length >= VOTE_MAX_OPTIONS}
          onClick={() => dispatch({ type: "ADD_OPTION" })}
          icon={<Plus size={16} strokeWidth={1.75} aria-hidden="true" />}
        >
          선택지 추가
        </Button>
      </fieldset>

      <div className={styles.selectRow} data-field="closesAt">
        <label htmlFor={`${formId}-close`} className={styles.label}>
          마감
        </label>
        <select
          id={`${formId}-close`}
          className={styles.select}
          value={state.durationMs}
          aria-invalid={errors.closesAt ? true : undefined}
          aria-describedby={errors.closesAt ? `${formId}-cerr` : undefined}
          onChange={(e) => dispatch({ type: "SET_FIELD", field: "durationMs", value: Number(e.target.value) })}
        >
          {DURATION_CHOICES.map((d) => (
            <option key={d} value={d}>
              {closesLabel(d, now)}
            </option>
          ))}
        </select>
      </div>
      {errors.closesAt ? (
        <p id={`${formId}-cerr`} className={styles.error} role="alert">
          {errors.closesAt}
        </p>
      ) : null}

      <details className={styles.more}>
        <summary className={styles.moreSummary}>
          <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" className={styles.moreIcon} />
          자세한 설정
        </summary>
        <fieldset className={styles.settings}>
          <legend className="sr-only">자세한 설정</legend>
          <Toggle
            label="여러 개 선택 허용"
            checked={state.multiple}
            disabled={isRole}
            onChange={(v) => dispatch({ type: "SET_FIELD", field: "multiple", value: v })}
          />
          <Toggle
            label="이름 비공개"
            help="누가 무엇을 골랐는지 보이지 않아요. 결과는 마감 뒤에 공개돼요."
            checked={state.anonymous}
            disabled={isRole}
            onChange={(v) => dispatch({ type: "SET_FIELD", field: "anonymous", value: v })}
          />
          <Toggle
            label="팀원도 선택지 추가 가능"
            checked={state.allowAddOption}
            disabled={isRole}
            onChange={(v) => dispatch({ type: "SET_FIELD", field: "allowAddOption", value: v })}
          />
          <div className={styles.selectRow}>
            <label htmlFor={`${formId}-vis`} className={styles.selectLabel}>
              결과 공개
            </label>
            <select
              id={`${formId}-vis`}
              className={styles.select}
              value={state.anonymous ? "afterClose" : state.resultVisibility}
              disabled={isRole || state.anonymous}
              onChange={(e) => dispatch({ type: "SET_FIELD", field: "resultVisibility", value: e.target.value })}
            >
              <option value="always">항상</option>
              <option value="afterVote">투표한 뒤</option>
              <option value="afterClose">마감 뒤</option>
            </select>
          </div>
          <p className={styles.info}>
            지금 팀원 {n}명이 투표할 수 있어요. {majorityOf(n)}명 이상 참여해야 결과가 인정돼요.
          </p>
        </fieldset>
      </details>

      {pendingDelete ? (
        <p className={styles.error} role="alert">
          삭제 예정인 팀이에요. 삭제를 취소한 뒤 투표를 만들 수 있어요.
        </p>
      ) : null}
      {!online ? <p className={styles.help}>연결되면 다시 시도해 주세요.</p> : null}

      <div className={[styles.footer, stickyFooter ? styles.footerSticky : ""].join(" ")} data-sticky-footer={stickyFooter ? "" : undefined}>
        <Button variant="secondary" onClick={onCancel}>
          취소
        </Button>
        <Button type="submit" loading={mutation.pending} disabled={!online || pendingDelete}>
          투표 만들기
        </Button>
      </div>
    </form>
  );
}

function Toggle({ label, help, checked, disabled, onChange }: { label: string; help?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className={styles.toggleRow}>
      <div className={styles.toggleText}>
        <label htmlFor={id} className={styles.toggleLabel}>
          {label}
        </label>
        {help ? (
          <p id={`${id}-h`} className={styles.help}>
            {help}
          </p>
        ) : null}
      </div>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className={styles.switch}
        checked={checked}
        disabled={disabled}
        aria-describedby={help ? `${id}-h` : undefined}
        onChange={(e) => onChange(e.target.checked)}
      />
    </div>
  );
}
