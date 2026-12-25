// ポモドーロの区切りの音。いつ鳴らすかは PomodoroProvider が決め、ここは鳴らし方だけを持つ

const SOUND_URL = '/sounds/phase-change.mp3'
const RANG_KEY = 'soda:pomodoro-rang'
// タブによって区切りに気づく時刻が数秒ずれるので、この間に鳴ったものは同じ区切りとみなす。いちばん短い区切りの1分より短くする
const SAME_PHASE_MS = 30_000
// 一度も開いていないタブは、ブラウザが音の読み込みを止めていることがある。待ち続けると、ほかのタブも鳴らせない
const START_LIMIT_MS = 3_000

let audio: HTMLAudioElement | undefined

// 使い回す。Safari は、操作の中で一度触れた Audio だけを、あとから操作なしで鳴らせるため
function player(): HTMLAudioElement {
  audio ??= new Audio(SOUND_URL)
  return audio
}

/** 最初から鳴らす。ブラウザに止められたら失敗する */
export function playSound(): Promise<void> {
  const sound = player()
  sound.currentTime = 0
  return sound.play()
}

export function stopSound() {
  audio?.pause()
}

/** 画面を押した操作の中で呼ぶ。読み込み直したあとも、スイッチに触らずに鳴らせるようにする */
export function unlockSound() {
  const sound = player()
  // 鳴っている途中に読み込み直すと、音が切れる
  if (sound.paused) sound.load()
}

function rangJustNow(): boolean {
  try {
    const ago = Date.now() - Number(localStorage.getItem(RANG_KEY))
    return ago >= 0 && ago < SAME_PHASE_MS
  } catch {
    return false
  }
}

async function ring() {
  if (rangJustNow()) return
  const giveUp = setTimeout(stopSound, START_LIMIT_MS)
  try {
    await playSound()
  } catch {
    // 止められたタブは記録を残さず、鳴らせるほかのタブに任せる
    return
  } finally {
    clearTimeout(giveUp)
  }
  try {
    localStorage.setItem(RANG_KEY, String(Date.now()))
  } catch {
    // 覚えられないときは、タブの数だけ鳴る
  }
}

/** 区切りの合図。タブをいくつ開いていても、鳴らすのは1つだけ */
export async function ringPhase() {
  // https でも localhost でもない場所では、タブどうしの順番待ちが使えない
  if (!navigator.locks) return ring()
  await navigator.locks.request('soda:pomodoro-sound', ring)
}
