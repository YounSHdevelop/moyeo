"use client";

// 회의 메모 (E3): 0~5000자. 입력 중 3초마다 브라우저에 임시 저장.
// 두 사람이 동시에 고치면 나중에 저장한 사람에게 "민지님이 먼저 수정했어요…" — 덮어쓰지 않는다 (notesVersion, notesReducer).
import { Copy, History, RefreshCw } from "lucide-react";
import { useEffect, useReducer, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { NOTES_DRAFT_INTERVAL_MS, NOTES_MAX, initialNotesState, notesReducer } from "@/domain/meeting";
import type { Meeting } from "@/domain/types";
import { formatShortDateTime } from "@/domain/date";
import { useAuth } from "@/hooks/useAuth";
import { useNoteVersions } from "@/hooks/useNoteVersions";
import { displayName, useTeam } from "@/hooks/useTeam";
import { getClientDb } from "@/lib/firebase/client";
import { NotesConflictError, lastNotesEditor, saveNotes } from "@/services/meetingService";
import styles from "./Meetings.module.css";

interface StoredDraft {
  text: string;
  baseVersion: number;
}

function readStored(key: string): StoredDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<StoredDraft>;
    return typeof v.text === "string" && typeof v.baseVersion === "number" ? { text: v.text, baseVersion: v.baseVersion } : null;
  } catch {
    return null;
  }
}

function writeStored(key: string, value: StoredDraft | null) {
  try {
    if (value) window.localStorage.setItem(key, JSON.stringify(value));
    else window.localStorage.removeItem(key);
  } catch {
    // 저장 공간이 막혀 있으면 임시 저장만 건너뛴다
  }
}

