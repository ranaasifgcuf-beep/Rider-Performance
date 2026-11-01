import { useState, type FormEvent } from 'react';
import { Bike, ChevronDown, Loader2, Server } from 'lucide-react';
import { useSession } from '../app';
import { configuredServer, saveServer, serverLockedByBuild } from '../api';
import { ErrorBox } from '../components/ui';

export function LoginPage() {
  const { api, setUser, reconnect } = useSession();
  const [username, setUsername] = useState(api.mode === 'demo' ? 'demo' : '');
  const [password, setPassword] = useState(api.mode === 'demo' ? 'demo' : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showServer, setShowServer] = useState(false);
  const [server, setServer] = useState(configuredServer());

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setUser(await api.login(username, password));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <span className="brand-mark brand-mark-lg"><Bike size={28} /></span>
          <h1>Rider HRMS</h1>
          <p>People, payroll and WPS for delivery teams.</p>
        </div>

        <form onSubmit={submit} className="stack">
          <label className="field">
            <span>Username</span>
            <input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus required />
          </label>
          <label className="field">
            <span>Password</span>
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          {error && <ErrorBox message={error} />}
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
            {busy && <Loader2 className="spin" size={18} />} Sign in
          </button>
        </form>

        {api.mode === 'demo' ? (
          <p className="login-note">
            <strong>Demo mode.</strong> Any username and password works, and you get realistic sample riders to try payroll with.
          </p>
        ) : (
          <p className="login-note">Use the same username and password as the APEX HRMS.</p>
        )}

        {!serverLockedByBuild && (
          <div className="server-box">
            <button type="button" className="link-btn" onClick={() => setShowServer((s) => !s)} aria-expanded={showServer}>
              <Server size={14} /> {api.mode === 'demo' ? 'Connect to your database' : 'Server settings'}
              <ChevronDown size={14} className={showServer ? 'rot' : ''} />
            </button>
            {showServer && (
              <form
                className="stack"
                onSubmit={(e) => { e.preventDefault(); saveServer(server); reconnect(); setShowServer(false); }}
              >
                <label className="field">
                  <span>ORDS API address</span>
                  <input
                    placeholder="https://…/ords/hrms/hrms/v1"
                    value={server}
                    onChange={(e) => setServer(e.target.value)}
                    inputMode="url"
                  />
                  <small>Leave empty to use sample data.</small>
                </label>
                <button className="btn btn-ghost">Save</button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
