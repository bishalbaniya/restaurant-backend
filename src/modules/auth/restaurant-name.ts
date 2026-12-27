import type { TransactionSql } from "postgres";
import { Conflict } from "../orders/order.model";

export async function checkRestaurantName(
  tx: TransactionSql,
  name: string,
  restaurantId?: string,
  slug?: string,
) {
  // Serialize provisioning and renames across workspaces, including legacy login aliases.
  await tx`select pg_advisory_xact_lock(hashtextextended('restaurant-login-names',0))`;
  const key = name.trim().replace(/\s+/g, " ");
  const [match] =
    await tx`select 1 from workspaces w join restaurants_restaurant r on r.id=w.restaurant_id
 where r.id<>${restaurantId ?? "0"} and (
 lower(regexp_replace(trim(r.name),'[[:space:]]+',' ','g')) in (lower(${key}),${slug ?? ""})
 or w.slug=lower(${key})) limit 1`;
  if (match)
    throw new Conflict(
      "That restaurant name is already in use. Choose a distinct name.",
    );
}
