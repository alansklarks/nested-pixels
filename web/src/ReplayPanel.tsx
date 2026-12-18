import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getHistoryFeedPage,
  getReplayEventsPage,
  type HistoryEntry,
} from './api.js';
import type { PixelStore } from './pixel-store.js';

interface ReplayPanelProps {
  store: PixelStore;
  palette: string[];
  onActiveChange: (active: boolean) => void;
}

const MAX_EVENTS = 1000;
const TICK_MS = 120;

/**
 * Fetches the most recent placements in ascending order for playback.
 * History ids are a placement sequence, so the newest id bounds the window:
 * replay starts just before it, without paging the whole log.
 */
async function fetchRecentEvents(): Promise<HistoryEntry[]> {
  const latest = await getHistoryFeedPage({ limit: 1 });
  const latestId = latest.items[0]?.id;
  if (latestId === undefined) {
    return [];
  }
  const collected: HistoryEntry[] = [];
  let cursor = Math.max(0, latestId - MAX_EVENTS);
  while (collected.length < MAX_EVENTS) {
    const page = await getReplayEventsPage({ limit: 200, cursor });
    collected.push(...page.events);
    if (page.nextCursor === null) {
      break;
    }
    cursor = page.nextCursor;
  }
  return collected.slice(-MAX_EVENTS);
}

export function ReplayPanel({
  store,
  palette,
  onActiveChange,
}: ReplayPanelProps) {
  const [events, setEvents] = useState<HistoryEntry[] | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const activeRef = useRef(false);

  const applyTo = useCallback(
    (upTo: number, source: HistoryEntry[]) => {
      store.reset(
        source.slice(0, upTo).map((event) => [event.x, event.y, event.color]),
      );
    },
    [store],
  );

  const exit = useCallback(() => {
    setPlaying(false);
    setEvents(null);
    setIndex(0);
    if (activeRef.current) {
      activeRef.current = false;
      onActiveChange(false);
    }
  }, [onActiveChange]);

  // Leaving the panel mid-replay must return the canvas to the live state.
  const exitRef = useRef(exit);
  exitRef.current = exit;
  useEffect(() => () => exitRef.current(), []);

  useEffect(() => {
    if (!playing || !events) {
      return;
    }
    if (index >= events.length) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(
      () => setIndex((current) => current + 1),
      TICK_MS,
    );
    return () => window.clearTimeout(timer);
  }, [playing, events, index]);

  useEffect(() => {
    if (events) {
      applyTo(index, events);
    }
  }, [applyTo, events, index]);

  const start = async () => {
    setLoading(true);
    setFailed(false);
    try {
      const fetched = await fetchRecentEvents();
      // Playback starts from an empty canvas: pixels placed before the
      // fetched window are not part of the replay.
      setEvents(fetched);
      setIndex(0);
      setPlaying(true);
      activeRef.current = true;
      onActiveChange(true);
      if (fetched.length > 0) {
        applyTo(0, fetched);
      }
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const current = events && index > 0 ? events[index - 1] : undefined;

  return (
    <section className="card">
      <div className="card-heading">
        <h2>Replay</h2>
        <span className="pill">
          {events ? `${index}/${events.length}` : 'Live'}
        </span>
      </div>
      {events === null ? (
        <>
          <p className="muted small">
            Rewatch the last {MAX_EVENTS} placements from an empty canvas.
            Live updates pause while replaying.
          </p>
          {failed && (
            <p className="form-error" role="alert">
              Could not load replay events.
            </p>
          )}
          <button
            type="button"
            className="ghost compact replay-start"
            disabled={loading}
            onClick={() => void start()}
          >
            {loading ? 'Loading…' : 'Replay recent placements'}
          </button>
        </>
      ) : (
        <>
          <div className="replay-controls">
            <button
              type="button"
              className="ghost compact"
              onClick={() => setPlaying((value) => !value)}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <input
              type="range"
              min={0}
              max={events.length}
              value={index}
              aria-label="Replay position"
              onChange={(event) => {
                setPlaying(false);
                setIndex(Number(event.target.value));
              }}
            />
            <button
              type="button"
              className="ghost compact"
              onClick={exit}
            >
              Back to live
            </button>
          </div>
          <p className="muted small">
            {events.length === 0
              ? 'No placements to replay yet.'
              : current
                ? `${current.username} placed a pixel at (${current.x}, ${current.y}) — ${palette[current.color] ?? current.color} · ${new Date(current.placedAt).toLocaleTimeString()}`
                : 'At the start of the replay window.'}
          </p>
        </>
      )}
    </section>
  );
}
