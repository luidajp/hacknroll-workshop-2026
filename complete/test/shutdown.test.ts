import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";

test("the app stops cleanly on SIGTERM while a phone is connected", async () => {
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const app = spawn(process.execPath, ["main.ts"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, PORT: String(port), HOST_TOKEN: "t", DB_PATH: ":memory:" },
  });
  const exit = once(app, "exit");
  await once(app.stderr, "data");
  const phone = await fetch(`http://localhost:${port}/api/events`);
  phone.text().catch(() => {});

  app.kill("SIGTERM");
  const timer = setTimeout(() => app.kill("SIGKILL"), 5000);
  const [code] = await exit;
  clearTimeout(timer);
  assert.equal(code, 0);
});
