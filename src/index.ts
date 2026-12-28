import { apiDocs, openApi } from "./app/docs";
import { subscribe } from "@/infrastructure/realtime/events";
import { app } from "@/app/app";
import { env } from "@/app/config/env";
await subscribe();
if (process.env.NODE_ENV !== "production") {
  app.get(
    "/",
    () =>
      new Response(null, {
        status: 302,
        headers: { location: "/api/v2/docs" },
      }),
  );
  app.get("/docs", apiDocs).get("/openapi.json", openApi);
}
app.listen({ hostname: env.HOST, port: env.PORT, maxRequestBodySize: 1048576 });
console.log(`API health check: ${app.server!.url.origin}/api/v2/health`);
