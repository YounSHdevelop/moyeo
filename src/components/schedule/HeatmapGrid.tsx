"use client";

// 시간 격자 (5.6 HeatmapGrid, 3.2 D1 · D2). 칠하기 / 겹쳐 보기 두 가지.
// - role="grid", 방향키로 칸 이동(한 칸만 Tab 순서에 — roving tabindex), 스페이스 · Enter로 칠하기 (드래그 대안, 5.8 #4)
// - 겹쳐 보기는 색 진하기 + 숫자를 항상 함께, 칸에 올리거나 포커스하면 가능한 사람 이름 (색만으로 구분하지 않음)
// - 마우스 · 손가락으로 끌면 사각형으로 칠해진다. 저장은 부르는 쪽이 드래그가 끝났을 때 한 번 한다.
import { Check } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { slotKey } from "@/domain/date";
import { formatDayHeader, formatHour, gridHours, heatLegendSteps, heatLevel, type ScheduleGrid } from "@/domain/schedule";
import type { Uid } from "@/domain/types";
import styles from "./HeatmapGrid.module.css";

export type GridMode = "paint" | "overlap";

export interface HeatmapGridProps {
  schedule: ScheduleGrid;
  mode: GridMode;
  label: string;
  /** 겹쳐 보기: 칸 → 가능한 사람 */
  heat: ReadonlyMap<string, readonly Uid[]>;
  /** 히트맵 단계 분모 (팀 인원, HeatLegend의 total과 같은 값) */
  responded: number;
  nameOf: (uid: Uid) => string;
  /** 칠하기: 내가 칠한 칸 (저장 전 포함) */
  mine?: ReadonlySet<string>;
  readOnly?: boolean;
  onPaintStart?: (slot: string) => void;
  onPaintMove?: (slot: string) => void;
  onPaintEnd?: () => void;
  onToggle?: (slot: string) => void;
}

