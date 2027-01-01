import type { QuestionRepository } from "./ports.ts";

export function listQuestions({ questions }: { questions: QuestionRepository }) {
  return questions.list();
}
