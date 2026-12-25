import { describe, expect, it } from 'vitest'
import { arrangeHome } from '../../src/web/client/home-layout.ts'

const none = { tasks: 0, reminders: 0, reviews: 0, deadlines: 0, places: 0 }

describe('arrangeHome（ホームのカードの並び）', () => {
  it('全部に中身があれば、決まった順のまま', () => {
    const layout = arrangeHome(
      { tasks: 1, reminders: 1, reviews: 1, deadlines: 1, places: 1 },
      false,
    )
    expect(layout.left).toEqual(['tasks', 'reminders'])
    expect(layout.right).toEqual(['reviews', 'deadlines', 'places'])
    expect(layout.empty.size).toBe(0)
  })

  it('空のカードは、同じ列の中身のあるカードの下になる', () => {
    const layout = arrangeHome({ ...none, reminders: 2, places: 1 }, false)
    expect(layout.left).toEqual(['reminders', 'tasks'])
    expect(layout.right).toEqual(['places', 'reviews', 'deadlines'])
  })

  it('左が全部空なら、右の先頭の中身のあるカードを左の上に移す', () => {
    const layout = arrangeHome({ ...none, reviews: 1, places: 1 }, false)
    expect(layout.left).toEqual(['reviews', 'tasks', 'reminders'])
    expect(layout.right).toEqual(['places', 'deadlines'])
  })

  it('次の締め切りが左の上に出るときは、右のカードを移さない', () => {
    const layout = arrangeHome({ ...none, reviews: 1, places: 1 }, true)
    expect(layout.left).toEqual(['tasks', 'reminders'])
    expect(layout.right).toEqual(['reviews', 'places', 'deadlines'])
  })

  it('全部空でも、カードは減らない', () => {
    const layout = arrangeHome(none, false)
    expect([...layout.left, ...layout.right]).toHaveLength(5)
  })
})
