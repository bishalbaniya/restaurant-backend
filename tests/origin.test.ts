import { test, expect } from "bun:test";
import { matchesOrigin } from "../src/shared/security/origin";
test("loopback aliases require a matching HTTP development port", () => {
  const expected = "http://127.0.0.1:5181";
  expect(matchesOrigin(expected, "http://localhost:5181")).toBe(
    process.env.NODE_ENV !== "production",
  );
  for (const origin of [
    "http://localhost:5182",
    "http://localhost.example:5181",
    "https://localhost:5181",
    "http://192.168.1.67:5181",
    null,
  ])
    expect(matchesOrigin(expected, origin)).toBe(false);
  expect(matchesOrigin("https://staff.example", "https://staff.example")).toBe(
    true,
  );
});
