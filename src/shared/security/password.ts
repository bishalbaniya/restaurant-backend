import { pbkdf2, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
export const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export async function verify(password: string, encoded?: string) {
  const [scheme, n, salt, hash] = (encoded ?? "").split("$");
  const valid =
    scheme === "pbkdf2_sha256" &&
    Number.isSafeInteger(+n) &&
    +n > 0 &&
    +n <= 5000000;
  const result = await promisify(pbkdf2)(
    password,
    valid ? salt : "missing",
    valid ? +n : 1000000,
    32,
    "sha256",
  );
  const expected = Buffer.from(hash ?? "", "base64");
  return valid && expected.length === 32 && timingSafeEqual(result, expected);
}
export async function encode(password: string) {
  const salt = crypto.randomUUID().replaceAll("-", "");
  const hash = await promisify(pbkdf2)(password, salt, 1200000, 32, "sha256");
  return ["pbkdf2_sha256", 1200000, salt, hash.toString("base64")].join("$");
}
