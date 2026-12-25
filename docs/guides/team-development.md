# チームで開発する準備をする

GitHub を使って、Unity のプロジェクトをチームで共有するまでの手順です。Git を初めて使う人を対象にしています。ダウンロードの時間を除いて、30分ほどかかります。

始める前に、チームの全員が次のものを用意してください。

- [GitHub のアカウント](https://docs.github.com/ja/get-started/start-your-journey/creating-an-account-on-github)
- [GitHub Desktop](https://docs.github.com/ja/desktop/installing-and-authenticating-to-github-desktop/installing-github-desktop)
- Unity（全員が同じバージョン）

## 用語

| 用語       | 意味                                                   |
| ---------- | ------------------------------------------------------ |
| リポジトリ | プロジェクトのファイルと、変更の履歴を保存する場所     |
| クローン   | GitHub のリポジトリを、自分の PC にコピーすること      |
| コミット   | ファイルの変更を、説明を付けて自分の PC に記録すること |
| プッシュ   | コミットを GitHub に送信すること                       |
| プル       | ほかの人の変更を、GitHub から自分の PC に取り込むこと  |

## リポジトリを用意する（チームの1人）

### 1. リポジトリを作成する

[GitHub の説明](https://docs.github.com/ja/repositories/creating-and-managing-repositories/creating-a-new-repository)に従って、リポジトリを作成します。作成画面の `.gitignore` の項目では、「Unity」を選びます。

> [!IMPORTANT]
> `.gitignore` は、GitHub に送信しないファイルを指定するファイルです。設定せずにプッシュすると、Unity が自動で作成した大量のファイルも送信され、後から取り除くのに手間がかかります。

### 2. リポジトリをクローンする

[GitHub の説明](https://docs.github.com/ja/desktop/adding-and-cloning-repositories/cloning-a-repository-from-github-to-github-desktop)に従って、GitHub Desktop でクローンします。

### 3. Unity のプロジェクトを追加する

Unity Hub で、クローンしたフォルダの中にプロジェクトを作成します。すでにプロジェクトがある場合は、Unity を終了してから、プロジェクトのフォルダを移動します。

### 4. `.gitignore` を移動する

`.gitignore` を、`Assets` フォルダと同じ場所に移動します。ほかの場所にあると、送信しないファイルが正しく判定されません。

Mac で `.gitignore` が表示されない場合は、Finder で Command + Shift + . を押します。

### 5. コミットしてプッシュする

1. GitHub Desktop の左の一覧に、`Library` で始まるファイルがないことを確認します。ある場合は、`.gitignore` の場所を見直します。
2. 左下に「プロジェクトを追加」などの説明を入力し、「Commit to main」を押します。
3. 上の「Push origin」を押します。

### 6. メンバーを招待する

[GitHub の説明](https://docs.github.com/ja/account-and-profile/how-tos/setting-up-and-managing-your-personal-account-on-github/managing-access-to-your-personal-repositories/inviting-collaborators-to-a-personal-repository)に従って、リポジトリの設定からメンバーの GitHub のユーザー名を追加します。

## リポジトリに参加する（ほかのメンバー）

1. GitHub から届いた招待のメールを開き、招待を承認します。
2. [GitHub の説明](https://docs.github.com/ja/desktop/adding-and-cloning-repositories/cloning-a-repository-from-github-to-github-desktop)に従って、GitHub Desktop でリポジトリをクローンします。
3. Unity Hub で、クローンしたフォルダの中から、`Assets` フォルダが入っているフォルダを開きます。初めて開くときは、時間がかかります。

## 日々の作業

### 作業を始める前

1. Unity を終了します。
2. GitHub Desktop の上の「Fetch origin」を押します。
3. ボタンが「Pull origin」に変わった場合は、もう一度押して、ほかの人の変更を取り込みます。

### 作業が終わった後

1. Unity で、シーンとプロジェクトを保存します。
2. GitHub Desktop の左の一覧に、変更した覚えのないファイルがないことを確認します。
3. 左下に変更の内容を入力し、「Commit to main」を押します。
4. 上の「Push origin」を押します。

> [!TIP]
> 作業が1つ終わるたびにプッシュしてください。数日分をまとめてプッシュすると、ほかの人の変更と競合しやすくなり、不具合の原因も見つけにくくなります。

最初に、全員で練習することをおすすめします。`Assets` の中に自分の名前のフォルダを作り、空のシーンを1つ保存してプッシュします。ほかのメンバーがそのシーンを開ければ、準備は完了です。

## チームで決めておくこと

- **同じシーンとプレハブを、同時に編集しない。** 2人の変更が競合すると、どちらかの作業をやり直すことがあります。シーンやプレハブごとにソーダのタスクを作成し、担当のメンバーだけが編集してください。
- **ファイルの移動と名前の変更は、Unity の中で行う。** Unity は、ファイルごとに `.meta` という管理用のファイルを作成します。エクスプローラーなどでファイルだけを移動すると、画像やスクリプトの参照が失われます（[Unity の説明](https://docs.unity3d.com/ja/current/Manual/AssetMetadata.html)）。
- **大きいファイルは、プッシュする前に相談する。** GitHub では、100 MB を超えるファイルをプッシュできません（[GitHub の説明](https://docs.github.com/ja/repositories/working-with-files/managing-large-files/about-large-files-on-github)）。動画や、画像と音の編集用のデータは Google Drive などに保存し、書き出したファイルだけをリポジトリに追加してください。大きいファイルが必要な場合は、プッシュする前に [Git LFS](https://docs.github.com/ja/repositories/working-with-files/managing-large-files/configuring-git-large-file-storage) を設定します。Git LFS を無料で使える量には、上限があります。
- **週に1回、全員の変更を合わせて動作を確認する。** 全員がプッシュした後に、1人が変更を取り込み、ゲームを最初から最後まで遊びます。締め切りの直前に初めて確認すると、不具合を修正する時間が不足します。

## GitHub の更新を Discord に通知する

メンバーがプッシュしたことを、チームのチャンネルに通知できます。ソーダではなく、Discord と GitHub の機能を使います。

1. [Discord の説明](https://support.discord.com/hc/ja/articles/228383668)に従って、通知するチャンネルのウェブフックを作成し、URL をコピーします。作成には「ウェブフックの管理」の権限が必要です。権限がない場合は、運営に依頼してください。
2. リポジトリを作成した人が、[GitHub の説明](https://docs.github.com/ja/webhooks/using-webhooks/creating-webhooks)に従って、リポジトリの設定からウェブフックを追加します。設定する値は、次のとおりです。

   | 項目         | 値                                             |
   | ------------ | ---------------------------------------------- |
   | Payload URL  | コピーした URL の末尾に「/github」を付けたもの |
   | Content type | `application/json`                             |

> [!CAUTION]
> ウェブフックの URL を知っている人は、だれでもそのチャンネルに投稿できます。URL をチャンネルやリポジトリに書かないでください。ほかの人に知られた場合は、Discord でウェブフックを削除し、新しく作成してください。

## うまくいかない場合

| 症状                                                       | 対処                                                                                                                                                                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| プルするときに「conflicts」と表示される                    | 2人が同じファイルを変更しています。変更した相手に連絡し、自分のファイルを別の場所にコピーしてから、GitHub Desktop でどちらの変更を残すかを選んでください。シーンとプレハブでは、片方の変更を残し、もう片方の作業をやり直す方法が確実です。 |
| プッシュできない                                           | 先に「Pull origin」を押し、ほかの人の変更を取り込んでください。それでもプッシュできない場合は、リポジトリへの招待を承認していることと、100 MB を超えるファイルがないことを確認してください。                                               |
| プロジェクトを開くと、画像やスクリプトの参照が失われている | `.meta` ファイルがリポジトリにありません。ファイルを変更した人に、`.meta` もコミットしたことと、Unity の外でファイルを移動していないことを確認してもらってください。                                                                       |

## 関連するガイド

- [チームに入ってタスクを進める](join-and-work.md): タスクを作成し、担当を決める手順
- [提出して確認してもらう](submit-and-review.md): 成果物を提出する手順
