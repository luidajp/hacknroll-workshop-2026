# Ship like a forward deployed engineer

English | [日本語](README.ja.md)

Code for the Hack&Roll 2027 pre-event workshop by Luida.

We follow one small web service, a live Q&A board, from its first build to its next release. You join from your phone, ask a question, mark others you also want answered, and watch the list update on every screen without reloading. These marks help the speaker choose which questions to answer first. Then we look at how one question travels from the browser to the server, into the database, and out to every other phone, and how to change the service safely while people are using it.

## Pick your path

| You want to… | Start here |
|---|---|
| **Just watch and read** (no setup) | [How it works](complete/docs/architecture.md), then compare [`initial/`](initial) and [`complete/`](complete) on GitHub |
| **Run it on your laptop** | [`complete/` README](complete/README.md) (Node.js 26, no packages to install) |
| **Take the optional performance challenge** | [`bench/` README](bench/README.md) (also needs Go 1.25) |

## What is in this repository

| Folder | What it is |
|---|---|
| [`initial/`](initial) | The starting point. It runs, but has problems we fix during the talk. |
| [`complete/`](complete) | The finished service: live updates, one vote per browser, tests, a formal model. Its [`docs/`](complete/docs) cover the design, the API and what must not break. |
| [`bench/`](bench) | The checker for the performance challenge, built on [isucandar](https://github.com/isucon/isucandar). |

All changes between the two versions:

```sh
git diff --no-index initial complete
```

## Working on this repository

| Tool | Version | Pinned in |
|---|---|---|
| Node.js | 26.15.0 (LTS) | `.node-version` (read by nodenv and CI) |
| npm | 11.21.3 | `packageManager` in `package.json` |
| Go | 1.26.1 | `bench/.go-version` (read by goenv and CI) |

```sh
npm ci              # Biome and TypeScript, for checks only
npm run typecheck   # Node strips types without checking them; this is the type check
npm run lint        # Biome: lint, format and file-name rules
npm run format      # fix formatting
npm test            # tests of initial/ and complete/
```

Running the app needs none of this.

`package-lock.json` is generated on Linux so it lists every platform's Biome binary (npm on macOS records only its own, [npm/cli#4828](https://github.com/npm/cli/issues/4828)). After changing dependencies:

```sh
docker run --rm --platform linux/amd64 -v "$PWD:/work" -w /work node:26 \
  bash -c 'rm -rf node_modules package-lock.json && npm install'
npm ci
```

## License

MIT. See [LICENSE](LICENSE). The app has no third-party runtime dependencies. The checker depends on isucandar (MIT); see [`bench/README.md`](bench/README.md#license).
