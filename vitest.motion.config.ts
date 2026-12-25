import { defineConfig } from 'vitest/config'

// 画面の動きのテスト（npm run test:motion）。本物のブラウザで開くので、npm test とは分ける
export default defineConfig({
  test: {
    include: ['tests/motion/**/*.motion.ts'],
    globalSetup: ['tests/motion/global-setup.ts'],
    setupFiles: ['tests/motion/setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // ブラウザがコマ落ちすると跳びを測れなくなるので、並べるのは CPU の3分の1まで（CI では1つずつになる）
    maxWorkers: '33%',
  },
})
