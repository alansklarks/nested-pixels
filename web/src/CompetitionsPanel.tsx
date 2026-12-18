import { useEffect, useState } from 'react';
import {
  createCompetition,
  enterCompetition,
  getCompetition,
  getCompetitions,
  getMyTeam,
  leaveCompetition,
  type CompetitionDetail,
  type CompetitionView,
} from './api.js';

interface CompetitionsPanelProps {
  token: string | null;
  username: string | null;
  refreshKey: number;
  onChanged: () => void;
}

const DURATIONS: Array<{ label: string; hours: number }> = [
  { label: '1 hour', hours: 1 },
  { label: '24 hours', hours: 24 },
  { label: '7 days', hours: 24 * 7 },
];

export function CompetitionsPanel({
  token,
  username,
  refreshKey,
  onChanged,
}: CompetitionsPanelProps) {
  const [competitions, setCompetitions] = useState<CompetitionView[]>([]);
  const [selected, setSelected] = useState<CompetitionDetail | null>(null);
  const [myTeamId, setMyTeamId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [hours, setHours] = useState(24);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadList = async () => {
    const [list, own] = await Promise.all([
      getCompetitions().catch(() => [] as CompetitionView[]),
      token
        ? getMyTeam(token)
            .then((team) => team?.id ?? null)
            .catch(() => null)
        : Promise.resolve(null),
    ]);
    setCompetitions(list);
    setMyTeamId(own);
    if (selected) {
      setSelected(await getCompetition(selected.id).catch(() => null));
    }
  };

  useEffect(() => {
    void loadList();
    // loadList reads the current selection; re-running on refreshKey keeps
    // standings fresh after the user's own placements.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, refreshKey]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await loadList();
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  const select = async (id: string) => {
    setError(null);
    try {
      setSelected(await getCompetition(id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Request failed');
    }
  };

  const entered = Boolean(
    selected && myTeamId && selected.enteredTeamIds.includes(myTeamId),
  );

  return (
    <section className="card">
      <div className="card-heading">
        <h2>Competitions</h2>
        <span className="pill">{competitions.length} listed</span>
      </div>

      {username && token ? (
        <form
          className="field-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (title.trim()) {
              void run(() =>
                createCompetition(token, {
                  title: title.trim(),
                  endsAt: new Date(
                    Date.now() + hours * 60 * 60 * 1000,
                  ).toISOString(),
                }),
              );
              setTitle('');
            }
          }}
        >
          <input
            className="text-input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Competition title"
            maxLength={80}
            aria-label="Competition title"
          />
          <select
            className="text-input duration-select"
            value={hours}
            onChange={(event) => setHours(Number(event.target.value))}
            aria-label="Competition duration"
          >
            {DURATIONS.map((duration) => (
              <option key={duration.hours} value={duration.hours}>
                {duration.label}
              </option>
            ))}
          </select>
          <button type="submit" className="ghost compact" disabled={busy}>
            Create
          </button>
        </form>
      ) : (
        <p className="muted small">Sign in to start a competition.</p>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {competitions.length === 0 ? (
        <p className="muted small">No competitions yet.</p>
      ) : (
        <ul className="row-list">
          {competitions.map((competition) => (
            <li key={competition.id}>
              <button
                type="button"
                className={`row-item row-button ${selected?.id === competition.id ? 'selected' : ''}`}
                onClick={() => void select(competition.id)}
              >
                <span className="row-main">
                  <span className="row-title">{competition.title}</span>
                  <span className="row-sub">
                    {' '}
                    {competition.entries} teams · ends{' '}
                    {new Date(competition.endsAt).toLocaleDateString()}
                  </span>
                </span>
                <span
                  className={`pill ${competition.status === 'active' ? 'ready' : ''}`}
                >
                  {competition.status}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected && (
        <div className="competition-detail">
          <div className="challenge-actions">
            <strong>{selected.title}</strong>
            {token && myTeamId && selected.status !== 'ended' ? (
              entered ? (
                <button
                  type="button"
                  className="ghost compact"
                  disabled={busy}
                  onClick={() =>
                    void run(() => leaveCompetition(token, selected.id))
                  }
                >
                  Leave
                </button>
              ) : (
                <button
                  type="button"
                  className="ghost compact"
                  disabled={busy}
                  onClick={() =>
                    void run(() => enterCompetition(token, selected.id))
                  }
                >
                  Enter with my team
                </button>
              )
            ) : token && !myTeamId ? (
              <span className="muted small">Join a team to enter</span>
            ) : null}
          </div>
          {selected.standings.length === 0 ? (
            <p className="muted small">No teams entered yet.</p>
          ) : (
            <ol className="row-list">
              {selected.standings.map((standing) => (
                <li key={standing.teamId} className="row-item">
                  <span className="rank">{standing.rank}</span>
                  <span className="row-main row-title">{standing.teamName}</span>
                  <span className="muted small">{standing.score} scored</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
