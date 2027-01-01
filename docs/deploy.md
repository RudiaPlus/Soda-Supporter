# 配布の手順

ソーダを自分のサーバーやクラウドで動かし続けるための手順です。初めて使う場合は、先に[自分でソーダを動かす](guides/host-your-own.md)を読んでください。

## 前提

- **Bot は1台で動かしてください。** 同じトークンで2台を起動すると、お知らせが二重に届くことがあります。複数台での動作には対応していません。
- Bot と Web ダッシュボードは、同じプロセスで動きます。`SODA_WEB_BASE_URL` を設定しなければ、Web は起動しません。
- データは、1つの SQLite ファイル（初期設定では `data/soda.db`）に保存されます。コンテナで動かす場合は永続ボリュームに保存し、定期的にバックアップしてください。
- スマートフォンのホーム画面にアプリとして追加するには、`https` の URL が必要です。Tailscale の `serve` でも利用できます。

## 環境変数

| 名前                         | 必要な場合         | 内容                                                                                       |
| ---------------------------- | ------------------ | ------------------------------------------------------------------------------------------ |
| `SODA_DISCORD_TOKEN`         | 必須               | Bot のトークン                                                                             |
| `SODA_DEV_GUILD_ID`          | 開発時             | コマンドをすぐに反映するサーバーの ID。`npm run register` が使用する                       |
| `SODA_ALLOWED_GUILD_IDS`     | 任意               | ソーダを使えるサーバーの ID。カンマで区切る。省略すると、すべてのサーバーで使える          |
| `SODA_DATABASE_URL`          | 任意               | 初期設定は `file:data/soda.db`。libSQL や Turso では `libsql://…`                          |
| `SODA_DATABASE_AUTH_TOKEN`   | Turso を使う場合   | Turso のトークン                                                                           |
| `SODA_WEB_BASE_URL`          | Web を使う場合     | 外部からアクセスできる URL（例: `https://soda.example.com`）。カレンダーの購読にも使用する |
| `SODA_DEFAULT_TIME_ZONE`     | 任意               | サーバーのタイムゾーンが未設定の場合に使う値。省略すると `Asia/Tokyo`                      |
| `SODA_GUIDE_URL`             | 任意               | 使い方のガイドを公開した URL                                                               |
| `SODA_POLICY_URL`            | 任意               | 利用規約とプライバシーポリシーを公開した URL                                               |
| `SODA_WEB_CLIENT_IP_HEADER`  | クラウド           | 接続元の IP アドレスが入るヘッダーの名前。Fly.io では `Fly-Client-IP`                      |
| `SODA_WEB_PORT`              | 任意               | Web サーバーのポート。初期設定は 3000                                                      |
| `SODA_DISCORD_CLIENT_SECRET` | ログインを使う場合 | Developer Portal の OAuth2 にある Client Secret                                            |
| `SODA_WEB_SESSION_SECRET`    | ログインを使う場合 | 32文字以上のランダムな文字列                                                               |

ログインを使う場合は、Developer Portal の OAuth2 → Redirects に `<SODA_WEB_BASE_URL>/auth/callback` を追加してください。

`SODA_GUIDE_URL` には、[使い方のガイド](guides/README.md)があるフォルダの https の URL を指定します（例: `https://github.com/<ユーザー名>/<リポジトリ名>/blob/main/docs/guides`）。ガイドを書き換えて公開する場合も、ファイル名は変えないでください。設定しない場合、ガイドへのリンクは表示されません。リポジトリが非公開の場合は、参加者がガイドを開けないため設定しないでください。

## 使えるサーバーを限定する

招待 URL を知っている人は、だれでも自分のサーバーに Bot を招待できます。使えるサーバーを限定するには、`SODA_ALLOWED_GUILD_IDS` にサーバーの ID を設定し、ソーダを再起動します。

登録していないサーバーの扱いは、次のとおりです。

- Bot が新しく招待されると、理由を伝えてサーバーから退出します。
- コマンド、ボタン、お知らせ、Web、カレンダーの購読は動作しません。その間に予定の時刻を過ぎたお知らせは、サーバーを登録して再起動すると届きます。
- **データが残っているサーバーからは退出しません。** 退出すると30日後にデータが削除されるため、設定の誤りでデータを失うことを防いでいます。対象のサーバーの名前と ID は、起動時のログに表示されます。
- DM での操作（自分のデータの削除など）は利用できます。