export function NotesEditor({ meeting }: { meeting: Meeting }) {
  const { teamId, memberById } = useTeam();
  const { user } = useAuth();
  const toast = useToast();
  const key = `moyeo:notes:${teamId}:${meeting.id}`;
  const [state, dispatch] = useReducer(notesReducer, meeting, (m) => initialNotesState(m.notes, m.notesVersion));
  const [live, setLive] = useState("");

  // 구독 값이 바뀌면 알려 준다 (고치는 중이 아니면 그대로 따라간다)
  useEffect(() => {
    dispatch({ type: "REMOTE", notes: meeting.notes, version: meeting.notesVersion });
  }, [meeting.notes, meeting.notesVersion]);

  // 새로고침 전에 쓰던 글 되살리기
  useEffect(() => {
    const stored = readStored(key);
    if (stored) dispatch({ type: "RESTORE_DRAFT", text: stored.text, baseVersion: stored.baseVersion });
  }, [key]);

  // 입력 중 3초마다 임시 저장, 저장이 끝나면 지움
  const unsaved = state.status === "dirty" || state.status === "conflict";
  useEffect(() => {
    if (!unsaved) {
      writeStored(key, null);
      return;
    }
    const t = window.setTimeout(() => writeStored(key, { text: state.draft, baseVersion: state.baseVersion }), NOTES_DRAFT_INTERVAL_MS);
    return () => window.clearTimeout(t);
  }, [key, unsaved, state.draft, state.baseVersion]);

  // 저장하지 않고 창을 닫으려 하면 경고 (6.10)
  useEffect(() => {
    if (!unsaved) return;
    const onBefore = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBefore);
    return () => window.removeEventListener("beforeunload", onBefore);
  }, [unsaved]);

  const save = async () => {
    if (!user || state.status === "saving") return;
    const actor = { teamId, uid: user.uid };
    if (state.remoteVersion !== state.baseVersion) {
      // 이미 남이 먼저 저장한 것을 알고 있다 → 보내지 않고 바로 안내
      dispatch({ type: "SAVE_CONFLICT", by: await lastNotesEditor(getClientDb(), teamId, meeting.lastLogId) });
      return;
    }
    dispatch({ type: "SAVE_START" });
    try {
      const version = await saveNotes(getClientDb(), actor, meeting, state.draft, state.baseVersion);
      dispatch({ type: "SAVE_OK", version });
      writeStored(key, null);
      toast.success("저장했어요.");
    } catch (e) {
      if (e instanceof NotesConflictError) {
        dispatch({ type: "SAVE_CONFLICT", by: e.byUid });
        setLive("다른 사람이 먼저 메모를 수정했어요.");
      } else {
        dispatch({ type: "SAVE_ERROR" });
        toast.error("저장하지 못했어요. 내용은 그대로 두었어요.");
      }
    }
  };

  const copyMine = async () => {
    try {
      await navigator.clipboard.writeText(state.draft);
      toast.success("내가 쓴 내용을 복사했어요.");
    } catch {
      toast.error("복사하지 못했어요. 입력칸에서 직접 선택해 복사해 주세요.");
    }
  };

  const [historyOpen, setHistoryOpen] = useState(false);
  const who = state.conflictBy ? `${displayName(memberById(state.conflictBy))}님이` : "다른 팀원이";
  const over = state.draft.length > NOTES_MAX;

  return (
    <section className={styles.section} aria-labelledby="notes-h">
      <div className={styles.sectionHead}>
        <h3 id="notes-h">
          <label htmlFor="meeting-notes">메모</label>
        </h3>
        <span className={styles.inlineActions}>
        <span className={styles.muted} aria-live="polite">
          {state.status === "saving"
            ? "저장 중"
            : state.status === "dirty"
              ? "저장하지 않은 내용이 있어요 · 브라우저에 임시 저장 중"
              : state.status === "conflict"
                ? ""
                : meeting.notesVersion > 0
                  ? "저장됨"
                  : ""}
        </span>
        {meeting.notesVersion > 1 ? (
          <Button size="sm" variant="ghost" icon={<History size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => setHistoryOpen(true)}>
            이전 버전 보기
          </Button>
        ) : null}
        </span>
      </div>
      <NotesHistoryDialog open={historyOpen} onClose={() => setHistoryOpen(false)} meeting={meeting} />
      {state.status === "conflict" ? (
        <div className={styles.conflict} role="alert">
          <p>
            <strong>{who} 먼저 수정했어요.</strong> 내가 쓴 내용을 복사한 뒤 최신 내용을 불러오세요.
          </p>
          <div className={styles.inlineActions}>
            <Button size="sm" variant="secondary" icon={<Copy size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={copyMine}>
              내 내용 복사
            </Button>
            <Button
              size="sm"
              icon={<RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                dispatch({ type: "LOAD_LATEST" });
                writeStored(key, null);
              }}
            >
              최신 내용 불러오기
            </Button>
          </div>
        </div>
      ) : null}
      <textarea
        id="meeting-notes"
        className={[styles.notes, over ? styles.notesOver : ""].join(" ")}
        rows={7}
        value={state.draft}
        placeholder="회의에서 나온 이야기를 적어 두세요."
        aria-describedby="notes-count"
        aria-invalid={over || undefined}
        onChange={(e) => dispatch({ type: "EDIT", text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "s" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void save();
          }
        }}
      />
      <div className={styles.notesFooter}>
        <span id="notes-count" className={over ? styles.errorText : styles.muted}>
          {state.draft.length}/{NOTES_MAX}자{over ? " · 5000자까지 쓸 수 있어요" : ""}
        </span>
        <div className={styles.inlineActions}>
          {state.status === "dirty" ? (
            <Button size="sm" variant="ghost" onClick={() => dispatch({ type: "DISCARD" })}>
              되돌리기
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" loading={state.status === "saving"} disabled={state.status === "clean" || state.status === "conflict" || over} onClick={() => void save()}>
            메모 저장
          </Button>
        </div>
      </div>
      <p className="sr-only" aria-live="assertive">
        {live}
      </p>
    </section>
  );
}

/** 메모 이전 버전 (2차 검수 N8): 누가 언제 덮어썼는지와 그 전 내용. 읽기 전용, 복사만 */
function NotesHistoryDialog({ open, onClose, meeting }: { open: boolean; onClose: () => void; meeting: Meeting }) {
  const { teamId, memberById } = useTeam();
  const toast = useToast();
  const { versions, status } = useNoteVersions(teamId, meeting.id, open);
  const [picked, setPicked] = useState<string | null>(null);
  const current = versions.find((v) => v.id === picked) ?? versions[0] ?? null;
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("이 버전 내용을 복사했어요. 메모에 붙여넣어 되살릴 수 있어요.");
    } catch {
      toast.error("복사하지 못했어요. 내용을 직접 선택해 복사해 주세요.");
    }
  };
  return (
    <Dialog
      open={open}
      onClose={() => {
        setPicked(null);
        onClose();
      }}
      title="메모 이전 버전"
      description="메모를 저장할 때마다 바로 전 내용이 최근 30개까지 남아요. 누구도 지울 수 없어요."
    >
      {status === "loading" ? (
        <p className={styles.muted}>불러오는 중이에요.</p>
      ) : versions.length === 0 ? (
        <p className={styles.muted}>아직 남은 이전 버전이 없어요.</p>
      ) : (
        <div className={styles.historyLayout}>
          <ul className={styles.historyList} aria-label="버전 목록">
            {versions.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  className={[styles.historyItem, current?.id === v.id ? styles.historyItemOn : ""].join(" ")}
                  aria-pressed={current?.id === v.id}
                  onClick={() => setPicked(v.id)}
                >
                  <span className={styles.strong}>{v.version}번째 저장본</span>
                  <span className={styles.muted}>
                    {formatShortDateTime(v.savedAt)} · {displayName(memberById(v.replacedBy))}님이 덮어씀
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {current ? (
            <div className={styles.historyPreview}>
              <pre className={styles.historyText}>{current.notes || "(빈 메모)"}</pre>
              <Button size="sm" variant="secondary" icon={<Copy size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => void copy(current.notes)}>
                이 내용 복사
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
