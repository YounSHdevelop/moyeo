// /api-docs — API 명세 (SSG, 6.4절). 명세 파일은 public/openapi.yaml, 보는 화면은 Swagger UI(swagger-ui-dist, 자체 호스팅)
import type { Metadata } from "next";
import { FileCode2, KeyRound } from "lucide-react";
import { SwaggerViewer } from "./SwaggerViewer";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "API 명세",
  description: "모여 서버 API (OpenAPI 3.1) — 팀 · 초대 · 투표 · 경고 사건",
};

const TOKEN_CURL = `curl -s -X POST \\
  "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key" \\
  -H "Content-Type: application/json" \\
  -d '{"email":"minji@test.dev","password":"moyeo1234","returnSecureToken":true}'`;

export default function ApiDocsPage() {
  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <p className={styles.eyebrow}>OpenAPI 3.1</p>
        <h1 className={styles.title}>모여 API 명세</h1>
        <p className={styles.lead}>
          팀 가입 · 투표 집계 · 경고 사건처럼 여럿이 얽혀 공정성이 필요한 작업만 서버 API가 맡아요. 성공하면 <code>{"{ data }"}</code>, 실패하면{" "}
          <code>{"{ error: { code, message } }"}</code>로 답해요.
        </p>
        <a className={styles.download} href="/openapi.yaml" download>
          <FileCode2 size={16} aria-hidden="true" />
          openapi.yaml 내려받기
        </a>
      </header>

      <section className={styles.auth} aria-labelledby="auth-title">
        <h2 id="auth-title" className={styles.authTitle}>
          <KeyRound size={18} aria-hidden="true" />
          인증 방법
        </h2>
        <p>
          공개 엔드포인트(<code>/health</code>, <code>/invites/{"{code}"}</code>, 에뮬레이터 전용 <code>/dev/seed</code>)를 빼면 모두{" "}
          <code>Authorization: Bearer &lt;Firebase ID 토큰&gt;</code> 헤더가 필요해요. 토큰은 1시간 동안 유효해요.
        </p>
        <ol className={styles.steps}>
          <li>
            에뮬레이터를 켜고(<code>npx firebase-tools@15 emulators:start --only auth,firestore</code>) <code>POST /api/dev/seed</code>로 예시 데이터와
            테스트 계정을 넣어요.
          </li>
          <li>
            테스트 계정(<code>minji · seojun · haeun · doyun · me @test.dev</code>, 비밀번호 <code>moyeo1234</code>)으로 Auth 에뮬레이터에 로그인해{" "}
            <code>idToken</code>을 받아요.
            <pre className={styles.code}>
              <code>{TOKEN_CURL}</code>
            </pre>
            앱에 로그인한 상태라면 개발자 도구 네트워크 탭에서 <code>/api</code> 요청의 <code>Authorization</code> 헤더 값을 복사해도 돼요.
          </li>
          <li>
            아래 <strong>Authorize</strong> 버튼에 토큰만 붙여 넣으면 <strong>Try it out</strong>으로 바로 요청을 보낼 수 있어요.
          </li>
        </ol>
      </section>

      <SwaggerViewer url="/openapi.yaml" />
    </div>
  );
}
