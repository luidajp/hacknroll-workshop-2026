import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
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

test("a written answer can be added later and corrected, and a repeat announces nothing", () => {
  const { deps, notified } = setup();
  askQuestion(deps, "q1", "Hello?", "alice");
  markAnswered(deps, "q1");
  assert.equal(deps.questions.find("q1")?.answer, undefined);
  markAnswered(deps, "q1", "Hi");
  markAnswered(deps, "q1", "Hi there");
  markAnswered(deps, "q1", "Hi there");
  markAnswered(deps, "q1");
  assert.equal(deps.questions.find("q1")?.answer, "Hi there");
  assert.equal(notified.length, 4);
});

test("a database from before written answers keeps its questions and accepts answers", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "questions-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const path = join(dir, "questions.db");
  const old = new DatabaseSync(path);
  old.exec(`
    CREATE TABLE questions (
      id TEXT PRIMARY KEY, body TEXT NOT NULL, author_id TEXT NOT NULL,
      vote_count INTEGER NOT NULL DEFAULT 0, answered_at INTEGER, created_at INTEGER NOT NULL
    );
    INSERT INTO questions VALUES ('q1', 'Old question', 'alice', 3, NULL, 1);
  `);
  old.close();

  // Twice: a restart must not add the column again.
  for (const answer of ["First", "Second"]) {
    const questions = openQuestionRepository(path);
    questions.markAnswered("q1", 2, answer);
    assert.equal(questions.find("q1")?.answer, answer);
    assert.equal(questions.find("q1")?.votes, 3);
    questions.close();
  }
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
