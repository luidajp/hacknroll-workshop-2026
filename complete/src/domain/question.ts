import { AlreadyAnswered, InvalidInput } from "./errors.ts";

export const MAX_LENGTH = 280;

export type Question = {
  readonly id: string;
  readonly body: string;
  readonly votes: number;
  readonly answered: boolean;
  readonly createdAt: number;
};

export function newQuestion(id: string, body: string, now: number): Question {
  const text = body.trim();
  if (text.length < 1 || text.length > MAX_LENGTH) {
    throw new InvalidInput(`Question must be 1-${MAX_LENGTH} characters`);
  }
  return { id, body: text, votes: 0, answered: false, createdAt: now };
}

export function ensureCanVote(question: Question) {
  if (question.answered) throw new AlreadyAnswered("This question is already answered");
}

// Unanswered first, then most votes, then oldest.
export function compareForList(a: Question, b: Question) {
  return (
    Number(a.answered) - Number(b.answered) || b.votes - a.votes || a.createdAt - b.createdAt
  );
}
