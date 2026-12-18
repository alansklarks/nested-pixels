import type { DailyChallenge } from './api.js';

interface ChallengePanelProps {
  challenge: DailyChallenge | null;
  palette: string[];
  onUseColor: (color: number) => void;
}

export function ChallengePanel({
  challenge,
  palette,
  onUseColor,
}: ChallengePanelProps) {
  if (!challenge) {
    return (
      <section className="card">
        <div className="card-heading">
          <h2>Daily challenge</h2>
        </div>
        <p className="muted small">Loading today&apos;s challenge…</p>
      </section>
    );
  }

  const progress = challenge.progress ?? 0;
  const percent =
    challenge.target > 0
      ? Math.min(100, Math.round((progress / challenge.target) * 100))
      : 0;

  return (
    <section className="card challenge-card">
      <div className="card-heading">
        <h2>{challenge.title}</h2>
        <span className={challenge.completed ? 'pill ready' : 'pill'}>
          {challenge.completed
            ? 'Done'
            : challenge.progress === null
              ? 'Today'
              : `${progress}/${challenge.target}`}
        </span>
      </div>
      <p className="challenge-text">
        Place {challenge.target} pixels of{' '}
        <span
          className="swatch-dot"
          style={{ backgroundColor: palette[challenge.color] }}
          aria-hidden="true"
        />{' '}
        <span className="color-meta">
          {palette[challenge.color] ?? `#${challenge.color}`}
        </span>{' '}
        inside the highlighted region.
      </p>
      <div className="mini-bar" aria-hidden="true">
        <i style={{ width: `${percent}%` }} />
      </div>
      <div className="challenge-actions">
        <button
          type="button"
          className="ghost compact"
          onClick={() => onUseColor(challenge.color)}
        >
          Use this color
        </button>
        <span className="muted small">
          {challenge.progress === null
            ? 'Sign in to track progress'
            : challenge.completed
              ? 'Completed today'
              : 'The dashed region is outlined on the canvas'}
        </span>
      </div>
    </section>
  );
}
