import { useEffect, useState } from 'react';
import {
  getLeaderboard,
  type LeaderboardEntry,
  type LeaderboardWindow,
} from './api.js';

interface LeaderboardPanelProps {
  /** Incremented by the app after the signed-in user places a pixel. */
  refreshKey: number;
}

const WINDOWS: Array<{ value: LeaderboardWindow; label: string }> = [
  { value: 'all', label: 'All time' },
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
];

export function LeaderboardPanel({ refreshKey }: LeaderboardPanelProps) {
  const [window, setWindow] = useState<LeaderboardWindow>('all');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getLeaderboard(window, 10)
      .then((result) => {
        if (!cancelled) {
          setEntries(result.entries);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [window, refreshKey]);

  return (
    <section className="card">
      <div className="card-heading">
        <h2>Leaderboard</h2>
        <div className="seg" role="group" aria-label="Leaderboard window">
          {WINDOWS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={window === option.value ? 'active' : undefined}
              onClick={() => setWindow(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {failed ? (
        <p className="muted small">Leaderboard unavailable right now.</p>
      ) : entries.length === 0 ? (
        <p className="muted small">No placements yet. Be the first.</p>
      ) : (
        <ol className="row-list">
          {entries.map((entry) => (
            <li key={entry.userId} className="row-item">
              <span className="rank">{entry.rank}</span>
              <span className="row-main">
                <span className="row-title">{entry.username}</span>
                {entry.team && (
                  <span className="row-sub"> · {entry.team.name}</span>
                )}
              </span>
              <span className="muted small">
                {entry.placements} placed · {entry.pixelsOwned} owned
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
