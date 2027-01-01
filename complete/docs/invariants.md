# What must not break

English | [日本語](invariants.ja.md)

Each row is a rule of the service and the check that fails when the rule breaks. [architecture.md](architecture.md) explains why the code is built this way; this page lists what must stay true.

> Add a row only together with a check that fails when the row breaks. If no such check exists yet, put the row under "Not protected yet" with the reason.

## 1. Structure

| # | Must not break | Caught by |
|---|---|---|
| A1 | Imports point inward only (domain ← usecase ← interface / infrastructure) | `architecture.test.ts` "imports only point inward" |
| A2 | Domain and use cases run without HTTP | `domain.test.ts`, `usecase.test.ts` (no server is started) |

## 2. Questions and votes

| # | Must not break | Caught by |
|---|---|---|
| B1 | A question is 1–280 characters after trimming | `domain.test.ts` "a question must be 1 to 280 characters"; `api.test.ts` "empty and too long questions are rejected" |
| B2 | Sending the same question id twice stores it once | `usecase.test.ts` "asking the same question id twice"; `api.test.ts` "resending the same question id" |
| B3 | **One vote per browser per question** | `usecase.test.ts` "a repeated vote changes nothing"; `api.test.ts` "voting twice from the same browser counts once", "removing a vote twice decrements once" |
| B4 | Concurrent votes are neither lost nor duplicated | `api.test.ts` "concurrent votes are neither lost nor duplicated" |
| B5 | An answered question cannot be voted on | `domain.test.ts`; `usecase.test.ts`; `api.test.ts` "voting on an answered question returns 409" |
| B6 | Order: unanswered first, most votes, then oldest | `domain.test.ts` "the list puts unanswered first"; `api.test.ts` "questions are sorted" |
| B7 | A written answer is 1–1000 characters after trimming; the host can add it later and correct it | `domain.test.ts` "an answer must be 1 to 1000 characters"; `usecase.test.ts` "a written answer can be added later" |
| B8 | A database from an earlier version keeps its questions after an update | `usecase.test.ts` "a database from before written answers" |

B3 and B4 are what the "tests and quality" part of the talk breaks on purpose: remove `if (changes)` in `src/infrastructure/sqlite/question-repository.ts` and four tests fail.

## 3. Input and errors

| # | Must not break | Caught by |
|---|---|---|
| C1 | One browser posts at most 5 questions per minute | `usecase.test.ts` "asking over the limit"; `api.test.ts` "posting too fast is rate limited" |
| C2 | Voting on or answering an unknown question returns 404 | `usecase.test.ts`; `api.test.ts` "voting on an unknown question returns 404" |
| C3 | Only the host can mark answered, write answers, delete, reset or initialize | `api.test.ts` "only the host can mark a question answered or reset", "only the host can write an answer", "only the host can initialize", "only the host can delete a question" |
| C4 | Request bodies over 4 KB are refused | `api.test.ts` "a request body over 4 KB is rejected" |
| C5 | **Unexpected errors do not leak details**, but are logged | `errors.test.ts` "an unexpected error is a 500 that hides details but logs them" |
| C6 | Every domain error has one HTTP status, in one place | `errors.test.ts` "each domain error maps to its HTTP status" |
| C7 | A malformed path never stops the server | `api.test.ts` "a malformed path gets a 404 and the server keeps running" |
| C8 | Text in any language is stored as typed | `api.test.ts` "a character split across two network packets is stored intact" |

## 4. Live updates

| # | Must not break | Caught by |
|---|---|---|
| D1 | A connected phone gets the current list, then every change (snapshot or patch) | `api.test.ts` "a connected phone gets the current list, then every change" |
| D2 | A change reaches a connected phone within 2 seconds under load | `bench` (consistency check and scoring) |
| D3 | A phone that stops reading cannot use up the server's memory | `broadcaster.test.ts` "a phone that stops reading is dropped" |
| D4 | After lost, repeated or late requests, dropped connections and restarts, the count is still right and a connected phone shows it | [`formal/`](../formal/README.md), a model of the design, not of the code: `countEqualsVoters`, `settledScreenShowsServer` |

## 5. Running

| # | Must not break | Caught by |
|---|---|---|
| E1 | The health check answers | `api.test.ts` "the health check answers"; deploy workflow checks `/healthz` |
| E2 | Nothing reaches `main` without passing the tests | CI `test` job with branch protection |
| E3 | Stopping the app is quick and clean, even with phones connected | `shutdown.test.ts` "the app stops cleanly on SIGTERM" |

## Not protected yet

| # | Must not break | Why not | How to protect it |
|---|---|---|---|
| X1 | One vote per **person** | No login by design; a private window is a new voter | Accounts, if an event ever needs real voting |
| X2 | Questions are shown as text, never as HTML | The page uses `textContent`, checked by hand only | A browser test that posts `<img onerror>` and checks the DOM |
| X3 | The rate limit survives a restart | Counts are kept in memory | Store counts in the database |
| X4 | The service stays up during a deploy | SQLite allows one server; a deploy stops it for seconds | Do not deploy during an event |
| X5 | The post limit cannot be avoided | It counts per browser id, and a script can invent new ids | Accounts; people at one venue share an address, so a limit per address would block them all |
| X6 | A tap votes for the question that was pressed, even if an update arrives meanwhile | The page waits for the finger to lift; checked by hand in Chrome only | A browser test that holds a button while another vote arrives |
| X7 | The vote button always agrees with the stored vote | A lost reply, a late copy of a request or a reload can leave one phone's button wrong; the count stays right. See [`formal/`](../formal/README.md) | The server tells each phone which votes it has stored |

A vote arriving while the host marks the same question answered is safe: Node runs one request's checks and its SQLite write without interruption, so the two cannot interleave in one process.
