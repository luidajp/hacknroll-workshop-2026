import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, test } from "node:test";
import { createServer } from "../src/app.ts";
import type { Question } from "../src/domain/question.ts";

const HOST = "test-host-token";
let server: Server;
let base: string;

beforeEach(async () => {
  server = createServer({ dbPath: ":memory:", hostToken: HOST, postsPerMinute: 3 });
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

function call(
  method: string,
  path: string,
  {
    voter = randomUUID(),
    body,
    token,
  }: { voter?: string; body?: unknown; token?: string } = {},
) {
  const headers: Record<string, string> = {
    "x-voter-id": voter,
    "content-type": "application/json",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  return fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function ask(text = "What is SSE?", voter = randomUUID()) {
  const id = randomUUID();
  const res = await call("POST", "/api/questions", { voter, body: { id, body: text } });
  assert.equal(res.status, 201);
  return id;
}

const list = async () => (await (await fetch(`${base}/api/questions`)).json()) as Question[];

test("a posted question appears in the list", async () => {
  await ask("How do you deploy?");
  const [q] = await list();
  assert.equal(q.body, "How do you deploy?");
  assert.equal(q.votes, 0);
  assert.equal(q.answered, false);
});

test("resending the same question id stores it once", async () => {
  const voter = randomUUID();
  const id = randomUUID();
  for (let i = 0; i < 2; i++) {
    await call("POST", "/api/questions", { voter, body: { id, body: "Retry me" } });
  }
  assert.equal((await list()).length, 1);
});

test("empty and too long questions are rejected", async () => {
  for (const body of ["   ", "x".repeat(281)]) {
    const res = await call("POST", "/api/questions", { body: { id: randomUUID(), body } });
    assert.equal(res.status, 400);
  }
  assert.equal((await list()).length, 0);
});

test("posting too fast is rate limited", async () => {
  const voter = randomUUID();
  for (let i = 0; i < 3; i++) await ask(`Question ${i}`, voter);
  const res = await call("POST", "/api/questions", {
    voter,
    body: { id: randomUUID(), body: "One more" },
  });
  assert.equal(res.status, 429);
});

test("voting twice from the same browser counts once", async () => {
  const id = await ask();
  const voter = randomUUID();
  await call("PUT", `/api/questions/${id}/vote`, { voter });
  await call("PUT", `/api/questions/${id}/vote`, { voter });
  assert.equal((await list())[0].votes, 1);
});

test("concurrent votes are neither lost nor duplicated", async () => {
  const id = await ask();
  const voters = Array.from({ length: 50 }, () => randomUUID());
  await Promise.all(
    voters.flatMap((voter) =>
      [1, 2].map(() => call("PUT", `/api/questions/${id}/vote`, { voter })),
    ),
  );
  assert.equal((await list())[0].votes, 50);
});

test("removing a vote twice decrements once", async () => {
  const id = await ask();
  const voter = randomUUID();
  await call("PUT", `/api/questions/${id}/vote`, { voter });
  await call("PUT", `/api/questions/${id}/vote`);
  await call("DELETE", `/api/questions/${id}/vote`, { voter });
  await call("DELETE", `/api/questions/${id}/vote`, { voter });
  assert.equal((await list())[0].votes, 1);
});

test("questions are sorted by votes, answered ones last", async () => {
  const a = await ask("A");
  const b = await ask("B");
  const c = await ask("C");
  await call("PUT", `/api/questions/${b}/vote`);
  await call("PUT", `/api/questions/${c}/vote`);
  await call("PUT", `/api/questions/${c}/vote`);
  await call("POST", `/api/questions/${c}/answer`, { token: HOST });
  assert.deepEqual(
    (await list()).map((q) => q.id),
    [b, a, c],
  );
});

test("only the host can mark a question answered or reset", async () => {
  const id = await ask();
  assert.equal((await call("POST", `/api/questions/${id}/answer`)).status, 401);
  assert.equal(
    (await call("POST", `/api/questions/${id}/answer`, { token: "wrong" })).status,
    401,
  );
  assert.equal((await call("POST", "/api/reset")).status, 401);
  assert.equal((await list())[0].answered, false);

  assert.equal(
    (await call("POST", `/api/questions/${id}/answer`, { token: HOST })).status,
    204,
  );
  assert.equal((await list())[0].answered, true);
});

test("only the host can write an answer, and everyone sees it", async () => {
  const id = await ask();
  const path = `/api/questions/${id}/answer`;
  assert.equal((await call("POST", path, { body: { answer: "No" } })).status, 401);
  for (const answer of ["  ", "x".repeat(1001), 5])
    assert.equal(
      (await call("POST", path, { token: HOST, body: { answer } })).status,
      400,
      String(answer),
    );
  assert.equal((await list())[0].answered, false);

  const res = await call("POST", path, { token: HOST, body: { answer: "質問への回答" } });
  assert.equal(res.status, 204);
  const [q] = await list();
  assert.equal(q.answer, "質問への回答");
  assert.equal(q.answered, true);
});

test("voting on an unknown question returns 404", async () => {
  assert.equal((await call("PUT", `/api/questions/${randomUUID()}/vote`)).status, 404);
});

test("a connected phone gets the current list, then every change (snapshot or patch)", {
  timeout: 5000,
}, async () => {
  await ask("Already here");
  const res = await fetch(`${base}/api/events`);
  assert.ok(res.body);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const board = new Map<string, { body: string; votes: number }>();
  let buffer = "";
  // Reads one event and applies it like the page does.
  const next = async () => {
    while (!buffer.includes("\n\n")) buffer += (await reader.read()).value;
    const [event, rest] = [
      buffer.slice(0, buffer.indexOf("\n\n")),
      buffer.slice(buffer.indexOf("\n\n") + 2),
    ];
    buffer = rest;
    const data = event.match(/^data: (.*)$/m);
    if (!data) return next();
    if (!/^event: patch$/m.test(event)) board.clear();
    for (const q of JSON.parse(data[1])) board.set(q.id, q);
  };

  await next();
  assert.deepEqual(
    [...board.values()].map((q) => q.body),
    ["Already here"],
  );
  const id = await ask("Arrives live");
  await next();
  assert.equal(board.get(id)?.body, "Arrives live");
  await call("PUT", `/api/questions/${id}/vote`);
  await next();
  assert.equal(board.get(id)?.votes, 1);
  await reader.cancel();
});

test("voting on an answered question returns 409", async () => {
  const id = await ask();
  await call("POST", `/api/questions/${id}/answer`, { token: HOST });
  assert.equal((await call("PUT", `/api/questions/${id}/vote`)).status, 409);
});

test("only the host can initialize, and it loads the sample board", async () => {
  assert.equal((await call("POST", "/api/initialize")).status, 401);
  assert.equal((await call("POST", "/api/initialize", { token: HOST })).status, 204);
  assert.equal((await list()).length, 2_000);
});

test("a request body over 4 KB is rejected", async () => {
  const res = await call("POST", "/api/questions", {
    body: { id: randomUUID(), body: "x".repeat(5000) },
  });
  assert.equal(res.status, 400);
});

test("the health check answers", async () => {
  assert.deepEqual(await (await fetch(`${base}/healthz`)).json(), { ok: true });
});

test("a malformed path gets a 404 and the server keeps running", async () => {
  // Raw request: fetch would normalise the path.
  const status = await new Promise((resolve, reject) => {
    const { port } = server.address() as AddressInfo;
    request({ port, path: "//" }, (res) => resolve(res.resume().statusCode))
      .on("error", reject)
      .end();
  });
  assert.equal(status, 404);
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
});

test("a character split across two network packets is stored intact", async () => {
  const id = randomUUID();
  const bytes = Buffer.from(JSON.stringify({ id, body: "質問😀" }));
  const middleOfCharacter = bytes.indexOf("質") + 1;
  await new Promise<void>((resolve, reject) => {
    const { port } = server.address() as AddressInfo;
    const headers = { "x-voter-id": randomUUID() };
    const req = request(
      { port, path: "/api/questions", method: "POST", headers },
      (res) => void res.resume().on("end", resolve),
    ).on("error", reject);
    req.write(bytes.subarray(0, middleOfCharacter));
    setTimeout(() => req.end(bytes.subarray(middleOfCharacter)), 50);
  });
  assert.equal((await list())[0].body, "質問😀");
});

test("only the host can delete a question; its votes go too and the others stay", async () => {
  const [bad, good] = [await ask("Bad"), await ask("Good")];
  const voter = randomUUID();
  await call("PUT", `/api/questions/${bad}/vote`, { voter });
  assert.equal((await call("DELETE", `/api/questions/${bad}`)).status, 401);
  assert.equal((await list()).length, 2);

  for (const attempt of ["first", "repeated"])
    assert.equal(
      (await call("DELETE", `/api/questions/${bad}`, { token: HOST })).status,
      204,
      attempt,
    );
  assert.deepEqual(
    (await list()).map((q) => q.id),
    [good],
  );

  // Same id again: no vote may be left over from the deleted question.
  await call("POST", "/api/questions", { body: { id: bad, body: "Again" } });
  await call("PUT", `/api/questions/${bad}/vote`, { voter });
  assert.equal((await list()).find((q) => q.id === bad)?.votes, 1);
});
