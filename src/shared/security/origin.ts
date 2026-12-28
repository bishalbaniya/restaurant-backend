// Vite can serve localhost while development settings use numeric loopback.
export function matchesOrigin(
  expected: string | undefined,
  actual: string | null | undefined,
) {
  if (!expected || !actual) return false;
  if (expected === actual) return true;
  if (process.env.NODE_ENV === "production") return false;
  const loopback = /^http:\/\/(?:localhost|127\.0\.0\.1):(\d+)$/;
  const port = loopback.exec(expected)?.[1];
  return !!port && port === loopback.exec(actual)?.[1];
}
