"use client";

// 팀 설정 (S14): 팀 정보, 내 이름, 초대 링크(복사 · 재발급 · 만료일), 팀원 목록, 팀장 위임, 나가기, 삭제 / 취소
import { Copy, Crown, DoorOpen, RefreshCw, Trash2, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { TeamPageTitle } from "@/components/layout/TeamPageTitle";
import { josa } from "@/domain/activity";
import { TEAM_CAPACITY } from "@/domain/invite";
import { dueAtFromDateKey, formatDate, formatDateTime, kstDateKey } from "@/domain/date";
import { nicknameField, roleLabelField, teamNameField, courseField } from "@/domain/schemas";
import { useApiMutation } from "@/hooks/useApiMutation";
import { inviteUrl, useCopyInvite } from "@/hooks/useCopyInvite";
import { useNow } from "@/hooks/useNow";
import { displayName, useTeam } from "@/hooks/useTeam";
import { cancelDelete, leaveTeam, requestDelete, rotateInvite, transferLeader, updateMyProfile, updateTeam } from "@/services/teamApi";
import styles from "./TeamSettings.module.css";
import { nowMs } from "@/services/serverClock";

const ICON = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;

export function TeamSettings() {
  const { team } = useTeam();
  return (
    <PageBody>
      <TeamPageTitle page="팀 설정" />
      <div className={styles.stack}>
        <PageHeader eyebrow={team.name} title="팀 설정" />
        <TeamInfoSection />
        <ProfileSection />
        <InviteSection />
        <MembersSection />
        <LeaderSection />
        <LeaveSection />
        <DeleteSection />
      </div>
    </PageBody>
  );
}

function firstIssue(result: { success: boolean; error?: { issues: { message: string }[] } }): string | undefined {
  return result.success ? undefined : result.error?.issues[0]?.message;
}

/* ── 팀 정보 (팀장만 수정) ─────────────────────────── */

function TeamInfoSection() {
  const { team, teamId, isLeader, memberById } = useTeam();
  const toast = useToast();
  const [name, setName] = useState(team.name);
  const [course, setCourse] = useState(team.course);
  const [date, setDate] = useState(team.dueAt !== null ? kstDateKey(team.dueAt) : "");
  const [errors, setErrors] = useState<{ name?: string; course?: string; date?: string }>({});
  const save = useApiMutation(updateTeam, { toastOnError: false });
  const locked = team.status !== "active";

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next: typeof errors = {
      name: firstIssue(teamNameField.safeParse(name)),
      course: firstIssue(courseField.safeParse(course)),
    };
    let dueAt: number | null = null;
    if (date) {
      dueAt = dueAtFromDateKey(date);
      if (dueAt === null) next.date = "날짜를 확인해 주세요.";
      const changed = dueAt !== team.dueAt;
      if (changed && date < kstDateKey(nowMs())) next.date = "지난 날짜는 고를 수 없어요.";
    }
    setErrors(next);
    if (next.name || next.course || next.date) return;
    const r = await save.run(teamId, { name: name.trim(), course: course.trim(), dueAt });
    if (r) toast.success("저장했어요.");
  }

  // 서버 오류 표시
  const serverError = save.error;
  const fieldErrors = serverError?.code === "VALIDATION_FAILED" ? serverError.fields : undefined;

  return (
    <Card aria-labelledby="team-info-title" id="team-info">
      <CardHeader id="team-info-title" title="팀 정보" />
      {isLeader ? (
        <form className={styles.form} onSubmit={submit} noValidate aria-labelledby="team-info-title">
          {locked ? <p className={styles.pending}>삭제 예정인 팀이에요. 삭제를 취소한 뒤 바꿀 수 있어요.</p> : null}
          <TextField label="팀 이름" value={name} onChange={(e) => setName(e.target.value)} maxLength={20} showCount error={errors.name ?? fieldErrors?.name} disabled={locked} />
          <div className={styles.twoCol}>
            <TextField label="과목" optional value={course} onChange={(e) => setCourse(e.target.value)} maxLength={30} error={errors.course ?? fieldErrors?.course} disabled={locked} />
            <TextField label="발표 · 마감일" optional type="date" value={date} onChange={(e) => setDate(e.target.value)} error={errors.date ?? fieldErrors?.dueAt} disabled={locked} />
          </div>
          {serverError && serverError.code !== "VALIDATION_FAILED" ? (
            <p className={styles.pending} role="alert">
              저장하지 못했어요. 내용은 그대로 두었어요. ({serverError.message})
            </p>
          ) : null}
          <div className={styles.formActions}>
            <Button type="submit" loading={save.pending} disabled={locked}>
              저장
            </Button>
          </div>
        </form>
      ) : (
        <>
          <dl className={styles.dl}>
            <dt>팀 이름</dt>
            <dd>{team.name}</dd>
            <dt>과목</dt>
            <dd>{team.course || "—"}</dd>
            <dt>발표 · 마감일</dt>
            <dd>{team.dueAt !== null ? formatDate(team.dueAt) : "정하지 않았어요"}</dd>
            <dt>팀장</dt>
            <dd>{displayName(memberById(team.leaderUid))}</dd>
          </dl>
          <p className={styles.note}>팀 정보는 팀장이 바꿀 수 있어요.</p>
        </>
      )}
    </Card>
  );
}

