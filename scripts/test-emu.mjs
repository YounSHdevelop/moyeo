// 에뮬레이터(테스트 전용 포트 9199 · 8180)를 띄워 vitest를 돌린다.
// Windows에서는 emulators:exec가 끝나도 Firestore 에뮬레이터(java)가 남는 경우가 있어,
// 끝난 뒤 "테스트 포트 8180"으로 뜬 에뮬레이터만 정리한다 (개발용 8080 에뮬레이터는 건드리지 않는다).
import { execSync, spawnSync } from "node:child_process";

const args = process.argv.slice(2).join(" ");
const cmd = `npx -y firebase-tools@15 emulators:exec --config firebase.test.json --only auth,firestore --project demo-moyeo "vitest run ${args}"`;
const result = spawnSync(cmd, { stdio: "inherit", shell: true });

if (process.platform === "win32") {
  try {
    execSync(
      `powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name='java.exe'\\" | Where-Object { $_.CommandLine -like '*cloud-firestore-emulator*' -and $_.CommandLine -like '*--port 8180*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"`,
      { stdio: "ignore" },
    );
  } catch {
    // 정리할 것이 없으면 그대로
  }
}
process.exit(result.status ?? 1);
