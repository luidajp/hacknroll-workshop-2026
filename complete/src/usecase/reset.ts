import type { Notifier, QuestionRepository } from "./ports.ts";

type Deps = { questions: QuestionRepository; notifier: Notifier };

// Empty board, for the host before a session.
export function reset({ questions, notifier }: Deps) {
  questions.clear();
  notifier.allChanged();
}

// Large sample board, for the performance challenge.
export function initialize({ questions, notifier }: Deps) {
  questions.clear();
  questions.loadSampleData();
  notifier.allChanged();
}
