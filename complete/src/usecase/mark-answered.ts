import { NotFound } from "../domain/errors.ts";
import type { Notifier, QuestionRepository } from "./ports.ts";

type Deps = { questions: QuestionRepository; notifier: Notifier };

export function markAnswered({ questions, notifier }: Deps, questionId: string) {
  if (!questions.find(questionId)) throw new NotFound("Question not found");
  if (questions.markAnswered(questionId, Date.now())) notifier.questionsChanged([questionId]);
}
