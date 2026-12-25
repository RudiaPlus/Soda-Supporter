import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Page } from 'playwright-core'
import sharp from 'sharp'
import { buildWeb, startDemo } from './demo.ts'
import { answered, openBrowser, openDemo, PHONE, settled } from './page.ts'

// 使い方のガイド（docs/guides/）の画像を、デモのデータで撮る。画面を変えたら撮り直す
//
//   npm run guide-images
//
// 手で撮ると、画面を変えるたびに同じ場面を作り直すことになり、古い画像が残るため

const OUT = fileURLToPath(new URL('../../docs/guides/images', import.meta.url))
const TEAM = '?guild=900000000000000001&p=1&team=1'

type Shot = {
  file: string
  /** だれの画面か。押せるボタンが変わる */
  as: 'admin' | 'leader' | 'member'
  search: string
  phone?: boolean
  /** 上からここまでを使う。手順に関係のない下のほうを写さない */
  height?: number
  prepare?: (page: Page) => Promise<unknown>
}

const boxOf = (page: Page, deadline: string) =>
  page.locator('.task-box', { has: page.getByRole('button', { name: deadline, exact: true }) })

/** 見せたいものを、上に張り付く見出しに隠れない高さまで持ってくる */
const toTop = (target: ReturnType<Page['locator']>) =>
  target.evaluate((el) => scrollBy(0, el.getBoundingClientRect().top - 140))

const SHOTS: Shot[] = [
  {
    file: 'start-a-jam/teams.png',
    as: 'admin',
    search: '?guild=900000000000000001&p=1&view=teams',
    height: 572,
  },
  {
    file: 'join-and-work/tasks.png',
    as: 'member',
    search: `${TEAM}&view=tasks`,
    prepare: (page) => toTop(boxOf(page, 'キービジュアル')),
  },
  {
    file: 'join-and-work/assign.png',
    as: 'leader',
    search: `${TEAM}&view=tasks`,
    phone: true,
    prepare: (page) => page.getByText('BGM を探す', { exact: true }).first().click(),
  },
  {
    file: 'submit-and-review/submit.png',
    as: 'leader',
    search: `${TEAM}&view=tasks`,
    prepare: async (page) => {
      const box = boxOf(page, 'ベータ版')
      await box.getByRole('button', { name: 'ベータ版', exact: true }).click()
      await settled(page)
      await box.getByRole('button', { name: '提出する' }).first().click()
      await settled(page)
      await toTop(box)
    },
  },
  {
    file: 'submit-and-review/review.png',
    as: 'leader',
    search: `${TEAM}&view=tasks`,
    prepare: (page) => toTop(boxOf(page, 'アルファ版')),
  },
]

await buildWeb()
const browser = await openBrowser()
try {
  for (const as of ['admin', 'leader', 'member'] as const) {
    process.env.SODA_PREVIEW_AS = as
    const stop = await startDemo()
    try {
      for (const shot of SHOTS.filter((one) => one.as === as)) {
        const { context, page } = await openDemo(browser, shot.search, {
          viewport: shot.phone ? PHONE : { width: 1280, height: 800 },
          ...(shot.phone ? { deviceScaleFactor: 2 } : {}),
        })
        await shot.prepare?.(page)
        await answered(page)
        await settled(page)
        const file = join(OUT, shot.file)
        await mkdir(dirname(file), { recursive: true })
        // 色数の少ない画面なので、色を絞っても見た目は変わらず、リポジトリが重くならない
        const { width, height } = page.viewportSize() ?? PHONE
        const clip = { x: 0, y: 0, width, height: shot.height ?? height }
        await sharp(await page.screenshot({ clip }))
          .png({ palette: true })
          .toFile(file)
        console.log(shot.file)
        await context.close()
      }
    } finally {
      stop()
    }
  }
} finally {
  await browser.close()
}
