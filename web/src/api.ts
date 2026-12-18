export interface User {
  id: string;
  email: string;
  username: string;
}

export interface CooldownInfo {
  remainingMs: number;
  cooldownMs: number;
}

export interface AuthResponse {
  accessToken: string;
  expiresIn: number;
  user: User;
}

export interface CanvasInit {
  width: number;
  height: number;
  palette: string[];
  pixels: Array<[number, number, number]>;
  online: number;
  user: User | null;
  cooldown: CooldownInfo;
}

export interface PlacedPixel {
  x: number;
  y: number;
  color: number;
  username: string;
  placedAt: string;
}

export interface PlaceAck {
  ok: boolean;
  code?: string;
  message?: string;
  remainingMs?: number;
  issues?: string[];
  placement?: {
    x: number;
    y: number;
    color: number;
    placedAt: string;
    cooldownMs: number;
    unlockedAchievements?: string[];
  };
}

export interface CanvasState {
  width: number;
  height: number;
  palette: string[];
  pixels: Array<[number, number, number]>;
}

const TOKEN_KEY = 'pixel-canvas-token';

export function readToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function saveToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(path, { ...options, headers });
  const text = await response.text();
  const body = text ? (JSON.parse(text) as unknown) : null;

  if (!response.ok) {
    const message =
      body &&
      typeof body === 'object' &&
      'message' in body &&
      typeof (body as { message: unknown }).message === 'string'
        ? (body as { message: string }).message
        : `Request failed (${response.status})`;
    throw new Error(message);
  }
  return body as T;
}