/* ── 내 이름 · 역할 이름 (팀원 누구나) ─────────────── */

function ProfileSection() {
  const { teamId, me } = useTeam();
  const toast = useToast();
  const [nickname, setNickname] = useState(me?.nickname ?? "");
  const [roleLabel, setRoleLabel] = useState(me?.roleLabel ?? "");
  const [errors, setErrors] = useState<{ nickname?: string; roleLabel?: string }>({});
  const save = useApiMutation(updateMyProfile, { toastOnError: false });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next = { nickname: firstIssue(nicknameField.safeParse(nickname)), roleLabel: firstIssue(roleLabelField.safeParse(roleLabel)) };
    setErrors(next);
    if (next.nickname || next.roleLabel) return;
    const r = await save.run(teamId, { nickname: nickname.trim(), roleLabel: roleLabel.trim() });
    if (r) toast.success("저장했어요.");
  }

  const err = save.error;
  return (
    <Card aria-labelledby="profile-title">
      <CardHeader id="profile-title" title="이 팀에서 내 이름" />
      <form className={styles.form} onSubmit={submit} noValidate aria-labelledby="profile-title">
        <div className={styles.twoCol}>
          <TextField
            label="이름"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            maxLength={10}
            showCount
            error={errors.nickname ?? (err?.code === "NICKNAME_TAKEN" ? "이미 쓰는 이름이에요." : err?.fields?.nickname)}
            help="바꾸면 지난 기록에도 새 이름으로 보여요."
          />
          <TextField
            label="역할 이름"
            optional
            placeholder="예: 프론트"
            value={roleLabel}
            onChange={(e) => setRoleLabel(e.target.value)}
            maxLength={10}
            showCount
            error={errors.roleLabel ?? err?.fields?.roleLabel}
          />
        </div>
        {err && err.code !== "NICKNAME_TAKEN" && err.code !== "VALIDATION_FAILED" ? (
          <p className={styles.pending} role="alert">
            저장하지 못했어요. 내용은 그대로 두었어요. ({err.message})
          </p>
        ) : null}
        <div className={styles.formActions}>
          <Button type="submit" loading={save.pending}>
            저장
          </Button>
        </div>
      </form>
    </Card>
  );
}

/* ── 초대 링크 ─────────────────────────────────────── */

function InviteSection() {
  const { team, teamId, isLeader, members } = useTeam();
  const now = useNow();
  const toast = useToast();
  const copyInvite = useCopyInvite();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const rotate = useApiMutation(rotateInvite);
  const expired = team.inviteExpiresAt <= now;
  const full = members.length >= TEAM_CAPACITY;

  return (
    <Card aria-labelledby="invite-title">
      <CardHeader id="invite-title" title="초대 링크" />
      <div className={styles.linkBox}>
        <span className={styles.linkText}>{inviteUrl(team.inviteCode)}</span>
        <Button size="sm" variant="secondary" icon={<Copy size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => copyInvite(team)} disabled={expired}>
          복사
        </Button>
      </div>
      <div className={styles.rowBetween}>
        <p className={styles.note}>
          {expired ? (
            <span className={styles.expired}>만료된 링크예요. {isLeader ? "새로 발급해 주세요." : "팀장에게 재발급을 부탁해 주세요."}</span>
          ) : (
            <>{formatDateTime(team.inviteExpiresAt)}까지 쓸 수 있어요.</>
          )}{" "}
          {full ? `팀이 가득 찼어요 (${TEAM_CAPACITY}/${TEAM_CAPACITY}명).` : null}
        </p>
        {isLeader ? (
          <Button variant="secondary" size="sm" icon={<RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => setConfirmOpen(true)}>
            새로 발급
          </Button>
        ) : null}
      </div>
      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="초대 링크를 새로 발급할까요?"
        description="지금 링크는 바로 쓸 수 없게 돼요. 새 링크는 7일 동안 쓸 수 있어요."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
              취소
            </Button>
            <Button
              loading={rotate.pending}
              onClick={async () => {
                const r = await rotate.run(teamId);
                if (r) {
                  setConfirmOpen(false);
                  toast.success("새 초대 링크를 만들었어요.");
                }
              }}
            >
              새로 발급
            </Button>
          </>
        }
      />
    </Card>
  );
}

