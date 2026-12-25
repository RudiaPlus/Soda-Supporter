import { SlashCommandBuilder } from 'discord.js'
import { localized } from '../../i18n/discord.ts'
import { buildForgetConfirm } from '../../ui/forget.ts'
import { buildHelloMessage } from '../../ui/hello.ts'
import { buildHelpMessage } from '../../ui/help.ts'
import { renderDigestPanel } from '../components/digest.ts'
import { renderSettingsPanel } from '../components/settings.ts'
import type { CommandModule } from '../router.ts'

// コマンド名は英語を基本にして、日本語クライアントでは name_localizations で日本語に見せる
// こうしておくと、のちに他の言語へ広げるときもコマンドの中身を変えずに済む
const data = new SlashCommandBuilder()
  .setName('soda')
  .setDescription('See how to use Soda and change its settings')
  .setDescriptionLocalizations(localized((t) => t('help:command.soda.description')))
  .addSubcommand((sub) =>
    sub
      .setName('hello')
      .setNameLocalizations(localized((t) => t('help:command.hello.name')))
      .setDescription('Say hello to Soda')
      .setDescriptionLocalizations(localized((t) => t('help:command.hello.description'))),
  )
  .addSubcommand((sub) =>
    sub
      .setName('help')
      .setNameLocalizations(localized((t) => t('help:command.help.name')))
      .setDescription('Show how to use Soda')
      .setDescriptionLocalizations(localized((t) => t('help:command.help.description'))),
  )
  .addSubcommand((sub) =>
    sub
      .setName('settings')
      .setNameLocalizations(localized((t) => t('help:command.settings.name')))
      .setDescription('Turn features on or off for this channel')
      .setDescriptionLocalizations(localized((t) => t('help:command.settings.description'))),
  )
  .addSubcommand((sub) =>
    sub
      .setName('digest')
      .setNameLocalizations(localized((t) => t('help:command.digest.name')))
      .setDescription('Get your tasks and upcoming deadlines by DM every day')
      .setDescriptionLocalizations(localized((t) => t('help:command.digest.description'))),
  )
  .addSubcommand((sub) =>
    sub
      .setName('forget-me')
      .setNameLocalizations(localized((t) => t('help:command.forget.name')))
      .setDescription('Delete the data Soda keeps about you')
      .setDescriptionLocalizations(localized((t) => t('help:command.forget.description'))),
  )
  .toJSON()

export const sodaCommand: CommandModule = {
  data,
  async execute(interaction, ctx) {
    switch (interaction.options.getSubcommand()) {
      case 'hello':
        await interaction.reply(buildHelloMessage(ctx.tPublic, { now: new Date() }))
        return
      case 'help':
        await interaction.reply(buildHelpMessage(ctx.t, ctx.guideUrl))
        return
      case 'settings':
        await interaction.reply(await renderSettingsPanel(interaction, ctx))
        return
      case 'digest':
        await interaction.reply(await renderDigestPanel(interaction.user.id, ctx))
        return
      case 'forget-me':
        await interaction.reply(buildForgetConfirm(ctx.t))
        return
      default:
        throw new Error(`未対応のサブコマンド: ${interaction.options.getSubcommand()}`)
    }
  },
}
