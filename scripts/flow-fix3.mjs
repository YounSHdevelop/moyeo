// 3차 확인 수정 뒤 여러 계정 점검 (Chrome): 이의 올리기(14일 이해충돌 안내) → 다른 팀원 동의 → 담당자에게 48시간 유예 안내 ·
// 알림함 유예 기한 · 팀장 완료 취소 창 안내 · 이의에 참여한 사람의 경고 버튼 꺼짐(CASE_CONFLICT) ·
// 근거 표 "이의 합의로 완료 취소(이름·이름, 날짜)" · 재청 버튼 꺼짐 문구 · 참고 기록 "팀장이 마감 연장".
// 사용: node scripts/flow-fix3.mjs [기본 주소]   (dev 서버 + 에뮬레이터, FIRESTORE_EMULATOR_HOST 필요)   결과: docs/screens/fix3-*.png
// 시간이 걸리는 부분(48시간 유예가 지난 뒤)은 에뮬레이터 문서의 시각을 3일 앞으로 옮겨 재현한다.
import { chromium } from "@playwright/test";
import { initializeApp } from "firebase-admin/app";
import { Timestamp, getFirestore } from "firebase-admin/firestore";

const BASE = process.argv[2] ?? "http://localhost:3901";
const OUT = "docs/screens";
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST가 필요해요 (에뮬레이터 전용)");
const errors = [];
const check = (ok, msg) => {
  console.log(ok ? "OK  " : "FAIL", msg);
  if (!ok) process.exitCode = 1;
};

const seed = await fetch(`${BASE}/api/dev/seed`, { method: "POST" });
if (!seed.ok) throw new Error(`seed ${seed.status} ${await seed.text()}`);
const health = await (await fetch(`${BASE}/api/health`)).json();
const NOW = health.data?.now ?? health.now;
const DAY = 24 * 60 * 60 * 1000;
const kstEnd = (ms) => Math.floor((ms + 9 * 3600e3) / DAY) * DAY + DAY - 9 * 3600e3 - 1;

initializeApp({ projectId: "demo-moyeo" });
const db = getFirestore();
const team = db.collection("teams").doc("t1");
const members = (await team.collection("members").get()).docs.map((d) => ({ uid: d.id, nickname: d.get("nickname") }));
const uid = (name) => members.find((m) => m.nickname === name)?.uid;

// 진행 중 경고 c1을 끝내 둔다 (민지가 당사자라 대행이 막히지 않게, 새 경고를 올릴 수 있게)
await team.collection("cases").doc("c1").update({ status: "resolved", closedAt: Timestamp.fromMillis(NOW - DAY), cooldownUntil: Timestamp.fromMillis(NOW + 6 * DAY) });
await team.update({ activeCaseId: null });
await team.collection("tasks").doc("k6").update({ caseLock: null });
// 하은이 기한(11/20) 전에 끝낸 일
await team.collection("tasks").doc("x1").set({
  title: "참고 문헌 정리",
  description: "",
  status: "done",
  order: 9,
  assigneeUid: uid("하은"),
  acceptance: "accepted",
  assignedBy: uid("민지"),
  assignedAt: Timestamp.fromMillis(NOW - 12 * DAY),
  acceptedAt: Timestamp.fromMillis(NOW - 11 * DAY),
  dueAt: Timestamp.fromMillis(kstEnd(NOW - 6 * DAY)),
  links: [],
  commentCount: 0,
  archived: false,
  caseLock: null,
  sourceMeetingId: null,
  createdBy: uid("민지"),
  createdAt: Timestamp.fromMillis(NOW - 12 * DAY),
  updatedAt: Timestamp.fromMillis(NOW - 7 * DAY),
  completedAt: Timestamp.fromMillis(NOW - 7 * DAY),
  completedBy: uid("하은"),
  lastLogId: "seed",
});

