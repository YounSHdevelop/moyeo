// 발표용 예비 시연 영상 녹화 (강의실 인터넷이 안 될 때 트는 영상).
// 배포 사이트를 두 개의 독립 브라우저(왼쪽 민지 · 팀장, 오른쪽 도윤)로 같은 시간 흐름에 따라 조작하고 각각 녹화한다.
// 화면에는 커서 · 장면 자막 · 누구 화면인지 표시를 덧씌운다. 두 영상은 ffmpeg로 좌우로 붙인다(아래 사용법).
//
// 사용: node scripts/record-demo.mjs <출력 폴더> [기본 주소]
//   → <출력 폴더>/left.webm, right.webm, timing.json(녹화 시작부터 본편 시작까지 잘라 낼 초)
// 붙이기(예):
//   ffmpeg -ss <left초> -i left.webm -ss <right초> -i right.webm -filter_complex "[0:v][1:v]hstack=inputs=2,fps=30[v]"
//          -map "[v]" -c:v libx264 -pix_fmt yuv420p -an 모여_시연영상.mp4
//
// 주의: 실제 DB(배포 사이트)의 예시 팀 t1에 할 일 이동 · 의견 · 일정 칠하기 · 결정 사항을 실제로 쓴다.
// 녹화가 끝나면 `node scripts/seed-prod.mjs --with-passwords`로 예시 데이터를 처음 상태로 되돌린다.
// 시연용 계정은 로그인 화면의 버튼으로 들어간다(비밀번호 입력 없음).
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const OUT = path.resolve(process.argv[2] ?? "demo-video");
const BASE = process.argv[3] ?? "https://moyeo-theta.vercel.app";
const TEAM = "t1";
const INVITE = "C86EAWME";
const W = 960;
const H = 1080;
mkdirSync(OUT, { recursive: true });

/** 커서 · 자막 · 화면 이름 덧씌우기 (페이지마다, 새로 고쳐도 다시 붙는다) */
const overlayScript = ({ who }) => {
  if (window.top !== window) return; // 로그인용 iframe 등에는 붙이지 않는다
  try {
    sessionStorage.getItem("__demo_pos");
  } catch {
    return; // about:blank 등 저장소를 못 쓰는 문서
  }
  const CURSOR_SVG =
    '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2 L4 20 L9 15.5 L12.5 22.5 L15.5 21 L12 14 L19 14 Z" fill="#111827" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const pos = () => {
    const raw = sessionStorage.getItem("__demo_pos");
    return raw ? JSON.parse(raw) : { x: -60, y: -60 };
  };
  const ensure = () => {
    if (!document.body) return;
    let c = document.getElementById("__demo_cursor");
    if (!c) {
      c = document.createElement("div");
      c.id = "__demo_cursor";
      c.innerHTML = CURSOR_SVG + '<span id="__demo_ring"></span>';
      Object.assign(c.style, { position: "fixed", zIndex: "2147483647", pointerEvents: "none", width: "26px", height: "26px", transform: "translate(-4px,-2px)" });
      const p = pos();
      c.style.left = `${p.x}px`;
      c.style.top = `${p.y}px`;
      document.body.appendChild(c);
      const ring = c.querySelector("#__demo_ring");
      Object.assign(ring.style, {
        position: "absolute", left: "-10px", top: "-12px", width: "28px", height: "28px", borderRadius: "50%",
        border: "3px solid rgba(29,78,216,.85)", opacity: "0", transition: "opacity .15s, transform .25s", transform: "scale(.5)",
      });
    } else if (c.parentNode !== document.body || document.body.lastElementChild !== c) {
      document.body.appendChild(c);
    }
    let cap = document.getElementById("__demo_caption");
    if (!cap) {
      cap = document.createElement("div");
      cap.id = "__demo_caption";
      Object.assign(cap.style, {
        position: "fixed", top: "14px", left: "50%", transform: "translateX(-50%)", zIndex: "2147483646", pointerEvents: "none",
        background: "rgba(17,24,39,.88)", color: "#fff", font: "700 22px/1.35 Pretendard Variable, Pretendard, 'Malgun Gothic', sans-serif",
        padding: "10px 22px", borderRadius: "999px", whiteSpace: "nowrap", boxShadow: "0 6px 20px rgba(0,0,0,.25)", transition: "opacity .3s",
      });
      document.body.appendChild(cap);
    }
    const text = sessionStorage.getItem("__demo_caption") ?? "";
    if (cap.textContent !== text) cap.textContent = text;
    cap.style.opacity = text ? "1" : "0";
    let tag = document.getElementById("__demo_who");
    if (!tag) {
      tag = document.createElement("div");
      tag.id = "__demo_who";
      tag.textContent = who;
      Object.assign(tag.style, {
        position: "fixed", right: "14px", bottom: "14px", zIndex: "2147483646", pointerEvents: "none",
        background: "rgba(29,78,216,.92)", color: "#fff", font: "700 18px/1.3 Pretendard Variable, Pretendard, 'Malgun Gothic', sans-serif",
        padding: "8px 16px", borderRadius: "10px",
      });
      document.body.appendChild(tag);
    }
  };
  const move = (e) => {
    sessionStorage.setItem("__demo_pos", JSON.stringify({ x: e.clientX, y: e.clientY }));
    const c = document.getElementById("__demo_cursor");
    if (c) {
      c.style.left = `${e.clientX}px`;
      c.style.top = `${e.clientY}px`;
    }
  };
  const press = (down) => {
    const ring = document.getElementById("__demo_ring");
    if (!ring) return;
    ring.style.opacity = down ? "1" : "0";
    ring.style.transform = down ? "scale(1)" : "scale(.5)";
  };
  window.addEventListener("pointermove", move, true);
  window.addEventListener("mousemove", move, true);
  window.addEventListener("pointerdown", () => press(true), true);
  window.addEventListener("pointerup", () => press(false), true);
  document.addEventListener("DOMContentLoaded", ensure);
  setInterval(ensure, 150);
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ channel: "chrome" });

