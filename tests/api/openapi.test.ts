// public/openapi.yaml ↔ 실제 코드 대조 (8.6 "명세와 구현이 어긋나지 않게").
// 에뮬레이터 없이 돈다: 파일을 읽어 비교만 한다.
//   (a) src/app/api/**/route.ts 의 경로 · 메서드와 명세가 1:1 (빠진 것 · 남는 것 0)
//   (b) 명세의 예시 요청 본문 · 쿼리 · 성공 응답이 x-zod-* 로 적어 둔 zod 스키마(src/domain/schemas.ts)를 통과
//   (c) 오류 예시의 코드 · HTTP 상태 · 문구가 오류 표(src/domain/errors.ts)와 같음
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { z } from "zod";
import { ERROR_CODES, isErrorCode } from "@/domain/errors";
import * as schemas from "@/domain/schemas";

const ROOT = path.resolve(__dirname, "../..");
const API_DIR = path.join(ROOT, "src/app/api");
const METHODS = ["get", "post", "put", "patch", "delete"] as const;
type Method = (typeof METHODS)[number];

interface Example {
  summary?: string;
  value: unknown;
}
interface MediaType {
  schema?: unknown;
  example?: unknown;
  examples?: Record<string, Example>;
}
interface ResponseObject {
  $ref?: string;
  description?: string;
  content?: Record<string, MediaType>;
}
interface Operation {
  operationId: string;
  summary: string;
  security: Array<Record<string, string[]>>;
  requestBody?: { content: Record<string, MediaType> };
  responses: Record<string, ResponseObject>;
  "x-zod-request"?: string;
  "x-zod-response"?: string;
  "x-zod-query"?: string;
  "x-query-example"?: Record<string, string>;
}
interface Spec {
  openapi: string;
  paths: Record<string, Partial<Record<Method, Operation>>>;
  components: { responses: Record<string, ResponseObject>; schemas: Record<string, unknown> };
}

const spec = parse(readFileSync(path.join(ROOT, "public/openapi.yaml"), "utf8")) as Spec;

/* ── 실제 라우트 목록 ───────────────────────────────── */

interface RouteFile {
  key: string; // "post /teams/{teamId}/votes"
  file: string;
  source: string;
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return walk(full);
    return e.name === "route.ts" ? [full] : [];
  });
}

const routes: RouteFile[] = walk(API_DIR).flatMap((file) => {
  const rel = path.relative(API_DIR, path.dirname(file)).split(path.sep).join("/");
  const apiPath = "/" + rel.replace(/\[([^\]]+)\]/g, "{$1}");
  const source = readFileSync(file, "utf8");
  const methods = [...source.matchAll(/export\s+(?:const|async\s+function|function)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1].toLowerCase());
  return methods.map((m) => ({ key: `${m} ${apiPath}`, file, source }));
});

const operations: Array<{ key: string; op: Operation }> = Object.entries(spec.paths).flatMap(([p, item]) =>
  METHODS.filter((m) => item[m]).map((m) => ({ key: `${m} ${p}`, op: item[m] as Operation })),
);

/* ── 도우미 ─────────────────────────────────────────── */

const zodByName = schemas as unknown as Record<string, unknown>;
function zodSchema(name: string | undefined): z.ZodType {
  expect(name, "x-zod-* 이름이 비어 있음").toBeTruthy();
  const s = zodByName[name as string];
  expect(s && typeof (s as z.ZodType).safeParse === "function", `schemas.ts에 ${name} 스키마가 없음`).toBe(true);
  return s as z.ZodType;
}

function expectPasses(schema: z.ZodType, value: unknown, label: string) {
  const r = schema.safeParse(value);
  expect(r.success, `${label}: ${r.success ? "" : JSON.stringify(r.error.issues)}`).toBe(true);
}

function resolveResponse(r: ResponseObject): ResponseObject {
  if (!r.$ref) return r;
  const name = r.$ref.replace("#/components/responses/", "");
  const found = spec.components.responses[name];
  expect(found, `없는 응답 참조 ${r.$ref}`).toBeTruthy();
  return found;
}

function examplesOf(media: MediaType | undefined): Example[] {
  if (!media) return [];
  const list: Example[] = [];
  if (media.example !== undefined) list.push({ value: media.example });
  if (media.examples) list.push(...Object.values(media.examples));
  return list;
}

