import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import { DatabaseSync } from "node:sqlite";

const STATIC: Record<string, [file: string, type: string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
};

export function createServer({ dbPath }: { dbPath: string }) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS questions (
      id         TEXT PRIMARY KEY,
      body       TEXT NOT NULL,
      vote_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
  `);
  const files = Object.fromEntries(
    Object.entries(STATIC).map(([path, [file, type]]) => [
      path,
      { body: () => readFileSync(new URL(`./public/${file}`, import.meta.url)), type },
    ]),
  );

  const server = http.createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    const send = (status: number, body?: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };

    const file = req.method === "GET" && files[path];
    if (file) {
      res.writeHead(200, { "content-type": file.type });
      return res.end(file.body());
    }

    if (req.method === "GET" && path === "/api/questions") {
      const rows = db
        .prepare(
          "SELECT id, body, vote_count AS votes FROM questions ORDER BY vote_count DESC, created_at ASC",
        )
        .all();
      return send(200, rows);
    }

    if (req.method === "POST" && path === "/api/questions") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const { body } = JSON.parse(raw);
      const id = randomUUID();
      db.prepare("INSERT INTO questions (id, body, created_at) VALUES (?, ?, ?)").run(
        id,
        body,
        Date.now(),
      );
      return send(201, { id });
    }

    const vote = path.match(/^\/api\/questions\/([^/]+)\/vote$/);
    if (req.method === "POST" && vote) {
      db.prepare("UPDATE questions SET vote_count = vote_count + 1 WHERE id = ?").run(vote[1]);
      return send(204);
    }

    send(404, { error: "Not found" });
  });

  server.on("close", () => db.close());
  return server;
}
