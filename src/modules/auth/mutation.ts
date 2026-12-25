import { access, type Actor } from "./auth.service";
import { changed } from "@/infrastructure/realtime/events";
import type { TransactionSql } from "postgres";
export async function mutation<T>(
  header: string | undefined,
  action: string,
  topic: string,
  run: (tx: TransactionSql, a: Actor) => Promise<T>,
) {
  const context: { actor?: Actor } = {};
  const result = await access(header, action, (tx, a) => {
    context.actor = a;
    return run(tx, a);
  });
  if (context.actor && result !== false) void changed(context.actor, topic);
  return result;
}
