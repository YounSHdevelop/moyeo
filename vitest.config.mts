import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
      // server-only는 Next 묶음에서만 의미가 있다. 테스트(node)에서는 빈 모듈로
      "server-only": path.resolve(root, "tests/stubs/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // API 테스트는 같은 에뮬레이터를 쓰므로 파일을 차례로 돌린다
    fileParallelism: false,
  },
});
