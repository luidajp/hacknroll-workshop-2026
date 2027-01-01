# bench: performance challenge manual

English | [日本語](README.ja.md)

Optional challenge: make [`complete/`](../complete) handle a busy event better **without breaking any rule of the service**. This folder holds the rules and the checker that scores your app.

The format follows [ISUCON](https://isucon.net/): an application manual says what the service must do ([`complete/docs/api.md`](../complete/docs/api.md)), and this day manual says how runs are scored. The checker is built on [isucandar](https://github.com/isucon/isucandar), the framework behind ISUCON's checkers.

## Rules

You may change anything in `complete/`: code, queries, indexes, how updates are sent, even the database. These must stay true:

1. Everything in the [application manual](../complete/docs/api.md).
2. `npm test` in `complete/` passes. You may rewrite tests of internals you replaced, but not `test/api.test.ts`.
3. The page in `public/` keeps working in a browser.

Not allowed:

- Changing the checker, or making the app behave differently when it detects the checker (by address, user agent, ids, timing).
- Running the checker against anything but your own machine. It deletes all data.

## Requirements

| Tool | Version |
|---|---|
| Node.js | 26 or later (for the app) |
| Go | 1.25 or later |

## Run

Terminal 1, the app:

```sh
cd complete
HOST_TOKEN=change-me npm start
```

Terminal 2, the checker:

```sh
cd bench
go build -o bench .
./bench -host-token change-me -scenario mixed -duration 30s
```

Example output (numbers differ by machine):

```
operation        ok    late  errors       p50       p99
post             24       1       0   101.1ms   152.2ms
vote           1010      19       0   123.4ms   286.3ms
browse         1271       -       0     107ms   3.1369s
reconnect        70       -       0     194ms   3.7688s

PASS score=1130 (post 24×5 + vote 1010×1 - errors 0)
```

`ok` counts posts and votes that reached a phone in time; `late` those that arrived after 2 seconds or not at all. Latency for post and vote is from sending until a phone shows it.

| Flag | Default | Meaning |
|---|---|---|
| `-target` | `http://localhost:3000` | App URL |
| `-host-token` | `$HOST_TOKEN` | Host token, used to initialize |
| `-scenario` | `mixed` | See below |
| `-duration` | `30s` | Length of the load phase |
| `-seed` | `1` | Same seed, same questions and voters |

## How a run works

1. **Initialize**: `POST /api/initialize` loads the sample board (2,000 questions, 20,000 votes).
2. **Consistency check**: the checker posts, votes twice, removes the vote, marks answered, sends bad input, and watches a connected phone. Any wrong answer fails the run here.
3. **Initialize again**, then read the board as the starting point.
4. **Load** for `-duration`: 50 phones stay connected while others browse, vote, reconnect and post.
5. **Validation**: every vote count must equal the starting count plus the votes the checker sent; every posted question must exist.

## Scoring

| Event | Points |
|---|---|
| A posted question reaches the watched phone within 2 s of sending | +5 |
| A vote reaches the watched phone within 2 s of sending | +1 |
| A request fails (error status, timeout, broken response) | −1 |
| Arrives later than 2 s | 0 |

The score never goes below 0. The run **fails** (no score) when:

- initialize or the consistency check fails;
- any vote count or question is wrong at validation, or any list is out of order.

## Scenarios

| `-scenario` | Simulates |
|---|---|
| `browse` | Many people refreshing the list |
| `hotvote` | Everyone upvoting the same few questions, with double taps |
| `reconnect` | Phones dropping off and reconnecting at once |
| `mixed` | All of the above |

## Measuring

Change one thing at a time and run the checker again. To see which requests cost the most, start the app with an access log and summarise it with [alp](https://github.com/tkuchiki/alp):

```sh
HOST_TOKEN=change-me ACCESS_LOG=ltsv npm start > access.log
alp ltsv --file access.log -m '/api/questions/.+/vote,/api/questions/.+/answer' --sort sum -r
```

`GET /api/events` shows how long streams stayed open, not how slow they were. For CPU, run `node --cpu-prof main.ts` and open the `.cpuprofile` file in Chrome DevTools.

## Where to start

Look at what happens on every vote: who gets told, and how much is sent. Several independent changes each raise the score; none of them needs a new dependency.

## Practice and ranking

For practice, the same `-seed` replays the same input, so before/after comparisons are fair; timing still varies a little, so run each version a few times. If an official ranking is held, it runs everyone's app on the same machine with seeds not published in advance.

## How the code is organised

| File | isucandar part | Role |
|---|---|---|
| `main.go` | `isucandar.Benchmark` | Flags, runs the steps, prints the result and pass/fail |
| `scenario.go` | `Prepare` / `Load` / `Validation`, `worker`, `score` | What each simulated person does and how it scores |
| `check.go` | `failure` | The consistency check before the load |
| `action.go` | `agent` | HTTP calls and the event stream, one `agent` per browser |

## License

MIT, like the rest of this repository. The checker depends on [isucandar](https://github.com/isucon/isucandar):

> The MIT License (MIT)
> Copyright (c) 2020 Sho Kusano
