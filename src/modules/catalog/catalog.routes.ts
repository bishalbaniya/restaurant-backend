import { Elysia } from "elysia";
import { z } from "zod";
import { access, Denied } from "../auth/auth.service";
import { Conflict, id } from "../orders/order.model";
import { command } from "./catalog.model";
import { changed } from "@/infrastructure/realtime/events";
export const catalogRoutes = new Elysia()
  .get(
    "/catalog",
    async ({ headers, query, status }) =>
      (await access(headers.authorization, "configure", async (tx, a) => {
        const categories =
          await tx`select c.id,c.name,c.sort_order position,c.xmin::text revision from menus_menucategory c join menus_menu m on m.id=c.menu_id where m.restaurant_id=${a.restaurant} and m.is_active and not m.is_draft and c.is_active order by c.sort_order,c.id`;
        const rows =
          await tx`select i.id,i.name,i.category_id category,i.price::text,i.description,i.station,i.is_available available,i.updated_at::text revision,
 jsonb_build_object('price',b.price::text,'available',coalesce(b.available,true),'station',coalesce(b.station,'')) as local,
 coalesce((select jsonb_agg(jsonb_build_object('id',g.id::text,'name',g.name,'required',g.is_required,'max',g.max_select,'options',
 (select coalesce(jsonb_agg(jsonb_build_object('name',o.name,'price',o.price_delta::text) order by o.id),'[]') from menus_modifieroption o where o.group_id=g.id)) order by g.id) from menus_modifiergroup g where not g.archived and g.item_id=i.id),'[]') as groups
 from menus_menuitem i join menus_menucategory c on c.id=i.category_id join menus_menu m on m.id=c.menu_id
 left join menus_branchitem b on b.item_id=i.id and b.branch_id=${a.branch}
 where m.restaurant_id=${a.restaurant} and m.is_active and not m.is_draft and c.is_active and not i.is_deleted and position(lower(${query.q ?? ""}) in lower(i.name))>0 and (${query.category ?? "0"}::bigint=0 or c.id=${query.category ?? "0"})
 order by c.sort_order,i.name,i.id limit 31 offset ${query.offset ?? 0}`;
        return { categories, items: rows.slice(0, 30), more: rows.length > 30 };
      })) ?? status(401, "Sign in again"),
    {
      query: z.strictObject({
        q: z.string().max(100).optional(),
        category: id.optional(),
        offset: z.coerce.number().int().min(0).max(1000000).optional(),
      }),
    },
  )
  .post(
    "/catalog",
    async ({ headers, body: b, status }) => {
      const result = await access(
        headers.authorization,
        "configure",
        async (tx, a) => {
          if (!a.owner && b.action !== "local") throw new Denied();
          await tx`select pg_advisory_xact_lock(hashtextextended(${"catalog:" + a.restaurant},0))`;
          let target: string;
          if (b.action === "category") {
            if (b.id) {
              const [cat] =
                await tx`update menus_menucategory c set name=${b.name},sort_order=${b.position} from menus_menu m where m.id=c.menu_id and c.id=${b.id} and m.restaurant_id=${a.restaurant} and c.xmin::text=${b.revision ?? ""} and m.is_active and not m.is_draft and c.is_active returning c.id`;
              if (!cat) throw new Conflict("Category changed. Reload.");
              target = cat.id;
            } else {
              const [menu] =
                await tx`select id from menus_menu where restaurant_id=${a.restaurant} and is_active and not is_draft order by id limit 1`;
              const menuId =
                menu?.id ??
                (
                  await tx`insert into menus_menu(name,is_active,is_draft,restaurant_id,created_at,updated_at,published_at) values('Menu',true,false,${a.restaurant},now(),now(),now()) returning id`
                )[0].id;
              target = (
                await tx`insert into menus_menucategory(name,menu_id,sort_order,is_active,description,image) values(${b.name},${menuId},${b.position},true,'','') returning id`
              )[0].id;
            }
          } else {
            if (b.id) {
              const [item] =
                await tx`select i.updated_at::text revision from menus_menuitem i join menus_menucategory c on c.id=i.category_id join menus_menu m on m.id=c.menu_id where i.id=${b.id} and m.restaurant_id=${a.restaurant} and not i.is_deleted and m.is_active and not m.is_draft and c.is_active for update of i`;
              if (!item) throw new Denied();
              if (item.revision !== b.revision)
                throw new Conflict("Dish changed. Reopen it.");
              await tx`update menus_menuitem set updated_at=clock_timestamp() where id=${b.id}`;
            }
            if (b.action === "dish") {
              if (
                !(
                  await tx`select c.id from menus_menucategory c join menus_menu m on m.id=c.menu_id where c.id=${b.category} and m.restaurant_id=${a.restaurant} and c.is_active and m.is_active and not m.is_draft`
                ).length
              )
                throw new Denied();
              const fields = {
                name: b.name,
                category_id: b.category,
                price: b.price,
                station: b.station,
                description: b.description,
                is_available: b.available,
              };
              const [item] = b.id
                ? await tx`update menus_menuitem set ${tx(fields)} where id=${b.id} returning id`
                : await tx`insert into menus_menuitem(category_id,name,price,station,is_available,is_deleted,is_featured,is_vegetarian,is_vegan,is_frozen,sort_order,preparation_time,description,image,thumbnail,oil_type,origin_note_el,origin_note_en,created_at,updated_at) values(${b.category},${b.name},${b.price},${b.station},${b.available},false,false,false,false,false,0,0,${b.description},'','','','','',now(),now()) returning id`;
              target = item.id;
            } else {
              target = b.id;
              if (b.action === "archive")
                await tx`update menus_menuitem set is_deleted=true,archived_at=now() where id=${target}`;
              if (b.action === "local")
                await tx`insert into menus_branchitem(item_id,branch_id,available,price,station) values(${target},${a.branch},${b.available},${b.price},${b.station}) on conflict(branch_id,item_id) do update set available=excluded.available,price=excluded.price,station=excluded.station`;
              if (b.action === "group") {
                if (b.max > b.options.length)
                  throw new Conflict("Check option count");
                const [g] =
                  await tx`insert into menus_modifiergroup(item_id,name,is_required,min_select,max_select) values(${target},${b.name},${b.required},${b.required ? 1 : 0},${b.max}) returning id`;
                for (const o of b.options)
                  await tx`insert into menus_modifieroption(group_id,name,price_delta) values(${g.id},${o.name},${o.price})`;
              }
              if (
                b.action === "removeGroup" &&
                !(
                  await tx`update menus_modifiergroup set archived=true where id=${b.group} and item_id=${target} and not archived returning id`
                ).length
              )
                throw new Denied();
            }
          }
          await tx`insert into analytics_auditlog(restaurant_id,actor_id,action,target_type,target_id,delta,timestamp) values(${a.restaurant},${a.actor},${"catalog." + b.action},${b.action === "category" ? "menus.MenuCategory" : "menus.MenuItem"},${target},jsonb_build_object('branch',${a.branch}::text),now())`;
          const sites =
            b.action === "local"
              ? [{ id: a.branch }]
              : await tx`select id from restaurants_branch where restaurant_id=${a.restaurant} and is_active`;
          return { target, sites, restaurant: a.restaurant };
        },
      );
      if (!result) return status(401, "Sign in again");
      for (const site of result.sites)
        void changed(
          { restaurant: result.restaurant, branch: site.id },
          "menu",
        );
      return { id: result.target };
    },
    { body: command },
  );
