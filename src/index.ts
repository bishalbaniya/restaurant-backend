import { subscribe } from "@/infrastructure/realtime/events";
import { app } from "@/app/app";
import { env } from "@/app/config/env";
await subscribe();
app.listen({ hostname: env.HOST, port: env.PORT, maxRequestBodySize: 1048576 });
