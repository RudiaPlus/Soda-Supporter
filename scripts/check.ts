import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// 変更を終える前の検査（npm run check）。型検査・Lint・テストを同時に走らせる
// 互いに待つ必要が無く、順番に走らせると型検査を待つだけの時間が長いため
// 出力が混ざると読めないので、終わったものから1つずつまとめて出す

const bin = (path: string) => fileURLToPath(new URL(`../node_modules/${path}`, import.meta.url))
const tsc = bin('typescript/bin/tsc')

const JOBS: readonly { name: string; args: string[] }[] = [
  { name: '型検査（本体）', args: [tsc, '--noEmit'] },
  { name: '型検査（画面）', args: [tsc, '--noEmit', '-p', 'src/web/client'] },
  { name: '型検査（画面のテスト）', args: [tsc, '--noEmit', '-p', 'tests/web/ui'] },
  { name: '型検査（動きのテスト）', args: [tsc, '--noEmit', '-p', 'tests/motion'] },
  {
    name: '型検査（デモのサイト）',
    args: [tsc, '--noEmit', '-p', 'scripts/demo/browser'],
  },
  { name: 'Lint', args: [bin('@biomejs/biome/bin/biome'), 'check', '--error-on-warnings', '.'] },
  { name: 'テスト', args: [bin('vitest/vitest.mjs'), 'run'] },
]

const run = ({ name, args }: (typeof JOBS)[number]) =>
  new Promise<boolean>((resolve) => {
    const started = Date.now()
    // 端末ではないと見なされて色が消えるので、付けるよう伝える
    const child = spawn(process.execPath, args, {
      env: process.stdout.isTTY ? { ...process.env, FORCE_COLOR: '1' } : process.env,
    })
    const output: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => output.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => output.push(chunk))
    child.on('error', (error) => output.push(Buffer.from(String(error))))
    child.on('close', (code) => {
      const seconds = ((Date.now() - started) / 1000).toFixed(1)
      console.log(`${code === 0 ? '✓' : '✗'} ${name}（${seconds}秒）`)
      // 通ったものの中身は出さない。落ちたものが流れて見えなくなるため
      if (code !== 0) console.log(Buffer.concat(output).toString())
      resolve(code === 0)
    })
  })

const results = await Promise.all(JOBS.map(run))
if (results.includes(false)) process.exit(1)
