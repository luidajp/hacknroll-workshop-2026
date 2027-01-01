import { createServer } from "./src/app.ts";

const hostToken = process.env.HOST_TOKEN;
if (!hostToken) {
  console.error("Set HOST_TOKEN, e.g. HOST_TOKEN=change-me npm start");
  process.exit(1);
}

const port = Number(process.env.PORT ?? 3000);
const server = createServer({
  dbPath: process.env.DB_PATH ?? "questions.db",
  hostToken,
  accessLog: process.env.ACCESS_LOG === "ltsv",
});
server.listen(port, () => {
  console.error(`Participants: http://localhost:${port}/`);
  // Production logs are stored and shown on screen; keep the token out of them.
  if (process.env.NODE_ENV !== "production")
    console.error(`Host:         http://localhost:${port}/#host=${hostToken}`);
});

// Open event streams never end by themselves, so close them too.
process.on("SIGTERM", () => {
  server.close();
  server.closeAllConnections();
});
