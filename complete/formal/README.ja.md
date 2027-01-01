# formal: 投票の設計をモデルで検査する

[English](README.md) | 日本語

[`test/`](../test) のテストは、私たちが思いついた状況を試します。このフォルダでは、投票の仕組みを少数の規則として書き、起こりうる順序を**すべて**プログラムに試させます。たとえば、遅れて届くリクエスト、保存済みの投票の再送、切れたストリーム、再起動、その途中でホストが付ける回答済みの印です。

モデルは [Quint](https://quint-lang.org/) で書き、TLC で検査します。TLC は、モデルが到達できる状態をすべて調べます。

> 検査するのは設計であり、コードではありません。モデルと TypeScript を自動で結び付ける仕組みはないので、コードを変えたら、モデルも人が直す必要があります。

## 実行

必要なのは Docker だけです。このフォルダで実行します。

```sh
./run.sh
```

Unix のシェルがない環境では、同じ内容の2つのコマンドを直接実行します。

```sh
docker build --tag live-qa-formal .
docker run --rm --network none live-qa-formal
```

初回のビルドではツールをダウンロードします。その後の検査は全体で1分ほどです。すべての行が `PASS` で始まれば成功です。

- `must hold`: TLC がすべての状態を調べ、どの状態でも性質が成り立った。
- `must fail`: TLC が反例を見つけなければならず、実際に見つけた。

反例を1つ選んで順に読むには、モジュールと性質の名前を渡します。各状態を、1つ前の状態と見比べてください。

```sh
./run.sh noRequestQueue settledButtonAgrees
```

## 性質

すべて [`live-qa.qnt`](live-qa.qnt) の `liveQa` モジュールの末尾にあります。「落ち着いた」とは、スマートフォンが接続中で、ストリームに未読がなく、タップの処理がすべて終わり、そのスマートフォンのリクエストが通信途中に残っていない状態を指します。

| 性質 | 意味 |
|---|---|
| `countEqualsVoters` | 票数は、投票を保存しているブラウザの数に等しい |
| `onePhoneAddsAtMostOne` | 1つのブラウザが票数に足すのは多くても1 |
| `answeredCountIsFrozen` | 回答済みの質問の票数は二度と変わらない |
| `settledScreenShowsServer` | 接続中でストリームを読み終えたスマートフォンは、サーバーの票数を表示する |
| `settledButtonAgrees` | 落ち着いたスマートフォンのボタンは、保存された投票と一致する。ただし、下に挙げる3つの隙間のどれかがそのスマートフォンで起きた場合を除く |
| `savedVoteWasAccepted` | 再読み込みで表示される投票は、サーバーが受理したものである |

次の2つの範囲で成り立ちます。

| モジュール | スマートフォン | 1台あたりのタップ | 1リクエストの試行 |
|---|---|---|---|
| `onePhone` | 1 | 2 | 3（コードと同じ） |
| `twoPhones` | 2 | 1 | 2 |

## 既知の隙間

`settledButtonAgrees` に例外があるのは、実際のページにその例外があるからです。どの隙間も、TLC が必ず破る性質として書いてあるので、実在しない隙間を例外に紛れ込ませることはできません。どの場合も票数は正しく、間違うのは1台のボタンの表示だけです。

| 隙間 | 起こること |
|---|---|
| `gapUnknownOutcome` | 投票は保存されたが、応答が失われる。その後、再送がすべて失敗する、プロキシが 502 を返す、またはホストが回答済みにして再送が 409 になる。ページは最後に受理された投票の表示に戻すが、新しい投票は保存されたまま残る |
| `gapLateCopy` | リクエストの最初の1通が遅れ、再送が成功し、利用者がもう一度タップした後に、古い1通が届いて新しいタップを打ち消す |
| `gapReload` | 応答が届く前にページを再読み込みする。ボタンは最後に受理された投票を表示するが、サーバーは新しい投票を保存しているかもしれない |

これらはページだけでは直せません。どの投票が保存されているかを、ページから問い合わせる方法がないためです。サーバーが各スマートフォンに知らせる必要があります。

## わざと壊した版

決して失敗しない検査は、何も示しません。次の版は設計の工夫を1つずつ外したもので、TLC はそれに気付かなければなりません。

| モジュール | 変更 | 破れる性質 |
|---|---|---|
| `countEveryRequest` | リクエストのたびに票数が動く | `countEqualsVoters`、`onePhoneAddsAtMostOne` |
| `noRequestQueue` | 2回目のタップが1回目を待たないため、リクエストや応答が追い越し合う | `settledButtonAgrees` |
| `noSnapshotOnReconnect` | 新しいストリームの最初に現在の一覧を送らない | `settledScreenShowsServer` |
| `undoSingleTap` | 失敗したタップは自分の分だけを取り消し、待っているタップがあってもすべてのボタンの状態を保存する | `settledButtonAgrees`、`savedVoteWasAccepted` |

`never…` という名前の性質は、到達の確認です。「この状況は決して起こらない」と書いてあり、TLC はそれが誤りだと示さなければなりません。これで、モデルがその状況に実際に到達することがわかります。

## モデルとコードの対応

| モデルの操作 | コード |
|---|---|
| `tapButton`、`tapBeforeRedraw` | [`public/app.js`](../public/app.js) の `vote.onclick` と `pressing` |
| `sendRequest`、`retryAfterNetworkError` | `public/app.js` の `send()` と `voting` の Promise |
| `receiveAccepted`、`receiveRejected`、`giveUp` | `vote.onclick` の終わり。`confirmed`、`unfinished`、`saveVotes()` |
| `reload` | `public/app.js` の先頭で `localStorage` から読む `myVotes` |
| `receiveSnapshot` | `public/app.js` の `events.onmessage` |
| `dropStream`、`reconnect` | `public/app.js` の `connect()`、[`broadcaster.ts`](../src/interface/sse/broadcaster.ts) の `connect()` と `sendAll()` |
| `handleRequest` | [`vote.ts`](../src/usecase/vote.ts) と、[`question-repository.ts`](../src/infrastructure/sqlite/question-repository.ts) の `changeVote()` |
| `markAnswered` | [`mark-answered.ts`](../src/usecase/mark-answered.ts) |
| `restart` | [`main.ts`](../main.ts) の `SIGTERM`、または異常終了 |
| `loseRequest` | ネットワーク |

## 省いたもの

- 質問の投稿と削除、投稿の回数制限、一覧の順序、リセット、サンプルデータ。質問は1つで、常に存在する。
- patch イベント。このアプリはスナップショットだけを送る。
- 時間。モデルが示すのは何が起こりうるかで、どれだけ早く起こるかではない。2秒以内という規則については何も言えない。
- 切れているのに開いて見えるストリーム。モデルでは切断として扱う。
- 1つのブラウザの2つのタブと、`localStorage` に書き込めないブラウザ。
- 上の表を超える台数、タップ、試行。その範囲を超えた場合については何もわからない。
