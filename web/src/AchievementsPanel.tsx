import { useEffect, useState } from 'react';
import { getMyAchievements, type MyAchievements } from './api.js';

interface AchievementsPanelProps {
  token: string;
  refreshKey: number;
}

export function AchievementsPanel({
  token,
  refreshKey,
}: AchievementsPanelProps) {
  const [data, setData] = useState<MyAchievements | null>(null);

  useEffect(() => {
    let cancelled = false;
    getMyAchievements(token)
      .then((result) => {
        if (!cancelled) {
          setData(result);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setData(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, refreshKey]);

  return (
    <section className="card">
      <div className="card-heading">
        <h2>Achievements</h2>
        <span className="pill">
          {data ? `${data.unlockedCount}/${data.totalCount}` : '…'}
        </span>
      </div>
      {data === null ? (
        <p className="muted small">Loading achievements…</p>
      ) : (
        <ul className="row-list">
          {data.achievements.map((entry) => {
            const percent =
              entry.target > 0
                ? Math.min(100, (entry.current / entry.target) * 100)
                : 0;
            return (
              <li
                key={entry.key}
                className={`row-item achievement ${entry.unlocked ? '' : 'locked'}`}
              >
                <span className="achievement-icon" aria-hidden="true">
                  {entry.icon}
                </span>
                <span className="row-main">
                  <span className="row-title">{entry.title}</span>
                  <span className="row-sub">
                    {entry.description}
                    {!entry.unlocked &&
                      ` — ${Math.min(entry.current, entry.target)}/${entry.target}`}
                  </span>
                  {!entry.unlocked && (
                    <span className="mini-bar" aria-hidden="true">
                      <i style={{ width: `${percent}%` }} />
                    </span>
                  )}
                </span>
                {entry.unlocked && (
                  <span className="pill ready">Unlocked</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
