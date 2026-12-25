# チームで開発する準備をする

Unity のプロジェクトを GitHub に置いて、チームの全員で作れるようにするまでの手順です。Git を初めて使う人に向けて書いています

- **かかる時間:** 30分ほど（ダウンロードを待つ時間は除く）
- **始める前に必要なもの:** 全員分の [GitHub のアカウント](https://docs.github.com/ja/get-started/start-your-journey/creating-an-account-on-github)と [GitHub Desktop](https://docs.github.com/ja/desktop/installing-and-authenticating-to-github-desktop/installing-github-desktop)。全員が同じバージョンの Unity

この説明に出てくる言葉は、次の5つです

| 言葉       | 意味                                                               |
| ---------- | ------------------------------------------------------------------ |
| リポジトリ | プロジェクトのファイルと、変更の記録を置く場所                     |
| クローン   | GitHub のリポジトリを、自分のパソコンに取り込むこと。最初の1回だけ |
| コミット   | 変更に名前を付けて、自分のパソコンに記録すること                   |
| プッシュ   | コミットを GitHub に送ること                                       |
| プル       | ほかの人の変更を、GitHub から受け取ること                          |

## 用意する（チームで1人）

1. **リポジトリを作ります。** [GitHub の説明](https://docs.github.com/ja/repositories/creating-and-managing-repositories/creating-a-new-repository)のとおりに進めます。作る画面の `.gitignore` の欄では、「Unity」を選びます

   > [!IMPORTANT]
   > `.gitignore` は、送らないファイルを決めるものです。無いまま送ると、Unity が自動で作る大量のファイルまで送ってしまい、あとから取り除くのが大変です。**Unity のファイルを送る前に入れます。**

2. **クローンします。** [GitHub の説明](https://docs.github.com/ja/desktop/adding-and-cloning-repositories/cloning-a-repository-from-github-to-github-desktop)のとおりに、GitHub Desktop で取り込みます

3. **Unity のプロジェクトを入れます。** Unity Hub で、クローンしたフォルダの中にプロジェクトを作ります。もう作ってあるなら、Unity を閉じてからフォルダごと移します

4. **`.gitignore` を移します。** `Assets` のフォルダがある場所と同じところへ動かします。ほかの場所では、送らないファイルを正しく見分けられません。Mac で見えないときは、Finder で Command + Shift + . を押します

5. **コミットしてプッシュします。** GitHub Desktop の左の一覧に、`Library` で始まるファイルが無いことを確かめます。あれば、手順4の場所を見直します。無ければ、左下に「プロジェクトを追加」のような名前を入れて「Commit to main」を押し、上の「Push origin」を押します

6. **全員を招待します。** リポジトリの設定から、メンバーの GitHub のユーザー名を追加します（[GitHub の説明](https://docs.github.com/ja/account-and-profile/how-tos/setting-up-and-managing-your-personal-account-on-github/managing-access-to-your-personal-repositories/inviting-collaborators-to-a-personal-repository)）

## 参加する（ほかの全員）

1. GitHub から届いた招待のメールを開き、招待を受けます
2. 用意する手順の2と同じように、GitHub Desktop でクローンします
3. Unity Hub で、クローンしたフォルダの中の、`Assets` があるフォルダを開きます。最初に開くときは、時間がかかります

## 毎日の進め方

1. **始める前に受け取ります。** Unity を閉じて、GitHub Desktop の上の「Fetch origin」を押します。「Pull origin」に変わったら、もう一度押します
2. **作業します。** 終えたら Unity でシーンとプロジェクトを保存します
3. **送ります。** 左の一覧で、変えたつもりのないファイルが無いかを見ます。左下に何をしたかを書いて「Commit to main」を押し、上の「Push origin」を押します

> [!TIP]
> 1つできるたびに送ります。何日分もまとめて送ると、ほかの人の変更とぶつかりやすく、どこで壊れたかも分かりにくくなります

練習に、自分の名前のフォルダを `Assets` の中に作り、空のシーンを1つ保存して送ってみてください。ほかの人が受け取って見られれば、準備は終わりです

## チームで決めておくこと

- **同じシーンとプレハブを、同時に触らない。** 2人の変更がぶつかると、片方の作業をやり直すことになりがちです。シーンやプレハブごとにソーダのタスクを作り、担当の人だけが触ります
- **ファイルの移動と名前の変更は、Unity の中でする。** Unity は、ファイルごとに `.meta` という付属のファイルを作ります。エクスプローラーなどで動かすと離れてしまい、絵やスクリプトの参照が外れます（[Unity の説明](https://docs.unity3d.com/ja/current/Manual/AssetMetadata.html)）
- **大きいファイルは、送る前に相談する。** GitHub は、100 MB を超えるファイルを受け付けません（[GitHub の説明](https://docs.github.com/ja/repositories/working-with-files/managing-large-files/about-large-files-on-github)）。動画や、絵・音の編集用の元データは Google Drive などに置き、書き出したものだけを入れます。どうしても必要なら、送る前に [Git LFS](https://docs.github.com/ja/repositories/working-with-files/managing-large-files/configuring-git-large-file-storage) を設定します。無料で使える量には上限があります
- **週に1回、全員の変更を合わせて動かす。** 全員が送ったあとに1人が受け取り、最初から最後まで遊びます。締め切りの直前に初めて合わせると、直す時間が足りなくなります

## GitHub の更新を Discord に届ける

だれかがプッシュしたことを、チームのチャンネルに流せます。ソーダではなく、Discord と GitHub の機能を使います

1. Discord で、届けたいチャンネルのウェブフックを作り、URL をコピーします（[Discord の説明](https://support.discord.com/hc/ja/articles/228383668)）。作れるのは「ウェブフックの管理」の権限がある人です。無ければ、運営に頼みます
2. リポジトリを作った人が、GitHub のリポジトリの設定からウェブフックを追加します（[GitHub の説明](https://docs.github.com/ja/webhooks/using-webhooks/creating-webhooks)）。「Payload URL」には、コピーした URL の最後に「/github」を付けて貼り、「Content type」は `application/json` を選びます

> [!CAUTION]
> ウェブフックの URL を知っている人は、だれでもそのチャンネルに投稿できます。チャンネルやリポジトリに貼らず、もれたときは Discord でウェブフックを削除して作り直します

## うまくいかないとき

| 症状                                     | 試すこと                                                                                                                                                                                                         |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 受け取るときに「conflicts」と出る        | 同じファイルを2人が変えています。もう1人に声をかけ、自分のファイルを別の場所にコピーしてから、どちらの変更を残すかを GitHub Desktop で選びます。シーンとプレハブは、片方を残して、もう片方をやり直すのが確実です |
| 送れない                                 | 先に「Pull origin」で、ほかの人の変更を受け取ります。それでも送れないときは、100 MB を超えるファイルが入っていないかを確かめます。招待を受けていない人も送れません                                               |
| 開いたら絵が消え、スクリプトが外れている | `.meta` のファイルが届いていません。変えた人に、`.meta` もコミットしたか、Unity の外でファイルを動かしていないかを確かめてもらいます                                                                             |

## 次に読むもの

- タスクを作って担当を決める: [チームに入ってタスクを進める](join-and-work.md)
- 作ったものを提出する: [提出して確認してもらう](submit-and-review.md)