ID の形式が正しくない場合、ソーダは起動しません。

## 誰でも開ける場所に置くとき

- **利用規約とプライバシーポリシーを公開してください。** ひな形の [terms.md](terms.md) と [privacy.md](privacy.md) にある `〔 〕` を書き換え、同じファイル名で公開します。公開したフォルダの https の URL を `SODA_POLICY_URL` に設定すると、ログイン画面にリンクが表示されます。Developer Portal の「General Information」にも、それぞれの URL を登録できます。
- **接続元のヘッダーを設定してください。** ソーダは、ログインの失敗が続いた接続元を1分ほど制限します。クラウドでは全員が同じ接続元に見えることがあり、`SODA_WEB_CLIENT_IP_HEADER` を設定しないと、1人の失敗で全員がログインできなくなるおそれがあります。設定できるのは、クラウド側が必ず上書きするヘッダーだけです。ほかのヘッダーを指定すると、接続元を偽装されるおそれがあります。
- [使えるサーバーを限定](#使えるサーバーを限定する)してください。

## Docker（自宅サーバーなど）

```sh
cp .env.example .env   # トークンなどを設定する
docker compose up -d --build
```

データはホストの `./data` に保存されるため、コンテナを作り直しても残ります。`SODA_WEB_BASE_URL` を設定した場合は、`http://<ホスト>:3000/healthz` で動作を確認できます。

起動したら、コマンドの登録と招待 URL の表示を1回だけ実行します。

```sh
docker compose exec soda node scripts/register-commands.ts --global
docker compose exec soda node scripts/invite.ts
```

## Windows の自分の PC（Tailscale でスマホから開く）

`scripts/start-windows.bat` をダブルクリックすると、Tailscale での公開、Web のビルド、ソーダの起動を順に行います。処理の内容は [start-windows.ps1](../scripts/start-windows.ps1) にあります。

表示されたウィンドウを閉じると、ソーダは停止します。Tailscale に接続できない場合は、最大5分待った後、公開せずにソーダだけを起動します。

起動には `npm run dev` を使うため、ファイルを変更すると自動で再起動します。開発に使わない PC では、`start-windows.ps1` の最後のコマンドを `npm start` に変更してください。

### ログオン時に自動で起動する

管理者の PowerShell で、次のコマンドを1回だけ実行します。パスは、ソーダを置いた場所に合わせて変更してください。

```powershell
$ps1 = "$HOME\Documents\Soda-Supporter\scripts\start-windows.ps1"
$repo = Split-Path -Parent (Split-Path -Parent $ps1)
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$action = New-ScheduledTaskAction -Execute $powershell -Argument ('-NoProfile -ExecutionPolicy Bypass -File "{0}"' -f $ps1) -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit 0 -AllowStartIfOnBatteries
Register-ScheduledTask -TaskName 'Soda-Supporter' -Trigger $trigger -Action $action -Settings $settings -Force
```

`-ExecutionTimeLimit 0` は、タスクが3日で停止する初期設定を解除します。`-AllowStartIfOnBatteries` は、バッテリーで動作中のノート PC でも起動するための設定です。同じ名前のタスクがある場合は、設定が上書きされます。

| 操作               | コマンド                                              |
| ------------------ | ----------------------------------------------------- |
| 動作を確認する     | `Start-ScheduledTask -TaskName 'Soda-Supporter'`      |
| 自動起動を解除する | `Unregister-ScheduledTask -TaskName 'Soda-Supporter'` |

起動の結果は、タスクスケジューラの「前回の実行結果」で確認できます。

## クラウド

どのサービスでも、次の3つを設定してください。

- Dockerfile を使ってデプロイする
- `/app/data` に永続ボリュームを接続する
- 台数を1台にする

### Fly.io

設定は [fly.toml](../fly.toml) にあります。初期設定では、東京リージョンの 256MB のマシン1台を常に動かします。以下の `my-soda` は、ほかの人と重複しない自分のアプリの名前に置き換えてください。

1. [flyctl](https://fly.io/docs/flyctl/install/) をインストールし、`fly auth login` でログインして、アプリを作成します。

   ```sh
   fly apps create my-soda
   ```

2. トークンなどの設定ファイルを作成します。作成された `secrets/my-soda.env` を開き、値を入力してください。`secrets` フォルダは Git の管理対象外です。

   ```sh
   npm run fly-secrets -- my-soda
   ```

3. 設定を Fly.io に登録します。`--stage` を付けると、次のデプロイで反映されます。

   ```powershell
   Get-Content secrets/my-soda.env | fly secrets import -a my-soda --stage
   ```

4. Developer Portal の OAuth2 → Redirects に `https://my-soda.fly.dev/auth/callback` を追加します。
5. デプロイします。`--ha=false` を付けないと2台で起動し、お知らせが二重に届くことがあります。

   ```sh
   fly deploy -a my-soda --ha=false
   ```

6. コマンドを登録し、招待 URL を表示します。

   ```sh
   fly ssh console -a my-soda -C "node scripts/register-commands.ts --global"
   fly ssh console -a my-soda -C "node scripts/invite.ts"
   ```

メモリを増やす場合は、`fly.toml` の `memory` を変更し、もう一度デプロイします。データは失われません。

### Railway

1. リポジトリから新しいサービスを作成します。Dockerfile は自動で検出されます。
2. Volume を追加し、マウント先に `/app/data` を指定します。
3. Variables に環境変数を設定します。`SODA_WEB_BASE_URL` には、Railway が発行したドメインを指定します。

永続ボリュームを使えないサービスでは、`SODA_DATABASE_URL` に Turso（libSQL）の URL を指定すると、データを外部に保存できます。

## バックアップ

バックアップには、利用者の Discord の ID やタスクの内容が含まれます。ほかの人と共有しているフォルダや PC には保存しないでください。

### 自分の PC やサーバー

ソーダを動かしたまま、バックアップを作成できます。ファイルは `data/backups/` に作成されます。

```sh
npm run backup -- --keep 14                              # Node.js で動かしている場合
docker compose exec soda node src/backup.ts --keep 14    # Docker で動かしている場合
```

`--keep 14` は、新しい14個を残して古いバックアップを削除する指定です。省略すると、すべて残ります。

ディスクの故障に備えて、バックアップを別の場所にもコピーしてください。`data/soda.db` を直接コピーする場合は、先にソーダを停止してください。動作中にコピーすると、データが壊れることがあります。

### Fly.io から自分の PC へ

Fly.io は、ディスクのスナップショットを毎日作成し、30日間保存します（`fly.toml` の `snapshot_retention`）。Fly.io を利用できなくなった場合に備えて、自分の PC にもバックアップをダウンロードできます。

```sh
npm run fly-backup -- my-soda
```

ファイルは `data/fly-backups/my-soda/` に保存されます。コマンドは、ダウンロードしたファイルがクラウドのファイルと一致することを確認し、古いバックアップを30日以内に削除します。保存する日数は `--days` で変更できます。公開しているプライバシーポリシーの日数と一致させてください。

Windows で毎日実行するには、PowerShell で次のコマンドを1回だけ実行します。

```powershell
$app = 'my-soda'
$repo = "$HOME\Documents\Soda-Supporter"
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$action = New-ScheduledTaskAction -Execute $powershell -Argument ('-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}\scripts\fly-backup-daily.ps1" -App {1}' -f $repo, $app) -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Daily -At 21:00
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName "Soda-Backup-$app" -Trigger $trigger -Action $action -Settings $settings -Force
```

21:00 に PC が動いていない場合は、次に起動したときに実行します。失敗すると、Windows の通知が表示されます。解除するには `Unregister-ScheduledTask -TaskName 'Soda-Backup-my-soda'` を実行します。

### Turso

Turso の管理画面にあるバックアップ機能を使ってください。

### バックアップから復元する

復元すると、バックアップを作成した後の変更は失われます。以前のバージョンで作成したバックアップも、起動時に自動で現在の形式に変換されます。

**自分の PC やサーバー:** ソーダを停止し、バックアップを `data/soda.db` という名前で置き換えてから起動します。

**Fly.io:** 別の名前でアップロードしてからデータベースを置き換え、すぐに再起動します。`<マシンのID>` は `fly status -a my-soda` で確認できます。

```powershell
fly ssh sftp put data/fly-backups/my-soda/<バックアップの名前>.db /app/data/restore.db -a my-soda
fly ssh console -a my-soda -C "sh -c 'chown node:node /app/data/restore.db && mv -f /app/data/restore.db /app/data/soda.db'"
fly machine restart <マシンのID> -a my-soda
```

`chown` は必ず実行してください。アップロードしたファイルの所有者は root なので、変更しないとソーダが書き込めません。

## 更新

先にバックアップを作成し、`git pull` などで新しいファイルを取得します。その後、動かしている方法に合わせて次の操作を行います。データは引き継がれます。

| 方法    | 操作                                                                                             |
| ------- | ------------------------------------------------------------------------------------------------ |
| Node.js | ソーダを停止し、`npm install`、`npm run web:build`（Web を使う場合）、`npm start` の順に実行する |
| Docker  | `docker compose up -d --build` を実行する                                                        |
| Fly.io  | `fly deploy -a my-soda --ha=false` を実行する                                                    |

コマンドの名前や項目が変わった場合は、もう一度コマンドを登録してください。Bot に必要な権限が増えた場合は、招待 URL を開いて招待し直してください。Bot をサーバーから外す必要はありません。

変更の内容は、GitHub の Releases か `CHANGELOG.md` で確認できます。使用中のバージョンは、`/soda つかいかた` と Web のメニューにある「報告用の情報」に表示されます。

## リリース

リポジトリの管理者が、GitHub Actions の「Release」を手動で実行します。

1. 「Release」を実行すると、次のバージョンと変更履歴を含むプルリクエストが作成されます。内容を確認し、必要に応じて修正します。
2. プルリクエストをマージし、「Release」をもう一度実行すると、タグ（`v0.x.y`）と GitHub の Releases が作成されます。

このプルリクエストの検査は、承認するまで始まりません。プルリクエストの画面で「Approve workflows to run」を押してください。

最初のリリースの前に、リポジトリの設定の Actions → General で「Allow GitHub Actions to create and approve pull requests」をオンにしてください。

- 変更履歴には、種類が `feat`、`update`、`fix` のコミットの件名が載ります。
- バージョンの規則は [CONTRIBUTING.md](../CONTRIBUTING.md) の「バージョンの規則」にあります。
- 1.0 より前のリリースには、「Pre-release」の印が付きます。
- `1.0.0` には自動で上がりません。上げる場合は、本文に `Release-As: 1.0.0` と書いたコミットを追加します。
- 最初のバージョンは、release-please の設定の `initial-version` で `0.1.0` に指定しています。
- release-please を使うのは、公開する前に変更履歴を確認でき、独自の種類である `update` にも対応できるためです。

### Fly.io を自動で更新する

GitHub に次の2つを登録すると、リリースを作成した直後に、そのバージョンを Fly.io にデプロイします。

1. デプロイ用のトークンを作成し、リポジトリの Secrets に `FLY_API_TOKEN` として登録します。このトークンで操作できるのは、指定したアプリだけです。次のコマンドは、有効期限が1年のトークンを作成し、画面に表示せずに登録します。

   ```sh
   fly tokens create deploy -a my-soda -x 8760h | gh secret set FLY_API_TOKEN
   ```

   Windows の PowerShell では、次のコマンドを使ってください。PowerShell 5.1 の `|` は値の先頭に見えない文字を付けるため、登録したトークンが認証に失敗します。

   ```powershell
   cmd /c "fly tokens create deploy -a my-soda -x 8760h | gh secret set FLY_API_TOKEN"
   ```

2. アプリの名前を、リポジトリの Variables に `FLY_APP` として登録します。

   ```sh
   gh variable set FLY_APP --body my-soda
   ```

**リリースを作成する前に、バックアップを作成してください。** データベースの構造が変わるバージョンでは、更新した後に以前のバージョンへ戻せません。

デプロイに失敗した場合は、失敗した実行の画面で「Re-run failed jobs」を押すと、デプロイだけをやり直せます。トークンの期限が切れた場合は、トークンを登録するコマンドをもう一度実行します。

## 利用状況の集計

```sh
npm run pilot-report -- --guild <サーバーID> --from 2027-01-01 --to 2027-02-01
```

指定したサーバーと期間の利用状況を、Markdown の表で表示します（`src/db/pilot-report.ts`）。データベースは変更しません。メッセージの内容とユーザー名は含まれないため、結果をそのまま共有できます。

Web のログインの記録は7日で削除されます。「Web にログインした人」に含まれるのは、集計した日から7日以内にログインした人だけです。期間全体の人数を調べる場合は、期間中に週1回実行し、結果を記録してください。
