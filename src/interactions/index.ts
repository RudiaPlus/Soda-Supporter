import {
  eventChooseSelect,
  eventCommand,
  eventCreateTeamButton,
  eventCreateTeamModal,
  eventJoinButton,
  eventLeaveButton,
  eventPageButton,
  eventPickButton,
  eventRecruitButton,
  teamCommand,
} from './commands/events.ts'
import {
  pollClearButton,
  pollCloseButton,
  pollCommand,
  pollCreateModal,
  pollMaybeSelect,
  pollRemindButton,
  pollYesSelect,
} from './commands/polls.ts'
import { pomodoroButton, pomodoroCommand } from './commands/pomodoro.ts'
import {
  deadlineAddButton,
  deadlineAddModal,
  deadlineCancelSelect,
  deadlineCommand,
  deadlineDoneButton,
  deadlineManageButton,
  deadlineReopenButton,
  projectCommand,
  projectReopenButton,
} from './commands/projects.ts'
import { remindCommand, remindersCommand } from './commands/remind.ts'
import { sodaCommand } from './commands/soda.ts'
import {
  helpAskButton,
  helpAskModal,
  helpResolveButton,
  projectJoinButton,
  taskCommand,
  taskSubmitButton,
  taskSubmitModal,
} from './commands/tasks.ts'
import {
  digestHourSelect,
  digestOffButton,
  digestPanelButton,
  digestTimeZoneSelect,
  digestToggleButton,
} from './components/digest.ts'
import {
  reminderCancelButton,
  reminderDoneButton,
  reminderSnoozeButton,
} from './components/reminder-buttons.ts'
import {
  settingsResetButton,
  settingsScopeSelect,
  settingsTimeZoneSelect,
  settingsToggleButton,
} from './components/settings.ts'
import {
  forgetCancelButton,
  forgetConfirmButton,
  helpButton,
  pokeButton,
  reportButton,
} from './components/soda-buttons.ts'
import {
  keyPointListButton,
  keyPointMenu,
  keyPointRemoveSelect,
  keyPointSaveModal,
  keyPointShareButton,
  keyPointsCommand,
} from './menus/key-points.ts'
import {
  laterAtButton,
  laterCustomButton,
  laterReplyMenu,
  laterWhenModal,
} from './menus/later-reply.ts'
import type { CommandModule, ComponentModule, MessageMenuModule, ModalModule } from './router.ts'

// 新しい機能はここに足す。Bot本体とコマンド登録スクリプトの両方がこの一覧を見る
export const commands: readonly CommandModule[] = [
  sodaCommand,
  remindCommand,
  remindersCommand,
  keyPointsCommand,
  projectCommand,
  deadlineCommand,
  pollCommand,
  pomodoroCommand,
  eventCommand,
  teamCommand,
  taskCommand,
]
export const menus: readonly MessageMenuModule[] = [laterReplyMenu, keyPointMenu]
export const components: readonly ComponentModule[] = [
  helpButton,
  reportButton,
  pokeButton,
  forgetConfirmButton,
  forgetCancelButton,
  reminderDoneButton,
  reminderSnoozeButton,
  reminderCancelButton,
  laterAtButton,
  laterCustomButton,
  keyPointListButton,
  keyPointShareButton,
  keyPointRemoveSelect,
  deadlineAddButton,
  deadlineManageButton,
  deadlineDoneButton,
  deadlineCancelSelect,
  pollYesSelect,
  pollMaybeSelect,
  pollClearButton,
  pollCloseButton,
  pollRemindButton,
  settingsScopeSelect,
  settingsToggleButton,
  settingsResetButton,
  settingsTimeZoneSelect,
  pomodoroButton,
  eventJoinButton,
  eventLeaveButton,
  eventPickButton,
  eventPageButton,
  eventChooseSelect,
  eventCreateTeamButton,
  eventRecruitButton,
  projectJoinButton,
  taskSubmitButton,
  helpAskButton,
  helpResolveButton,
  deadlineReopenButton,
  projectReopenButton,
  digestToggleButton,
  digestHourSelect,
  digestTimeZoneSelect,
  digestPanelButton,
  digestOffButton,
]
export const modals: readonly ModalModule[] = [
  laterWhenModal,
  keyPointSaveModal,
  deadlineAddModal,
  pollCreateModal,
  eventCreateTeamModal,
  taskSubmitModal,
  helpAskModal,
]

/** Discord に登録するコマンド定義（スラッシュコマンドと右クリックメニュー） */
export function commandDefinitions() {
  return [...commands.map((command) => command.data), ...menus.map((menu) => menu.data)]
}
