# 仕組みの説明

[English](architecture.md) | 日本語

## 構成要素

```mermaid
flowchart LR
  subgraph Phones["スマホ"]
    A[自分のスマホ]
    B[他のスマホ]
  end
  subgraph Server["Node.js サーバー (src/)"]
    API[HTTP API]
    BC[配信]
  end
  DB[(SQLite ファイル<br/>questions, votes)]

  A -- "POST /api/questions<br/>PUT /api/questions/:id/vote" --> API
  API -- "INSERT / UPDATE" --> DB
  API -- "変更があった" --> BC
  BC -- "一覧全体を読む" --> DB
  BC -- "Server-Sent Events<br/>GET /api/events" --> A
  BC -- "Server-Sent Events" --> B
```

| 要素 | 役割 | ファイル |
|---|---|---|
| ページ | 一覧を表示し、質問と投票を送る | `public/app.js` |
| API | 入力の形を検査し、ユースケースを呼び、エラーをステータスに変える | `src/interface/http/` |
| 規則 | 正しい質問とは何か、誰が投票できるか | `src/domain/question.ts` |
| データベース | 質問と票を保存し、ブラウザごとに1票の制約を守らせる | `src/infrastructure/sqlite/` |
| 配信 | 開いているすべてのページに新しい一覧を送る | `src/interface/sse/broadcaster.ts` |

## 層: どの種類のコードをどこに置くか

```
src/
  domain/          保存や送信の方法に関係なく成り立つ規則
  usecase/         操作ごとに1ファイル: 質問する、投票する、回答済みにする、削除、一覧、初期化
  interface/       外部とのやりとり: HTTP のルーティング、即時更新の配信
  infrastructure/  データの保存方法: SQLite（SQL はここにしかない）
  app.ts           部品を組み立てる（すべての部品を知っている唯一のファイル）
```

import は内側にだけ向けます。`interface` と `infrastructure` は `usecase` と `domain` を使ってよく、`usecase` は `domain` を使ってよく、`domain` は何も使いません。向きが逆の import があると、テスト（`test/architecture.test.ts`）が失敗します。

一つの質問は、次の順にファイルを通ります。

```
public/app.js → interface/http/router.ts → usecase/ask-question.ts → domain/question.ts
  → infrastructure/sqlite/question-repository.ts → interface/sse/broadcaster.ts → すべての端末
```

ユースケースは SQLite も Server-Sent Events も知りません。必要なのは `QuestionRepository` と `Notifier`（`src/usecase/ports.ts`）だけで、`app.ts` がその SQLite 版と SSE 版を渡します。そのため、規則はサーバーを起動せずにテストでき、SQLite を別のデータベースに替えるときに触るのは1つのフォルダだけで済みます。

`initial/` は、比べるためにわざと1ファイルのままにしてあります。

## 一つの質問が届くまで

```mermaid
sequenceDiagram
  participant You as 自分のスマホ
  participant S as サーバー
  participant DB as SQLite
  participant O as 他のスマホ

  Note over You,O: 各ページは GET /api/events を開き、その時点の一覧を受け取っている
  You->>You: 質問の id を作る (uuid)
  You->>S: POST /api/questions {id, body}
  S->>S: 長さ (1〜280) と投稿頻度 (5件/分) を検査
  S->>DB: INSERT OR IGNORE (同じ id は一度だけ保存)
  S-->>You: 201 Created
  S->>DB: 並べ替えた一覧を SELECT
  S-->>You: event: 一覧全体
  S-->>O: event: 一覧全体
  O->>O: 再描画 (文字として表示し、HTML として解釈しない)
```

id をスマホ側で作るのは、再送に備えるためです。サーバーが質問を保存した直後に通信が切れても、スマホは同じ id で再送し、サーバーは重複を無視します。

## 同じ投票が二度届いたとき

```mermaid
sequenceDiagram
  participant P as スマホ (投票者 id V)
  participant S as サーバー
  participant DB as SQLite

  par 二度押し
    P->>S: PUT /api/questions/Q/vote
  and
    P->>S: PUT /api/questions/Q/vote
  end
  S->>DB: BEGIN; INSERT OR IGNORE votes (Q, V)
  DB-->>S: 1 行追加
  S->>DB: vote_count + 1; COMMIT
  S->>DB: BEGIN; INSERT OR IGNORE votes (Q, V)
  DB-->>S: 0 行 (既にある)
  S->>DB: COMMIT (票数は変わらない)
```

`initial/` の投票は `vote_count + 1` だけなので、同じ二度押しが2票と数えられます。2回目のリクエストを無害にしているのは、`votes` テーブルの主キー `(question_id, voter_id)` です。

## 匿名投票とその限界

画面の「Answer this too」（これも聞きたい）1回を、API では投票と呼びます。この数は講師が答える質問を選ぶ目安です。

「投票者」は、ブラウザに保存したランダムな id（`localStorage`）です。ログインはありません。

- 1つのブラウザは、各質問に1票だけ投じられます。
- プライベートウィンドウ、別のブラウザ、サイトデータの削除では新しい投票者になるので、一人が複数回投票できます。
- これはトレードオフです。2時間のイベントで登録を求めない代わりに、票の精度は質問の並べ替えに足りる程度にとどまり、選挙に使えるほどではありません。

## 設計の選択

| 問い | 選択 | 他の選択肢と採らなかった理由 |
|---|---|---|
| 他のスマホはどうやって変更を知るか | Server-Sent Events | **Polling**（`initial/`）は最も単純ですが、反映が遅く、無駄なリクエストが多くなります。**WebSocket** は双方向ですが、スマホは受け取るだけでよく、送信は通常のリクエストで足ります。SSE はブラウザが自動で再接続します。 |
| データをどこに保存するか | SQLite ファイル | ファイル1つで、インストール不要、初期化も容易です。書き込めるサーバーは1台だけですが、1回のイベントには十分です。 |
| 再接続したスマホはどう追いつくか | 接続のたびにサーバーが一覧全体を送る | 差分だけを送れば（[API](api.ja.md) で `event: patch` として許している）データは小さくなりますが、扱いに注意が要ります。この規模なら一覧全体で足ります。 |
| コードをどう分けるか | 4つの層に分け、import を内側に向ける | 1ファイル（`initial/` と同じ）なら書き始めは速いものの、規則が HTTP の処理の中に埋もれ、サーバー経由でしかテストできなくなります。これ以上の層や DI コンテナは、このサービスには過剰です。 |
| 誰が質問を回答済みにできるか | 講師用トークンを持つ人 | 本物のアカウント機能は、2時間のイベントには過剰です。トークンはデプロイ時に設定する秘密の値です。 |

## 変更を安全に届ける

```mermaid
flowchart LR
  PR[Pull request] --> T{テストが通るか}
  T -- いいえ --> X[マージできない]
  T -- はい --> M[main にマージ]
  M --> D[デモ用アプリにデプロイ]
  D --> H{/healthz が応答するか}
  H -- いいえ --> R[直前のリリースに戻す]
  H -- はい --> OK[完了]
  OK -. "準備ができたら手動で" .-> L[受付用アプリにデプロイ]
```

- **受付用**アプリ（参加者の質問を受ける）と**デモ用**アプリ（壇上で壊してみせる）は、データ、URL、秘密情報をそれぞれ別に持ちます。
- `main` への push では、テストを実行してからデモ用アプリだけにデプロイします。受付用アプリへのデプロイは手動です。
