import { sql } from "../src/infrastructure/database/database.client";
import { test, expect } from "bun:test";
import { app } from "../src/app/app";
import { call } from "./request";
test("origin checks, cookie rotation and logout", async () => {
  if (
    !/^baresto_[0-9]+_[0-9]+_test$/.test(
      (await sql`select current_database() db`)[0].db,
    )
  )
    throw Error("Use tests/run.sh");
  const origin = (process.env.RESTAURANT_ORIGIN =
    "https://restaurant.example.test");
  const send = (path: string, cookie = "", from = origin, method = "POST") =>
    app.handle(
      new Request("https://restaurant.example.test/api/v2/browser/" + path, {
        method,
        headers: { origin: from, cookie, "content-type": "application/json" },
        body:
          method === "POST"
            ? JSON.stringify(
                path === "session"
                  ? {
                      restaurant: "  Lakeside   GRILL  ",
                      username: "admin",
                      password: "kitchen1234",
                    }
                  : {},
              )
            : undefined,
      }),
    );
  const login = await send("session");
  expect(login.status).toBe(200);
  expect((await login.json()).refresh).toBeUndefined();
  const key = login.headers.get("set-cookie")!;
  expect(key).toContain("Secure");
  expect(key).toContain("HttpOnly");
  expect((await send("refresh", key, "https://other.example")).status).toBe(
    403,
  );
  const rotated = await send("refresh", key);
  expect(rotated.status).toBe(200);
  expect((await send("refresh", key)).status).toBe(401);
  const token = (await rotated.json()).token;
  expect((await call("account", token)).status).toBe(200);
  expect(
    (
      await send(
        "session",
        rotated.headers.get("set-cookie")!,
        origin,
        "DELETE",
      )
    ).status,
  ).toBe(200);
  expect((await call("account", token)).status).toBe(401);
}, 20000);
