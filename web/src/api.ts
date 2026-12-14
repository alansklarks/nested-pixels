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
