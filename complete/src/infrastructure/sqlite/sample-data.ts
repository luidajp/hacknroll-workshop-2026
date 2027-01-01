import { createHash } from "node:crypto";

export const SAMPLE_QUESTIONS = 2_000;
export const SAMPLE_VOTES = 20_000;

const TOPICS = [
  "deploys",
  "databases",
  "testing",
  "caching",
  "queues",
  "logging",
  "scaling",
  "security",
];

type SampleQuestion = {
  id: string;
  body: string;
  createdAt: number;
  answeredAt: number | null;
  voters: string[];
};

// Deterministic, so every run of the challenge starts from the same board.
export function sampleData(): SampleQuestion[] {
  // mulberry32
  let seed = 42;
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const start = Date.UTC(2027, 0, 12, 10);

  const questions: SampleQuestion[] = Array.from({ length: SAMPLE_QUESTIONS }, (_, i) => ({
    id: uuid(i),
    body: `Sample question ${i + 1}: how do you handle ${TOPICS[i % TOPICS.length]} at scale?`,
    createdAt: start + i * 1000,
    answeredAt: i % 20 === 0 ? start + i * 1000 + 60_000 : null,
    voters: [],
  }));
  // A few popular questions get most of the votes, like a real event.
  for (let v = 0; v < SAMPLE_VOTES; v++) {
    const q = questions[Math.floor(next() ** 3 * SAMPLE_QUESTIONS)];
    q.voters.push(`sample-voter-${v}`);
  }
  return questions;
}

function uuid(n: number) {
  const h = createHash("sha256").update(`sample-${n}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
