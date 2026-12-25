import { afterAll } from 'vitest'
import { startDemo } from './demo.ts'

// デモはテストのファイルごとに立てる。1つを使い回すと、ほかのファイルが完了にしたタスクが消えていて、並べて走らせられないため
afterAll(await startDemo())
