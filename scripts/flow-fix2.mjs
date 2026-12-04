// 2차 검수 수정 뒤 여러 계정 점검 (Chrome): 팀장 대행(당사자면 막힘 → 철회 뒤 넘겨받기) · 알림함(키보드) ·
// 이의 제기 → 다른 팀원 동의로 완료 취소 · 늦은 완료 결과 설명 · 참석 본인 표시 + 불참 확인 2명 + 다툼 · 기록용 회의 · 메모 이전 버전.
// 사용: node scripts/flow-fix2.mjs [기본 주소]   (dev 서버 + 에뮬레이터)   결과: docs/screens/fix2-*.png
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? "http://localhost:3801";
const OUT = "docs/screens";
const errors = [];
const check = (ok, msg) => {
  console.log(ok ? "OK  " : "FAIL", msg);
  if (!ok) process.exitCode = 1;
};

const seed = await fetch(`${BASE}/api/dev/seed`, { method: "POST" });
if (!seed.ok) throw new Error(`seed ${seed.status} ${await seed.text()}`);

const browser = await chromium.launch({ channel: "chrome" });

async function open(name, path) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`[${name}] ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`[${name} console] ${m.text()}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && r.url().includes("/api/")) errors.push(`[${name} ${r.status()}] ${r.request().method()} ${new URL(r.url()).pathname}`);
  });
  await page.goto(`${BASE}/login?next=${encodeURIComponent(path)}`);
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((u) => u.pathname === path);
  return page;
}
const col = (page, name) => page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) }) });
const menuMove = async (page, title, to) => {
  await page.getByRole("button", { name: `"${title}" 메뉴` }).click();
  await page.getByRole("menuitem", { name: to }).click();
};
const shot = async (page, name) => {
  await page.waitForTimeout(450); // 대화상자 열림 애니메이션이 끝난 뒤
  await page.screenshot({ path: `${OUT}/fix2-${name}.png` });
};

const minji = await open("민지", "/teams/t1/tasks/k6");
const doyun = await open("도윤", "/teams/t1/tasks");
const seojun = await open("서준", "/teams/t1/tasks");
const haeun = await open("하은", "/teams/t1/tasks");

/* 1) 팀장(민지)이 경고 발의자(당사자)인 동안은 대행이 막힌다 */
await minji.getByRole("heading", { name: "막혔을 때" }).waitFor({ timeout: 15000 });
await minji.getByRole("heading", { name: "막혔을 때" }).scrollIntoViewIfNeeded();
check(await minji.getByText("팀장이 진행 중인 경고의 당사자라 대신 처리할 수 없어요.").isVisible(), "민지: 당사자인 동안 대행 막힘 안내");
await shot(minji, "01-leader-blocked");

/* 2) 경고를 철회한 뒤 → 팀장이 이유를 적고 넘겨받는다 (원래 담당자 근거 보존 · 알림) */
await minji.goto(`${BASE}/teams/t1/cases/c1`);
await minji.getByRole("button", { name: "경고 철회" }).click();
await minji.getByRole("button", { name: "철회하기" }).click();
await minji.getByText("경고를 철회했어요.").first().waitFor({ timeout: 10000 });
await minji.goto(`${BASE}/teams/t1/tasks/k6`);
await minji.getByRole("button", { name: "팀장으로 대신 처리" }).click({ timeout: 15000 });
const lead = minji.getByRole("dialog", { name: "팀장으로 대신 처리" });
await lead.getByLabel("새 담당").selectOption({ label: "민지 (내가 넘겨받기)" });
await lead.getByLabel("이유").fill("도윤님이 입원해서 사흘째 연락이 안 돼요");
await shot(minji, "02-leader-dialog");
await lead.getByRole("button", { name: "처리하기" }).click();
await minji.getByText(/팀장이 도윤님에게서 넘겨받은 일이에요/).waitFor({ timeout: 10000 });
check(true, "민지: 넘겨받은 뒤 '원래 담당자 기록 보존' 안내");
await minji.getByRole("heading", { name: "자료 조사 정리", level: 2 }).scrollIntoViewIfNeeded();
await minji.evaluate(() => document.querySelectorAll("*").forEach((el) => { if (el.scrollTop > 0) el.scrollTop = 0; }));
await shot(minji, "03-handover");