async function makeSide(name, who) {
  const ctx = await browser.newContext({
    viewport: { width: W, height: H },
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    recordVideo: { dir: path.join(OUT, `raw-${name}`), size: { width: W, height: H } },
  });
  const startedAt = Date.now();
  await ctx.addInitScript(overlayScript, { who });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${name}] pageerror ${e.message}`));
  return { name, ctx, page, startedAt, x: W / 2, y: H / 2 };
}

/** 커서를 천천히 옮긴다 (눈에 보이게) */
async function moveTo(s, x, y, ms = 600) {
  const steps = Math.max(8, Math.round(ms / 16));
  const sx = s.x;
  const sy = s.y;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; // ease-in-out
    await s.page.mouse.move(sx + (x - sx) * e, sy + (y - sy) * e);
    await wait(16);
  }
  s.x = x;
  s.y = y;
}

async function center(locator) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  if (!b) throw new Error("요소가 보이지 않아요");
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

async function hover(s, locator, ms = 700) {
  const c = await center(locator);
  await moveTo(s, c.x, c.y, ms);
}

async function click(s, locator, ms = 700) {
  await hover(s, locator, ms);
  await wait(250);
  await s.page.mouse.down();
  await wait(90);
  await s.page.mouse.up();
}

async function caption(s, text) {
  await s.page.evaluate((t) => sessionStorage.setItem("__demo_caption", t), text).catch(() => {});
}

async function captionBoth(L, R, text) {
  await Promise.all([caption(L, text), caption(R, text)]);
}

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"], [data-skeleton]'), null, { timeout: 10_000 }).catch(() => {});
  await wait(500);
}

async function login(s, account, next) {
  await s.page.goto(`${BASE}/login?next=${encodeURIComponent(next)}`);
  await s.page.getByRole("button", { name: new RegExp(`^${account} · `) }).waitFor();
  return s.page.getByRole("button", { name: new RegExp(`^${account} · `) });
}

/** 부드럽게 스크롤 */
async function scrollBy(s, dy, ms = 1200) {
  await s.page.evaluate(([d, t]) => window.scrollBy({ top: d, behavior: t > 0 ? "smooth" : "auto" }), [dy, ms]);
  await wait(ms);
}

const L = await makeSide("left", "민지 · 팀장 화면");
const R = await makeSide("right", "도윤 화면");

// ── 준비 (나중에 잘라 낸다) ───────────────────────────
const minjiBtn = await login(L, "민지", `/teams/${TEAM}/tasks`);
await minjiBtn.click();
await L.page.waitForURL((u) => u.pathname === `/teams/${TEAM}/tasks`, { timeout: 30_000 });
await R.page.goto(`${BASE}/join/${INVITE}`);
await Promise.all([settle(L.page), settle(R.page)]);
await L.page.getByRole("heading", { name: "역할분담" }).waitFor();
await R.page.getByText("웹프 3조").first().waitFor();
await L.page.mouse.move(L.x, L.y);
await R.page.mouse.move(R.x, R.y);
await captionBoth(L, R, "① 초대 링크로 가입");
await wait(1200);
const mark = Date.now();
const scene = (n) => console.log(`${n} ${((Date.now() - mark) / 1000).toFixed(1)}초`);

// ── ① 초대 링크로 가입 ───────────────────────────────
scene("①");
await wait(1000);
await hover(R, R.page.getByText("웹프 3조").first(), 900);
await wait(1300);
await hover(R, R.page.getByRole("button", { name: /구글로 로그인하고 들어가기/ }), 900);
await wait(1300);
await caption(R, "① 가입하면 바로 팀 화면으로 (도윤 계정)");
const doyunBtn = await login(R, "도윤", `/teams/${TEAM}/tasks`);
await caption(R, "① 가입하면 바로 팀 화면으로 (도윤 계정)");
await wait(600);
await click(R, doyunBtn, 700);
await R.page.waitForURL((u) => u.pathname === `/teams/${TEAM}/tasks`, { timeout: 30_000 });
await settle(R.page);
await R.page.getByText("DB 구조 문서화").first().waitFor();
await wait(1000);

// ── ② 실시간 역할분담 ────────────────────────────────
scene("②");
await captionBoth(L, R, "② 실시간 역할분담, 왼쪽에서 옮기면 오른쪽도 바로");
await wait(1000);
const card = L.page.locator("article", { has: L.page.getByRole("link", { name: "DB 구조 문서화" }) });
const target = L.page.locator("article", { has: L.page.getByRole("link", { name: "로그인 화면 구현" }) });
const from = await center(card);
const to = await center(target);
await moveTo(L, from.x, from.y + 22, 800);
await wait(300);
await L.page.mouse.down();
await moveTo(L, from.x + 12, from.y + 30, 150);
await moveTo(L, to.x, to.y - 30, 1400);
await wait(400);
await L.page.mouse.up();
await wait(800);
// 드래그가 안 먹었으면 메뉴로 옮긴다
const inDoing = await L.page
  .locator("section", { has: L.page.getByRole("heading", { name: /진행 중/ }) })
  .getByRole("link", { name: "DB 구조 문서화" })
  .count();
if (inDoing === 0) {
  console.log("드래그 실패 → 메뉴로 옮김");
  await click(L, L.page.getByRole("button", { name: "“DB 구조 문서화” 메뉴" }));
  await wait(600);
  await click(L, L.page.getByRole("menuitem", { name: /진행 중/ }));
}
await wait(1800);
// 둘 다 카드를 연다 → 왼쪽이 의견을 남기면 오른쪽에 바로 보인다
await click(R, R.page.getByRole("link", { name: "DB 구조 문서화" }), 800);
await wait(400);
await click(L, L.page.getByRole("link", { name: "DB 구조 문서화" }), 800);
await Promise.all([settle(L.page), settle(R.page)]);
await wait(800);
const commentBox = L.page.getByLabel("의견 남기기");
await click(L, commentBox, 800);
await commentBox.pressSequentially("ERD 그림은 오늘 저녁까지 올릴게요!", { delay: 55 });
await wait(500);
await click(L, L.page.getByRole("button", { name: "의견 남기기" }), 600);
await wait(1200);
await R.page.getByText("ERD 그림은 오늘 저녁까지 올릴게요!").first().scrollIntoViewIfNeeded().catch(() => {});
await wait(1800);

// ── ③ 가능한 시간 칠하기 ─────────────────────────────
scene("③");
await captionBoth(L, R, "③ 되는 시간 칠하기, 겹치는 인원이 바로 바뀌어요");
await Promise.all([L.page.goto(`${BASE}/teams/${TEAM}/schedule`), R.page.goto(`${BASE}/teams/${TEAM}/schedule`)]);
await Promise.all([settle(L.page), settle(R.page)]);
await L.page.locator("[data-slot]").first().waitFor();
await R.page.locator("[data-slot]").first().waitFor();
await wait(1000);
await click(R, R.page.getByRole("button", { name: "내 시간 칠하기" }), 800);
await wait(1000);
const slots = await R.page.locator("[data-slot]").evaluateAll((els) => els.map((e) => e.getAttribute("data-slot")));
const days = [...new Set(slots.map((k) => k.slice(0, 10)))];
const paint = async (day, h1, h2) => {
  const a = await center(R.page.locator(`[data-slot="${days[day]}T${String(h1).padStart(2, "0")}"]`));
  const b = await center(R.page.locator(`[data-slot="${days[day]}T${String(h2).padStart(2, "0")}"]`));
  await moveTo(R, a.x, a.y, 800);
  await wait(200);
  await R.page.mouse.down();
  await moveTo(R, b.x, b.y, 700);
  await R.page.mouse.up();
};
await paint(3, 15, 16); // 4명 겹치던 칸 → 5명
await wait(1100);
await paint(1, 13, 14);
await wait(1100);
// 왼쪽(겹쳐 보기)에서 바뀐 칸을 가리킨다
await hover(L, L.page.locator(`[data-slot="${days[3]}T15"]`), 900);
await wait(2000);
// 확정은 팀장만: 왼쪽(민지)에는 "이 시간으로 확정" 버튼, 오른쪽(도윤)에는 "팀장이 확정해요" 안내만
await captionBoth(L, R, "③ 시간 확정은 팀장만 할 수 있어요");
await Promise.all([
  hover(L, L.page.getByRole("button", { name: "이 시간으로 확정" }).first(), 900),
  hover(R, R.page.getByText("팀장이 확정해요").first(), 900),
]);
await wait(3000);

// ── ④ 회의록 결정 사항 → 할 일 ────────────────────────
scene("④");
await captionBoth(L, R, "④ 회의에서 정한 일을 클릭 한 번에 할 일로");
await Promise.all([L.page.goto(`${BASE}/teams/${TEAM}/meetings/m4`), R.page.goto(`${BASE}/teams/${TEAM}/tasks`)]);
await Promise.all([settle(L.page), settle(R.page)]);
const decH = L.page.locator("#dec-h");
await decH.waitFor();
await L.page.evaluate(() => {
  const el = document.getElementById("dec-h");
  if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 120, behavior: "smooth" });
});
await wait(1200);
await click(L, L.page.getByRole("button", { name: "결정 사항 추가" }), 800);
await wait(500);
const decText = L.page.locator("#decision-text");
await decText.pressSequentially("발표 리허설 준비", { delay: 70 });
await wait(400);
await click(L, L.page.locator("#decision-assignee"), 600);
await L.page.locator("#decision-assignee").selectOption({ label: "도윤 (불참)" });
await wait(800);
await click(L, L.page.getByRole("button", { name: "추가", exact: true }), 600);
await wait(1500);
const newRow = L.page.locator("li", { hasText: "발표 리허설 준비" });
await click(L, newRow.getByRole("button", { name: "할 일로 만들기" }), 800);
await wait(1200);
await hover(L, newRow.getByText("수락 대기"), 700).catch(() => {});
await wait(1200);
await hover(R, R.page.getByRole("link", { name: "발표 리허설 준비" }), 1000).catch(() => {});
await wait(2000);

// ── ⑤ 경고 화면 ──────────────────────────────────────
scene("⑤");
await captionBoth(L, R, "⑤ 경고, 근거는 기록에서 자동으로 붙고 단계가 보여요");
await Promise.all([L.page.goto(`${BASE}/teams/${TEAM}/cases/c1`), R.page.goto(`${BASE}/teams/${TEAM}/cases/c1`)]);
await Promise.all([settle(L.page), settle(R.page)]);
await hover(L, L.page.getByText("기록에서 자동으로 붙은 근거").first(), 900);
await wait(1800);
await Promise.all([scrollBy(L, 420, 2000), scrollBy(R, 420, 2000)]);
await wait(2200);

// ── ⑥ 기여도 리포트 → 인쇄 ───────────────────────────
scene("⑥");
await captionBoth(L, R, "⑥ 기여도 리포트와 교수님 제출용 인쇄 화면");
await Promise.all([L.page.goto(`${BASE}/teams/${TEAM}/report`), R.page.goto(`${BASE}/teams/${TEAM}/report`)]);
await Promise.all([settle(L.page), settle(R.page)]);
await wait(1800);
await click(L, L.page.getByRole("link", { name: "교수님 제출용 PDF" }), 900);
await L.page.waitForURL((u) => u.pathname.endsWith("/report/print"));
await settle(L.page);
await L.page.getByRole("heading", { name: /기여도 리포트 · / }).waitFor();
await wait(1800);
await scrollBy(L, 320, 2000);
await wait(2500);
const end = Date.now();

// ── 저장 ─────────────────────────────────────────────
const lv = L.page.video();
const rv = R.page.video();
await L.ctx.close();
await R.ctx.close();
await browser.close();
renameSync(await lv.path(), path.join(OUT, "left.webm"));
renameSync(await rv.path(), path.join(OUT, "right.webm"));
const timing = { leftTrim: (mark - L.startedAt) / 1000, rightTrim: (mark - R.startedAt) / 1000, duration: (end - mark) / 1000 };
writeFileSync(path.join(OUT, "timing.json"), JSON.stringify(timing, null, 2));
console.log(JSON.stringify(timing));
