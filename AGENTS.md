# Guide for coding agents

Code for a beginner-friendly workshop: a small live Q&A service, before and after.

| Folder | What it is |
|---|---|
| `initial/` | The starting app. Its problems are the exercises: fix them when asked, not unasked. |
| `complete/` | The finished service, one possible answer. Point to it when it helps; do not copy it into `initial/` unasked. |
| `bench/` | The Go checker for the performance challenge. Never change it to get a better score. |

The person you help may be new to web development: explain changes in plain words and keep them small.

## Commands

- Run an app: `npm start` in `initial/`, or `HOST_TOKEN=change-me npm start` in `complete/`. Both use port 3000. No `npm install` is needed.
- After changing a file in `public/`, reload the page. In `complete/`, restart the app first: it reads them once at startup.
- Test: `npm test` in either folder. One file: `node --test complete/test/usecase.test.ts`.
- Checks, after `npm ci` in this folder: `npm run typecheck`, `npm run lint`, `npm run format`.

## Code

- Node 26 runs `.ts` files directly by stripping types. Use explicit `.ts` import extensions.
- The apps have no runtime dependencies: `node:http`, `node:sqlite`, and hand-written Server-Sent Events. Keep it that way.
- In `complete/`, imports point inward only: `interface` and `infrastructure` → `usecase` → `domain`. A test checks this. `src/app.ts` wires everything together.
- `complete/docs/api.md` says what the service promises; `complete/docs/invariants.md` links each rule to its test. Change a rule and its test together.
- English and Japanese documents have the same content; update both.
