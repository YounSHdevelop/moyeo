// 사건 · 리포트 스크린샷용 예시 기록 넣기 (scripts/screens-cases.mjs가 부른다). npm test에는 포함되지 않는다.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export default defineConfig({
  root,
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
      "server-only": path.resolve(root, "tests/stubs/server-only.ts"),
    },
  },
  test: { environment: "node", include: ["scripts/screens-cases/fixtures.run.ts"], testTimeout: 60_000 },
});
