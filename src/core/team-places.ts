// チームが Discord で使うロールとチャンネル。新しく作るか、サーバーにすでにあるものを使うか
// Discord にも DB にも触らない

// created: ソーダが作った・これから作る / existing: 運営が選んだ、すでにあるもの / none: 使わない
// 既存のものは運営の持ち物なので、名前を変えたり消したりしない。それを見分けるために持つ
export const placeSources = ['created', 'existing', 'none'] as const
export type PlaceSource = (typeof placeSources)[number]

/** 新しく作る（create）・使わない（none）・すでにあるものの ID */
export type PlaceChoice = string

export type TeamPlaces = { role: PlaceChoice; text: PlaceChoice; voice: PlaceChoice }
export type ChannelPlace = 'text' | 'voice'

export const CREATE_ALL: TeamPlaces = { role: 'create', text: 'create', voice: 'create' }

export type PlaceColumns = {
  roleSource: PlaceSource
  roleId: string | null
  textSource: PlaceSource
  textChannelId: string | null
  voiceSource: PlaceSource
  voiceChannelId: string | null
}

const choiceOf = (source: PlaceSource, id: string | null): PlaceChoice =>
  source === 'created' ? 'create' : source === 'none' || !id ? 'none' : id

export function placesOf(team: PlaceColumns): TeamPlaces {
  return {
    role: choiceOf(team.roleSource, team.roleId),
    text: choiceOf(team.textSource, team.textChannelId),
    voice: choiceOf(team.voiceSource, team.voiceChannelId),
  }
}

/** 選んだものの ID。新しく作る・使わないなら null */
export const chosenId = (choice: PlaceChoice): string | null =>
  choice === 'create' || choice === 'none' ? null : choice

const sourceOf = (choice: PlaceChoice): PlaceSource =>
  choice === 'create' ? 'created' : choice === 'none' ? 'none' : 'existing'

export function columnsOf(places: TeamPlaces): PlaceColumns {
  return {
    roleSource: sourceOf(places.role),
    roleId: chosenId(places.role),
    textSource: sourceOf(places.text),
    textChannelId: chosenId(places.text),
    voiceSource: sourceOf(places.voice),
    voiceChannelId: chosenId(places.voice),
  }
}

export const usesExisting = (places: TeamPlaces) =>
  Object.values(places).some((choice) => chosenId(choice) !== null)
