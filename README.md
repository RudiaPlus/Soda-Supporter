<img src="src/web/client/public/logo.svg" width="96" alt="">

# Soda-Supporter

日本語 | [English](README.en.md)

> あなたの Discord でプロジェクトを管理。チーム制作やイベント運営までサポートします。

ソーダは、締め切り・タスク・チームを Discord の中でまとめて見られるようにする Bot です。同じものを Web ダッシュボードからも操作できます。数か月続くゲーム制作のハッカソンのように、締め切りが複数ある長いプロジェクトでも使えます。

![Web のタスクの画面。左にプロジェクトの一覧、右に締め切りごとの提出物とタスクが並んでいる](docs/guides/images/join-and-work/tasks.png)

Web ダッシュボードは、[デモのサイト](https://soda-supporter-demo.rudiaplus.workers.dev/)で試せます。Discord へのログインは必要ありません。変更した内容は、再読み込みすると元に戻ります。

## 主な機能

**プロジェクトを管理する**

- 締め切りまでの残り時間をボードに表示し、近づくとお知らせします（`/プロジェクト` `/締め切り`）。
- タスクを作成して担当者を決めます。担当者は成果物のリンクを提出し、確認を依頼できます（`/タスク`）。
- 締め切りを Google・Apple・Outlook のカレンダーに表示できます。

**チームで制作する**

- 参加者の都合を集計して、集まる日時を決めます（`/予定合わせ`）。
- 会話に埋もれやすい重要な発言を、メモを付けて保存します（`/要点`）。
- 締め切りや担当者の変更を、チャンネルにまとめて投稿します。

**イベントを運営する**

- ハッカソンやゲームジャムの参加を受け付けて、チームを決めます（`/イベント` `/チーム`）。
- チームごとのロールとチャンネルを自動で作成します。サーバーにある既存のロールとチャンネルも使えます。
- 各チームの提出状況を、まとめて確認できます。

**自分のやることを忘れない**

- 「明日の15時」「30分後」のような言葉で、お知らせを予約できます（`/リマインド`）。
- あとで返信したいメッセージを右クリックして登録すると、DM でお知らせします。
- 自分のタスクと締め切りを、毎日決まった時刻に DM で受け取れます（`/soda 毎日のまとめ`）。
- 作業と休憩の時間を、タイマーで区切れます（`/ポモドーロ`）。

使わない機能は、チャンネルごとにオフにできます（`/soda 設定`）。

## 使い始める

ソーダは、自分の PC やサーバーで動かして使います。

- **自分のサーバーで使いたい人:** [自分でソーダを動かす](docs/guides/host-your-own.md)に、Bot を作るところからの手順があります。
- **ソーダを導入済みのサーバーの人:** [使い方のガイド](docs/guides/README.md)を見てください。コマンドの一覧は、Discord で `/soda つかいかた` を実行すると見られます。

## セットアップ

開発者向けの手順です。使うだけの場合は、[自分でソーダを動かす](docs/guides/host-your-own.md)を参照してください。

### 1. 準備

- Node.js 24 LTS をインストールします（20.10 以上でも動作します）。
- [Discord Developer Portal](https://discord.com/developers/applications) でソーダ専用のアプリを作成し、Bot のトークンを発行します。ほかの Bot のトークンは使わないでください。コマンドを登録すると、その Bot の既存のコマンドがすべて置き換わります。

### 2. インストール

```powershell
git clone https://github.com/RudiaPlus/Soda-Supporter.git
cd Soda-Supporter
npm install
```

### 3. トークンを設定

`.env.example` をコピーして `.env` を作り、`SODA_DISCORD_TOKEN` にトークンを書きます。

```powershell
Copy-Item .env.example .env
```

ソーダは `SODA_` で始まる環境変数だけを読み込みます。同じ PC に別の Bot の `DISCORD_TOKEN` があっても、影響はありません。クラウドでは、`.env` の代わりに同じ名前の環境変数を設定できます。

### 4. コマンドを登録

次のコマンドを実行すると、Bot の招待 URL と、参加しているサーバーの一覧が表示されます。招待 URL から開発用のサーバーに招待し、サーバーの ID を `.env` の `SODA_DEV_GUILD_ID` に設定してから、もう一度実行します。

```powershell
npm run register
```

招待したすべてのサーバーで使う場合は、`--global` を付けて登録します。開発用のサーバーにも登録している場合、そのサーバーでは同じコマンドが2つ表示されます。

```powershell
npm run register -- --global
```

ポモドーロの DM に青いトマトの絵文字を表示するには、次のコマンドで Bot に絵文字を登録します。登録しなくても、ポモドーロは使えます。

```powershell
npm run emoji -- --upload
```

招待 URL と、Bot に必要な権限の理由は、次のコマンドで確認できます。URL は「基本」と「イベントも使う」の2種類です。イベントのチームを使わない場合は「基本」を選んでください。後から「イベントも使う」の URL で招待し直すと、権限を追加できます。

```powershell
npm run invite
```

### 5. 起動

```powershell
npm run dev
```

自宅サーバーやクラウドで動かし続ける場合は、[配布の手順](docs/deploy.md)を参照してください。

### 6. Web ダッシュボードとカレンダー（任意）

1. 画面をビルドします。

   ```powershell
   npm run web:build
   ```

2. `.env` の `SODA_WEB_BASE_URL` に、外部からアクセスできる URL を設定します。自分の PC だけで使う場合は `http://localhost:3000` です。この設定で、カレンダーの購読（`/プロジェクト カレンダー`）を使えます。
3. ダッシュボードへのログインを有効にするには、次の2つも設定します。
   - `SODA_DISCORD_CLIENT_SECRET`: Developer Portal → OAuth2 の Client Secret。同じ画面の Redirects に `<SODA_WEB_BASE_URL>/auth/callback`（例: `http://localhost:3000/auth/callback`）を追加しておきます。
   - `SODA_WEB_SESSION_SECRET`: 32文字以上のランダムな文字列。作り方は `.env.example` にあります。
4. ソーダを再起動し、`SODA_WEB_BASE_URL` に設定した URL をブラウザで開きます。

ログインで取得する情報は、名前、アイコン、参加しているサーバーの一覧です。設定を変更できるかどうかは、Discord の権限（チャンネルの管理・サーバーの管理）で決まります。

### Bot の権限

Bot を招待するときに必要な権限と、その理由です。定義は `src/config/invite.ts` にあります。

| 権限                               | 求める URL     | 理由                                                                   |
| ---------------------------------- | -------------- | ---------------------------------------------------------------------- |
| チャンネルを見る・メッセージを送信 | 基本           | リマインダー・締め切り・ボードを投稿するため                           |
| メッセージ履歴を読む               | 基本           | 投稿したボードを編集するため                                           |
| ロールの管理                       | イベントも使う | イベントのチームごとにロールを作り、メンバーに付けるため               |
| チャンネルの管理                   | イベントも使う | チーム専用のチャンネルを作り、イベントの終了後に読み取り専用にするため |
| メッセージをピン留め               | イベントも使う | チームのボードをピン留めするため                                       |
| 接続・発言                         | イベントも使う | チームのロールに、ボイスチャンネルの権限を設定するため                 |

「基本」の URL で招待したサーバーでチームを作ると、Web の「チーム」に、不足している権限と「イベントも使う」の URL が表示されます。表示されるのは運営だけです。

## 開発

| コマンド                            | 内容                                                   |
| ----------------------------------- | ------------------------------------------------------ |
| `npm run dev`                       | ファイルの変更を監視しながら起動                       |
| `npm test`                          | テスト（Vitest）                                       |
| `npm run typecheck`                 | 型検査                                                 |
| `npm run lint` / `npm run format`   | Lint と整形（Biome）                                   |
| `npm run check`                     | 型検査、Lint、テストを実行                             |
| `npm run web:build`                 | Web の画面をビルド（`dist/web`）                       |
| `npm run web:watch`                 | 画面の変更を監視してビルドし直す                       |
| `npm run web:preview`               | デモのデータで画面だけを開く                           |
| `npm run demo:build`                | 公開用のデモのサイトをビルド（`dist/demo`）            |
| `npm run invite`                    | 招待 URL と求める権限を表示                            |
| `npm run gallery -- --channel <ID>` | Discord のメッセージの見本を開発用のチャンネルに並べる |

`npm run web:preview` を実行すると、Discord に接続せずに、デモのデータで `http://127.0.0.1:4173` からダッシュボードを開けます。先に `npm run web:build` を実行してください。

資料の目次は [docs/README.md](docs/README.md) です。設計は [docs/architecture.md](docs/architecture.md)、機能ごとの設計は [docs/features/](docs/features/)、技術上の制約は [docs/constraints.md](docs/constraints.md)、デザイン方針は [docs/design.md](docs/design.md)、使う言葉は [docs/glossary.md](docs/glossary.md)、画面を変更するときの確認項目は [docs/ui-checklist.md](docs/ui-checklist.md) にあります。

## データとプライバシー

ソーダは、利用した機能に必要なデータだけを保存し、メッセージを自動では読み取りません。Bot をサーバーから外すと、そのサーバーのデータは30日後に削除されます。自分で動かすソーダをほかの人のサーバーに導入する場合は、[プライバシーポリシー](docs/privacy.md)と[利用規約](docs/terms.md)のひな形に必要な項目を記入し、公開してください。

## 参加する

不具合の報告・要望・プルリクエストを歓迎します。開発の始め方と、コードや文章の書き方は [CONTRIBUTING.md](CONTRIBUTING.md)、脆弱性の報告は [SECURITY.md](SECURITY.md)、行動規範は [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) にあります。

## ライセンス

コードは [MIT License](LICENSE) です。

ロゴ（[logo.svg](src/web/client/public/logo.svg) と、そこから作った画像）は MIT License に含みません。Copyright (c) 2026 RudiaPlus

- ソーダを自分のサーバーで動かす場合や、ソーダを紹介する場合は、そのまま使えます。
- ソーダを改変し、別のアプリとして公開する場合は、別のロゴに変更してください。

## クレジット

ソーダは、次のオープンソースソフトウェアを使用しています。

| ソフトウェア                                                          | 用途                                                       | ライセンス                             |
| --------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------- |
| [discord.js](https://discord.js.org/)                                 | Discord API クライアント                                   | Apache-2.0                             |
| [dotenv](https://github.com/motdotla/dotenv)                          | `.env` の読み込み                                          | BSD-2-Clause                           |
| [chrono](https://github.com/wanasit/chrono)                           | 日本語の日時の読み取り                                     | MIT                                    |
| [Drizzle ORM](https://orm.drizzle.team/)                              | DB のスキーマと読み書き                                    | Apache-2.0                             |
| [sql.js](https://github.com/sql-js/sql.js)                            | デモのサイトのデータベース                                 | MIT                                    |
| [Drizzle Kit](https://orm.drizzle.team/)                              | マイグレーションの生成                                     | MIT                                    |
| [libSQL client](https://github.com/tursodatabase/libsql-client-ts)    | SQLite / libSQL への接続                                   | MIT                                    |
| [TypeScript](https://www.typescriptlang.org/)                         | 型検査                                                     | Apache-2.0                             |
| [tsx](https://tsx.is/)                                                | TypeScript の実行                                          | MIT                                    |
| [Vitest](https://vitest.dev/)                                         | テスト                                                     | MIT                                    |
| [Testing Library](https://testing-library.com/)                       | Web の部品のテスト                                         | MIT                                    |
| [jsdom](https://github.com/jsdom/jsdom)                               | テストの中のブラウザ                                       | MIT                                    |
| [Playwright](https://playwright.dev/)                                 | 画面の動きのテスト                                         | Apache-2.0                             |
| [Biome](https://biomejs.dev/)                                         | Lint と整形                                                | MIT OR Apache-2.0                      |
| [Hono](https://hono.dev/)                                             | Web サーバー                                               | MIT                                    |
| [@hono/node-server](https://github.com/honojs/node-server)            | Hono を Node.js で動かす                                   | MIT                                    |
| [ical-generator](https://github.com/sebbo2002/ical-generator)         | カレンダー（ICS）の生成                                    | MIT                                    |
| [React](https://react.dev/)                                           | Web の画面                                                 | MIT                                    |
| [Vite](https://vite.dev/)                                             | Web の画面のビルド                                         | MIT                                    |
| [Lucide](https://lucide.dev/)                                         | Web のアイコン                                             | ISC                                    |
| [React Aria Components](https://react-spectrum.adobe.com/react-aria/) | Web のメニュー・確認・スイッチ・日時の欄などの動き         | Apache-2.0                             |
| [Noto Sans JP](https://fonts.google.com/noto/specimen/Noto+Sans+JP)   | Web の文字（[Fontsource](https://fontsource.org/) で配布） | OFL-1.1（フォント）・MIT（Fontsource） |
| [i18next](https://www.i18next.com/)                                   | 画面の文字の翻訳                                           | MIT                                    |
| [react-i18next](https://react.i18next.com/)                           | Web の画面の翻訳                                           | MIT                                    |
| [sharp](https://sharp.pixelplumbing.com/)                             | 絵文字の画像を作る                                         | Apache-2.0                             |

### 文書

| 文書                                                              | 使い方             | ライセンス |
| ----------------------------------------------------------------- | ------------------ | ---------- |
| [Contributor Covenant 2.1](https://www.contributor-covenant.org/) | 行動規範として採用 | CC BY 4.0  |

### 効果音

| 素材                                                                                         | 使い方                 | ライセンス |
| -------------------------------------------------------------------------------------------- | ---------------------- | ---------- |
| [wine glass clink](https://freesound.org/people/fleurescence/sounds/573157/)（fleurescence） | ポモドーロの区切りの音 | CC0 1.0    |

効果音を変更する場合は、`src/web/client/public/sounds/phase-change.mp3` を置き換えます。変更した音を公開するリポジトリに含める場合は、再配布が許可されている素材を選び、この表も更新してください。
