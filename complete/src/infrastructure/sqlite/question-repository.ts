import { DatabaseSync } from "node:sqlite";
import { compareForList, type Question } from "../../domain/question.ts";
import type { QuestionRepository } from "../../usecase/ports.ts";
import { sampleData } from "./sample-data.ts";

export function openQuestionRepository(path: string): QuestionRepository & { close(): void } {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS questions (
      id          TEXT PRIMARY KEY,
      body        TEXT NOT NULL,
      author_id   TEXT NOT NULL,
      vote_count  INTEGER NOT NULL DEFAULT 0,
      answered_at INTEGER,
      created_at  INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS votes (
      question_id TEXT NOT NULL,
      voter_id    TEXT NOT NULL,
      created_at  INTEGER NOT NULL,
      PRIMARY KEY (question_id, voter_id)
    );
  `);
  // Added here, not in CREATE TABLE, so a database from an earlier version gets it too.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('questions') WHERE name = 'answer'").get())
    db.exec("ALTER TABLE questions ADD COLUMN answer TEXT");

  const columns =
    "id, body, vote_count AS votes, answered_at IS NOT NULL AS answered, answer, created_at AS createdAt";
  const listStmt = db.prepare(`SELECT ${columns} FROM questions`);
  const findStmt = db.prepare(`SELECT ${columns} FROM questions WHERE id = ?`);
  const insertQuestion = db.prepare(
    "INSERT OR IGNORE INTO questions (id, body, author_id, vote_count, answered_at, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const insertVote = db.prepare(
    "INSERT OR IGNORE INTO votes (question_id, voter_id, created_at) VALUES (?, ?, ?)",
  );
  const deleteVote = db.prepare("DELETE FROM votes WHERE question_id = ? AND voter_id = ?");
  const addCount = db.prepare("UPDATE questions SET vote_count = vote_count + ? WHERE id = ?");
  const setAnswered = db.prepare(`
    UPDATE questions SET answered_at = COALESCE(answered_at, :at), answer = COALESCE(:answer, answer)
    WHERE id = :id AND (answered_at IS NULL OR answer IS NOT COALESCE(:answer, answer))
  `);

  const deleteQuestion = db.prepare("DELETE FROM questions WHERE id = ?");
  const deleteVotes = db.prepare("DELETE FROM votes WHERE question_id = ?");

  const toQuestion = (row: Record<string, unknown>) =>
    ({ ...row, answered: row.answered === 1, answer: row.answer ?? undefined }) as Question;

  function tx<T>(fn: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  // PK (question_id, voter_id) makes a repeated vote a no-op; the count moves only with a real change.
  function changeVote(questionId: string, voterId: string, up: boolean) {
    return tx(() => {
      const { changes } = up
        ? insertVote.run(questionId, voterId, Date.now())
        : deleteVote.run(questionId, voterId);
      if (changes) addCount.run(up ? 1 : -1, questionId);
      return changes > 0;
    });
  }

  return {
    // Sorted by the domain rule; chose this over ORDER BY so the rule lives in one place.
    list: () => listStmt.all().map(toQuestion).sort(compareForList),
    find: (id) => {
      const row = findStmt.get(id);
      return row && toQuestion(row);
    },
    insert: (q, authorId) =>
      insertQuestion.run(q.id, q.body, authorId, 0, null, q.createdAt).changes === 1,
    addVote: (questionId, voterId) => changeVote(questionId, voterId, true),
    removeVote: (questionId, voterId) => changeVote(questionId, voterId, false),
    markAnswered: (id, at, answer) =>
      setAnswered.run({ id, at, answer: answer ?? null }).changes === 1,
    remove: (questionId) =>
      tx(() => {
        deleteVotes.run(questionId);
        return deleteQuestion.run(questionId).changes === 1;
      }),
    clear: () => db.exec("DELETE FROM votes; DELETE FROM questions;"),
    loadSampleData: () =>
      tx(() => {
        for (const q of sampleData()) {
          insertQuestion.run(
            q.id,
            q.body,
            "sample",
            q.voters.length,
            q.answeredAt,
            q.createdAt,
          );
          for (const voter of q.voters) insertVote.run(q.id, voter, q.createdAt);
        }
      }),
    close: () => db.close(),
  };
}
