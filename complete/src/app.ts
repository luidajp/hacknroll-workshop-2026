import http from "node:http";
import { slidingWindowLimiter } from "./infrastructure/memory/rate-limiter.ts";
import { openQuestionRepository } from "./infrastructure/sqlite/question-repository.ts";
import { logAccess } from "./interface/http/access-log.ts";
import { createRouter } from "./interface/http/router.ts";
import { createBroadcaster } from "./interface/sse/broadcaster.ts";

type Options = {
  dbPath: string;
  hostToken: string;
  postsPerMinute?: number;
  accessLog?: boolean;
};

// Composition root: the only file that knows every concrete implementation.
export function createServer({
  dbPath,
  hostToken,
  postsPerMinute = 5,
  accessLog = false,
}: Options) {
  const questions = openQuestionRepository(dbPath);
  const broadcaster = createBroadcaster(() => questions.list());
  const route = createRouter({
    questions,
    notifier: broadcaster,
    postLimiter: slidingWindowLimiter(postsPerMinute, 60_000),
    hostToken,
    connectEvents: broadcaster.connect,
  });

  const server = http.createServer((req, res) => {
    if (accessLog) logAccess(req, res);
    route(req, res);
  });
  server.on("close", () => {
    broadcaster.close();
    questions.close();
  });
  return server;
}
