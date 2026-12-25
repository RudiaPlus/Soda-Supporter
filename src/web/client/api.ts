import type {
  ApiDigest,
  ApiError,
  ApiEvent,
  ApiProject,
  ApiTaskBoard,
  ApiTaskOverview,
  AssignInput,
  CalendarResponse,
  CreatedResponse,
  DeadlineInput,
  DigestUpdate,
  EventPreviewResponse,
  EventSettings,
  EventUpdate,
  FavoriteResponse,
  FeatureUpdate,
  GuildOptionsResponse,
  HelpAsked,
  HomeResponse,
  KeyPointsResponse,
  MenuResponse,
  MeResponse,
  Policies,
  PomodoroResponse,
  PomodoroUpdate,
  PreferencesUpdate,
  ProjectCreate,
  ProjectDetailResponse,
  ProjectListResponse,
  RemindersResponse,
  SettingsResponse,
  TaskCreate,
  TaskUpdate,
  TeamInput,
  TeamPlacesResponse,
} from '../api-types.ts'

// サーバーの API を呼ぶ。失敗の理由（ログインが必要など）を画面で出し分けられるよう、型付きのエラーにする

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiError['error'] | 'network',
    // 予期しないエラーの番号。Bot のログにも同じ番号がある
    readonly id?: string,
    readonly policies?: Policies,
  ) {
    super(`API ${status} ${code}`)
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...init?.headers },
    })
  } catch {
    throw new ApiFailure(0, 'network')
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as Partial<ApiError>
    throw new ApiFailure(response.status, body.error ?? 'bad-request', body.id, body.policies)
  }
  return (await response.json()) as T
}

/** タスクの道。イベントではチームを ?team= で渡す */
function taskPath(guildId: string, projectId: number, rest: string, teamId: number | null) {
  const query = teamId === null ? '' : `?team=${teamId}`
  return `/api/guilds/${guildId}/projects/${projectId}${rest}${query}`
}

