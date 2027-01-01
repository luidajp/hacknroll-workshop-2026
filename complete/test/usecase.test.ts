import assert from "node:assert/strict";
import { test } from "node:test";
import { AlreadyAnswered, NotFound, RateLimited } from "../src/domain/errors.ts";
import { openQuestionRepository } from "../src/infrastructure/sqlite/question-repository.ts";
import { SAMPLE_QUESTIONS, SAMPLE_VOTES } from "../src/infrastructure/sqlite/sample-data.ts";
import { askQuestion } from "../src/usecase/ask-question.ts";
import { markAnswered } from "../src/usecase/mark-answered.ts";
import { initialize } from "../src/usecase/reset.ts";
import { unvote, vote } from "../src/usecase/vote.ts";

function setup(limit = 100) {
  const notified: string[][] = [];
  const deps = {
    questions: openQuestionRepository(":memory:"),
    notifier: {
      questionsChanged: (ids: string[]) => notified.push(ids),
      allChanged: () => notified.push(["*"]),
    },
    postLimiter: { allow: () => limit-- > 0 },
  };
  return { deps, notified };
}

test("asking the same question id twice stores and announces it once", () => {
  const { deps, notified } = setup();
  askQuestion(deps, "q1", "Hello?", "alice");
  askQuestion(deps, "q1", "Hello?", "alice");
  assert.equal(deps.questions.list().length, 1);
  assert.deepEqual(notified, [["q1"]]);
});

test("asking over the limit is refused, but a retry of a stored question is not", () => {
  const { deps } = setup(1);
  askQuestion(deps, "q1", "One", "alice");
  askQuestion(deps, "q1", "One", "alice");
  assert.throws(() => askQuestion(deps, "q2", "Two", "alice"), RateLimited);
});

test("a repeated vote changes nothing and announces nothing", () => {
  const { deps, notified } = setup();
  askQuestion(deps, "q1", "Hello?", "alice");
  vote(deps, "q1", "bob");
  vote(deps, "q1", "bob");
  assert.equal(deps.questions.find("q1")?.votes, 1);
  unvote(deps, "q1", "carol");
  assert.equal(deps.questions.find("q1")?.votes, 1);
  assert.equal(notified.length, 2);
});

test("voting on an answered or unknown question is refused", () => {
  const { deps } = setup();
  askQuestion(deps, "q1", "Hello?", "alice");
  markAnswered(deps, "q1");
  assert.throws(() => vote(deps, "q1", "bob"), AlreadyAnswered);
  assert.throws(() => vote(deps, "nope", "bob"), NotFound);
});

test("initialize loads the sample board with consistent vote counts", () => {
  const { deps } = setup();
  askQuestion(deps, "q1", "Gone after initialize", "alice");
  initialize(deps);
  const list = deps.questions.list();
  assert.equal(list.length, SAMPLE_QUESTIONS);
  assert.equal(
    list.reduce((sum, q) => sum + q.votes, 0),
    SAMPLE_VOTES,
  );
  assert.equal(deps.questions.find("q1"), undefined);
});
