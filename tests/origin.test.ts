import { test, expect } from "bun:test";
import { matchesOrigin } from "../src/shared/security/origin";
test("local aliases require a matching HTTP development port", () => {
  const expected = "http://127.0.0.1:5181";
  const development = process.env.NODE_ENV !== "production";
  expect(matchesOrigin(expected, "http://localhost:5181")).toBe(development);
  expect(matchesOrigin(expected, "http://192.168.1.67:5181")).toBe(development);
  expect(matchesOrigin(expected, "http://10.0.0.8:5181")).toBe(development);
  expect(matchesOrigin(expected, "http://172.20.0.5:5181")).toBe(development);
  for (const origin of [
    "http://localhost:5182",
    "http://192.168.1.67:5182",
    "http://localhost.example:5181",
    "http://192.168.1.999:5181",
    "http://8.8.8.8:5181",
    "https://localhost:5181",
    "http://192.168.1.67:5181/path",
    null,
  ])
    expect(matchesOrigin(expected, origin)).toBe(false);
  expect(matchesOrigin("https://staff.example", "https://staff.example")).toBe(
    true,
  );
});
