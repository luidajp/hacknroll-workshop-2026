import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { InvalidInput } from "../../domain/errors.ts";
import { askQuestion } from "../../usecase/ask-question.ts";
import { deleteQuestion } from "../../usecase/delete-question.ts";
import { listQuestions } from "../../usecase/list-questions.ts";
import { markAnswered } from "../../usecase/mark-answered.ts";
import type { Notifier, QuestionRepository, RateLimiter } from "../../usecase/ports.ts";
import { initialize, reset } from "../../usecase/reset.ts";
import { unvote, vote } from "../../usecase/vote.ts";
import { errorResponse } from "./errors.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATIC: Record<string, [file: string, type: string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
};

export type RouterDeps = {
  questions: QuestionRepository;
  notifier: Notifier;
  postLimiter: RateLimiter;
  hostToken: string;
  connectEvents: (res: ServerResponse) => void;
};

export function createRouter(deps: RouterDeps) {
  const files = Object.fromEntries(
    Object.entries(STATIC).map(([path, [file, type]]) => [
      path,
      { body: readFileSync(new URL(`../../../public/${file}`, import.meta.url)), type },
    ]),
  );

  return async (req: IncomingMessage, res: ServerResponse) => {
    // Split, not new URL(): "//" makes URL throw.
    const path = (req.url ?? "/").split("?")[0];
    const send = (status: number, body?: unknown) => {
      const json = body === undefined ? "" : JSON.stringify(body);
      res.writeHead(status, {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(json),
      });
      res.end(json);
    };
    const needHost = () => {
      if (!isHost(req, deps.hostToken)) {
        send(401, { error: "Host token required" });
        return true;
      }
      return false;
    };
    const voterId = () => {
      const id = String(req.headers["x-voter-id"] ?? "");
      if (!UUID.test(id)) throw new InvalidInput("Missing voter id");
      return id;
    };

    try {
      const file = req.method === "GET" && files[path];
      if (file) {
        res.writeHead(200, {
          "content-type": file.type,
          "content-length": file.body.length,
          "content-security-policy": "default-src 'self'",
          "x-content-type-options": "nosniff",
        });
        return res.end(file.body);
      }
      if (req.method === "GET" && path === "/healthz") return send(200, { ok: true });
      if (req.method === "GET" && path === "/api/questions")
        return send(200, listQuestions(deps));
      if (req.method === "GET" && path === "/api/events") return deps.connectEvents(res);

      if (req.method === "POST" && path === "/api/reset") {
        if (needHost()) return;
        reset(deps);
        return send(204);
      }
      if (req.method === "POST" && path === "/api/initialize") {
        if (needHost()) return;
        initialize(deps);
        return send(204);
      }

      if (req.method === "POST" && path === "/api/questions") {
        const author = voterId();
        const input = await readJson(req);
        if (typeof input?.id !== "string" || !UUID.test(input.id))
          throw new InvalidInput("Invalid question id");
        if (typeof input.body !== "string") throw new InvalidInput("Missing question body");
        askQuestion(deps, input.id, input.body, author);
        return send(201, { id: input.id });
      }

      const one = path.match(/^\/api\/questions\/([^/]+)$/);
      if (one && req.method === "DELETE") {
        if (needHost()) return;
        deleteQuestion(deps, one[1]);
        return send(204);
      }

      const match = path.match(/^\/api\/questions\/([^/]+)\/(vote|answer)$/);
      if (match) {
        const [, questionId, action] = match;
        if (action === "answer" && req.method === "POST") {
          if (needHost()) return;
          const input = await readJson(req);
          if (input?.answer !== undefined && typeof input.answer !== "string")
            throw new InvalidInput("Invalid answer");
          markAnswered(deps, questionId, input?.answer);
          return send(204);
        }
        if (action === "vote" && req.method === "PUT") {
          vote(deps, questionId, voterId());
          return send(204);
        }
        if (action === "vote" && req.method === "DELETE") {
          unvote(deps, questionId, voterId());
          return send(204);
        }
      }

      send(404, { error: "Not found" });
    } catch (err) {
      const { status, message } = errorResponse(err);
      send(status, { error: message });
    }
  };
}

function isHost(req: IncomingMessage, hostToken: string) {
  const given = Buffer.from(req.headers.authorization?.replace(/^Bearer /, "") ?? "");
  const expected = Buffer.from(hostToken);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function readJson(req: IncomingMessage) {
  // Decodes as a stream: a character can be split across two chunks.
  req.setEncoding("utf8");
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 4096) throw new InvalidInput("Request too large");
  }
  try {
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    throw new InvalidInput("Invalid JSON");
  }
}
