import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import { test } from "node:test";
import { createBroadcaster } from "../src/interface/sse/broadcaster.ts";

function phone() {
  const calls: string[] = [];
  const res = {
    writableLength: 0,
    writeHead() {},
    write: () => calls.push("write"),
    destroy: () => calls.push("destroy"),
    on() {},
  };
  return { res, calls };
}

test("a phone that stops reading is dropped, the others keep getting updates", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const broadcaster = createBroadcaster(() => []);
  const [healthy, stalled] = [phone(), phone()];
  for (const { res } of [healthy, stalled])
    broadcaster.connect(res as unknown as ServerResponse);

  stalled.res.writableLength = 30_000_000;
  broadcaster.questionsChanged([]);
  // Updates may be sent in batches.
  t.mock.timers.tick(1000);
  broadcaster.close();

  assert.deepEqual(stalled.calls, ["write", "destroy"]);
  assert.deepEqual(healthy.calls, ["write", "write"]);
});
