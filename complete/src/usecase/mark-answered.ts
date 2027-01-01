import { NotFound } from "../domain/errors.ts";
import { newAnswer } from "../domain/question.ts";
import type { Notifier, QuestionRepository } from "./ports.ts";

type Deps = { questions: QuestionRepository; notifier: Notifier };

// Without a text: answered out loud. With one: adds or replaces the written answer.
export function markAnswered(
  { questions, notifier }: Deps,
  questionId: string,
  answer?: string,
) {
  const text = answer === undefined ? undefined : newAnswer(answer);
  if (!questions.find(questionId)) throw new NotFound("Question not found");
  if (questions.markAnswered(questionId, Date.now(), text))
    notifier.questionsChanged([questionId]);
}
