# How it works

English | [日本語](architecture.ja.md)

## The pieces

```mermaid
flowchart LR
  subgraph Phones
    A[Your phone]
    B[Other phones]
  end
  subgraph Server["Node.js server (src/)"]
    API[HTTP API]
    BC[Broadcaster]
  end
  DB[(SQLite file<br/>questions, votes)]

  A -- "POST /api/questions<br/>PUT /api/questions/:id/vote" --> API
  API -- "INSERT / UPDATE" --> DB
  API -- "something changed" --> BC
  BC -- "read the full list" --> DB
  BC -- "Server-Sent Events<br/>GET /api/events" --> A
  BC -- "Server-Sent Events" --> B
```

| Piece | Job | File |
|---|---|---|
| Page | Shows the list, sends questions and votes | `public/app.js` |
| API | Checks the shape of input, calls a use case, turns errors into statuses | `src/interface/http/` |
| Rules | What a valid question is, who may vote | `src/domain/question.ts` |
| Database | Stores questions and votes, enforces one vote per browser | `src/infrastructure/sqlite/` |
| Broadcaster | Pushes the new list to every open page | `src/interface/sse/broadcaster.ts` |

## Layers: where each kind of code lives

```
src/
  domain/          rules that are true no matter how we store or send data
  usecase/         one file per action: ask, vote, mark answered, delete, list, reset
  interface/       how the outside world talks to us: HTTP routes, live updates
  infrastructure/  how we store data: SQLite (the only place with SQL)
  app.ts           wires the pieces together (the only file that knows them all)
```

Imports only point inward: `interface` and `infrastructure` may use `usecase` and `domain`; `usecase` may use `domain`; `domain` uses nothing. A test (`test/architecture.test.ts`) fails if an import points the wrong way.

One question follows the files in this order:

```
public/app.js → interface/http/router.ts → usecase/ask-question.ts → domain/question.ts
  → infrastructure/sqlite/question-repository.ts → interface/sse/broadcaster.ts → every phone
```

The use case does not know SQLite or Server-Sent Events. It asks for a `QuestionRepository` and a `Notifier` (`src/usecase/ports.ts`), and `app.ts` hands it the SQLite and SSE versions. That is why the rules can be tested without a server, and why swapping SQLite for another database touches one folder.

`initial/` keeps everything in one file on purpose, to compare with.

## One question, end to end

```mermaid
sequenceDiagram
  participant You as Your phone
  participant S as Server
  participant DB as SQLite
  participant O as Other phones

  Note over You,O: Every page opened GET /api/events and got the current list
  You->>You: Make an id for the question (uuid)
  You->>S: POST /api/questions {id, body}
  S->>S: Check length (1–280) and rate limit (5/min)
  S->>DB: INSERT OR IGNORE (same id twice = stored once)
  S-->>You: 201 Created
  S->>DB: SELECT the sorted list
  S-->>You: event: full list
  S-->>O: event: full list
  O->>O: Redraw (text only, never HTML)
```

Why the phone makes the id: if the network drops after the server saved the question, the phone retries with the same id and the server ignores the duplicate.

## One vote, sent twice

```mermaid
sequenceDiagram
  participant P as Phone (voter id V)
  participant S as Server
  participant DB as SQLite

  par Double tap
    P->>S: PUT /api/questions/Q/vote
  and
    P->>S: PUT /api/questions/Q/vote
  end
  S->>DB: BEGIN; INSERT OR IGNORE votes (Q, V)
  DB-->>S: 1 row added
  S->>DB: vote_count + 1; COMMIT
  S->>DB: BEGIN; INSERT OR IGNORE votes (Q, V)
  DB-->>S: 0 rows (already there)
  S->>DB: COMMIT (count unchanged)
```

In `initial/`, a vote is just `vote_count + 1`, so the same double tap counts twice. The primary key `(question_id, voter_id)` on the `votes` table is what makes the second request harmless.

## Anonymous voting and its limits

A vote is the API's name for one browser marking "Answer this too" on a question. The count helps the host choose which questions to answer first.

A "voter" is a random id stored in the browser (`localStorage`). There is no login.

- One browser gets one vote per question.
- A private window, another browser, or clearing site data creates a new voter, so one person can vote more than once.
- This is a trade-off: no sign-up for a 2-hour event, in exchange for votes that are good enough to sort questions, not to run an election.

## Why these choices

| Question | Choice | Alternatives and why not |
|---|---|---|
| How do other phones learn about changes? | Server-Sent Events | **Polling** (in `initial/`) is simplest but late and wasteful. **WebSocket** is two-way, but phones only need to listen; sending uses normal requests. SSE reconnects automatically in the browser. |
| Where is data stored? | SQLite file | One file, nothing to install, easy to reset. Only one server can write to it, which is fine for one event. |
| How does a reconnecting phone catch up? | The server sends the full list on every connect | Sending only changes (`event: patch`, allowed by the [API](api.md)) is smaller but needs more care. A full list is simple at this size. |
| How is the code split? | Four layers, imports point inward | One file (as in `initial/`) is quicker to start, but rules end up inside HTTP handling and can only be tested through a server. More layers or a DI container would be more than this service needs. |
| Who can mark questions answered? | Whoever has the host token | Real accounts are more work than a 2-hour event needs. The token is a secret set at deploy time. |

## Deploying changes safely

```mermaid
flowchart LR
  PR[Pull request] --> T{Tests pass?}
  T -- no --> X[Blocked: cannot merge]
  T -- yes --> M[Merge to main]
  M --> D[Deploy to demo app]
  D --> H{/healthz answers?}
  H -- no --> R[Roll back to previous release]
  H -- yes --> OK[Done]
  OK -. "by hand, when ready" .-> L[Deploy to live app]
```

- The **live** app (questions from the audience) and the **demo** app (what we break on stage) have separate data, URLs and secrets.
- Every push to `main` runs the tests, then deploys only the demo app. The live app is deployed by hand.
