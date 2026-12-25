import { defineConfig } from 'drizzle-kit'

// スキーマを変えたら npm run db:generate でマイグレーションSQLを作る
// 適用は Bot の起動時に自動で行う（src/db/client.ts）
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
})
