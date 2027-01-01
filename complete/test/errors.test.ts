import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { AlreadyAnswered, InvalidInput, NotFound, RateLimited } from "../src/domain/errors.ts";
import { errorResponse } from "../src/interface/http/errors.ts";

test("each domain error maps to its HTTP status", () => {
  assert.deepEqual(
    [
      new InvalidInput("a"),
      new NotFound("b"),
      new AlreadyAnswered("c"),
      new RateLimited("d"),
    ].map((e) => errorResponse(e).status),
    [400, 404, 409, 429],
  );
});

test("an unexpected error is a 500 that hides details but logs them", () => {
  const log = mock.method(console, "error", () => {});
  const res = errorResponse(new Error("connect sqlite:///data/secret.db failed"));
  assert.deepEqual(res, { status: 500, message: "Internal error" });
  assert.equal(log.mock.callCount(), 1);
  log.mock.restore();
});
