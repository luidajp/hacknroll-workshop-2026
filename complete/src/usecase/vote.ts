import { NotFound } from "../domain/errors.ts";
import { ensureCanVote } from "../domain/question.ts";
import type { Notifier, QuestionRepository } from "./ports.ts";

type Deps = { questions: QuestionRepository; notifier: Notifier };

export function vote(deps: Deps, questionId: string, voterId: string) {
  change(deps, questionId, () => deps.questions.addVote(questionId, voterId));
}

export function unvote(deps: Deps, questionId: string, voterId: string) {
  change(deps, questionId, () => deps.questions.removeVote(questionId, voterId));
}

function change({ questions, notifier }: Deps, questionId: string, apply: () => boolean) {
  const question = questions.find(questionId);
  if (!question) throw new NotFound("Question not found");
  ensureCanVote(question);
  if (apply()) notifier.questionsChanged([questionId]);
}
