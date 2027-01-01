import type { Question } from "../domain/question.ts";

export interface QuestionRepository {
  list(): Question[];
  find(id: string): Question | undefined;
  // false when the id already exists.
  insert(question: Question, authorId: string): boolean;
  // false when nothing changed (already voted / not voted).
  addVote(questionId: string, voterId: string): boolean;
  removeVote(questionId: string, voterId: string): boolean;
  // Keeps the stored answer when none is given. false when nothing changed.
  markAnswered(questionId: string, at: number, answer?: string): boolean;
  // Also removes its votes. false when it does not exist.
  remove(questionId: string): boolean;
  clear(): void;
  loadSampleData(): void;
}

export interface Notifier {
  questionsChanged(ids: string[]): void;
  allChanged(): void;
}

export interface RateLimiter {
  allow(key: string): boolean;
}
