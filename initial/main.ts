import { createServer } from "./server.ts";

const port = Number(process.env.PORT ?? 3000);
const server = createServer({ dbPath: process.env.DB_PATH ?? "questions.db" });
server.listen(port, () => console.log(`Open http://localhost:${port}/`));
