import type { Notifier, QuestionRepository } from "./ports.ts";

type Deps = { questions: QuestionRepository; notifier: Notifier };

// For the host, when a question should not be on the screen.
export function deleteQuestion({ questions, notifier }: Deps, questionId: string) {
  // allChanged, because a patch can only add or update questions.
  if (questions.remove(questionId)) notifier.allChanged();
}