export function register(input: {
  email: string;
  username: string;
  password: string;
}): Promise<AuthResponse> {
  return request<AuthResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function login(input: {
  email: string;
  password: string;
}): Promise<AuthResponse> {
  return request<AuthResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function me(token: string): Promise<{ user: User }> {
  return request<{ user: User }>('/auth/me', {}, token);
}

export function getCooldown(token: string): Promise<CooldownInfo> {
  return request<CooldownInfo>('/pixels/cooldown', {}, token);
}

export function getCanvas(): Promise<CanvasState> {
  return request<CanvasState>('/canvas');
}

/* ---------- Phase 5: stats, history, teams, challenges, achievements ---------- */

export type LeaderboardWindow = 'all' | 'day' | 'week';

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  placements: number;
  pixelsOwned: number;
  team: { id: string; name: string } | null;
}

export interface UserStats {
  userId: string;
  username: string;
  memberSince: string;
  placements: number;
  pixelsOwned: number;
  overwrites: number;
  distinctColors: number;
  favoriteColor: number | null;
  quadrants: number;
  firstPlacedAt: string | null;
  lastPlacedAt: string | null;
  dailyCompletions: number;
  team: { id: string; name: string } | null;
}

export interface TeamSummary {
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
  placements: number;
  createdAt: string;
}

export interface TeamDetail {
  id: string;
  name: string;
  description: string | null;
  placements: number;
  createdAt: string;
  members: Array<{
    userId: string;
    username: string;
    role: string;
    joinedAt: string;
    placements: number;
  }>;
}

export interface ChallengeRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DailyChallenge {
  date: string;
  title: string;
  description: string;
  color: number;
  target: number;
  region: ChallengeRegion;
  endsAt: string;
  progress: number | null;
  completed: boolean | null;
  completedAt: string | null;
}

export interface MyChallenges {
  today: DailyChallenge;
  totalCompletions: number;
  recentCompletions: Array<{ date: string; completedAt: string }>;
}

export interface AchievementEntry {
  key: string;
  title: string;
  description: string;
  icon: string;
  unlocked: boolean;
  unlockedAt: string | null;
  current: number;
  target: number;
}

export interface MyAchievements {
  achievements: AchievementEntry[];
  unlockedCount: number;
  totalCount: number;
}

export interface CompetitionView {
  id: string;
  title: string;
  description: string | null;
  color: number | null;
  region: ChallengeRegion | null;
  startsAt: string;
  endsAt: string;
  status: 'upcoming' | 'active' | 'ended';
  entries: number;
  createdAt: string;
}

export interface CompetitionDetail extends CompetitionView {
  enteredTeamIds: string[];
  standings: Array<{
    rank: number;
    teamId: string;
    teamName: string;
    score: number;
  }>;
}

export interface HistoryEntry {
  id: number;
  x: number;
  y: number;
  color: number;
  userId: string;
  username: string;
  teamId: string | null;
  previousColor: number | null;
  previousUserId: string | null;
  placedAt: string;
}

export function getLeaderboard(
  window: LeaderboardWindow,
  limit = 10,
): Promise<{ window: LeaderboardWindow; entries: LeaderboardEntry[] }> {
  return request(`/stats/leaderboard?window=${window}&limit=${limit}`);
}

export function getMyStats(token: string): Promise<UserStats> {
  return request<UserStats>('/stats/me', {}, token);
}

export function getTodayChallenge(
  token?: string | null,
): Promise<DailyChallenge> {
  return request<DailyChallenge>('/challenges/today', {}, token ?? undefined);
}

export function getMyAchievements(token: string): Promise<MyAchievements> {
  return request<MyAchievements>('/achievements/me', {}, token);
}

export function getTeams(): Promise<TeamSummary[]> {
  return request<TeamSummary[]>('/teams');
}

export function getMyTeam(token: string): Promise<TeamDetail | null> {
  return request<TeamDetail | null>('/teams/me', {}, token);
}

export function createTeam(
  token: string,
  input: { name: string; description?: string },
): Promise<TeamDetail> {
  return request<TeamDetail>(
    '/teams',
    { method: 'POST', body: JSON.stringify(input) },
    token,
  );
}

export function joinTeam(token: string, teamId: string): Promise<TeamDetail> {
  return request<TeamDetail>(`/teams/${teamId}/join`, { method: 'POST' }, token);
}

export function leaveTeam(token: string): Promise<{ left: boolean }> {
  return request<{ left: boolean }>('/teams/leave', { method: 'POST' }, token);
}

export function getCompetitions(): Promise<CompetitionView[]> {
  return request<CompetitionView[]>('/competitions');
}

export function getCompetition(id: string): Promise<CompetitionDetail> {
  return request<CompetitionDetail>(`/competitions/${id}`);
}

export function createCompetition(
  token: string,
  input: { title: string; endsAt: string },
): Promise<CompetitionView> {
  return request<CompetitionView>(
    '/competitions',
    { method: 'POST', body: JSON.stringify(input) },
    token,
  );
}

export function enterCompetition(
  token: string,
  id: string,
): Promise<CompetitionDetail> {
  return request<CompetitionDetail>(
    `/competitions/${id}/enter`,
    { method: 'POST' },
    token,
  );
}

export function leaveCompetition(
  token: string,
  id: string,
): Promise<CompetitionDetail> {
  return request<CompetitionDetail>(
    `/competitions/${id}/leave`,
    { method: 'POST' },
    token,
  );
}

export function getPixelHistory(
  x: number,
  y: number,
  limit = 20,
): Promise<HistoryEntry[]> {
  return request<HistoryEntry[]>(`/history/pixel?x=${x}&y=${y}&limit=${limit}`);
}

export function getHistoryFeedPage(input: {
  limit?: number;
}): Promise<{ items: HistoryEntry[]; nextCursor: number | null }> {
  return request(`/history?limit=${input.limit ?? 1}`);
}

export function getReplayEventsPage(input: {
  limit?: number;
  cursor?: number;
}): Promise<{ events: HistoryEntry[]; nextCursor: number | null }> {
  const params = new URLSearchParams();
  params.set('limit', String(input.limit ?? 200));
  if (input.cursor !== undefined) {
    params.set('cursor', String(input.cursor));
  }
  return request(`/replay/events?${params.toString()}`);
}
