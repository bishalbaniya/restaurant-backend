import { checkRestaurantName } from "../auth/restaurant-name";
import { Elysia } from "elysia";
import { z } from "zod";
import type { TransactionSql } from "postgres";
import { access, Denied, type Actor } from "../auth/auth.service";
import { owner } from "./team.service";
import { Conflict, id } from "../orders/order.model";
import { sql } from "@/infrastructure/database/database.client";

const name = z.string().trim().min(1).max(100);
const image = z.union([
  z.literal(""),
  z.url({ protocol: /^https$/ }).max(2048),
]);
const entry = { id: id.optional(), name };
const body = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("profile"),
    name: z.string().trim().min(1).max(200),
    pan: z.string().trim().max(40),
    logo: image,
    qr: image,
    color: z.enum(["#17634e", "#963f27", "#754325", "#384e70"]),
  }),
  z.strictObject({ kind: z.literal("floor"), ...entry, parent: id }),
  z.strictObject({ kind: z.literal("room"), ...entry, parent: id }),
  z.strictObject({
    kind: z.literal("table"),
    ...entry,
    name: name.max(50),
    parent: id,
    room: id.nullable(),
    capacity: z.coerce.number().int().min(1).max(500),
  }),
  z.strictObject({ kind: z.literal("menu"), ...entry }),
  z.strictObject({ kind: z.literal("category"), ...entry, parent: id }),
  z.strictObject({
    kind: z.literal("dish"),
    ...entry,
    parent: id,
    price: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/),
    station: z.string().trim().min(1).max(20),
    available: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("remove"),
    target: z.enum([
      "branch",
      "staff",
      "floor",
      "room",
      "table",
      "menu",
      "category",
      "dish",
    ]),
    id,
  }),
]);
async function inventory(tx: TransactionSql, a: Actor) {
  await owner(tx, a);
  const r = a.restaurant;
  const branches =
    await tx`select id,name from restaurants_branch where restaurant_id=${r} and is_active order by name`;
  const floors =
    await tx`select f.id,f.name,f.branch_id parent from restaurants_floor f join restaurants_branch b on b.id=f.branch_id where b.restaurant_id=${r} and b.is_active and not f.archived order by f.position,f.name`;
  const rooms =
    await tx`select id,name,floor_id parent from dining_rooms where floor_id=any(${floors.map((f) => f.id)}::bigint[]) order by name`;
  const tables =
    await tx`select id,coalesce(nullif(label,''),'Table '||number) name,capacity,floor_id parent,room_id room from restaurants_table where floor_id=any(${floors.map((f) => f.id)}::bigint[]) and not archived order by number`;
  const menus =
    await tx`select id,name from menus_menu where restaurant_id=${r} and is_active and not is_draft order by name`;
  const categories =
    await tx`select id,name,menu_id parent from menus_menucategory where menu_id=any(${menus.map((m) => m.id)}::bigint[]) and is_active order by name`;
  const dishes =
    await tx`select id,name,category_id parent,price::text price,station,is_available available from menus_menuitem where category_id=any(${categories.map((c) => c.id)}::bigint[]) and not is_deleted order by name`;
  const profile =
    await tx`select id,name,pan,logo_url logo,qr_url qr,primary_color color from restaurants_restaurant where id=${r}`;
  return {
    branch: branches,
    floor: floors,
    room: rooms,
    table: tables,
    menu: menus,
    category: categories,
    dish: dishes,
    profile,
  };
}
async function save(tx: TransactionSql, a: Actor, b: z.infer<typeof body>) {
  const data = await inventory(tx, a);
  const r = a.restaurant;
  const kind = b.kind === "remove" ? b.target : b.kind;
  const key = "id" in b ? b.id : undefined;
  if (key && kind !== "staff" && !data[kind].some((row) => row.id === key))
    throw new Denied();
  if ("parent" in b) {
    const parents = {
      floor: data.branch,
      room: data.floor,
      table: data.floor,
      category: data.menu,
      dish: data.category,
    };
    if (!parents[b.kind].some((row) => row.id === b.parent)) throw new Denied();
  }
  if (kind === "table" && key) {
    const [table] =
      await tx`select status from restaurants_table where id=${key} for update`;
    if (
      table.status !== "free" ||
      (
        await tx`select id from restaurants_tablesession where table_id=${key} and is_active`
      ).length
    )
      throw new Conflict("Finish service at this table first.");
  }
  if (b.kind === "remove") {
    const target = b.id;
    if (b.target === "staff") {
      if (target === a.employee) throw new Denied();
      const [staff] =
        await tx`select employee_id from staff_logins where employee_id=${target} and restaurant_id=${r} for update`;
      if (!staff) throw new Denied();
      await tx`delete from staff_sessions where employee_id=${target}`;
      await tx`delete from staff_logins where employee_id=${target} and restaurant_id=${r}`;
      await tx`update auth_user set is_active=false where id=(select user_id from accounts_employeeprofile where id=${target})`;
    } else {
      const dependent = {
        branch: data.floor,
        floor: [...data.room, ...data.table],
        room: data.table,
        menu: data.category,
        category: data.dish,
        table: [],
        dish: [],
      };
      if (
        dependent[b.target].some(
          (row) => (b.target === "room" ? row.room : row.parent) === target,
        )
      )
        throw new Conflict("Move or remove the contents first.");
      switch (b.target) {
        case "branch":
          if (
            data.branch.length === 1 ||
            (
              await tx`select id from accounts_employeeprofile where (branch_id=${target} or preferred_branch_id=${target}) and restaurant_id=${r} and exists(select from staff_logins where employee_id=accounts_employeeprofile.id) union all select id from orders_order where dispatch_branch_id=${target} and not is_deleted and status not in ('paid','cancelled')`
            ).length
          )
            throw new Conflict(
              "Keep one branch and move staff or finish open orders first.",
            );
          await tx`update restaurants_branch set is_active=false,updated_at=now() where id=${target}`;
          break;
        case "floor":
          await tx`update restaurants_floor set archived=true where id=${target}`;
          break;
        case "room":
          await tx`update restaurants_table set room_id=null where room_id=${target} and archived`;
          await tx`delete from dining_rooms where id=${target}`;
          break;
        case "table":
          await tx`update restaurants_table set archived=true where id=${target}`;
          break;
        case "menu":
          await tx`update menus_menu set is_active=false where id=${target}`;
          break;
        case "category":
          await tx`update menus_menucategory set is_active=false where id=${target}`;
          break;
        case "dish":
          await tx`update menus_menuitem set is_deleted=true,updated_at=now() where id=${target}`;
          break;
      }
    }
  } else {
    if (
      data[b.kind].some(
        (row) =>
          row.id !== key &&
          row.name.toLowerCase() === b.name.toLowerCase() &&
          (!("parent" in b) || row.parent === b.parent),
      ) &&
      b.kind !== "profile"
    )
      throw new Conflict("That name is already in use.");
    switch (b.kind) {
      case "profile":
        await checkRestaurantName(tx, b.name, r);
        await tx`update restaurants_restaurant set name=${b.name},pan=${b.pan},logo_url=${b.logo},qr_url=${b.qr},primary_color=${b.color},updated_at=now() where id=${r}`;
        break;
      case "floor":
        if (key) {
          if (data.floor.find((f) => f.id === key)?.parent !== b.parent)
            throw new Conflict("Create a floor in the destination branch.");
          await tx`update restaurants_floor set name=${b.name} where id=${key}`;
        } else
          await tx`insert into restaurants_floor(branch_id,name,archived,position,layout_image) values(${b.parent},${b.name},false,0,'')`;
        break;
      case "room":
        if (key) {
          if (data.room.find((f) => f.id === key)?.parent !== b.parent)
            throw new Conflict("Create a room on the destination floor.");
          await tx`update dining_rooms set name=${b.name} where id=${key}`;
        } else
          await tx`insert into dining_rooms(floor_id,name) values(${b.parent},${b.name})`;
        break;
      case "table": {
        if (
          b.room &&
          !data.room.some(
            (room) => room.id === b.room && room.parent === b.parent,
          )
        )
          throw new Denied();
        const [next] =
          await tx`select coalesce(max(number),0)+1 n from restaurants_table where floor_id=${b.parent}`;
        if (key) {
          const previous = data.table.find((t) => t.id === key)!;
          if (
            data.floor.find((f) => f.id === previous.parent)?.parent !==
            data.floor.find((f) => f.id === b.parent)?.parent
          )
            throw new Conflict("Tables must stay in their original branch.");
          await tx`update restaurants_table set label=${b.name},capacity=${b.capacity},room_id=${b.room},number=case when floor_id=${b.parent} then number else ${next.n} end,floor_id=${b.parent} where id=${key}`;
        } else
          await tx`insert into restaurants_table(floor_id,room_id,number,label,capacity,shape,plan_h,plan_w,qr_token,qr_code,status,archived) values(${b.parent},${b.room},${next.n},${b.name},${b.capacity},'rectangle',12,16,gen_random_uuid(),'','free',false)`;
        break;
      }
      case "menu":
        if (key)
          await tx`update menus_menu set name=${b.name},updated_at=now() where id=${key}`;
        else
          await tx`insert into menus_menu(restaurant_id,name,is_draft,is_active,created_at,updated_at) values(${r},${b.name},false,true,now(),now())`;
        break;
      case "category":
        if (key)
          await tx`update menus_menucategory set name=${b.name},menu_id=${b.parent} where id=${key}`;
        else
          await tx`insert into menus_menucategory(menu_id,name,is_active,sort_order,description,image) values(${b.parent},${b.name},true,0,'','')`;
        break;
      case "dish":
        if (key)
          await tx`update menus_menuitem set category_id=${b.parent},name=${b.name},price=${b.price},station=${b.station},is_available=${b.available},updated_at=now() where id=${key}`;
        else
          await tx`insert into menus_menuitem(category_id,name,price,station,is_available,is_deleted,is_featured,is_vegetarian,is_vegan,is_frozen,sort_order,preparation_time,description,image,thumbnail,oil_type,origin_note_el,origin_note_en,created_at,updated_at) values(${b.parent},${b.name},${b.price},${b.station},${b.available},false,false,false,false,false,0,10,'','','','','','',now(),now())`;
        break;
    }
  }
  return { ok: true };
}
export const dining = new Elysia()
  .get(
    "/brand/:slug",
    async ({ params, status }) => {
      const [brand] =
        await sql`select r.id::text id,r.name,r.logo_url logo,r.primary_color color from restaurants_restaurant r join workspaces w on w.restaurant_id=r.id where w.slug=${params.slug} and r.status='ACTIVE'`;
      return brand ?? status(404, "Unavailable");
    },
    { params: z.object({ slug: z.string().max(100) }) },
  )
  .get(
    "/dining",
    async ({ headers, status }) =>
      (await access(headers.authorization, "staff", inventory)) ??
      status(401, "Sign in again"),
  )
  .post(
    "/dining",
    async ({ headers, status, body }) =>
      (await access(headers.authorization, "manage", (tx, a) =>
        save(tx, a, body),
      )) ?? status(401, "Sign in again"),
    { body },
  );
