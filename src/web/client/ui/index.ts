// 画面の部品の入口。画面のコードは、動きのある部品をここからだけ読み込む
// React Aria を直接読み込むのは ui/ の中だけにする（biome.jsonc で止めている）
// ライブラリを替えるときに、ui/ だけを直せば済むようにするため

export { type ConfirmOptions, useConfirm } from './Confirm.tsx'
export { Disclosure, DisclosureBody, DisclosureButton, Fold } from './Disclosure.tsx'
export { FullScreen } from './FullScreen.tsx'
export { Loading } from './Loading.tsx'
// 日時の欄（DateTimeInput.tsx）はここから出さない。カレンダーと日付の計算が大きいので、
// 締め切りの欄を開いたときに読み込む（manage.tsx の DateTimeInput）
export {
  DropdownMenu,
  LazyMenu,
  Menu,
  MenuChoices,
  MenuEntry,
  type MenuItem,
  MenuSeparator,
  TitleMenu,
} from './Menu.tsx'
export { type PickItem, PickList, RowToggle } from './PickList.tsx'
export { UiProvider } from './Provider.tsx'
export { FoldRows, Reveal, useLast } from './Reveal.tsx'
export { SearchField } from './SearchField.tsx'
export { Segments } from './Segments.tsx'
export { Sheet } from './Sheet.tsx'
export { Slide } from './Slide.tsx'
export { Mark, SlideMark } from './SlideMark.tsx'
export { Switch } from './Switch.tsx'
export { useSwipe } from './swipe.ts'
export { closeErrorToasts, closeToasts, showToast, type ToastMessage } from './Toast.tsx'
export { InfoPopover, Tooltip } from './Tooltip.tsx'
export { ViewTabs } from './ViewTabs.tsx'
