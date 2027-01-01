# 壊れてはいけないこと

[English](invariants.md) | 日本語

各行は、サービスの規則と、その規則が破られたときに失敗する検査の組です。コードを**なぜ**この形にしたかは [architecture.ja.md](architecture.ja.md) に、**何を**守り続けるべきかはこのページにあります。

> 行を足すときは、その行が破られたら失敗する検査も一緒に用意する。用意できないなら、理由を添えて「まだ守れていないこと」に書く。

## 1. 構造

| # | 壊れてはいけないこと | 検出するもの |
|---|---|---|
| A1 | import は内側にだけ向く（domain ← usecase ← interface / infrastructure） | `architecture.test.ts`「imports only point inward」 |
| A2 | domain と usecase は HTTP なしで動く | `domain.test.ts`、`usecase.test.ts`（サーバーを起動せずに完走する） |

## 2. 質問と投票

| # | 壊れてはいけないこと | 検出するもの |
|---|---|---|
| B1 | 質問は前後の空白を除いて1〜280文字 | `domain.test.ts`「a question must be 1 to 280 characters」、`api.test.ts`「empty and too long questions are rejected」 |
| B2 | 同じ質問 id を2回送っても保存は1回 | `usecase.test.ts`「asking the same question id twice」、`api.test.ts`「resending the same question id」 |
| B3 | **1つのブラウザは各質問に1票** | `usecase.test.ts`「a repeated vote changes nothing」、`api.test.ts`「voting twice from the same browser counts once」「removing a vote twice decrements once」 |
| B4 | 同時の投票で票が消えも増えもしない | `api.test.ts`「concurrent votes are neither lost nor duplicated」 |
| B5 | 回答済みの質問には投票できない | `domain.test.ts`、`usecase.test.ts`、`api.test.ts`「voting on an answered question returns 409」 |
| B6 | 並び順は未回答が先、票の多い順、同票なら古い順 | `domain.test.ts`「the list puts unanswered first」、`api.test.ts`「questions are sorted」 |
| B7 | 書いた回答は前後の空白を除いて1〜1000文字。講師は後から追加も修正もできる | `domain.test.ts`「an answer must be 1 to 1000 characters」、`usecase.test.ts`「a written answer can be added later」 |
| B8 | 以前の版のデータベースは、更新しても質問を失わない | `usecase.test.ts`「a database from before written answers」 |

講義の「テストと品質」の章では、B3 と B4 をわざと壊します。`src/infrastructure/sqlite/question-repository.ts` の `if (changes)` を消すと、4件のテストが失敗します。

## 3. 入力とエラー

| # | 壊れてはいけないこと | 検出するもの |
|---|---|---|
| C1 | 1つのブラウザが投稿できるのは1分に5件まで | `usecase.test.ts`「asking over the limit」、`api.test.ts`「posting too fast is rate limited」 |
| C2 | 存在しない質問に投票する、または回答済みにすると 404 | `usecase.test.ts`、`api.test.ts`「voting on an unknown question returns 404」 |
| C3 | 回答済みにする操作、回答の記入、質問の削除、reset、initialize は講師だけができる | `api.test.ts`「only the host can mark a question answered or reset」「only the host can write an answer」「only the host can initialize」「only the host can delete a question」 |
| C4 | 4KB を超えるリクエスト本文は受け付けない | `api.test.ts`「a request body over 4 KB is rejected」 |
| C5 | **予期しないエラーの詳細を応答に出さない**。ただしログには残す | `errors.test.ts`「an unexpected error is a 500 that hides details but logs them」 |
| C6 | ドメインのエラーごとに HTTP ステータスが1つ決まり、その対応は1か所にある | `errors.test.ts`「each domain error maps to its HTTP status」 |
| C7 | 不正なパスでサーバーが止まらない | `api.test.ts`「a malformed path gets a 404 and the server keeps running」 |
| C8 | どの言語の文字も入力どおりに保存される | `api.test.ts`「a character split across two network packets is stored intact」 |

## 4. 即時更新

| # | 壊れてはいけないこと | 検出するもの |
|---|---|---|
| D1 | 接続した端末は現在の一覧を受け取り、その後のすべての変更を受け取る（スナップショットでも差分でもよい） | `api.test.ts`「a connected phone gets the current list, then every change」 |
| D2 | 負荷がかかっていても、変更は2秒以内に接続中の端末へ届く | `bench`（整合性チェックと採点） |
| D3 | 受信を止めた端末があっても、サーバーのメモリを使い切らない | `broadcaster.test.ts`「a phone that stops reading is dropped」 |
| D4 | リクエストの消失、再送、遅延、切断、再起動があっても、票数は正しく、接続中の端末はその数を表示する | [`formal/`](../formal/README.ja.md)（コードではなく設計のモデル）の `countEqualsVoters`、`settledScreenShowsServer` |

## 5. 運用

| # | 壊れてはいけないこと | 検出するもの |
|---|---|---|
| E1 | ヘルスチェックが応答する | `api.test.ts`「the health check answers」、デプロイのワークフローが `/healthz` を確認する |
| E2 | テストを通らない変更は `main` に入らない | CI の `test` ジョブとブランチ保護 |
| E3 | 端末が接続中でも、アプリはすぐに正常終了する | `shutdown.test.ts`「the app stops cleanly on SIGTERM」 |

## まだ守れていないこと

| # | 壊れてはいけないこと | 守れていない理由 | 守る方法 |
|---|---|---|---|
| X1 | **1人**1票 | ログインがない設計のため。プライベートウィンドウは別の投票者になる | 本当の投票が必要なイベントなら、アカウントを導入する |
| X2 | 質問は文字として表示され、HTML として解釈されない | 画面は `textContent` を使っているが、確認は手作業だけ | `<img onerror>` を投稿して DOM を確かめるブラウザテストを足す |
| X3 | 再起動しても投稿頻度の制限が続く | 回数をメモリに持っている | 回数をデータベースに保存する |
| X4 | デプロイ中もサービスが止まらない | SQLite を使えるサーバーは1台だけなので、デプロイのたびに数秒止まる | イベント中はデプロイしない |
| X5 | 投稿数の制限を回避できない | ブラウザの id ごとに数えるので、スクリプトは新しい id をいくらでも作れる | アカウントを導入する。同じ会場の人は同じ IP アドレスになるため、アドレスごとに制限すると全員が止まる |
| X6 | 押している間に更新が届いても、押した質問に投票される | 指が離れるまで画面の更新を待つ実装だが、確認は Chrome での手作業だけ | ボタンを押している間に別の票が届くブラウザテストを足す |
| X7 | 投票ボタンの表示が、保存された票と常に一致する | 応答の消失、リクエストの遅い到着、再読み込みで、1台のボタンの表示だけがずれることがある。票数は正しい。[`formal/`](../formal/README.ja.md) を参照 | 保存済みの票をサーバーが各端末に知らせる |

講師が質問を回答済みにする瞬間に、同じ質問への投票が届いても問題は起きません。Node は1つのリクエストの検査と SQLite への書き込みを途中で中断せずに実行するので、1プロセスの中で両者が入り混じることはないためです。
