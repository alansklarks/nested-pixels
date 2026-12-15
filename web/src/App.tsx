import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  getCooldown,
  login,
  me,
  readToken,
  register,
  saveToken,
  type CanvasInit,
  type PlaceAck,
  type PlacedPixel,
  type User,
} from './api.js';
import { AuthPanel, type AuthInput, type AuthMode } from './AuthPanel.js';
import { CanvasBoard } from './CanvasBoard.js';
import { Palette } from './Palette.js';
import { PixelStore } from './pixel-store.js';

const CANVAS_SIZE = 1000;

const DEFAULT_PALETTE = [
  '#FFFFFF',
  '#E4E4E4',
  '#888888',
  '#222222',
  '#FFA7D1',
  '#E50000',
  '#E59500',
  '#A06A42',
  '#E5D900',
  '#94E044',
  '#02BE01',
  '#00D3DD',
  '#0083C7',
  '#0000EA',
  '#CF6EE4',
  '#820080',
];

type Connection = 'connecting' | 'online' | 'offline';

export function App() {
  const [store] = useState(() => new PixelStore(CANVAS_SIZE, CANVAS_SIZE));
  const socketRef = useRef<Socket | null>(null);
  const [token, setToken] = useState<string | null>(() => readToken());
  const [user, setUser] = useState<User | null>(null);
  const [online, setOnline] = useState(0);
  const [palette, setPalette] = useState<string[]>(DEFAULT_PALETTE);
  const [selectedColor, setSelectedColor] = useState(5);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [cooldownMs, setCooldownMs] = useState(30_000);
  const [now, setNow] = useState(() => Date.now());
  const [connection, setConnection] = useState<Connection>('connecting');
  const [notice, setNotice] = useState<string | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('login');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!token) {
      setUser(null);
      return;
    }
    let cancelled = false;
    me(token)
      .then(({ user: current }) => {
        if (!cancelled) {
          setUser(current);
        }
      })
      .catch(() => {
        if (!cancelled) {
          saveToken(null);
          setToken(null);
          setUser(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    const socket = io('/canvas', {
      auth: token ? { token } : {},
      reconnection: true,
    });
    socketRef.current = socket;
    setConnection('connecting');

    socket.on('connect', () => setConnection('online'));
    socket.on('disconnect', () => setConnection('offline'));
    socket.on('connect_error', (error: Error) => {
      setConnection('offline');
      setNotice(error.message);
    });

    socket.on('canvas:init', (state: CanvasInit) => {
      store.reset(state.pixels);
      setPalette(state.palette);
      setOnline(state.online);
      setCooldownMs(state.cooldown.cooldownMs);
      setCooldownUntil(Date.now() + state.cooldown.remainingMs);
      setConnection('online');
      if (state.user) {
        setUser(state.user);
      } else if (token) {
        saveToken(null);
        setToken(null);
        setUser(null);
      }
    });

    socket.on('pixel:placed', (pixel: PlacedPixel) => {
      store.set(pixel.x, pixel.y, pixel.color);
    });

    socket.on('presence:update', ({ online: count }: { online: number }) => {
      setOnline(count);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [store, token]);

  const remaining = Math.max(0, cooldownUntil - now);
  const ready = Boolean(user) && remaining === 0 && connection === 'online';
  const progress =
    cooldownMs > 0 ? Math.max(0, Math.min(1, remaining / cooldownMs)) : 0;

  const place = (x: number, y: number) => {
    if (!user) {
      setAuthMode('login');
      setAuthOpen(true);
      setNotice('Sign in to place a pixel');
      return;
    }
    if (remaining > 0) {
      return;
    }
    const socket = socketRef.current;
    if (!socket?.connected) {
      setNotice('Not connected yet. Trying again in a moment…');
      return;
    }
    socket.emit(
      'pixel:place',
      { x, y, color: selectedColor },
      (ack: PlaceAck) => {
        if (ack.ok) {
          setCooldownUntil(
            Date.now() + (ack.placement?.cooldownMs ?? cooldownMs),
          );
          return;
        }
        if (ack.code === 'cooldown' && ack.remainingMs) {
          setCooldownUntil(Date.now() + ack.remainingMs);
          return;
        }
        if (ack.code === 'unauthorized') {
          setAuthMode('login');
          setAuthOpen(true);
        }
        setNotice(ack.message ?? 'Could not place that pixel');
      },
    );
  };

  const authenticate = async (input: AuthInput) => {
    const result =
      input.mode === 'login'
        ? await login({ email: input.email, password: input.password })
        : await register({
            email: input.email,
            username: input.username,
            password: input.password,
          });
    saveToken(result.accessToken);
    setToken(result.accessToken);
    setUser(result.user);
    setAuthOpen(false);
    setNotice(`Welcome, ${result.user.username}`);
    const cooldown = await getCooldown(result.accessToken).catch(() => null);
    if (cooldown) {
      setCooldownMs(cooldown.cooldownMs);
      setCooldownUntil(Date.now() + cooldown.remainingMs);
    }
  };

  const signOut = () => {
    saveToken(null);
    setToken(null);
    setUser(null);
    setNotice('Signed out');
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            {DEFAULT_PALETTE.slice(0, 4).map((color) => (
              <i key={color} style={{ backgroundColor: color }} />
            ))}
          </span>
          <div>
            <h1>Pixel Canvas</h1>
            <span className="muted small">one pixel every 30 seconds</span>
          </div>
        </div>

        <div className="topbar-right">
          <span className={`connection ${connection}`}>
            <i />
            {connection === 'online'
              ? `${online} online`
              : connection === 'connecting'
                ? 'connecting…'
                : 'offline'}
          </span>
          {user ? (
            <div className="account">
              <span className="username">{user.username}</span>
              <button type="button" className="ghost" onClick={signOut}>
                Sign out
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="primary compact"
              onClick={() => {
                setAuthMode('login');
                setAuthOpen(true);
              }}
            >
              Sign in
            </button>
          )}
        </div>
      </header>

      <main className="workspace">
        <CanvasBoard
          store={store}
          palette={palette}
          selectedColor={selectedColor}
          canPlace={ready}
          onPlace={place}
        />

        <aside className="sidebar">
          <section className="card cooldown-card">
            <div className="card-heading">
              <h2>Your next pixel</h2>
              <span className={ready ? 'pill ready' : 'pill'}>
                {user
                  ? ready
                    ? 'Ready'
                    : `${Math.ceil(remaining / 1000)}s`
                  : 'Sign in'}
              </span>
            </div>
            <div className="cooldown-track">
              <div
                className="cooldown-fill"
                style={{ width: `${(1 - progress) * 100}%` }}
              />
            </div>
            <p className="muted small">
              {user
                ? ready
                  ? 'Click the canvas to place your pixel.'
                  : 'Cooldown in progress. Pick a color while you wait.'
                : 'Anyone can watch. Sign in to leave a mark.'}
            </p>
          </section>

          <section className="card">
            <div className="card-heading">
              <h2>Palette</h2>
              <span className="color-meta">
                <i style={{ backgroundColor: palette[selectedColor] }} />
                {palette[selectedColor]}
              </span>
            </div>
            <Palette
              palette={palette}
              selected={selectedColor}
              onSelect={setSelectedColor}
            />
          </section>

          <section className="card">
            <h2>How it works</h2>
            <ul className="rules">
              <li>The canvas is shared by everyone, in real time.</li>
              <li>Place one pixel, then wait 30 seconds.</li>
              <li>You can paint over anyone&apos;s pixel.</li>
              <li>The latest placement wins.</li>
            </ul>
          </section>

          <section className="card stats">
            <div>
              <span className="stat-value">{online}</span>
              <span className="muted small">players online</span>
            </div>
            <div>
              <span className="stat-value">1000²</span>
              <span className="muted small">pixels to claim</span>
            </div>
          </section>
        </aside>
      </main>

      {notice && (
        <button
          type="button"
          className="notice"
          onClick={() => setNotice(null)}
          aria-live="polite"
        >
          {notice}
          <span aria-hidden="true">×</span>
        </button>
      )}

      {authOpen && (
        <AuthPanel
          mode={authMode}
          onModeChange={setAuthMode}
          onSubmit={authenticate}
          onClose={() => setAuthOpen(false)}
        />
      )}
    </div>
  );
}
