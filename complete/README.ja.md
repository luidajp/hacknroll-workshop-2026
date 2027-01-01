# complete: 完成版のライブ Q&A

[English](README.md) | 日本語

講義の最後の時点のサービスです。[性能改善チャレンジ](../bench/README.ja.md)の出発点も兼ねます。

- Server-Sent Events による即時更新
- 「これも聞きたい」はブラウザごとに1回。再送や二度押しでも数は増えない
- 回答の記入、回答済みにする操作、質問の削除、初期化は講師だけができる
- 入力制限（1〜280文字、ブラウザごとに1分あたり5件まで）

| 文書 | 内容 |
|---|---|
| [docs/architecture.ja.md](docs/architecture.ja.md) | 仕組み、層の分け方、その理由 |
| [docs/api.ja.md](docs/api.ja.md) | アプリケーションマニュアル: API と即時更新の規則 |
| [docs/invariants.ja.md](docs/invariants.ja.md) | 壊れてはいけないことと、それを検出するテスト |

## 起動

Node.js 26 以上が必要です。インストールするものはありません。

```sh
HOST_TOKEN=change-me npm start
```

```
Participants: http://localhost:3000/
Host:         http://localhost:3000/#host=change-me
```

1. `http://localhost:3000/` をブラウザの2つのウィンドウ（通常ウィンドウとプライベートウィンドウでも可）で開く
2. 片方で質問を投稿する。もう片方にも1秒以内に表示される（リロード不要）
3. その質問の「Answer this too」（これも聞きたい）を押す。もう一度押すと取り消せる
4. Host の URL を開くと、**Write answer**、**Mark answered**、**Delete**、**Reset all questions** が表示される

同じ Wi-Fi につないだスマホからは `http://<ノートPCの IP アドレス>:3000/` で開けます。

Windows の PowerShell では `$env:HOST_TOKEN="change-me"; npm start` で起動します。

設定をファイルに書く方法もあります。`cp .env.example .env` で作ったファイルを編集し、`npm start` で起動します。`npm run dev` なら、ファイルを変更するたびにサーバーが再起動します。

| 環境変数 | 既定値 | 意味 |
|---|---|---|
| `HOST_TOKEN` | （必須） | 講師操作用の秘密の値 |
| `PORT` | `3000` | 待ち受けるポート |
| `DB_PATH` | `questions.db` | SQLite ファイル |
| `ACCESS_LOG` | （無効） | `ltsv` にすると、[alp](https://github.com/tkuchiki/alp) で集計できるアクセスログを標準出力に出す |

## テスト

```sh
npm test
```

すべてのテストが通れば正常です。テスト名はサービスの規則を書いたもので、規則とテストの対応は [docs/invariants.ja.md](docs/invariants.ja.md) にあります。

## データの初期化

サーバーを止めてから `npm run reset` を実行すると、`questions.db` が削除されます。講師画面の **Reset all questions** でも初期化できます。

## ファイル

| パス | 役割 |
|---|---|
| `main.ts` | 設定を読み、サーバーを起動する |
| `src/app.ts` | 部品を組み立てる |
| `src/domain/` | 規則: 正しい質問、誰が投票できるか、一覧の順序 |
| `src/usecase/` | 操作ごとに1ファイル。`ports.ts` に、ユースケースが必要とするものを並べる |
| `src/interface/http/` | ルーティング、入力の検査、エラーとステータスの対応表、アクセスログ |
| `src/interface/sse/` | 開いているすべてのページへの即時更新 |
| `src/infrastructure/sqlite/` | SQL を書く唯一の場所。チャレンジ用の見本データ |
| `public/` | ページ（HTML、CSS、素の JavaScript） |
| `test/` | domain、usecase、API、エラー、構造のテスト |
| `formal/` | 投票の設計のモデル。起こりうる順序をすべて検査する |
| `Dockerfile` | デプロイの設定 |

API の仕様は [docs/api.ja.md](docs/api.ja.md) にあります。

## よくある失敗

| 症状 | 原因と対処 |
|---|---|
| `SyntaxError` や `Unknown file extension ".ts"` が出る | Node.js が 26 より古いため。Node.js 26 以上を入れる。 |
| `Set HOST_TOKEN` と表示されてサーバーが終了する | `HOST_TOKEN=change-me npm start` で起動する。 |
| `EADDRINUSE: address already in use :::3000` | 別のサーバーがポートを使っている。止めるか、`PORT=3001` を指定する。 |
| スマホからページが開けない | ノートPCとスマホが同じネットワークにあり、ファイアウォールがポート 3000 を許可している必要がある。会場の Wi-Fi が端末間の通信を遮断している場合は、ブラウザの2ウィンドウで試す。 |
| プライベートウィンドウだともう一度投票できる | 仕様どおり。票は人ごとではなくブラウザごとに1票。[匿名投票とその限界](docs/architecture.ja.md#匿名投票とその限界)を参照。 |
