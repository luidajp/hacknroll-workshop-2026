import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createServer } from "../server.ts";

test("a posted question appears in the list", async () => {
  const server = createServer({ dbPath: ":memory:" });
  await new Promise<void>((r) => server.listen(0, r));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;

  await fetch(`${base}/api/questions`, {
    method: "POST",
    body: JSON.stringify({ body: "How do you deploy?" }),
  });
  const [q] = (await (await fetch(`${base}/api/questions`)).json()) as { body: string }[];
  assert.equal(q.body, "How do you deploy?");

  await new Promise((r) => server.close(r));
});
