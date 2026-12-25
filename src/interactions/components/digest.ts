import { DIGEST_DEFAULT_HOUR, isDigestHour } from '../../core/digest.ts'
import { type DigestSettings, getDigest, saveDigest } from '../../db/digests.ts'
import { customIdKeys } from '../../ui/custom-ids.ts'
import { buildDigestPanel } from '../../ui/digest.ts'
import { asUpdate, type PrivateMessage } from '../../ui/message.ts'
import { isTimeZone } from '../../utils/time.ts'
import type { AppContext, ComponentModule } from '../router.ts'

// 毎日のまとめの設定（/soda 毎日のまとめ のパネルと、DM のボタン）。docs/features/digest.md
// 1人1つの設定なので、押した人の設定を変える

/** いまの設定。まだ無ければ、オフ・9時・このサーバーのタイムゾーン */
async function currentSettings(
  userId: string,
  ctx: AppContext,
): Promise<DigestSettings & { dmFailed: boolean }> {
  const row = await getDigest(ctx.db, userId)
  return row
    ? {
        enabled: row.enabled,
        hour: row.hour,
        timeZone: row.timeZone,
        locale: row.locale,
        dmFailed: row.dmFailed,
      }
    : {
        enabled: false,
        hour: DIGEST_DEFAULT_HOUR,
        timeZone: ctx.timeZone,
        locale: ctx.locale,
        dmFailed: false,
      }
}

export async function renderDigestPanel(userId: string, ctx: AppContext): Promise<PrivateMessage> {
  const settings = await currentSettings(userId, ctx)
  return buildDigestPanel(ctx.t, { ...settings, now: ctx.now() })
}

/** 一部を変えて保存し、パネルを描き直す。言語は押した人のいまの言語にする */
async function change(userId: string, ctx: AppContext, patch: Partial<DigestSettings>) {
  const { dmFailed: _, ...settings } = await currentSettings(userId, ctx)
  const saved = await saveDigest(
    ctx.db,
    userId,
    { ...settings, ...patch, locale: ctx.locale },
    ctx.now(),
  )
  return buildDigestPanel(ctx.t, { ...saved, now: ctx.now() })
}

export const digestToggleButton: ComponentModule = {
  key: customIdKeys.digestToggle,
  async execute(interaction, _args, ctx) {
    const { enabled } = await currentSettings(interaction.user.id, ctx)
    await interaction.update(
      asUpdate(await change(interaction.user.id, ctx, { enabled: !enabled })),
    )
  },
}

export const digestHourSelect: ComponentModule = {
  key: customIdKeys.digestHour,
  async execute(interaction, _args, ctx) {
    if (!interaction.isStringSelectMenu()) return
    const hour = Number(interaction.values[0])
    if (!isDigestHour(hour)) return
    await interaction.update(asUpdate(await change(interaction.user.id, ctx, { hour })))
  },
}

export const digestTimeZoneSelect: ComponentModule = {
  key: customIdKeys.digestTimeZone,
  async execute(interaction, _args, ctx) {
    if (!interaction.isStringSelectMenu()) return
    const [timeZone] = interaction.values
    if (!timeZone || !isTimeZone(timeZone)) return
    await interaction.update(asUpdate(await change(interaction.user.id, ctx, { timeZone })))
  },
}

// DM の「設定を変える」。DM のまとめはそのまま残し、本人だけに見えるパネルを出す
export const digestPanelButton: ComponentModule = {
  key: customIdKeys.digestPanel,
  async execute(interaction, _args, ctx) {
    await interaction.reply(await renderDigestPanel(interaction.user.id, ctx))
  },
}

// DM の「オフにする」。1回で止められるようにし、オンに戻せるパネルを返す
export const digestOffButton: ComponentModule = {
  key: customIdKeys.digestOff,
  async execute(interaction, _args, ctx) {
    await interaction.reply(await change(interaction.user.id, ctx, { enabled: false }))
  },
}
