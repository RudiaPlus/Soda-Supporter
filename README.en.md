<img src="src/web/client/public/logo.svg" width="96" alt="">

# Soda-Supporter

[日本語](README.md) | English

> Manage your projects in your own Discord server, from team work to running events.

Soda is a Discord bot that keeps deadlines, tasks, and teams together inside Discord. You can do the same things from its web dashboard. It is made for long projects with several deadlines, such as a game jam or hackathon that runs for months.

> [!NOTE]
> Soda's messages, its dashboard, and most of the documentation are in Japanese only for now. Command names and descriptions appear in English unless your Discord is set to Japanese. All on-screen text lives in translation files, so [adding a language](CONTRIBUTING.md#翻訳を追加する) is mostly a matter of translating JSON.

![The task screen of the web dashboard. Projects are listed on the left, and submissions and tasks are grouped by deadline on the right](docs/guides/images/join-and-work/tasks.png)

You can try the web dashboard on the [demo site](https://soda-supporter-demo.rudiaplus.workers.dev/) (in Japanese). You do not need to log in to Discord, and reloading the page resets your changes.

## Features

**Manage projects**

- A board shows the time left until each deadline, and Soda reminds you as it gets closer (`/project`, `/deadline`)
- Create tasks, assign them, submit links to your work, and have them reviewed (`/task`)
- See deadlines in Google, Apple, or Outlook Calendar

**Work as a team**

- Find a time that suits everyone (`/poll`)
- Keep important messages from getting buried, each with a short note (`/keypoints`)
- When a deadline or an assignee changes, the channel gets one combined notice

**Run events**

- Take sign-ups for a hackathon or game jam and form teams (`/event`, `/team`)
- Create a role and channels for each team automatically, or use ones your server already has
- See at a glance which team has submitted what

**Remember your own work**

- Set reminders with everyday words (`/remind`). Times are read in Japanese for now, such as 「明日の15時」 (tomorrow at 15:00) or 「30分後」 (in 30 minutes)
- Right-click a message you want to answer later, and Soda reminds you by DM
- Get your tasks and deadlines by DM at a set time every day (`/soda digest`)
- Use a work and break timer (`/pomodoro`)

You can turn off features you do not use, channel by channel (`/soda settings`).

## Getting started

You run your own copy of Soda. You need Node.js 24 LTS (20.10 or later works) and a Discord application made only for Soda.

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications) and copy its bot token. Do not reuse another bot's token: registering commands replaces all the commands that bot already has.
2. Download Soda and install the packages, then copy `.env.example` to `.env` and set `SODA_DISCORD_TOKEN`.

   ```sh
   git clone https://github.com/RudiaPlus/Soda-Supporter.git
   cd Soda-Supporter
   npm install
   ```

3. Register the commands and print the invite URLs. Of the two URLs, 「基本」 (basic) covers everything except event teams, and 「イベントも使う」 (with events) covers everything.

   ```sh
   npm run register -- --global
   npm run invite
   ```

4. Open an invite URL to add the bot to your server, then start Soda.

   ```sh
   npm start
   ```

Run `/soda hello` in Discord. If Soda answers, it is working. `/soda help` lists the commands.

### Web dashboard

1. In the Developer Portal, open OAuth2, copy the client secret, and add `http://localhost:3000/auth/callback` to Redirects.
2. Set these in `.env`:

   | Name                         | Value                                    |
   | ---------------------------- | ---------------------------------------- |
   | `SODA_WEB_BASE_URL`          | `http://localhost:3000`                  |
   | `SODA_DISCORD_CLIENT_SECRET` | The client secret                        |
   | `SODA_WEB_SESSION_SECRET`    | A random string of 32 characters or more |

3. Run `npm run web:build` once, then restart Soda and open `http://localhost:3000`.

To try the dashboard with sample data and without connecting to Discord, run `npm run web:build` and then `npm run web:preview`.

To keep Soda running, there is a `Dockerfile`, a `compose.yaml`, and a `fly.toml` for Fly.io. The [deployment guide](docs/deploy.md) (Japanese) covers all three. Run only one copy per bot token, or notifications may be sent twice.

### Bot permissions

| Permission                   | Invite URL  | Why                                                                                     |
| ---------------------------- | ----------- | --------------------------------------------------------------------------------------- |
| View Channels, Send Messages | Basic       | To post reminders, deadlines, and boards                                                |
| Read Message History         | Basic       | To edit boards it posted earlier                                                        |
| Manage Roles                 | With events | To create a role for each team and give it to the members                               |
| Manage Channels              | With events | To create channels for each team, and make them read-only when the event ends           |
| Pin Messages                 | With events | To pin the team board in the team's channel                                             |
| Connect, Speak               | With events | To pass these permissions on to the team's role, so members can use their voice channel |

## Data and privacy

Soda stores only what the features you use need, and it does not read messages on its own. When the bot is removed from a server, that server's data is deleted after 30 days. If you run Soda for other people's servers, fill in and publish the [privacy policy](docs/privacy.md) and [terms of service](docs/terms.md) templates (Japanese).

## Contributing

Bug reports, requests, and pull requests are welcome in English or Japanese. See [CONTRIBUTING.md](CONTRIBUTING.md). Please report vulnerabilities as described in [SECURITY.md](SECURITY.md), not in a public issue.

## License

The code is under the [MIT License](LICENSE).

The logo ([logo.svg](src/web/client/public/logo.svg) and images made from it) is not covered by the MIT License. Copyright (c) 2026 RudiaPlus

- You may use it as is when you run Soda on your own server or write about Soda.
- If you publish a modified version as a different app, replace it with your own logo.

The open source software, documents, and sounds Soda uses are listed in the [credits](README.md#クレジット) (Japanese).
