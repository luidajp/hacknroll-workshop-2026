# complete: the finished Live Q&A

English | [日本語](README.ja.md)

The service as it stands at the end of the talk. Also the starting point for the [performance challenge](../bench/README.md).

- Live updates with Server-Sent Events
- "Answer this too" once per browser, safe against retries and double taps
- Only the host can write answers, mark questions answered, delete them or reset
- Input limits (1–280 characters, 5 questions per minute per browser)

| Document | What it covers |
|---|---|
| [docs/architecture.md](docs/architecture.md) | How it works, the layers, and why |
| [docs/api.md](docs/api.md) | Application manual: API and live-update rules |
| [docs/invariants.md](docs/invariants.md) | What must not break, and the test that catches it |

## Run

Requires Node.js 26 or later. Nothing to install.

```sh
HOST_TOKEN=change-me npm start
```

```
Participants: http://localhost:3000/
Host:         http://localhost:3000/#host=change-me
```

1. Open `http://localhost:3000/` in two browser windows (or one normal and one private window).
2. Ask a question in one. It appears in the other within a second, without reloading.
3. Tap "Answer this too" on a question. Tap again to remove your mark.
4. Open the host URL to see **Write answer**, **Mark answered**, **Delete** and **Reset all questions**.

From a phone on the same Wi-Fi: `http://<your laptop's IP>:3000/`.

Windows PowerShell: `$env:HOST_TOKEN="change-me"; npm start`.

Or keep settings in a file: `cp .env.example .env`, edit it, then `npm start`. `npm run dev` restarts the server when a file changes.

| Variable | Default | Meaning |
|---|---|---|
| `HOST_TOKEN` | (required) | Secret for host actions |
| `PORT` | `3000` | Port to listen on |
| `DB_PATH` | `questions.db` | SQLite file |
| `ACCESS_LOG` | (off) | `ltsv` prints an access log to stdout for [alp](https://github.com/tkuchiki/alp) |

## Test

```sh
npm test
```

All tests should pass. Test names describe the rules of the service; [docs/invariants.md](docs/invariants.md) maps each rule to its test.

## Reset the data

Stop the server, then `npm run reset`. This deletes `questions.db`. The host can also use **Reset all questions** in the page.

## Files

| Path | Role |
|---|---|
| `main.ts` | Reads settings and starts the server |
| `src/app.ts` | Wires the pieces together |
| `src/domain/` | Rules: valid questions, who may vote, list order |
| `src/usecase/` | One file per action; `ports.ts` lists what they need |
| `src/interface/http/` | Routes, input checks, error → status table, access log |
| `src/interface/sse/` | Live updates to every open page |
| `src/infrastructure/sqlite/` | The only place with SQL; sample data for the challenge |
| `public/` | The page (HTML, CSS, plain JavaScript) |
| `test/` | Domain, use case, API, error and architecture tests |
| `formal/` | A model of the voting design, checked in every possible order of events |
| `Dockerfile` | Deploy config |

The API is in [docs/api.md](docs/api.md).

## Common problems

| Symptom | Cause and fix |
|---|---|
| `SyntaxError` or `Unknown file extension ".ts"` | Node.js is older than 26. Install Node.js 26 or later. |
| `Set HOST_TOKEN` and the server exits | Start it with `HOST_TOKEN=change-me npm start`. |
| `EADDRINUSE: address already in use :::3000` | Another server is running. Stop it, or use `PORT=3001`. |
| Phone cannot open the page | Laptop and phone must be on the same network, and the firewall must allow port 3000. Some venue Wi-Fi blocks this; use two browser windows instead. |
| A private window can vote again | Expected: one vote per browser, not per person. See [Anonymous voting](docs/architecture.md#anonymous-voting-and-its-limits). |