/* 3) 도윤의 알림함: 안 읽은 수 · 키보드로 열고 · 방향키 · Esc */
const bell = doyun.getByRole("button", { name: /^알림/ });
await doyun.getByRole("button", { name: /안 읽은 알림 \d+개/ }).waitFor({ timeout: 10000 });
check(true, "도윤: 종에 안 읽은 수");
await bell.focus();
await doyun.keyboard.press("Enter");
const panel = doyun.getByRole("dialog", { name: "알림" });
await panel.waitFor();
check(await panel.getByText(/팀장으로서 "자료 조사 정리"의 담당을 바꿨어요/).isVisible(), "도윤: 넘겨받기 알림 문장");
await doyun.keyboard.press("ArrowDown");
await shot(doyun, "04-inbox");
await doyun.keyboard.press("Escape");
check(await bell.evaluate((el) => el === document.activeElement), "도윤: Esc로 닫으면 종 버튼으로 포커스 복귀");

/* 4) 늦은 완료: 기한 지난 맡은 일(넘겨받은 자료 조사 정리)은 결과물 링크가 없으면 결과 설명이 있어야 완료 */
await minji.goto(`${BASE}/teams/t1/tasks`);
await menuMove(minji, "자료 조사 정리", "완료로");
const proof = minji.getByRole("dialog", { name: "결과를 남기고 완료할까요?" });
await proof.waitFor({ timeout: 5000 });
await proof.getByRole("button", { name: "완료하기" }).click();
check(await proof.getByText(/20자 이상 적어 주세요/).isVisible(), "민지: 설명 없이 완료 → 20자 안내");
await proof.getByLabel("결과 설명").fill("비슷한 서비스 5곳 비교표를 팀 드라이브 '조사' 폴더에 정리했어요.");
await shot(minji, "05-late-complete");
await proof.getByRole("button", { name: "완료하기" }).click();
await col(minji, "완료").getByText("자료 조사 정리").waitFor({ timeout: 10000 });
check(true, "민지: 결과 설명과 함께 완료");

/* 5) 이의 제기: 서준이 완료 → 하은이 이의 → 도윤이 동의 → 완료 취소, 서준 알림함 */
await menuMove(seojun, "Firestore 구조 설계", "완료로");
await col(seojun, "완료").getByText("Firestore 구조 설계").waitFor({ timeout: 10000 });
await haeun.goto(`${BASE}/teams/t1/tasks/k5`);
await haeun.getByRole("button", { name: "완료에 이의 제기" }).click({ timeout: 15000 });
const dsp = haeun.getByRole("dialog", { name: "완료에 이의를 제기할까요?" });
await dsp.getByLabel("이의 내용").fill("보안 규칙 초안 링크가 빈 파일이에요. 내용이 없어요.");
await shot(haeun, "06-dispute-dialog");
await dsp.getByRole("button", { name: "이의 올리기" }).click();
await doyun.goto(`${BASE}/teams/t1/tasks/k5`);
await doyun.getByText("하은님이 이 완료에 이의를 올렸어요").waitFor({ timeout: 10000 });
check(await doyun.getByText("이의 있음").first().isVisible(), "도윤: 카드에 '이의 있음' 배지");
await shot(doyun, "07-dispute-banner");
await doyun.getByRole("button", { name: "이의에 동의" }).click();
await col(doyun, "진행 중").getByText("Firestore 구조 설계").waitFor({ timeout: 10000 });
check(true, "도윤: 동의 → 완료 취소(진행 중)");
await seojun.getByRole("button", { name: /^알림/ }).click();
await seojun.getByRole("dialog", { name: "알림" }).getByText(/이의에 동의해 완료가 취소됐어요/).waitFor({ timeout: 10000 });
check(true, "서준: 이의 · 동의 알림");
await shot(seojun, "08-inbox-dispute");
await seojun.keyboard.press("Escape");