const browser = await chromium.launch({ channel: "chrome" });
async function open(name, path) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`[${name}] ${e.message}`));
  page.on("response", (r) => {
    if (r.status() >= 500 && r.url().includes("/api/")) errors.push(`[${name} ${r.status()}] ${r.request().method()} ${new URL(r.url()).pathname}`);
  });
  await page.goto(`${BASE}/login?next=${encodeURIComponent(path)}`);
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((u) => u.pathname === path);
  return page;
}
const shot = async (page, name, fullPage = false) => {
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${OUT}/fix3-${name}.png`, fullPage });
};

/* 1) 서준: 이의 올리기 창 — 14일 이해충돌 안내 */
const seojun = await open("서준", "/teams/t1/tasks/x1");
await seojun.getByRole("button", { name: "완료에 이의 제기" }).click({ timeout: 15000 });
const dlg = seojun.getByRole("dialog", { name: "완료에 이의를 제기할까요?" });
await dlg.getByLabel("이의 내용").fill("결과 문서가 비어 있어요. 정리한 내용이 없어요.");
check(await dlg.getByText(/14일 동안 이 일이 근거인 경고를 올리거나 동의할 수 없어요/).isVisible(), "서준: 이의 창에 14일 이해충돌 안내");
await shot(seojun, "01-dispute-dialog");
await dlg.getByRole("button", { name: "이의 올리기" }).click();
await seojun.getByText("이의를 올렸어요.").first().waitFor({ timeout: 10000 }).catch(() => {});

/* 2) 도윤: 이의 배너 — 48시간 유예 · 14일 안내 → 동의 */
const doyun = await open("도윤", "/teams/t1/tasks/x1");
await doyun.getByText(/서준님이 이 완료에 이의를 올렸어요/).waitFor({ timeout: 15000 });
check(await doyun.getByText(/담당자에게 48시간이 주어지고/).isVisible(), "도윤: 이의 배너에 48시간 유예 안내");
await shot(doyun, "02-dispute-banner");
await doyun.getByRole("button", { name: "이의에 동의" }).click();
await doyun.getByText(/이의에 동의했어요/).first().waitFor({ timeout: 10000 }).catch(() => {});

/* 3) 하은: 완료가 취소된 카드의 유예 안내 + 알림함 */
const haeun = await open("하은", "/teams/t1/tasks/x1");
await haeun.getByText(/완료가 취소됐어요/).first().waitFor({ timeout: 15000 });
check(await haeun.getByText(/까지 다시 완료하면 경고 근거가 되지 않아요/).first().isVisible(), "하은: 유예 기한 안내");
check(await haeun.getByText(/결과 설명 없이도 완료할 수 있어요/).isVisible(), "하은: 원래 제때 끝낸 일이라 결과 설명 면제 안내");
await shot(haeun, "03-reopen-grace");
await haeun.getByRole("button", { name: /^알림/ }).click();
const panel = haeun.getByRole("dialog", { name: "알림" });
await panel.getByText(/올라온 이의에 동의해 완료가 취소됐어요/).first().waitFor({ timeout: 10000 });
check(await panel.getByText(/까지 다시 완료하면 경고 근거가 되지 않아요/).first().isVisible(), "하은: 알림함에 유예 기한");
await shot(haeun, "04-inbox-grace");
await haeun.keyboard.press("Escape");

/* 4) 민지(팀장): 완료 취소 창 안내 (실행하지 않고 닫음) */
const minji = await open("민지", "/teams/t1/tasks/k10");
await minji.getByRole("button", { name: "팀장으로 대신 처리" }).click({ timeout: 15000 });
const lead = minji.getByRole("dialog", { name: "팀장으로 대신 처리" });
await lead.getByLabel("완료 취소").check();
await lead.getByLabel("이유").fill("올린 저장소가 비어 있어서 다시 열어요");
check(await lead.getByText(/같은 카드는 7일에 한 번만 취소할 수 있어요/).isVisible(), "민지: 완료 취소 창에 48시간 · 14일 · 7일 안내");
await shot(minji, "05-leader-reopen");
await lead.getByRole("button", { name: "취소" }).click();

/* 5) 3일이 지난 것으로: 유예가 끝나 근거가 됨 + 팀장이 하은의 지난 마감을 연장한 기록 */
const x1 = await team.collection("tasks").doc("x1").get();
const back = (t) => Timestamp.fromMillis(t.toMillis() - 3 * DAY);
const ext = x1.get("externalReopen");
await x1.ref.update({
  externalReopen: { ...ext, at: back(ext.at) },
  oversightLog: x1.get("oversightLog").map((e) => ({ ...e, at: back(e.at) })),
  reopenedAt: back(x1.get("reopenedAt")),
});
await team.collection("tasks").doc("k7").update({
  pastDueChange: { by: uid("민지"), from: Timestamp.fromMillis(kstEnd(NOW - 4 * DAY)), to: Timestamp.fromMillis(kstEnd(NOW + 5 * DAY)), at: Timestamp.fromMillis(NOW - 2 * DAY) },
});

/* 6) 서준(이의를 올린 사람): 리포트에서 하은에게 경고 올리기 버튼이 꺼지고 이유 */
await seojun.goto(`${BASE}/teams/t1/report`);
await seojun.getByRole("button", { name: /^하은/ }).first().click({ timeout: 15000 });
const off = seojun.getByText(/완료 취소\(이의 올리기 · 동의 · 팀장 취소\)에 참여해서/);
await off.waitFor({ timeout: 15000 });
check(await off.isVisible(), "서준: 경고 올리기 꺼짐 + 이해충돌 문구");
await off.scrollIntoViewIfNeeded();
await shot(seojun, "06-propose-conflict");

/* 7) 민지(관계없는 팀원): 경고 올리기 창의 근거 "이의 합의로 완료 취소(서준·도윤, 날짜)" → 올리기 */
await minji.goto(`${BASE}/teams/t1/report`);
await minji.getByRole("button", { name: /^하은/ }).first().click({ timeout: 15000 });
await minji.getByRole("button", { name: "하은님에게 경고 올리기" }).click({ timeout: 15000 });
const pd = minji.getByRole("dialog", { name: "하은님에 대한 경고 올리기" });
check(await pd.getByText(/이의 합의로 완료 취소\(서준·도윤, /).isVisible(), "민지: 근거 문구에 누가 언제 완료를 취소했는지");
check(await pd.getByText(/팀장이 마감 연장\(원래 기한/).isVisible(), "민지: 참고 기록에 팀장의 지난 마감 연장");
await shot(minji, "07-propose-evidence");
await pd.getByLabel(/사유/).fill("참고 문헌 정리가 다시 열린 뒤 사흘째 그대로예요. 연락도 없어요.");
await pd.getByRole("button", { name: /올리기/ }).last().click();
await minji.waitForURL((u) => /\/teams\/t1\/cases\/[^/]+$/.test(u.pathname), { timeout: 15000 });
const casePath = new URL(minji.url()).pathname;

/* 8) 도윤(이의에 동의한 사람): 사건 화면에서 재청 버튼 꺼짐 + 문구, 근거 표 "당시 기록" */
await doyun.goto(`${BASE}${casePath}`);
const secondOff = doyun.getByText(/이 경고를 올리거나 동의할 수 없어요/);
await secondOff.waitFor({ timeout: 15000 });
check(await doyun.getByRole("button", { name: "동의(재청)하기" }).isDisabled(), "도윤: 재청 버튼 꺼짐");
check(await doyun.getByText(/이의 합의로 완료 취소\(서준·도윤, /).first().isVisible(), "도윤: 근거 표에 이의 합의 기록");
await shot(doyun, "08-case-second-blocked", true);

await browser.close();
if (errors.length) {
  console.log("오류:");
  for (const e of errors) console.log("  ", e);
  process.exitCode = 1;
} else console.log("화면 오류 없음");
