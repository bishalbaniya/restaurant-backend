import { app } from "../src/app/app";
export function call(
  path: string,
  token = "",
  body?: object,
  method = body ? "POST" : "GET",
) {
  return app.handle(
    new Request("http://localhost/api/v2/" + path, {
      method,
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
  );
}