export const api = {
  me: () => request<MeResponse>('/api/me'),
  home: (guildId: string) => request<HomeResponse>(`/api/guilds/${guildId}/home`),
  menu: (guildId: string) => request<MenuResponse>(`/api/guilds/${guildId}/menu`),
  reminders: () => request<RemindersResponse>('/api/me/reminders'),
  changeReminder: (id: number, action: 'done' | 'cancel') =>
    request<RemindersResponse>(`/api/me/reminders/${id}/${action}`, { method: 'POST' }),
  updateDigest: (update: DigestUpdate) =>
    request<ApiDigest>('/api/me/digest', { method: 'PUT', body: JSON.stringify(update) }),
  settings: (guildId: string) => request<SettingsResponse>(`/api/guilds/${guildId}/settings`),
  updateFeature: (guildId: string, update: FeatureUpdate) =>
    request<SettingsResponse>(`/api/guilds/${guildId}/features`, {
      method: 'PUT',
      body: JSON.stringify(update),
    }),
  updatePreferences: (guildId: string, update: PreferencesUpdate) =>
    request<SettingsResponse>(`/api/guilds/${guildId}/preferences`, {
      method: 'PUT',
      body: JSON.stringify(update),
    }),
  project: (guildId: string, projectId: number) =>
    request<ProjectDetailResponse>(`/api/guilds/${guildId}/projects/${projectId}`),
  projectList: (guildId: string) =>
    request<ProjectListResponse>(`/api/guilds/${guildId}/project-list`),
  setFavorite: (guildId: string, projectId: number, favorite: boolean) =>
    request<FavoriteResponse>(`/api/guilds/${guildId}/projects/${projectId}/favorite`, {
      method: 'PUT',
      body: JSON.stringify({ favorite }),
    }),
  keyPoints: (guildId: string, projectId: number) =>
    request<KeyPointsResponse>(`/api/guilds/${guildId}/projects/${projectId}/key-points`),
  calendar: (guildId: string, projectId: number, renew = false) =>
    request<CalendarResponse>(`/api/guilds/${guildId}/projects/${projectId}/calendar`, {
      method: 'POST',
      body: JSON.stringify({ renew }),
    }),
  options: (guildId: string) => request<GuildOptionsResponse>(`/api/guilds/${guildId}/options`),
  createProject: (guildId: string, input: ProjectCreate) =>
    request<CreatedResponse>(`/api/guilds/${guildId}/projects`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  renameProject: (guildId: string, projectId: number, name: string) =>
    request<ApiProject>(`/api/guilds/${guildId}/projects/${projectId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),
  setVisibility: (guildId: string, projectId: number, visibility: ApiProject['visibility']) =>
    request<ApiProject>(`/api/guilds/${guildId}/projects/${projectId}`, {
      method: 'PATCH',
      body: JSON.stringify({ visibility }),
    }),
  moveBoard: (guildId: string, projectId: number, channelId: string) =>
    request<ApiProject>(`/api/guilds/${guildId}/projects/${projectId}/board`, {
      method: 'POST',
      body: JSON.stringify({ channelId }),
    }),
  endProject: (guildId: string, projectId: number) =>
    request<ApiProject>(`/api/guilds/${guildId}/projects/${projectId}/end`, { method: 'POST' }),
  reopenProject: (guildId: string, projectId: number) =>
    request<ApiProject>(`/api/guilds/${guildId}/projects/${projectId}/reopen`, { method: 'POST' }),
  deleteProject: (guildId: string, projectId: number) =>
    request<{ ok: true }>(`/api/guilds/${guildId}/projects/${projectId}`, { method: 'DELETE' }),
  makeEvent: (guildId: string, projectId: number, settings: EventSettings) =>
    request<CreatedResponse>(`/api/guilds/${guildId}/projects/${projectId}/event`, {
      method: 'POST',
      body: JSON.stringify(settings),
    }),
  eventPreview: (guildId: string, projectId: number, organizerRoleId: string | null) =>
    request<EventPreviewResponse>(
      `/api/guilds/${guildId}/projects/${projectId}/event-preview${organizerRoleId ? `?role=${organizerRoleId}` : ''}`,
    ),
  addDeadline: (guildId: string, projectId: number, input: DeadlineInput) =>
    request<ApiProject>(`/api/guilds/${guildId}/projects/${projectId}/deadlines`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  changeDeadline: (guildId: string, projectId: number, deadlineId: number, input: DeadlineInput) =>
    request<ApiProject>(`/api/guilds/${guildId}/projects/${projectId}/deadlines/${deadlineId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  updateEvent: (guildId: string, eventId: number, update: EventUpdate) =>
    request<ApiEvent>(`/api/guilds/${guildId}/events/${eventId}`, {
      method: 'PATCH',
      body: JSON.stringify(update),
    }),
  /** チームに使う既存のロールとチャンネルの候補。team は編集しているチーム */
  teamPlaces: (guildId: string, eventId: number, teamId: number | null) =>
    request<TeamPlacesResponse>(
      `/api/guilds/${guildId}/events/${eventId}/places${teamId === null ? '' : `?team=${teamId}`}`,
    ),

  createTeam: (guildId: string, eventId: number, input: TeamInput) =>
    request<ApiEvent>(`/api/guilds/${guildId}/events/${eventId}/teams`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateTeam: (guildId: string, eventId: number, teamId: number, input: TeamInput) =>
    request<ApiEvent>(`/api/guilds/${guildId}/events/${eventId}/teams/${teamId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  removeTeam: (guildId: string, eventId: number, teamId: number) =>
    request<ApiEvent>(`/api/guilds/${guildId}/events/${eventId}/teams/${teamId}`, {
      method: 'DELETE',
    }),
  assign: (guildId: string, eventId: number, userId: string, input: AssignInput) =>
    request<ApiEvent>(`/api/guilds/${guildId}/events/${eventId}/members/${userId}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  taskBoard: (guildId: string, projectId: number, teamId: number | null) =>
    request<ApiTaskBoard>(taskPath(guildId, projectId, '/tasks', teamId)),
  taskOverview: (guildId: string, projectId: number) =>
    request<ApiTaskOverview>(`/api/guilds/${guildId}/projects/${projectId}/overview`),
  createTask: (guildId: string, projectId: number, teamId: number | null, input: TaskCreate) =>
    request<ApiTaskBoard>(taskPath(guildId, projectId, '/tasks', teamId), {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateTask: (
    guildId: string,
    projectId: number,
    teamId: number | null,
    taskId: number,
    input: TaskUpdate,
  ) =>
    request<ApiTaskBoard>(taskPath(guildId, projectId, `/tasks/${taskId}`, teamId), {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  joinProject: (guildId: string, projectId: number) =>
    request<ApiTaskBoard>(taskPath(guildId, projectId, '/members/me', null), { method: 'POST' }),
  removeMember: (guildId: string, projectId: number, userId: string) =>
    request<ApiTaskBoard>(taskPath(guildId, projectId, `/members/${userId}`, null), {
      method: 'DELETE',
    }),
  setProjectLeader: (guildId: string, projectId: number, userId: string, leader: boolean) =>
    request<ApiTaskBoard>(taskPath(guildId, projectId, `/members/${userId}`, null), {
      method: 'PATCH',
      body: JSON.stringify({ leader }),
    }),
  submit: (
    guildId: string,
    projectId: number,
    teamId: number | null,
    deadlineId: number,
    url: string,
  ) =>
    request<ApiTaskBoard>(
      taskPath(guildId, projectId, `/deadlines/${deadlineId}/submission`, teamId),
      { method: 'PUT', body: JSON.stringify({ url }) },
    ),
  reviewSubmission: (
    guildId: string,
    projectId: number,
    teamId: number | null,
    deadlineId: number,
    review: { status: 'approved' } | { status: 'changes'; note: string },
  ) =>
    request<ApiTaskBoard>(
      taskPath(guildId, projectId, `/deadlines/${deadlineId}/submission/review`, teamId),
      { method: 'PUT', body: JSON.stringify(review) },
    ),
  askHelp: (
    guildId: string,
    projectId: number,
    teamId: number | null,
    input: { content: string; taskId: number | null },
  ) =>
    request<HelpAsked>(taskPath(guildId, projectId, '/help', teamId), {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  resolveHelp: (guildId: string, projectId: number, teamId: number | null, helpId: number) =>
    request<ApiTaskBoard>(taskPath(guildId, projectId, `/help/${helpId}/resolve`, teamId), {
      method: 'POST',
    }),
  pomodoro: () => request<PomodoroResponse>('/api/me/pomodoro'),
  updatePomodoro: (update: PomodoroUpdate) =>
    request<PomodoroResponse>('/api/me/pomodoro', { method: 'POST', body: JSON.stringify(update) }),
  logout: () => fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' }),
}
