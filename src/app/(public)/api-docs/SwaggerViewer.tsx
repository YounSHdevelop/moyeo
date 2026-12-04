"use client";
// Swagger UI를 브라우저에서만 그린다. 외부 CDN 없이 npm의 swagger-ui-dist를 같은 도메인에서 보낸다 (CSP default-src 'self', 9.2절)
import "swagger-ui-dist/swagger-ui.css";
import { useEffect, useRef, useState } from "react";
import styles from "./page.module.css";

type Status = "loading" | "ready" | "error";

export function SwaggerViewer({ url }: { url: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>("loading");

  useEffect(() => {
    let cancelled = false;
    import("swagger-ui-dist/swagger-ui-es-bundle.js")
      .then((mod) => {
        if (cancelled || !ref.current) return;
        const SwaggerUI = (mod as { default?: SwaggerUIFactory }).default ?? (mod as unknown as SwaggerUIFactory);
        SwaggerUI({
          domNode: ref.current,
          url,
          deepLinking: true,
          docExpansion: "list",
          defaultModelsExpandDepth: 0,
          displayRequestDuration: true,
          persistAuthorization: false,
          tryItOutEnabled: false,
          onComplete: () => {
            if (!cancelled) setStatus("ready");
          },
        });
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  return (
    <section className={styles.viewer} aria-label="API 엔드포인트 목록" aria-busy={status === "loading"}>
      {status === "loading" && (
        <p className={styles.state} role="status">
          명세를 불러오고 있어요…
        </p>
      )}
      {status === "error" && (
        <p className={styles.state} role="alert">
          명세 화면을 불러오지 못했어요. <a href={url}>openapi.yaml</a>을 직접 열어 볼 수 있어요.
        </p>
      )}
      <div ref={ref} />
    </section>
  );
}
