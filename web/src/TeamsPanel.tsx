import { useEffect, useState } from 'react';
import {
  createTeam,
  getMyTeam,
  getTeams,
  joinTeam,
  leaveTeam,
  type TeamDetail,
  type TeamSummary,
} from './api.js';

interface TeamsPanelProps {
  token: string | null;
  username: string | null;
  refreshKey: number;
  onChanged: () => void;
}

export function TeamsPanel({
  token,
  username,
  refreshKey,
  onChanged,
}: TeamsPanelProps) {
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [mine, setMine] = useState<TeamDetail | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [list, own] = await Promise.all([
      getTeams().catch(() => [] as TeamSummary[]),
      token ? getMyTeam(token).catch(() => null) : Promise.resolve(null),
    ]);
    setTeams(list);
    setMine(own);
  };

  useEffect(() => {
    void load();
    // load() reads token/refreshKey from props on each render cycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, refreshKey]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  const others = mine ? teams.filter((team) => team.id !== mine.id) : teams;

  return (
    <section className="card">
      <div className="card-heading">
        <h2>Teams</h2>
        <span className="pill">{teams.length} active</span>
      </div>

      {mine ? (
        <>
          <p className="challenge-text">
            <strong>{mine.name}</strong>
            {mine.description ? ` — ${mine.description}` : ''}
          </p>
          <ul className="row-list">
            {mine.members.map((member) => (
              <li key={member.userId} className="row-item">
                <span className="row-main">
                  <span className="row-title">{member.username}</span>
                  <span className="row-sub">
                    {member.role === 'owner' ? ' · owner' : ''}
                  </span>
                </span>
                <span className="muted small">
                  {member.placements} placed
                </span>
              </li>
            ))}
          </ul>
          <div className="challenge-actions">
            <button
              type="button"
              className="ghost compact"
              disabled={busy}
              onClick={() => token && void run(() => leaveTeam(token))}
            >
              Leave team
            </button>
            <span className="muted small">{mine.placements} team placements</span>
          </div>
        </>
      ) : username && token ? (
        <form
          className="field-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) {
              void run(() => createTeam(token, { name: name.trim() }));
              setName('');
            }
          }}
        >
          <input
            className="text-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="New team name"
            maxLength={40}
            aria-label="New team name"
          />
          <button type="submit" className="ghost compact" disabled={busy}>
            Create
          </button>
        </form>
      ) : (
        <p className="muted small">Sign in to create or join a team.</p>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {others.length > 0 && (
        <ul className="row-list">
          {others.map((team) => (
            <li key={team.id} className="row-item">
              <span className="row-main">
                <span className="row-title">{team.name}</span>
                <span className="row-sub">
                  {' '}
                  {team.memberCount} members · {team.placements} placed
                </span>
              </span>
              {token && !mine && (
                <button
                  type="button"
                  className="ghost compact"
                  disabled={busy}
                  onClick={() => void run(() => joinTeam(token, team.id))}
                >
                  Join
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
