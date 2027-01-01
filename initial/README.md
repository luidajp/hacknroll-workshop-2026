# initial: the starting point

English | [日本語](README.ja.md)

The first working version of the Live Q&A, before the talk improves it. It runs, but it has problems on purpose. We find and fix them on stage, ending at [`complete/`](../complete).

## Run

Requires Node.js 26 or later. Nothing to install.

```sh
npm start
```

Open `http://localhost:3000/` in two browser windows side by side.

## Things to try

| Try this | What happens | Fixed in `complete/` by |
|---|---|---|
| Ask a question in one window | The other window shows it up to 3 seconds later | Server-Sent Events push the list at once |
| Open DevTools → Network | A request every 3 seconds per window, even when nothing changed | Updates are sent only when something changes |
| Tap "Answer this too" many times | Every tap raises the count | One mark per browser, kept by the database |
| Send an empty or very long question | It is accepted | 1–280 characters, checked on the server |
| Look for a way to mark a question answered | There is none | Host-only "Mark answered" |

## Test

```sh
npm test
```

## Compare with complete

```sh
cd ..
git diff --no-index initial complete
```
