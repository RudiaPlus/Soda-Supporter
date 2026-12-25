import { SODA_VERSION } from '../../config/version.ts'
import { deleteUserData } from '../../db/guild-data.ts'
import { effectiveFeatures } from '../../db/settings.ts'
import { offFeatures } from '../../i18n/report.ts'
import { customIds } from '../../ui/custom-ids.ts'
import { buildForgetCancelled, buildForgetDone } from '../../ui/forget.ts'
import { buildHelpMessage } from '../../ui/help.ts'
import { asUpdate } from '../../ui/message.ts'
import { buildNoticeMessage } from '../../ui/notice.ts'
import { buildReport } from '../../ui/report.ts'
import type { ComponentModule } from '../router.ts'
import { channelScopeOf } from '../scope.ts'

// あいさつパネルのボタン。どちらも本人にだけ返すので、押してもチャンネルは散らからない

export const helpButton: ComponentModule = {
  key: customIds.help,
  async execute(interaction, _args, ctx) {
    await interaction.reply(buildHelpMessage(ctx.t, ctx.guideUrl))
  },
}

// 不具合の報告に貼る情報。保存はせず、押した人に見せるだけ
export const reportButton: ComponentModule = {
  key: customIds.report,
  async execute(interaction, _args, ctx) {
    const scope = channelScopeOf(interaction)
    const features = scope && (await effectiveFeatures(ctx.db, scope))
    await interaction.reply(
      buildReport(ctx.t, {
        version: SODA_VERSION,
        off: features ? offFeatures((key) => features[key].enabled) : null,
        webAvailable: ctx.webBaseUrl !== undefined,
        timeZone: ctx.timeZone,
        nodeVersion: process.versions.node,
      }),
    )
  },
}

export const pokeButton: ComponentModule = {
  key: customIds.poke,
  async execute(interaction, _args, ctx) {
    await interaction.reply(buildNoticeMessage(ctx.t, 'poke'))
  },
}

// 「自分のデータを消す」の確かめ。本人だけに見えるメッセージなので、押せるのは本人だけ
export const forgetConfirmButton: ComponentModule = {
  key: customIds.forgetConfirm,
  async execute(interaction, _args, ctx) {
    const deleted = await deleteUserData(ctx.db, interaction.user.id)
    await interaction.update(asUpdate(buildForgetDone(ctx.t, deleted)))
  },
}

export const forgetCancelButton: ComponentModule = {
  key: customIds.forgetCancel,
  async execute(interaction, _args, ctx) {
    await interaction.update(asUpdate(buildForgetCancelled(ctx.t)))
  },
}
