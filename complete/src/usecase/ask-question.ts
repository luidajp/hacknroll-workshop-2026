import { RateLimited } from "../domain/errors.ts";
import { newQuestion } from "../domain/question.ts";
import type { Notifier, QuestionRepository, RateLimiter } from "./ports.ts";

type Deps = { questions: QuestionRepository; notifier: Notifier; postLimiter: RateLimiter };

export function askQuestion(
  { questions, notifier, postLimiter }: Deps,
  id: string,
  body: string,
  authorId: string,
) {
  const question = newQuestion(id, body, Date.now());
  // Client-chosen id: a retry stores nothing new and does not use up the limit.
  if (questions.find(id)) return;
  if (!postLimiter.allow(authorId))
    throw new RateLimited("Too many questions. Try again in a minute.");
  questions.insert(question, authorId);
  notifier.questionsChanged([id]);
}
