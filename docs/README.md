# docs の目次

ソーダの開発者と、ソーダを自分で動かす人のための資料です。作業に関係するファイルだけを読んでください。

ソーダの使い方は、[使い方のガイド](guides/README.md)にあります。

## 全体に関わるもの

| ファイル                           | 中身                                                             |
| ---------------------------------- | ---------------------------------------------------------------- |
| [architecture.md](architecture.md) | 全体の設計（目的、技術の選択、依存の向き、データ、ロードマップ） |
| [constraints.md](constraints.md)   | Discord とライブラリの技術上の制約                               |
| [design.md](design.md)             | 見た目と言葉の決まり、文の型、Web の部品の使い方                 |
| [glossary.md](glossary.md)         | 画面・ガイドで使う言葉と、使わない言葉                           |
| [ui-checklist.md](ui-checklist.md) | 画面を変更するときのチェックリスト                               |
| [deploy.md](deploy.md)             | 自分のサーバーやクラウドで動かす手順                             |
| [privacy.md](privacy.md)           | プライバシーポリシーのひな形（保存するデータと、削除する時期）   |
| [hosted/](hosted/privacy.md)       | 作者が動かしているソーダの、規約とプライバシーポリシー           |
| [terms.md](terms.md)               | 利用規約のひな形                                                 |

## 機能ごと

| ファイル                                                 | 機能                                                                   |
| -------------------------------------------------------- | ---------------------------------------------------------------------- |
| [features/home.md](features/home.md)                     | ホーム（自分のタスク・1週間以内の締め切り・参加中のプロジェクト）      |
| [features/digest.md](features/digest.md)                 | 毎日のまとめ（自分のタスクと締め切りを DM で）                         |
| [features/reminders.md](features/reminders.md)           | リマインダー・あとで返信                                               |
| [features/key-points.md](features/key-points.md)         | 要点ボード                                                             |
| [features/projects.md](features/projects.md)             | プロジェクト・締め切り・炭酸ゲージ・カレンダー                         |
| [features/polls.md](features/polls.md)                   | 予定合わせ                                                             |
| [features/settings.md](features/settings.md)             | 機能スイッチ・チャンネルの設定・言語とタイムゾーン                     |
| [features/web-dashboard.md](features/web-dashboard.md)   | Web ダッシュボードの土台（ログイン・レイアウト・デモ）                 |
| [features/pomodoro.md](features/pomodoro.md)             | ポモドーロタイマー                                                     |
| [features/events.md](features/events.md)                 | イベント（ハッカソン・ゲームジャム）とチーム                           |
| [features/tasks.md](features/tasks.md)                   | タスク・割り当て・残りの推移・納品（提出）                             |
| [features/change-notices.md](features/change-notices.md) | 変更のお知らせ（締め切り・担当・提出などの変更をチャンネルに知らせる） |
| [features/integrations.md](features/integrations.md)     | 外部ツール連携                                                         |

## 何を変えたら、どこを直すか

関係する資料は、コードの変更と同じコミットで更新します。

| 変更したもの                     | 更新するもの                                                                             | 更新漏れの検出 |
| -------------------------------- | ---------------------------------------------------------------------------------------- | -------------- |
| 機能の仕様                       | `features/` の資料                                                                       | 人が確認       |
| コマンド                         | README.md と README.en.md の「できること」、ガイド                                       | テスト         |
| 画面の言葉                       | ガイド、[用語表](glossary.md)                                                            | テスト         |
| ガイドに掲載している画面の見た目 | `npm run guide-images` で画像を更新する                                                  | 人が確認       |
| 環境変数                         | [deploy.md](deploy.md) の表、`.env.example`                                              | テスト         |
| Bot の権限                       | README.md と README.en.md の「Bot の権限」                                               | テスト         |
| 保存するデータ                   | [privacy.md](privacy.md)、[hosted/privacy.md](hosted/privacy.md)、`src/db/guild-data.ts` | 一部をテスト   |
| ファイル名、見出し               | 参照しているリンク                                                                       | テスト         |
| ライブラリ、素材                 | README.md のクレジット                                                                   | テスト         |
| README.md                        | README.en.md                                                                             | 一部をテスト   |

「人が確認」の項目は、[プルリクエストのひな形](../.github/pull_request_template.md)に沿って確認します。

Discord や Fly.io など外部サービスの仕様の変更は、テストでは検出できません。リリースの前に、[constraints.md](constraints.md) と [deploy.md](deploy.md) を公式の資料と比較してください。

## 書き方

### 内容

- 現在の仕様を書きます。変更の経緯と日付はコミットの本文に書きます。
- コードを読めば分かる一覧や細かい数値は書きません。コードとの食い違いが起きやすいためです。
- 理由は、知らないと誤った変更をするおそれがある場合に書きます。すべての仕様に理由を付ける必要はありません。
- 1つのファイルだけに関わる理由は、コードのコメントに書きます。
- 機能の仕様は `features/` に、すべての機能に関わる方針は全体の資料に書きます。新しい機能の資料は、上の表に追加します。

### 文章

- 初めて読む開発者に伝わる、一般的な日本語で書きます。文末には「。」を付けます。
- 「だれが」「何を」を省略しません。
- 会話でしか使わない表現や、独自の言い回しを避けます。

  | 避ける表現           | 使う表現             |
  | -------------------- | -------------------- |
  | 要る                 | 必要                 |
  | 限る                 | 限定する             |
  | 写し                 | バックアップ、コピー |
  | （画面に）出す       | 表示する             |
  | （チャンネルに）出す | 投稿する             |
  | （締め切りに）出す   | 提出する             |
  | （欄を）畳む、閉じる | 折りたたむ           |
  | 覚える               | 保存する             |

- 太字は、見落とすと問題になる注意と、手順の要点に使います。すべての項目を太字で始めません。
- 「〜ためです」で終わる文を続けません。
- 表は、違いを比較するために使います。権限などの可否は ✅ と ✖ で示し、例外は表の外に書きます。
