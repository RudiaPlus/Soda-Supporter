import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    // Discordへの接続を伴うテストは書かない方針なので、Node環境だけで足りる
    // 画面の部品のテスト（tests/web/ui）だけは、ファイルの頭で jsdom に切り替える
    environment: 'node',
  },
})