/* ── 테스트 ─────────────────────────────────────────── */

describe("OpenAPI 명세 ↔ 라우트 (a)", () => {
  it("OpenAPI 3.1 문서다", () => {
    expect(spec.openapi).toBe("3.1.0");
  });

  it("route.ts가 하나 이상 있고 명세에도 엔드포인트가 있다", () => {
    expect(routes.length).toBeGreaterThanOrEqual(29);
    expect(operations.length).toBeGreaterThanOrEqual(29);
  });

  it("실제 라우트의 경로 · 메서드가 모두 명세에 있다 (빠진 것 0)", () => {
    const documented = new Set(operations.map((o) => o.key));
    const missing = routes.map((r) => r.key).filter((k) => !documented.has(k));
    expect(missing).toEqual([]);
  });

  it("명세의 경로 · 메서드가 모두 실제 라우트에 있다 (남는 것 0)", () => {
    const real = new Set(routes.map((r) => r.key));
    const extra = operations.map((o) => o.key).filter((k) => !real.has(k));
    expect(extra).toEqual([]);
  });

  it("operationId가 겹치지 않는다", () => {
    const ids = operations.map((o) => o.op.operationId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("인증 표시(security)가 코드와 같다 — requireUser()를 부르는 라우트만 bearerAuth", () => {
    for (const r of routes) {
      const op = operations.find((o) => o.key === r.key)?.op;
      if (!op) continue;
      // 한 파일에 메서드가 둘이어도 둘 다 requireUser를 쓰거나 둘 다 안 쓴다
      const authed = /requireUser\(/.test(r.source);
      const documented = op.security.some((s) => "bearerAuth" in s);
      expect(documented, `${r.key} security`).toBe(authed);
      // 인증이 필요한 엔드포인트는 401을 적어 둔다
      if (authed) expect(op.responses["401"], `${r.key} 401`).toBeTruthy();
    }
  });

  it("본문을 읽는 라우트(parseBody)만 requestBody가 있고, 쿼리를 검증하는 라우트는 x-zod-query가 있다", () => {
    for (const r of routes) {
      const op = operations.find((o) => o.key === r.key)?.op;
      if (!op) continue;
      // 이 파일에서 이 메서드 핸들러 부분만 잘라 본다
      const method = r.key.split(" ")[0].toUpperCase();
      const start = r.source.indexOf(`export const ${method}`);
      const next = r.source.slice(start + 1).search(/export const (GET|POST|PUT|PATCH|DELETE)\b/);
      const body = next < 0 ? r.source.slice(start) : r.source.slice(start, start + 1 + next);
      expect(Boolean(op.requestBody), `${r.key} requestBody`).toBe(/parseBody\(/.test(body));
      expect(Boolean(op["x-zod-query"]), `${r.key} x-zod-query`).toBe(/validate\(\w+,\s*Object\.fromEntries/.test(body));
      // 코드가 쓰는 스키마 이름과 명세의 x-zod 이름이 같다
      const used = body.match(/parseBody\(req,\s*(\w+)\)/)?.[1];
      if (used) expect(op["x-zod-request"], `${r.key} x-zod-request`).toBe(used);
      const usedQuery = body.match(/validate\((\w+),\s*Object\.fromEntries/)?.[1];
      if (usedQuery) expect(op["x-zod-query"], `${r.key} x-zod-query`).toBe(usedQuery);
    }
  });

  it("성공 상태 코드가 코드의 ok(…, status)와 같다", () => {
    for (const r of routes) {
      const op = operations.find((o) => o.key === r.key)?.op;
      if (!op) continue;
      const method = r.key.split(" ")[0].toUpperCase();
      const start = r.source.indexOf(`export const ${method}`);
      const next = r.source.slice(start + 1).search(/export const (GET|POST|PUT|PATCH|DELETE)\b/);
      const body = next < 0 ? r.source.slice(start) : r.source.slice(start, start + 1 + next);
      const success = Object.keys(op.responses).filter((s) => s.startsWith("2"));
      if (/,\s*201\)/.test(body) && !/\?\s*201\s*:\s*200/.test(body)) expect(success, r.key).toEqual(["201"]);
      else if (/\?\s*201\s*:\s*200/.test(body)) expect(success.sort(), r.key).toEqual(["200", "201"]);
      else expect(success, r.key).toEqual(["200"]);
    }
  });
});

describe("예시 ↔ zod 스키마 (b)", () => {
  it.each(operations.filter((o) => o.op.requestBody).map((o) => [o.key, o.op] as const))("%s 요청 본문 예시가 zod를 통과한다", (key, op) => {
    const schema = zodSchema(op["x-zod-request"]);
    const examples = examplesOf(op.requestBody?.content["application/json"]);
    expect(examples.length, `${key}: 요청 예시가 없음`).toBeGreaterThan(0);
    for (const ex of examples) expectPasses(schema, ex.value, key);
  });

  it.each(operations.filter((o) => o.op["x-zod-query"]).map((o) => [o.key, o.op] as const))("%s 쿼리 예시가 zod를 통과한다", (key, op) => {
    expectPasses(zodSchema(op["x-zod-query"]), op["x-query-example"], key);
  });

  it("dev/seed를 뺀 모든 엔드포인트가 x-zod-response를 적어 둔다", () => {
    const without = operations.filter((o) => !o.op["x-zod-response"]).map((o) => o.key);
    expect(without).toEqual(["post /dev/seed"]);
  });

  it.each(operations.filter((o) => o.op["x-zod-response"]).map((o) => [o.key, o.op] as const))("%s 성공 응답 예시의 data가 zod를 통과한다", (key, op) => {
    const schema = zodSchema(op["x-zod-response"]);
    const successes = Object.entries(op.responses).filter(([s]) => s.startsWith("2"));
    expect(successes.length).toBeGreaterThan(0);
    for (const [status, r] of successes) {
      const examples = examplesOf(resolveResponse(r).content?.["application/json"]);
      expect(examples.length, `${key} ${status}: 예시가 없음`).toBeGreaterThan(0);
      for (const ex of examples) {
        const wrapped = ex.value as { data?: unknown };
        expect(wrapped && "data" in wrapped, `${key} ${status}: { data } 형식이 아님`).toBe(true);
        expectPasses(schema, wrapped.data, `${key} ${status}`);
      }
    }
  });
});

describe("오류 예시 ↔ 오류 표 (c)", () => {
  it("모든 오류 예시의 코드 · 상태 · 문구가 errors.ts와 같다", () => {
    const problems: string[] = [];
    for (const { key, op } of operations) {
      for (const [status, raw] of Object.entries(op.responses)) {
        if (status.startsWith("2")) continue;
        const r = resolveResponse(raw);
        const examples = examplesOf(r.content?.["application/json"]);
        if (examples.length === 0) problems.push(`${key} ${status}: 오류 예시가 없음`);
        for (const ex of examples) {
          const err = (ex.value as { error?: { code?: unknown; message?: unknown; fields?: unknown } }).error;
          if (!err || !isErrorCode(err.code)) {
            problems.push(`${key} ${status}: 모르는 코드 ${String(err?.code)}`);
            continue;
          }
          const def = ERROR_CODES[err.code];
          if (String(def.status) !== status) problems.push(`${key}: ${err.code}는 ${def.status}인데 ${status}에 있음`);
          if (err.message !== def.message) problems.push(`${key} ${status} ${err.code}: 문구가 오류 표와 다름`);
          if (err.fields !== undefined && err.code !== "VALIDATION_FAILED") problems.push(`${key}: fields는 422 VALIDATION_FAILED에만`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("공통 오류 스키마의 code 목록이 서버가 낼 수 있는 코드 전부다 (브라우저 전용 NETWORK 제외)", () => {
    const errorSchema = spec.components.schemas.Error as {
      properties: { error: { properties: { code: { enum: string[] } } } };
    };
    const documented = [...errorSchema.properties.error.properties.code.enum].sort();
    const expected = Object.keys(ERROR_CODES)
      .filter((c) => c !== "NETWORK")
      .sort();
    expect(documented).toEqual(expected);
  });

  it("$ref가 모두 실제로 있는 구성 요소를 가리킨다", () => {
    const text = readFileSync(path.join(ROOT, "public/openapi.yaml"), "utf8");
    const refs = [...text.matchAll(/\$ref: "#\/components\/(\w+)\/(\w+)"/g)];
    expect(refs.length).toBeGreaterThan(0);
    const components = spec.components as unknown as Record<string, Record<string, unknown>>;
    const broken = refs.filter(([, kind, name]) => !components[kind]?.[name]).map((m) => m[0]);
    expect(broken).toEqual([]);
  });
});
