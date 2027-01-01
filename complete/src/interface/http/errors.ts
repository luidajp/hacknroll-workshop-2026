import { AlreadyAnswered, InvalidInput, NotFound, RateLimited } from "../../domain/errors.ts";

// The only place where errors become HTTP statuses.
const STATUS: [new (message: string) => Error, number][] = [
  [InvalidInput, 400],
  [NotFound, 404],
  [AlreadyAnswered, 409],
  [RateLimited, 429],
];

export function errorResponse(err: unknown): { status: number; message: string } {
  const status = STATUS.find(([type]) => err instanceof type)?.[1];
  if (status && err instanceof Error) return { status, message: err.message };
  // Details go to the log, never to the client.
  console.error(err);
  return { status: 500, message: "Internal error" };
}
