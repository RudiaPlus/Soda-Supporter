import { type CalendarDate, parseDate, parseTime, type Time } from '@internationalized/date'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { type ComponentProps, useEffect, useRef, useState } from 'react'
import {
  Button,
  Calendar,
  CalendarCell,
  CalendarGrid,
  DateInput,
  DatePicker,
  DateSegment,
  Dialog,
  Group,
  Heading,
  Popover,
  TimeField,
  Tooltip,
  TooltipTrigger,
  useLocale,
} from 'react-aria-components'
import { useT } from '../i18n.ts'

// 締め切りの日時の入力
// 日付（とカレンダー）と時刻を別の欄にする。狭い幅では時刻を2行目に回し、欄の途中では折り返さない
// 欄の送り（決まった桁で次へ）、ありえない日付（2月30日など）を打てないこと、言語ごとの欄の並び、
// 矢印キーでの増減は React Aria に任せる。自前ではこれらを約110行かけて作っていた

// カレンダーで日付だけ選んだとき、時刻が空なら入れる時刻。締め切りはその日の終わりが多いため
const END_OF_DAY = parseTime('23:59')

/** 親とやりとりする形（datetime-local と同じ YYYY-MM-DDTHH:mm）。そろっていなければ空 */
function compose(date: CalendarDate | null, time: Time | null): string {
  return date && time ? `${date.toString()}T${time.toString().slice(0, 5)}` : ''
}

function split(value: string): { date: CalendarDate | null; time: Time | null } {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value)
  if (!m?.[1] || !m[2]) return { date: null, time: null }
  try {
    return { date: parseDate(m[1]), time: parseTime(m[2]) }
  } catch {
    return { date: null, time: null }
  }
}

/**
 * 年・月・日・時・分の1つ。空のときの字は、年・月・日は React Aria が言語に合わせて出す
 * 時と分は「––」になり、何を打つ欄か分からなかったので、ほかと同じく字で出す
 */
function Segment({ segment }: { segment: ComponentProps<typeof DateSegment>['segment'] }) {
  const t = useT()
  const word = !segment.isPlaceholder
    ? segment.text
    : segment.type === 'hour'
      ? t('web:manage.dt.hour')
      : segment.type === 'minute'
        ? t('web:manage.dt.minute')
        : segment.text
  return (
    <DateSegment segment={segment} className="dt-segment">
      {word}
    </DateSegment>
  )
}

export function DateTimeInput({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (value: string) => void
  label: string
}) {
  const t = useT()
  const { locale } = useLocale()
  const [date, setDate] = useState(() => split(value).date)
  const [time, setTime] = useState(() => split(value).time)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const timeInput = useRef<HTMLDivElement>(null)
  // 日の欄で打った数字の数。2つ打てば、03 のように 0 で始めたときも打ち終えたと分かる
  const dayKeys = useRef(0)

  // 親が空に戻したら（追加し終えたあとなど）、欄も空にする
  // biome-ignore lint/correctness/useExhaustiveDependencies: 入力のたびに変わる date と time は見ない（親の値が変わったときだけ合わせる）
  useEffect(() => {
    if (value !== compose(date, time)) {
      const next = split(value)
      setDate(next.date)
      setTime(next.time)
    }
  }, [value])

  const update = (nextDate: CalendarDate | null, nextTime: Time | null) => {
    setDate(nextDate)
    setTime(nextTime)
    onChange(compose(nextDate, nextTime))
  }

  const weekday = date
    ? new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(
        new Date(date.year, date.month - 1, date.day),
      )
    : ''

  return (
    // biome-ignore lint/a11y/useSemanticElements: 日付と時刻の2つの欄を、1つの日時としてまとめて読み上げるため
    <span className="datetime" role="group" aria-label={label}>
      <DatePicker
        className="dt-group"
        aria-label={t('web:manage.dt.date')}
        value={date}
        shouldForceLeadingZeros
        isOpen={calendarOpen}
        onOpenChange={setCalendarOpen}
        onChange={(next) => {
          // カレンダーで選んだときだけ、空の時刻をその日の終わりにする。打っているときは時刻の欄を空のまま待つ
          update(next, calendarOpen && next && !time ? END_OF_DAY : time)
        }}
      >
        <Group
          className="dt-field"
          // 日の欄を打ち終えたら、続けて時刻を打てるように時の欄へ進む（間のカレンダーのボタンは飛ばす）
          // 日が 1〜3 のときは、もう1桁（13 など）を待つ。打った数字が欄に入ってから確かめる
          onFocus={() => {
            dayKeys.current = 0
          }}
          onKeyDown={(e) => {
            const segment = e.target as HTMLElement
            if (segment.getAttribute('data-type') !== 'day' || !/^\d$/.test(e.key)) return
            dayKeys.current += 1
            const keys = dayKeys.current
            window.setTimeout(() => {
              const day = Number(segment.getAttribute('aria-valuenow'))
              if (day > 3 || keys >= 2) {
                timeInput.current?.querySelector<HTMLElement>('[role=spinbutton]')?.focus()
              }
            })
          }}
        >
          <DateInput className="dt-input">{(segment) => <Segment segment={segment} />}</DateInput>
          <span className="dt-weekday" aria-hidden="true">
            {weekday ? `(${weekday})` : ''}
          </span>
          {/* 日付を選ぶボタンなので、日付の側に置く（時刻を2行目に回したときに、ボタンだけが離れないように） */}
          <TooltipTrigger delay={600} closeDelay={150}>
            <Button className="icon-button quiet" aria-label={t('web:manage.dt.pick')}>
              <CalendarDays size={16} aria-hidden="true" />
            </Button>
            <Tooltip className="tooltip" offset={6}>
              {t('web:manage.dt.pick')}
            </Tooltip>
          </TooltipTrigger>
        </Group>
        <Popover className="dt-popover" placement="bottom start" offset={6}>
          <Dialog className="dt-dialog" aria-label={t('web:manage.dt.pick')}>
            <Calendar className="dt-calendar">
              <header className="dt-calendar-head">
                <Button slot="previous" className="icon-button quiet">
                  <ChevronLeft size={16} aria-hidden="true" />
                </Button>
                <Heading className="dt-calendar-title" />
                <Button slot="next" className="icon-button quiet">
                  <ChevronRight size={16} aria-hidden="true" />
                </Button>
              </header>
              <CalendarGrid className="dt-calendar-grid">
                {(day) => <CalendarCell date={day} className="dt-day" />}
              </CalendarGrid>
            </Calendar>
          </Dialog>
        </Popover>
      </DatePicker>
      <TimeField
        className="dt-group"
        aria-label={t('web:manage.dt.time')}
        value={time}
        hourCycle={24}
        shouldForceLeadingZeros
        onChange={(next) => update(date, next)}
      >
        <DateInput className="dt-input" ref={timeInput}>
          {(segment) => <Segment segment={segment} />}
        </DateInput>
      </TimeField>
    </span>
  )
}
