import type { ServerResponse } from "node:http";
import type { Question } from "../../domain/question.ts";
import type { Notifier } from "../../usecase/ports.ts";

// A phone that stopped reading: dropping it beats buffering for it until memory runs out.
// The page reconnects by itself and gets a fresh list.
const MAX_UNSENT_BYTES = 20_000_000;

// Sends the full list on connect and after every change.
export function createBroadcaster(list: () => Question[]): Notifier & {
  connect(res: ServerResponse): void;
  close(): void;
} {
  const clients = new Set<ServerResponse>();
  const sendAll = () => {
    const message = `data: ${JSON.stringify(list())}\n\n`;
    for (const res of clients)
      res.writableLength > MAX_UNSENT_BYTES ? res.destroy() : res.write(message);
  };
  // Keeps proxies from dropping idle streams.
  const heartbeat = setInterval(() => {
    for (const res of clients) res.write(": ping\n\n");
  }, 20_000);
  heartbeat.unref();

  return {
    connect(res) {
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      res.write(`retry: 2000\ndata: ${JSON.stringify(list())}\n\n`);
      clients.add(res);
      res.on("close", () => clients.delete(res));
    },
    questionsChanged: sendAll,
    allChanged: sendAll,
    close: () => clearInterval(heartbeat),
  };
}
