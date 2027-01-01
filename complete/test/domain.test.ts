import assert from "node:assert/strict";
import { test } from "node:test";
import { AlreadyAnswered, InvalidInput } from "../src/domain/errors.ts";
import {
  compareForList,
  ensureCanVote,
  newAnswer,
  newQuestion,
  type Question,
} from "../src/domain/question.ts";

test("a question is trimmed and starts with no votes", () => {
  const q = newQuestion("id", "  What is SSE?  ", 1);
  assert.equal(q.body, "What is SSE?");
  assert.equal(q.votes, 0);
  assert.equal(q.answered, false);
});

test("a question must be 1 to 280 characters after trimming", () => {
  assert.throws(() => newQuestion("id", "   ", 1), InvalidInput);
  assert.throws(() => newQuestion("id", "x".repeat(281), 1), InvalidInput);
  assert.equal(newQuestion("id", "x".repeat(280), 1).body.length, 280);
});

test("an answer must be 1 to 1000 characters after trimming", () => {
  assert.throws(() => newAnswer("   "), InvalidInput);
  assert.throws(() => newAnswer("x".repeat(1001)), InvalidInput);
  assert.equal(newAnswer(` ${"x".repeat(1000)} `).length, 1000);
});

test("an answered question cannot be voted on", () => {
  const q: Question = { ...newQuestion("id", "Done?", 1), answered: true };
  assert.throws(() => ensureCanVote(q), AlreadyAnswered);
});

test("the list puts unanswered first, then most votes, then oldest", () => {
  const q = (id: string, votes: number, answered: boolean, createdAt: number): Question => ({
    id,
    body: id,
    votes,
    answered,
    createdAt,
  });
  const sorted = [
    q("answered", 9, true, 0),
    q("new", 1, false, 2),
    q("old", 1, false, 1),
    q("top", 5, false, 3),
  ]
    .sort(compareForList)
    .map((x) => x.id);
  assert.deepEqual(sorted, ["top", "old", "new", "answered"]);
});
