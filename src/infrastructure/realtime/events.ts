import { RedisClient } from "bun";
import { account } from "@/modules/auth/auth.service";
import { Elysia } from "elysia";

type Profile = NonNullable<Awaited<ReturnType<typeof account>>>;
type Client = {
  header: string;
  profile: Profile;
  send: (value: string) => void;
  close: () => void;
};
const sockets = new Map<string, Client>();
const channel = "baresto:v2:invalidate";
const url = process.env.REDIS_URL;
const publisher = url ? new RedisClient(url) : null;
const subscriber = url ? new RedisClient(url) : null;
const seen = new Set<string>();
const scope = (p: Profile) =>
  [p.restaurantId, p.branchId, p.employee, p.role].join("/");
const operating = (p: Profile | null): p is Profile =>
  !!p && p.status === "ACTIVE" && !!p.branchId && p.setup && !p.temporary;
async function valid(c: Client) {
  const p = await account(c.header).catch(() => null);
  if (!operating(p) || scope(p) !== scope(c.profile)) {
    c.close();
    return false;
  }
  return true;
}
type Event = { restaurant: string; branch: string; id: string; topic: string };
async function deliver(event: Event) {
  if (seen.has(event.id)) return;
  seen.add(event.id);
  if (seen.size > 2048) seen.delete(seen.values().next().value!);
  for (const c of sockets.values()) {
    if (
      c.profile.restaurantId !== event.restaurant ||
      c.profile.branchId !== event.branch
    )
      continue;
    if (
      event.topic === "payments" &&
      !["admin", "manager", "cashier", "waiter"].includes(c.profile.role)
    )
      continue;
    if (await valid(c))
      c.send(
        JSON.stringify({
          id: event.id,
          topic:
            event.topic === "payments" && c.profile.role === "waiter"
              ? "service"
              : event.topic,
        }),
      );
  }
}
export async function subscribe() {
  if (!subscriber) return;
  await subscriber.subscribe(channel, (message) => {
    try {
      void deliver(JSON.parse(message));
    } catch {
      console.warn("Invalid event");
    }
  });
}
export async function changed(
  a: { restaurant: string; branch: string | null },
  topic: string,
) {
  if (!a.branch) return;
  const event = {
    restaurant: a.restaurant,
    branch: a.branch,
    id: crypto.randomUUID(),
    topic,
  };
  void deliver(event);
  if (publisher)
    await publisher
      .publish(channel, JSON.stringify(event))
      .catch(() => console.warn("Event delivery delayed"));
}
setInterval(() => {
  for (const c of sockets.values()) void valid(c);
}, 10000).unref();
export const live = new Elysia().ws("/events", {
  open(ws) {
    const limit = setTimeout(() => {
      if (!sockets.has(ws.id)) ws.close(4401);
    }, 5000);
    limit.unref();
  },
  async message(ws, message) {
    if (sockets.has(ws.id)) {
      ws.close(4400);
      return;
    }
    const token = (message as { token?: unknown })?.token;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
      ws.close(4401);
      return;
    }
    const header = "Bearer " + token;
    const profile = await account(header).catch(() => null);
    if (!operating(profile) || ws.readyState !== 1) {
      ws.close(4401);
      return;
    }
    sockets.set(ws.id, {
      header,
      profile,
      send: (value) => ws.send(value),
      close: () => ws.close(4401),
    });
    ws.send(JSON.stringify({ topic: "connected", id: crypto.randomUUID() }));
  },
  close(ws) {
    sockets.delete(ws.id);
  },
});
