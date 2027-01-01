# Application manual: Live Q&A API

English | [日本語](api.ja.md)

The behaviour the service promises. The page (`public/app.js`) and the [checker](../../bench/README.md) rely on it. In the performance challenge, you may change any code as long as everything on this page stays true.

## Question

```json
{ "id": "3f0c…", "body": "How do you roll back?", "votes": 3, "answered": false, "createdAt": 1799999999999 }
```

| Field | Meaning |
|---|---|
| `id` | UUID chosen by the browser that asked |
| `body` | 1–280 characters, trimmed |
| `votes` | Number of browsers that marked "Answer this too"; kept as `votes` in the API |
| `answered` | Marked answered by the host |
| `answer` | The host's written answer, 1–1000 characters, trimmed. Absent when there is none |
| `createdAt` | Milliseconds since 1970 (UTC) |

**List order**: unanswered first; then more votes first; then older (`createdAt`) first.

## Headers

| Header | Used for |
|---|---|
| `x-voter-id: <uuid>` | Identifies the browser for posting and voting. The page keeps it in `localStorage` |
| `authorization: Bearer <HOST_TOKEN>` | Host-only actions |

Errors return `{"error": "<message>"}` with the status below.

## Endpoints

| Method and path | Who | Success | Errors |
|---|---|---|---|
| `GET /api/questions` | anyone | `200`, all questions in list order | |
| `GET /api/events` | anyone | Event stream, see below | |
| `POST /api/questions` `{"id","body"}` | `x-voter-id` | `201 {"id"}`. Same `id` again: `201`, stored once | `400` bad input, `429` more than 5 per minute from one browser |
| `PUT /api/questions/:id/vote` | `x-voter-id` | `204`. Repeating it changes nothing | `400`, `404` unknown, `409` answered |
| `DELETE /api/questions/:id/vote` | `x-voter-id` | `204`. Repeating it changes nothing | `400`, `404`, `409` |
| `POST /api/questions/:id/answer` `{"answer"}` | host | `204`, marked answered. `answer` adds or replaces the written answer; without it (or without a body) any stored answer stays | `400` bad answer, `401`, `404` |
| `DELETE /api/questions/:id` | host | `204`, question and its votes removed. Repeating it changes nothing | `401` |
| `POST /api/reset` | host | `204`, empty board | `401` |
| `POST /api/initialize` | host | `204`, sample board (below) | `401` |
| `GET /healthz` | anyone | `200 {"ok":true}` | |

Request bodies over 4 KB are refused with `400`.

## Live updates: `GET /api/events`

Server-Sent Events (`text/event-stream`). Two kinds of event:

| Event | `data` | Meaning |
|---|---|---|
| (no `event:` line) | All questions, in list order | **Snapshot**: replace what the phone shows |
| `event: patch` | The questions that changed, any order | **Patch**: update or add these by `id`, then re-sort |

Rules:

1. The first event after connecting is a snapshot.
2. After `reset`, `initialize` or a deleted question, the server sends a snapshot.
3. Every change (new question, vote, removed vote, answered, deleted) reaches connected phones within **2 seconds**, as a snapshot or a patch.
4. Comment lines (starting with `:`) may be sent to keep the connection open.

`complete/` sends only snapshots. Patches are allowed so the server can send less.

## Sample board: `POST /api/initialize`

Deletes everything, then loads a fixed board used by the performance challenge:

- 2,000 questions and 20,000 votes in total
- every 20th question is answered
- a few questions hold most of the votes

The board is the same on every call. Initialize should finish within 10 seconds.

`POST /api/reset` (an empty board) is what the host uses before a real session; the page's **Reset all questions** button calls it.
