// swagger-ui-dist에는 타입이 없어 쓰는 부분만 선언한다
interface SwaggerUIOptions {
  domNode: HTMLElement;
  url: string;
  deepLinking?: boolean;
  docExpansion?: "list" | "full" | "none";
  defaultModelsExpandDepth?: number;
  displayRequestDuration?: boolean;
  persistAuthorization?: boolean;
  tryItOutEnabled?: boolean;
  onComplete?: () => void;
}

type SwaggerUIFactory = (options: SwaggerUIOptions) => unknown;

declare module "swagger-ui-dist/swagger-ui-es-bundle.js" {
  const SwaggerUI: SwaggerUIFactory;
  export default SwaggerUI;
}

declare module "swagger-ui-dist/swagger-ui.css";