export function HeatmapGrid({
  schedule,
  mode,
  label,
  heat,
  responded,
  nameOf,
  mine,
  readOnly,
  onPaintStart,
  onPaintMove,
  onPaintEnd,
  onToggle,
}: HeatmapGridProps) {
  const hours = gridHours(schedule);
  const days = schedule.days;
  const [active, setActive] = useState({ row: 0, col: 0 });
  const cellRefs = useRef(new Map<string, HTMLDivElement>());
  const painting = useRef(false);
  const lastSlot = useRef<string | null>(null);
  const canPaint = mode === "paint" && !readOnly;

  function focusCell(row: number, col: number) {
    const r = Math.max(0, Math.min(hours.length - 1, row));
    const c = Math.max(0, Math.min(days.length - 1, col));
    setActive({ row: r, col: c });
    cellRefs.current.get(slotKey(days[c], hours[r]))?.focus();
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>, row: number, col: number) {
    const moves: Record<string, [number, number]> = {
      ArrowUp: [row - 1, col],
      ArrowDown: [row + 1, col],
      ArrowLeft: [row, col - 1],
      ArrowRight: [row, col + 1],
      Home: [row, 0],
      End: [row, days.length - 1],
    };
    const to = moves[e.key];
    if (to) {
      e.preventDefault();
      focusCell(to[0], to[1]);
      return;
    }
    if ((e.key === " " || e.key === "Enter") && canPaint) {
      e.preventDefault();
      onToggle?.(slotKey(days[col], hours[row]));
    }
  }

  function slotAt(e: PointerEvent): string | null {
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-slot]");
    return el?.dataset.slot ?? null;
  }

  function pointerDown(e: PointerEvent<HTMLDivElement>, slot: string, row: number, col: number) {
    if (!canPaint || e.button !== 0) return;
    e.preventDefault(); // 글자 선택 · 스크롤 대신 칠하기
    painting.current = true;
    lastSlot.current = slot;
    setActive({ row, col });
    onPaintStart?.(slot);
    const end = () => {
      if (!painting.current) return;
      painting.current = false;
      lastSlot.current = null;
      onPaintEnd?.();
    };
    window.addEventListener("pointerup", end, { once: true });
    window.addEventListener("pointercancel", end, { once: true });
  }

  function pointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!painting.current) return;
    const slot = slotAt(e);
    if (slot && slot !== lastSlot.current) {
      lastSlot.current = slot;
      onPaintMove?.(slot);
    }
  }

  return (
    <div
      role="grid"
      aria-label={label}
      aria-readonly={!canPaint || undefined}
      aria-multiselectable={canPaint || undefined}
      aria-rowcount={hours.length + 1}
      aria-colcount={days.length + 1}
      className={[styles.grid, canPaint ? styles.paintable : ""].join(" ")}
      onPointerMove={pointerMove}
    >
      <div role="row" className={styles.row}>
        <span role="columnheader" className={styles.corner}>
          <span className="sr-only">시간</span>
        </span>
        {days.map((d) => (
          <span role="columnheader" key={d} className={styles.colHead}>
            {(() => {
              // "12/3 (목)" → 날짜 · 요일을 따로 감싸 좁은 화면에서는 두 줄로 (칸 폭보다 길어 겹치지 않게)
              const [date, ...rest] = formatDayHeader(d).split(" ");
              return (
                <>
                  <span className={styles.date}>{date}</span> <span className={styles.dow}>{rest.join(" ")}</span>
                </>
              );
            })()}
          </span>
        ))}
      </div>
      {hours.map((h, row) => (
        <div role="row" key={h} className={styles.row}>
          <span role="rowheader" className={styles.rowHead}>
            {formatHour(h)}
          </span>
          {days.map((d, col) => {
            const slot = slotKey(d, h);
            const uids = heat.get(slot) ?? [];
            const count = uids.length;
            const level = heatLevel(count, responded);
            const isMine = mine?.has(slot) ?? false;
            const isActive = active.row === row && active.col === col;
            const when = `${formatDayHeader(d)} ${formatHour(h)}`;
            const names = uids.map(nameOf).join(", ");
            const aria =
              mode === "paint"
                ? `${when} · ${isMine ? "가능" : "안 됨"}`
                : count > 0
                  ? `${when} · ${count}명 가능: ${names}`
                  : `${when} · 가능한 사람 없음`;
            return (
              <div
                key={slot}
                ref={(el) => {
                  if (el) cellRefs.current.set(slot, el);
                  else cellRefs.current.delete(slot);
                }}
                role="gridcell"
                data-slot={slot}
                tabIndex={isActive ? 0 : -1}
                aria-selected={mode === "paint" ? isMine : undefined}
                aria-label={aria}
                className={[
                  styles.cell,
                  mode === "overlap" ? styles[`h${level}`] : isMine ? styles.mine : styles.empty,
                  row < 2 ? styles.tipBelow : "",
                ].join(" ")}
                onKeyDown={(e) => onKeyDown(e, row, col)}
                onFocus={() => setActive({ row, col })}
                onPointerDown={(e) => pointerDown(e, slot, row, col)}
              >
                {mode === "overlap" ? (
                  // 숫자는 CSS(::after)로 그린다: 칸의 이름(aria-label)에 이미 "n명 가능"이 있어,
                  // 글자 노드로 두면 "보이는 글자가 이름에 없다"(2.5.3)로 잡힌다
                  count > 0 ? <span className={styles.num} data-count={count} aria-hidden="true" /> : null
                ) : isMine ? (
                  <Check size={16} strokeWidth={2.25} aria-hidden="true" />
                ) : null}
                {mode === "overlap" ? (
                  <span className={styles.tip} aria-hidden="true">
                    {count > 0 ? `${when} · ${count}명 가능: ${names}` : `${when} · 가능한 사람 없음`}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** 범례 "0명 ▢▢▢ 2명": 팀 인원만큼(최대 5칸), 격자와 같은 heatLevel 단계 */
export function HeatLegend({ total }: { total: number }) {
  const steps = heatLegendSteps(total);
  const max = Math.max(1, total);
  return (
    <div className={styles.legend} role="img" aria-label={`색이 진할수록 가능한 사람이 많아요. 0명부터 ${max}명까지`}>
      <span aria-hidden="true">0명</span>
      {steps.map((s) => (
        <span key={s.count} className={[styles.swatch, styles[`h${s.level}`]].join(" ")} aria-hidden="true" />
      ))}
      <span aria-hidden="true">{max}명</span>
    </div>
  );
}

/** 목록으로 보기 (화면 읽기 프로그램 · 색을 구분하기 어려운 사람용, D2) */
export function HeatTable({ schedule, heat, nameOf, caption }: { schedule: ScheduleGrid; heat: ReadonlyMap<string, readonly Uid[]>; nameOf: (u: Uid) => string; caption: string }) {
  const hours = gridHours(schedule);
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">시간</th>
            {schedule.days.map((d) => (
              <th scope="col" key={d}>
                {formatDayHeader(d)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {hours.map((h) => (
            <tr key={h}>
              <th scope="row">{formatHour(h)}</th>
              {schedule.days.map((d) => {
                const uids = heat.get(slotKey(d, h)) ?? [];
                return (
                  <td key={d}>
                    {uids.length > 0 ? (
                      <>
                        <strong className="tabular">{uids.length}명</strong>
                        <span className={styles.tableNames}>{uids.map(nameOf).join(", ")}</span>
                      </>
                    ) : (
                      <span className={styles.tableNone}>0명</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
