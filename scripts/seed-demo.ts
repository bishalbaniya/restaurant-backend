import { randomBytes, pbkdf2Sync } from "node:crypto";
import { sql } from "../src/infrastructure/database/database.client";
const salt = randomBytes(16).toString("hex");
const hash = pbkdf2Sync("nepali-demo-2026", salt, 1000000, 32, "sha256").toString(
  "base64",
);
const encoded = ["pbkdf2_sha256", 1000000, salt, hash].join("$");
try {
  await sql.begin(async (tx) => {
    await tx`select set_config('fixture.password',${encoded},true)`;
    await tx.unsafe(await Bun.file(import.meta.dir + "/seed-demo.sql").text());
  });
} finally {
  await sql.end();
}
