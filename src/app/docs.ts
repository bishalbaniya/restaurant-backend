import spec from "../../docs/openapi-v2.json";

export const openApi = () => Response.json(spec);

export function apiDocs() {
  const escape = (value: string) =>
    value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const endpoints = Object.entries(spec.paths)
    .flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, operation]) =>
        `<details><summary><strong>${escape(method.toUpperCase())}</strong> <code>${escape(path)}</code></summary><pre>${escape(JSON.stringify(operation, null, 2))}</pre></details>`,
      ),
    )
    .join("");
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Restaurant API documentation</title>
    <style>body{font:16px system-ui;max-width:60rem;margin:2rem auto;padding:0 1rem;background:#f5f7fb;color:#24324a}details{padding:.8rem;margin:.5rem 0;background:white;border:1px solid #dce2ec;border-radius:8px}summary{cursor:pointer}pre{overflow:auto}</style>
    <main id="docs"><h1>Restaurant API documentation</h1><p><a href="/api/v2/openapi.json">OpenAPI JSON</a></p>${endpoints}</main></html>`,
    { headers: { "content-type": "text/html; charset=utf-8" } },
  );
}
