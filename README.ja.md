# Ship like a forward deployed engineer

[English](README.md) | 日本語

Luida による Hack&Roll 2027 事前ワークショップで使うコードです。

題材は、小さな Web サービス（ライブ Q&A ボード）です。このサービスを最初のビルドから次のリリースまで追います。参加者はスマホから質問を投稿し、他の人の質問で「Answer this too」（これも聞きたい）を押せます。この数を講師が答える質問を選ぶ目安にします。一覧はリロードしなくても全員の画面で更新されます。そのうえで、一つの質問がブラウザからサーバー、データベースを経て他のスマホに届くまでの流れと、利用中のサービスを安全に変更する方法を説明します。

## 入口を選ぶ

| やりたいこと | 始める場所 |
|---|---|
| **見て読むだけ**（準備不要） | [仕組みの説明](complete/docs/architecture.ja.md)を読み、GitHub 上で [`initial/`](initial) と [`complete/`](complete) を見比べる |
| **手元で動かす** | [`complete/` の README](complete/README.ja.md)（Node.js 26 のみ。パッケージの追加は不要） |
| **任意の性能改善チャレンジに挑む** | [`bench/` の README](bench/README.ja.md)（Go 1.25 も必要） |

## リポジトリの構成

| フォルダ | 内容 |
|---|---|
| [`initial/`](initial) | 出発点。動きはするが、講義で直す問題を含む。 |
| [`complete/`](complete) | 完成版。即時更新、ブラウザごとに1票、テスト、形式モデルを含む。設計、API、壊れてはいけないことの説明は [`docs/`](complete/docs) にある。 |
| [`bench/`](bench) | 性能改善チャレンジの採点器。[isucandar](https://github.com/isucon/isucandar) で作っている。 |

2つの版の差分は次のコマンドで確認できます。

```sh
git diff --no-index initial complete
```

## このリポジトリで開発する

| ツール | バージョン | 固定している場所 |
|---|---|---|
| Node.js | 26.15.0（LTS） | `.node-version`（nodenv と CI が読む） |
| npm | 11.21.3 | `package.json` の `packageManager` |
| Go | 1.26.1 | `bench/.go-version`（goenv と CI が読む） |

```sh
npm ci              # Biome と TypeScript（検査専用）
npm run typecheck   # Node は型を剥がすだけで検査しないので、これが唯一の型検査
npm run lint        # Biome: lint、書式、ファイル名の規則
npm run format      # 書式を直す
npm test            # initial/ と complete/ のテスト
```

アプリを動かすだけなら、どれも不要です。

`package-lock.json` は Linux で生成し、全プラットフォーム分の Biome バイナリを記録しています（macOS の npm は自分の分しか記録しないため。[npm/cli#4828](https://github.com/npm/cli/issues/4828)）。依存を変えたら、次で作り直します。

```sh
docker run --rm --platform linux/amd64 -v "$PWD:/work" -w /work node:26 \
  bash -c 'rm -rf node_modules package-lock.json && npm install'
npm ci
```

## ライセンス

MIT です。[LICENSE](LICENSE) を参照してください。アプリは実行時に第三者のライブラリに依存しません。採点器は isucandar（MIT）に依存しています。詳しくは [`bench/README.ja.md`](bench/README.ja.md#ライセンス) を参照してください。