/* 6) 참석: 지금 진행 중인 회의 — 각자 본인 표시, 하은은 불참 확인 2명, 하은이 참석이라고 하면 다툼 */
await minji.goto(`${BASE}/teams/t1/meetings`);
await minji.getByRole("button", { name: "회의 추가" }).first().click();
const mk = minji.getByRole("dialog", { name: "회의 추가" });
await mk.getByLabel("제목").fill("5차 회의 · 시연 리허설");
await mk.getByLabel("날짜").fill("2026-11-26");
await mk.getByLabel("시작").fill("14:00");
await mk.getByLabel("끝").fill("15:00");
await mk.getByRole("button", { name: "만들기" }).click();
await minji.waitForURL(/\/meetings\/[^/]+$/);
const meetingUrl = minji.url();
await minji.getByRole("radiogroup", { name: "내 참석 여부" }).getByText("참석").click();
await seojun.goto(meetingUrl);
await seojun.getByRole("radiogroup", { name: "내 참석 여부" }).getByText("참석").click({ timeout: 15000 });
const row = (page, name) => page.locator("li").filter({ has: page.getByText(name, { exact: true }) });
await minji.waitForTimeout(1000);
await row(minji, "하은").getByRole("button", { name: "불참 확인" }).click();
await row(seojun, "하은").getByRole("button", { name: "불참 확인" }).click({ timeout: 10000 });
await row(minji, "하은").getByText(/불참 확인 2\/2/).waitFor({ timeout: 10000 });
check(true, "민지: 하은 불참 확인 2/2 · 확인한 사람 이름");
await shot(minji, "09-attendance-confirm");
await haeun.goto(meetingUrl);
await haeun.getByRole("radiogroup", { name: "내 참석 여부" }).getByText("참석").click({ timeout: 15000 });
await row(haeun, "하은").getByText(/다툼/).waitFor({ timeout: 10000 });
check(true, "하은: 본인 참석 + 불참 확인 2명 → 다툼(근거 제외)");
await haeun.getByRole("button", { name: /^알림/ }).click();
await haeun.getByRole("dialog", { name: "알림" }).getByText(/내 불참을 확인했어요/).first().waitFor({ timeout: 10000 });
await shot(haeun, "10-attendance-dispute");
await haeun.keyboard.press("Escape");

/* 7) 메모 이전 버전 */
const notes = minji.getByRole("textbox", { name: "메모" });
await notes.fill("· 시연 순서: 로그인 → 보드 → 회의록");
await minji.getByRole("button", { name: "메모 저장" }).click();
await minji.getByText("저장됨").waitFor({ timeout: 10000 });
await notes.fill("· 시연 순서: 로그인 → 보드 → 회의록 → 리포트\n· 발표는 하은, 시연은 나");
await minji.getByRole("button", { name: "메모 저장" }).click();
await minji.getByRole("button", { name: "이전 버전 보기" }).click({ timeout: 10000 });
await minji.getByRole("dialog", { name: "메모 이전 버전" }).getByText(/번째 저장본/).first().waitFor({ timeout: 10000 });
await shot(minji, "11-notes-history");
await minji.keyboard.press("Escape");

/* 8) 지난 시각으로 만드는 회의 → 기록용 경고 · 목록 배지 */
await minji.getByRole("button", { name: "회의 추가" }).first().click();
const mk2 = minji.getByRole("dialog", { name: "회의 추가" });
await mk2.getByLabel("제목").fill("긴급 회의");
await mk2.getByLabel("날짜").fill("2026-11-25");
await mk2.getByLabel("시작").fill("10:00");
await mk2.getByLabel("끝").fill("11:00");
check(await mk2.getByText(/기록용.*회의가 돼요/).isVisible(), "민지: 1시간 넘게 지난 시각 → 기록용 안내");
await shot(minji, "12-record-only-warning");
await mk2.getByRole("button", { name: "만들기" }).click();
await minji.getByText("기록용(근거 아님)").waitFor({ timeout: 10000 });
await shot(minji, "13-record-only");

console.log(errors.length ? `오류 ${errors.length}건:\n${errors.join("\n")}` : "브라우저 오류 0");
await browser.close();
