import type { TransactionSql } from "postgres";
import type { Command } from "./team.model";
import { Denied, type Actor } from "../auth/auth.service";
import { Conflict } from "../orders/order.model";
import { encode, verify } from "@/shared/security/password";
export async function owner(tx: TransactionSql, a: Actor) {
  const [row] =
    await tx`select id from accounts_employeeprofile where id=${a.employee} and restaurant_id=${a.restaurant} and branch_id is null and role='admin'`;
  if (!row) throw new Denied();
}
export async function createMember(
  tx: TransactionSql,
  restaurant: string,
  member: {
    direct?: boolean;
    username: string;
    password: string;
    role: string;
    branch: string | null;
  },
) {
  const [user] =
    await tx`insert into auth_user(username,password,is_active,is_superuser,is_staff,first_name,last_name,email,date_joined)
 values(${crypto.randomUUID()},${await encode(member.password)},true,false,false,'','','',now()) returning id`;
  const [profile] =
    await tx`insert into accounts_employeeprofile(user_id,restaurant_id,branch_id,role,must_change_password,auth_version,avatar,is_active_shift,created_at,updated_at)
 values(${user.id},${restaurant},${member.branch},${member.role},${!member.direct},1,'',false,now(),now()) returning id`;
  const login =
    await tx`insert into staff_logins(employee_id,restaurant_id,username) values(${profile.id},${restaurant},${member.username}) on conflict do nothing returning employee_id`;
  if (!login.length) throw new Conflict("Username in use");
  return profile.id as string;
}
export async function manage(tx: TransactionSql, a: Actor, b: Command) {
  await owner(tx, a);
  const tenant = a.restaurant;
  let target: string;
  if (b.action === "self") {
    target = a.employee;
    const [user] =
      await tx`select password from auth_user where id=${a.actor} for update`;
    if (!(await verify(b.current, user.password)))
      throw new Conflict("Check your current password.");
    const duplicate =
      await tx`select employee_id from staff_logins where restaurant_id=${tenant} and lower(username)=lower(${b.username}) and employee_id<>${target}`;
    if (duplicate.length) throw new Conflict("Username in use");
    await tx`update staff_logins set username=${b.username} where employee_id=${target}`;
    if (b.password)
      await tx`update auth_user set password=${await encode(b.password)} where id=${a.actor}`;
    await tx`update accounts_employeeprofile set auth_version=auth_version+1,updated_at=now() where id=${target}`;
    await tx`delete from staff_sessions where employee_id=${target}`;
  } else if (b.action === "branch") {
    const [duplicate] =
      await tx`select id from restaurants_branch where restaurant_id=${tenant} and lower(name)=lower(${b.name}) and id<>${b.id ?? "0"}`;
    if (duplicate) throw new Conflict("Branch name in use");
    const [branch] = b.id
      ? await tx`update restaurants_branch set name=${b.name},address=${b.address},phone=${b.phone},updated_at=now() where restaurant_id=${tenant} and id=${b.id} and is_active and updated_at::text=${b.revision ?? ""} returning id`
      : await tx`insert into restaurants_branch(restaurant_id,name,address,phone,is_active,timezone,tax_percent,payment_qr,created_at,updated_at) values(${tenant},${b.name},${b.address},${b.phone},true,'Asia/Kathmandu',0,'',now(),now()) returning id`;
    if (!branch) throw new Denied();
    target = branch.id;
  } else {
    if (b.action === "create" || b.action === "edit") {
      if (b.role !== "admin" && b.branch === null)
        throw new Conflict("Check branch assignment");
      if (
        b.branch &&
        !(
          await tx`select id from restaurants_branch where id=${b.branch} and restaurant_id=${tenant} and is_active for share`
        ).length
      )
        throw new Denied();
    }
    if (b.action === "create") target = await createMember(tx, tenant, b);
    else {
      target = b.id;
      if (target === a.employee) throw new Denied();
      const [row] =
        await tx`select p.user_id,p.auth_version from accounts_employeeprofile p join staff_logins l on l.employee_id=p.id join auth_user u on u.id=p.user_id where p.id=${target} and p.restaurant_id=${tenant} and not u.is_superuser for update of p,u,l`;
      if (!row) throw new Denied();
      if (row.auth_version !== b.version)
        throw new Conflict("Refresh employee");
      if (b.action === "edit") {
        if (
          (
            await tx`select employee_id from staff_logins where restaurant_id=${tenant} and lower(username)=lower(${b.username}) and employee_id<>${target}`
          ).length
        )
          throw new Conflict("Username in use");
        await tx`update staff_logins set username=${b.username} where employee_id=${target} and restaurant_id=${tenant}`;
        await tx`update accounts_employeeprofile set role=${b.role},branch_id=${b.branch},preferred_branch_id=null where id=${target} and restaurant_id=${tenant}`;
        await tx`update auth_user set is_active=${b.active} where id=${row.user_id}`;
      } else if (b.action === "reset") {
        await tx`update auth_user set password=${await encode(b.password)} where id=${row.user_id}`;
      }
      await tx`update accounts_employeeprofile set auth_version=auth_version+1,updated_at=now(),must_change_password=case when ${b.action === "reset"} then ${!(b.action === "reset" && b.direct)} else must_change_password end where id=${target} and restaurant_id=${tenant}`;
      await tx`delete from staff_sessions where employee_id=${target}`;
    }
  }
  await tx`insert into analytics_auditlog(restaurant_id,actor_id,action,target_type,target_id,delta,timestamp) values(${tenant},${a.actor},${"team." + b.action},${b.action === "branch" ? "restaurants.Branch" : "accounts.EmployeeProfile"},${target},'{}',now())`;
  return { id: target };
}