/* ── 팀원 목록 ─────────────────────────────────────── */

function MembersSection() {
  const { team, members, me } = useTeam();
  return (
    <Card aria-labelledby="members-title">
      <CardHeader
        id="members-title"
        title="팀원"
        action={
          <span className={styles.count}>
            {members.length} / {TEAM_CAPACITY}명
          </span>
        }
      />
      <ul className={styles.memberList}>
        {members.map((m) => (
          <li key={m.uid} className={styles.memberRow}>
            <Avatar name={m.nickname} colorIndex={m.colorIndex} />
            <span className={styles.memberMain}>
              <span className={styles.memberName}>
                {m.nickname}
                {m.uid === team.leaderUid ? (
                  <StatusBadge kind="info" showIcon={false}>
                    팀장
                  </StatusBadge>
                ) : null}
                {m.uid === me?.uid ? (
                  <StatusBadge kind="neutral" showIcon={false}>
                    나
                  </StatusBadge>
                ) : null}
              </span>
              <span className={styles.memberSub}>
                {m.roleLabel || "역할 미정"} · {formatDate(m.joinedAt)} 합류
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ── 팀장 위임 (팀장만) ────────────────────────────── */

function LeaderSection() {
  const { team, teamId, isLeader, members, memberById } = useTeam();
  const toast = useToast();
  const candidates = members.filter((m) => m.uid !== team.leaderUid);
  const [toUid, setToUid] = useState(candidates[0]?.uid ?? "");
  const [open, setOpen] = useState(false);
  const transfer = useApiMutation(transferLeader);
  if (!isLeader || candidates.length === 0) return null;
  const selected = candidates.some((c) => c.uid === toUid) ? toUid : candidates[0].uid;

  return (
    <Card aria-labelledby="leader-title">
      <CardHeader id="leader-title" title="팀장 넘기기" />
      <p className={styles.note}>팀장은 팀 정보 · 초대 링크 · 삭제 같은 설정만 관리해요. 팀원을 내보내는 권한은 없어요.</p>
      <div className={styles.inline}>
        <div className={styles.selectField}>
          <label htmlFor="leader-to" className={styles.selectLabel}>
            새 팀장
          </label>
          <select id="leader-to" className={styles.select} value={selected} onChange={(e) => setToUid(e.target.value)}>
            {candidates.map((m) => (
              <option key={m.uid} value={m.uid}>
                {m.nickname}
                {m.roleLabel ? ` · ${m.roleLabel}` : ""}
              </option>
            ))}
          </select>
        </div>
        <Button variant="secondary" icon={<Crown {...ICON} />} onClick={() => setOpen(true)}>
          팀장 넘기기
        </Button>
      </div>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`${displayName(memberById(selected))}님에게 팀장을 넘길까요?`}
        description="넘기면 나는 팀원이 되고, 팀 설정을 바꿀 수 없어요."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button
              loading={transfer.pending}
              onClick={async () => {
                const r = await transfer.run(teamId, selected);
                if (r) {
                  setOpen(false);
                  toast.success("팀장을 넘겼어요.");
                }
              }}
            >
              넘기기
            </Button>
          </>
        }
      />
    </Card>
  );
}

/* ── 팀 나가기 ─────────────────────────────────────── */

function LeaveSection() {
  const { team, teamId, isLeader, members } = useTeam();
  const router = useRouter();
  const toast = useToast();
  const others = members.filter((m) => m.uid !== team.leaderUid);
  const [open, setOpen] = useState(false);
  const [successor, setSuccessor] = useState(""); // "" = 가장 먼저 들어온 팀원
  const leave = useApiMutation(leaveTeam);
  const last = members.length <= 1;

  return (
    <Card aria-labelledby="leave-title">
      <CardHeader id="leave-title" title="팀 나가기" />
      <div className={styles.rowBetween}>
        <p className={styles.note}>
          {last
            ? "마지막 팀원은 나갈 수 없어요. 팀을 삭제해 주세요."
            : "나가면 이 팀을 더는 볼 수 없어요. 맡던 미완료 일은 담당자 없음으로 바뀌고, 내 기록은 팀에 남아요."}
        </p>
        <Button variant="secondary" icon={<DoorOpen {...ICON} />} onClick={() => setOpen(true)} disabled={last}>
          팀 나가기
        </Button>
      </div>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`${team.name}에서 나갈까요?`}
        description="다시 들어오려면 새 초대 링크가 필요해요."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button
              loading={leave.pending}
              onClick={async () => {
                const r = await leave.run(teamId, successor || undefined);
                if (r) {
                  setOpen(false);
                  toast.success("팀에서 나왔어요.");
                  router.replace("/teams");
                }
              }}
            >
              나가기
            </Button>
          </>
        }
      >
        {isLeader && others.length > 0 ? (
          <div className={styles.selectField}>
            <label htmlFor="leave-successor" className={styles.selectLabel}>
              팀장을 넘겨받을 사람
            </label>
            <select id="leave-successor" className={styles.select} value={successor} onChange={(e) => setSuccessor(e.target.value)}>
              <option value="">가장 먼저 들어온 팀원 ({[...others].sort((a, b) => a.joinedAt - b.joinedAt)[0]?.nickname})</option>
              {others.map((m) => (
                <option key={m.uid} value={m.uid}>
                  {m.nickname}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </Dialog>
    </Card>
  );
}

/* ── 팀 삭제 · 취소 ────────────────────────────────── */

function DeleteSection() {
  const { team, teamId, isLeader, members, memberById } = useTeam();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const remove = useApiMutation(requestDelete);
  const restore = useApiMutation(cancelDelete);
  const alone = members.length <= 1;

  if (team.status === "pendingDelete" && team.deleteAfter !== null) {
    return (
      <Card className={styles.danger} aria-labelledby="delete-title">
        <CardHeader id="delete-title" title={<span className={styles.dangerTitle}>팀 삭제 예정</span>} />
        <div className={styles.rowBetween}>
          <p className={styles.note}>
            {displayName(memberById(team.deleteRequestedBy))}님이 삭제를 요청했어요. {formatDateTime(team.deleteAfter)}에 팀과 모든 기록이 지워져요.
            그 전에는 팀원 누구나 취소할 수 있어요.
          </p>
          <Button
            variant="secondary"
            icon={<Undo2 {...ICON} />}
            loading={restore.pending}
            onClick={async () => {
              const r = await restore.run(teamId);
              if (r) toast.success("팀 삭제를 취소했어요.");
            }}
          >
            삭제 취소
          </Button>
        </div>
      </Card>
    );
  }
  if (!isLeader) return null;

  const mismatch = confirmName.trim() !== team.name;
  const fieldError = remove.error?.code === "VALIDATION_FAILED" ? (remove.error.fields?.confirmName ?? remove.error.message) : null;

  return (
    <Card className={styles.danger} aria-labelledby="delete-title">
      <CardHeader id="delete-title" title={<span className={styles.dangerTitle}>팀 삭제</span>} />
      <div className={styles.rowBetween}>
        <p className={styles.note}>
          {alone
            ? "혼자인 팀이라 바로 삭제돼요. 지운 뒤에는 되살릴 수 없어요."
            : "요청하면 72시간 뒤에 팀과 모든 기록이 지워져요. 그 사이 팀원 누구나 취소할 수 있어요."}
        </p>
        <Button variant="danger" icon={<Trash2 {...ICON} />} onClick={() => setOpen(true)}>
          팀 삭제
        </Button>
      </div>
      <Dialog
        open={open}
        variant="danger"
        onClose={() => {
          setOpen(false);
          setConfirmName("");
          remove.reset();
        }}
        title={alone ? "팀을 지금 삭제할까요?" : "팀 삭제를 요청할까요?"}
        description={
          alone
            ? "할 일 · 투표 · 회의록 · 기록이 모두 지워지고 되살릴 수 없어요."
            : "72시간 뒤 할 일 · 투표 · 회의록 · 기록이 모두 지워지고 되살릴 수 없어요. 그동안 모든 팀원에게 안내 띠가 보여요."
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button
              variant="danger"
              loading={remove.pending}
              disabled={mismatch}
              onClick={async () => {
                const r = await remove.run(teamId, confirmName.trim());
                if (!r) return; // 오류는 useApiMutation이 토스트로 (422는 입력칸 아래)
                setOpen(false);
                if (r.status === "deleted") {
                  toast.success("팀을 삭제했어요.");
                  router.replace("/teams");
                } else {
                  toast.info("팀 삭제를 요청했어요.");
                }
              }}
            >
              {alone ? "지금 삭제" : "삭제 요청"}
            </Button>
          </>
        }
      >
        <TextField
          label={`확인을 위해 팀 이름 "${team.name}"${josa(team.name, "을/를")} 입력해 주세요`}
          value={confirmName}
          onChange={(e) => setConfirmName(e.target.value)}
          autoComplete="off"
          error={fieldError}
        />
      </Dialog>
    </Card>
  );
}
