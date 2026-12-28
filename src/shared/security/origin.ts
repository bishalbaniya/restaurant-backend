function localHost(hostname: string) {
  if (hostname === "localhost" || hostname === "127.0.0.1") return true;
  const parts = hostname.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  )
    return false;
  const [a, b] = parts;
  return (
    a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
  );
}
// Local Vite servers can be opened through loopback or a private LAN address.
export function developmentHttpOrigin(origin: string | undefined) {
  if (!origin || process.env.NODE_ENV === "production") return false;
  try {
    const url = new URL(origin);
    return (
      url.protocol === "http:" &&
      !!url.port &&
      localHost(url.hostname) &&
      url.origin === origin
    );
  } catch {
    return false;
  }
}
export function matchesOrigin(
  expected: string | undefined,
  actual: string | null | undefined,
) {
  if (!expected || !actual) return false;
  if (expected === actual) return true;
  if (process.env.NODE_ENV === "production") return false;
  if (!developmentHttpOrigin(expected) || !developmentHttpOrigin(actual))
    return false;
  return new URL(expected).port === new URL(actual).port;
}
