import { catalogData } from "../src/modules/catalog/catalog.model";
import { layout } from "../src/modules/layout/layout.model";
import { settings } from "../src/modules/settings/settings.model";
import { z } from "zod";
process.env.DATABASE_URL ??= "postgres://localhost/contracts";
const { app } = await import("../src/app/app");
const str = z.string(),
  nullable = str.nullable(),
  bool = z.boolean(),
  num = z.number(),
  ok = z.object({ ok: bool }),
  id = z.object({ id: str });
const actor = z.object({
  employee: str,
  owner: bool,
  restaurant: str,
  restaurantId: str,
  slug: str,
  logo: str,
  qr: str,
  pan: str,
  color: str,
  branch: nullable,
  branchId: nullable,
  role: z.enum(["admin", "manager", "kitchen", "waiter", "cashier"]),
  username: str,
  status: z.enum(["PENDING", "ACTIVE", "SUSPENDED"]),
  setup: bool,
  temporary: bool,
});
const session = actor.extend({ token: str, refresh: str, expires: num });
const payment = z.object({ amount: str, method: str, reference: str });
const option = id.extend({ name: str, price: str });
const responses: Record<string, z.ZodType> = {
  "GET brand/:slug": id.extend({ name: str, logo: str, color: str }),
  "GET dining": z.object({
    branch: z.array(id.extend({ name: str })),
    floor: z.array(id.extend({ name: str, parent: str })),
    room: z.array(id.extend({ name: str, parent: str })),
    table: z.array(
      id.extend({ name: str, parent: str, room: nullable, capacity: num }),
    ),
    menu: z.array(id.extend({ name: str })),
    category: z.array(id.extend({ name: str, parent: str })),
    dish: z.array(
      id.extend({
        name: str,
        parent: str,
        price: str,
        station: str,
        available: bool,
      }),
    ),
    profile: z.array(
      id.extend({ name: str, logo: str, qr: str, color: str, pan: str }),
    ),
  }),
  "POST dining": ok,
  "GET catalog": catalogData,
  "POST catalog": id,
  "GET layout": layout,
  "POST layout": id,
  "GET settings": settings,
  "POST settings": ok,
  "POST account/branch": ok,
  "GET notices": z.array(id.extend({ event: str, message: str, created: str })),
  "POST notices/:id/dismiss": ok,
  "POST browser/session": session.omit({ refresh: true }),
  "POST browser/refresh": session.omit({ refresh: true }),
  "DELETE browser/session": ok,
  "POST team": id,
  "GET team": z.object({
    branches: z.array(
      id.extend({ name: str, address: str, phone: str, revision: str }),
    ),
    staff: z.array(
      id.extend({
        username: str,
        role: actor.shape.role,
        branch: nullable,
        version: num,
        active: bool,
        temporary: bool,
      }),
    ),
    more: bool,
  }),
  "GET platform/activity": z.object({
    usage: z.object({ checked: str, sessions: num, employees: num }),
    events: z.array(
      id.extend({
        username: str,
        action: str,
        reason: str,
        created: str,
        slug: nullable,
      }),
    ),
  }),
  "POST platform/session": ok,
  "DELETE platform/session": ok,
  "POST platform/restaurants": id,
  "POST platform/restaurants/:id": ok,
  "GET platform/restaurants": z.object({
    counts: z.object({ total: num, active: num, pending: num, suspended: num }),
    more: bool,
    rows: z.array(
      id.extend({
        slug: str,
        name: str,
        status: actor.shape.status,
        setup: bool,
        branches: num,
        staff: num,
      }),
    ),
  }),
  "GET platform/restaurants/:id": z.object({
    profile: z.object({
      name: str,
      address: str,
      email: str,
      phone: str,
      pan: str,
      legal_name: str,
      status: actor.shape.status,
      slug: str,
      setup: bool,
    }),
    branches: z.array(id.extend({ name: str })),
    staff: z.array(id.extend({ username: str, role: str, branch: nullable })),
    audit: z.array(
      z.object({ username: str, action: str, reason: str, created: str }),
    ),
  }),
  "POST setup": ok,
  "GET health": z.object({ ready: bool }),
  "POST session": session,
  "POST session/refresh": session,
  "DELETE session": ok,
  "GET account": actor,
  "POST account/password": ok,
  "GET account/devices": z.array(
    id.extend({ device: str, created: str, expires: str, current: bool }),
  ),
  "DELETE account/devices/:id": ok,
  "POST tables": ok,
  "GET tables": z.array(
    id.extend({
      label: str,
      floorId: str,
      floorName: str,
      shape: str,
      x: num.nullable(),
      y: num.nullable(),
      w: num,
      h: num,
      floor: str,
      capacity: num,
      status: str,
      session: nullable,
      checkout: bool,
      bill: nullable,
      covers: num.nullable(),
      billable: nullable,
      ordered: bool,
      bookings: z.array(
        id.extend({
          customer: str,
          guests: num,
          starts: str,
          ends: str,
          active: bool,
        }),
      ),
    }),
  ),
  "GET menu": z.array(
    id.extend({
      name: str,
      price: str,
      category: str,
      groups: z.array(
        z.object({ name: str, min: num, max: num, options: z.array(option) }),
      ),
    }),
  ),
  "GET orders": z.array(
    id.extend({
      kind: str,
      placed: str,
      tableId: nullable,
      bill: nullable,
      status: str,
      priority: bool,
      notes: str,
      session: nullable,
      destination: str,
      items: z.array(
        id.extend({ name: str, quantity: num, status: str, notes: str }),
      ),
    }),
  ),
  "POST orders": id,
  "POST items/serve": ok,
  "POST items/:id/serve": ok,
  "POST checkout": id,
  "POST checkout/undo": ok,
  "POST kitchen": ok,
  "GET bills": z.array(
    id.extend({
      number: str,
      destination: str,
      subtotal: str,
      tax: str,
      discount: str,
      total: str,
      balance: str,
      paid_at: nullable,
      receipt: z.object({
        restaurant: str,
        branch: str,
        business: str,
        address: str,
        pan: str,
        lines: z.array(
          z.object({
            name: str,
            quantity: num,
            total: str,
            options: z.array(option),
          }),
        ),
        payments: z.array(payment).optional(),
      }),
    }),
  ),
  "GET payments/:request": payment.extend({ id: str, paid: bool }),
  "POST payments": id.extend({ paid: bool }),
  "GET kitchen": z.array(
    id.extend({
      orderNote: str,
      ticket: str,
      session: nullable,
      station: str,
      minutes: num,
      quantity: num,
      notes: str,
      modifiers: z.array(str),
      dish: str,
      destination: str,
      priority: bool,
      status: z.enum(["pending", "preparing"]),
    }),
  ),
  "POST kitchen/:id": ok,
};
function schema(t: z.ZodType) {
  const { $schema, ...rest } = z.toJSONSchema(t, {
    io: "input",
    unrepresentable: "throw",
  });
  return rest;
}
const paths: Record<string, Record<string, unknown>> = {};
for (const route of app.routes) {
  const { path, method, hooks } = route;
  if (path.endsWith("/events")) continue;
  const name = method + " " + path.slice("/api/v2/".length);
  if (!responses[name]) throw Error("Missing response " + name);
  const endpoint = path.replace(/:(\w+)/g, "{$1}");
  const parameters = [];
  for (const source of ["params", "query"] as const) {
    if (!hooks[source]) continue;
    const model = schema(hooks[source] as z.ZodType);
    for (const [key, value] of Object.entries(model.properties ?? {}))
      parameters.push({
        name: key,
        in: source === "params" ? "path" : "query",
        required: model.required?.includes(key) ?? false,
        schema: value,
      });
  }
  const json = (t: z.ZodType) => ({
    "application/json": { schema: schema(t) },
  });
  (paths[endpoint] ??= {})[method.toLowerCase()] = {
    security: [
      "POST platform/session",
      "POST browser/session",
      "GET health",
      "GET brand/:slug",
      "POST session",
      "POST session/refresh",
    ].includes(name)
      ? []
      : path.startsWith("/api/v2/browser/")
        ? [{ browserCookie: [] }]
        : path.startsWith("/api/v2/platform/")
          ? [{ platformCookie: [] }]
          : [{ bearer: [] }],
    parameters,
    requestBody: hooks.body
      ? { required: true, content: json(hooks.body as z.ZodType) }
      : undefined,
    responses: {
      200: { description: "Success", content: json(responses[name]) },
      400: { description: "Validation failed" },
      401: { description: "Session unavailable" },
      403: { description: "Permission denied" },
      409: { description: "State changed" },
      429: { description: "Rate limited" },
    },
  };
}
await Bun.write(
  "docs/openapi-v2.json",
  JSON.stringify(
    {
      openapi: "3.1.0",
      info: { title: "Baresto operations", version: "2.0.0" },
      components: {
        securitySchemes: {
          browserCookie: {
            type: "apiKey",
            in: "cookie",
            name: "baresto_refresh",
          },
          platformCookie: {
            type: "apiKey",
            in: "cookie",
            name: "baresto_platform",
          },
          bearer: { type: "http", scheme: "bearer" },
        },
      },
      paths,
    },
    null,
    2,
  ) + "\n",
);
