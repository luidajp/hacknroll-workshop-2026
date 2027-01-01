# formal: checking the voting design with a model

English | [日本語](README.ja.md)

The tests in [`test/`](../test) try the situations we thought of. This folder describes voting as a small set of rules and lets a program try **every** order in which things can happen: a request that arrives late, a retry of a vote that was already stored, a dropped stream, a restart, an answer from the host in the middle of it all.

The model is written in [Quint](https://quint-lang.org/) and checked by TLC, which visits every state the model can reach.

> This checks the design, not the code. Nothing connects the model to the TypeScript automatically: if the code changes, someone must change the model too.

## Run

Needs only Docker. From this folder:

```sh
./run.sh
```

Without a Unix shell, run the same two commands yourself:

```sh
docker build --tag live-qa-formal .
docker run --rm --network none live-qa-formal
```

The first build downloads the tools. After that the whole check takes about a minute. Every line should start with `PASS`:

- `must hold`: TLC visited every state and the properties were true in all of them.
- `must fail`: TLC had to find a counterexample, and did.

To read one counterexample step by step, name a module and a property. Compare each state with the one before it:

```sh
./run.sh noRequestQueue settledButtonAgrees
```

## Properties

All of them are at the end of the `liveQa` module in [`live-qa.qnt`](live-qa.qnt). "Settled" means: the phone is connected, its stream is empty, its taps are finished, and none of its requests is still travelling.

| Property | Meaning |
|---|---|
| `countEqualsVoters` | The count equals the number of browsers holding a vote |
| `onePhoneAddsAtMostOne` | No browser adds more than one to the count |
| `answeredCountIsFrozen` | The count of an answered question never changes again |
| `settledScreenShowsServer` | A connected phone that has read its stream shows the server's count |
| `settledButtonAgrees` | On a settled phone, the button agrees with the stored vote, unless one of the three gaps below has happened to that phone |
| `savedVoteWasAccepted` | A vote that a reload would show is one the server accepted |

They hold for two searches:

| Module | Phones | Taps per phone | Tries per request |
|---|---|---|---|
| `onePhone` | 1 | 2 | 3, as in the code |
| `twoPhones` | 2 | 1 | 2 |

## Known gaps

`settledButtonAgrees` has exceptions because the real page has them. Each gap is a property that TLC must break, so the list cannot hide a gap that does not exist. The count is right in all of them; only the button on one phone is wrong.

| Gap | What happens |
|---|---|
| `gapUnknownOutcome` | The vote is stored but its reply is lost. Then every retry fails, a proxy answers 502, or the host marks the question answered and the retry gets 409. The page goes back to the last accepted vote, but the new one stays stored |
| `gapLateCopy` | The first copy of a request is delayed, its retry succeeds, the person taps again, and then the old copy arrives and undoes the newer tap |
| `gapReload` | The page is reloaded before a reply arrives. The button shows the last accepted vote, while the server may have stored the new one |

The page cannot close these alone: it has no way to ask which votes are stored. The server would have to tell each phone.

## Broken versions

A check that can never fail proves nothing. Each version removes one idea from the design, and TLC must notice:

| Module | Change | Property that breaks |
|---|---|---|
| `countEveryRequest` | Every request moves the count | `countEqualsVoters`, `onePhoneAddsAtMostOne` |
| `noRequestQueue` | A second tap does not wait for the first, so requests or replies can overtake each other | `settledButtonAgrees` |
| `noSnapshotOnReconnect` | A new stream does not start with the current list | `settledScreenShowsServer` |
| `undoSingleTap` | A failed tap undoes only itself, and every button is saved, even while a tap is waiting | `settledButtonAgrees`, `savedVoteWasAccepted` |

The `never…` properties are witnesses. Each says that an interesting situation never happens, and TLC must prove it wrong. This shows that the model really reaches those situations.

## From model to code

| Model action | Code |
|---|---|
| `tapButton`, `tapBeforeRedraw` | `vote.onclick` and `pressing` in [`public/app.js`](../public/app.js) |
| `sendRequest`, `retryAfterNetworkError` | `send()` and the `voting` promise in `public/app.js` |
| `receiveAccepted`, `receiveRejected`, `giveUp` | The end of `vote.onclick`: `confirmed`, `unfinished` and `saveVotes()` |
| `reload` | `myVotes` read from `localStorage` at the top of `public/app.js` |
| `receiveSnapshot` | `events.onmessage` in `public/app.js` |
| `dropStream`, `reconnect` | `connect()` in `public/app.js`; `connect()` and `sendAll()` in [`broadcaster.ts`](../src/interface/sse/broadcaster.ts) |
| `handleRequest` | [`vote.ts`](../src/usecase/vote.ts) and `changeVote()` in [`question-repository.ts`](../src/infrastructure/sqlite/question-repository.ts) |
| `markAnswered` | [`mark-answered.ts`](../src/usecase/mark-answered.ts) |
| `restart` | `SIGTERM` in [`main.ts`](../main.ts), or a crash |
| `loseRequest` | The network |

## Left out

- Posting and deleting questions, the rate limit, list order, reset and the sample board. There is one question, and it always exists.
- Patch events. The app sends only snapshots.
- Time. The model says what can happen, never how soon, so it says nothing about the 2-second rule.
- A dead stream that still looks open. The model counts it as dropped.
- Two tabs of one browser, and a browser that cannot write to `localStorage`.
- More phones, taps or tries than the table above. Nothing is known beyond those limits.
