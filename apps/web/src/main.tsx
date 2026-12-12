import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const api = 'http://localhost:4000';
type User = { id: string; name: string; email: string; avatarUrl: string | null };
type Sender = { id: string; email: string; displayName: string };
type Email = {
  id: string;
  recipientEmail: string;
  subject: string;
  status: 'SCHEDULED' | 'PROCESSING' | 'SENT' | 'FAILED';
  scheduledAt: string;
  sentAt: string | null;
  failedAt: string | null;
  lastError: string | null;
  senderEmail: string | null;
};
type Results = { emails: Email[]; total: number; page: number; pageSize: number };
const request = async <T,>(path: string, init?: RequestInit) => {
  const r = await fetch(`${api}${path}`, { credentials: 'include', ...init });
  if (!r.ok) {
    const b = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(b.error?.message ?? `Request failed (${r.status})`);
  }
  return r.json() as Promise<T>;
};
const date = (value: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
const initialTime = () => {
  const now = new Date(Date.now() + 300000);
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().slice(0, 16);
};

function Compose({
  senders,
  done,
  close,
}: {
  senders: Sender[];
  done: () => void;
  close: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [summary, setSummary] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const preview = async (leadFile: File) => {
    const form = new FormData();
    form.append('leads', leadFile);
    const r = await fetch(`${api}/api/campaigns/preview-leads`, {
      method: 'POST',
      credentials: 'include',
      body: form,
    });
    if (!r.ok) throw new Error('Could not parse lead file.');
    const x = (await r.json()) as {
      leadCount: number;
      duplicateCount: number;
      invalidValueCount: number;
    };
    setSummary(
      `${x.leadCount} valid recipients · ${x.duplicateCount} duplicates removed · ${x.invalidValueCount} invalid`,
    );
  };
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!file) return setError('Choose a CSV or TXT lead file.');
    setBusy(true);
    setError('');
    const form = new FormData(e.currentTarget);
    form.set('startsAt', new Date(String(form.get('startsAt'))).toISOString());
    form.set('delayBetweenMs', String(Number(form.get('delaySeconds')) * 1000));
    form.append('leads', file);
    try {
      await request('/api/campaigns', {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: form,
      });
      done();
      close();
    } catch (x) {
      setError(x instanceof Error ? x.message : 'Could not schedule campaign.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="backdrop" onMouseDown={close}>
      <form className="modal" onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}>
        <header>
          <div>
            <small>Campaign builder</small>
            <h2>Compose new email</h2>
          </div>
          <button className="link" onClick={close} type="button">
            ×
          </button>
        </header>
        {senders.length ? (
          <>
            <label>
              Sender
              <select name="senderId">
                {senders.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.displayName} · {s.email}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Subject
              <input name="subject" maxLength={200} required />
            </label>
            <label>
              Body
              <textarea name="body" rows={5} maxLength={20000} required />
            </label>
            <label>
              Lead file
              <input
                accept=".csv,.txt,text/csv,text/plain"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setFile(f);
                  setSummary('');
                  if (f)
                    void preview(f).catch((x) =>
                      setError(x instanceof Error ? x.message : 'Could not parse file.'),
                    );
                }}
                type="file"
                required
              />
              {summary && <em>{summary}</em>}
            </label>
            <div className="fields">
              <label>
                Start time
                <input
                  name="startsAt"
                  type="datetime-local"
                  defaultValue={initialTime()}
                  required
                />
              </label>
              <label>
                Delay (seconds)
                <input name="delaySeconds" type="number" min="0" defaultValue="2" required />
              </label>
              <label>
                Hourly limit
                <input name="hourlyLimit" type="number" min="1" defaultValue="200" required />
              </label>
            </div>
            {error && <p className="error">{error}</p>}
            <footer>
              <button className="secondary" onClick={close} type="button">
                Cancel
              </button>
              <button disabled={busy}>{busy ? 'Scheduling…' : 'Schedule campaign'}</button>
            </footer>
          </>
        ) : (
          <p className="error">Create an Ethereal sender first.</p>
        )}
      </form>
    </div>
  );
}

function App() {
  const [user, setUser] = useState<User | null>(null),
    [senders, setSenders] = useState<Sender[]>([]),
    [view, setView] = useState<'scheduled' | 'sent'>('scheduled'),
    [results, setResults] = useState<Results | null>(null),
    [q, setQ] = useState(''),
    [search, setSearch] = useState(''),
    [page, setPage] = useState(1),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [compose, setCompose] = useState(false),
    [slack, setSlack] = useState(false);
  const account = useCallback(async () => {
    const [s, l] = await Promise.all([
      request<{ senders: Sender[] }>('/api/senders'),
      request<{ connected: boolean }>('/api/slack'),
    ]);
    setSenders(s.senders);
    setSlack(l.connected);
  }, []);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ view, page: String(page), pageSize: '20' });
      if (search) p.set('q', search);
      setResults(await request<Results>(`/api/emails?${p}`));
      setError('');
    } catch (x) {
      setError(x instanceof Error ? x.message : 'Could not load emails.');
    } finally {
      setLoading(false);
    }
  }, [view, page, search]);
  useEffect(() => {
    void request<{ user: User }>('/auth/me')
      .then((x) => {
        setUser(x.user);
        return account();
      })
      .catch(() => setUser(null));
  }, [account]);
  useEffect(() => {
    if (user) void load();
  }, [user, load]);
  if (!user)
    return (
      <main className="login">
        <section>
          <small>REACHINBOX</small>
          <h1>Thoughtful outreach, right on time.</h1>
          <p>Schedule campaigns and monitor every delivery in one focused workspace.</p>
          <a href={`${api}/auth/google`}>Continue with Google</a>
        </section>
      </main>
    );
  const refresh = () => {
    setMessage('Campaign scheduled successfully.');
    setView('scheduled');
    setPage(1);
    void load();
  };
  const createSender = async () => {
    try {
      await request('/api/senders/ethereal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: `${user.name} Sender` }),
      });
      await account();
      setMessage('Ethereal sender created.');
    } catch (x) {
      setError(x instanceof Error ? x.message : 'Could not create sender.');
    }
  };
  return (
    <main>
      <header className="top">
        <b>
          <i>R</i> ReachInbox
        </b>
        <div>
          {user.avatarUrl && <img src={user.avatarUrl} alt="" />}
          <span>
            {user.name}
            <small>{user.email}</small>
          </span>
          <button
            className="link"
            onClick={() =>
              void fetch(`${api}/auth/logout`, { method: 'POST', credentials: 'include' }).then(
                () => setUser(null),
              )
            }
          >
            Log out
          </button>
        </div>
      </header>
      <section className="shell">
        <div className="hero">
          <div>
            <small>EMAIL OPERATIONS</small>
            <h1>Campaign delivery, without the guesswork.</h1>
            <p>Schedule outreach, monitor delivery, and search the records that matter.</p>
          </div>
          <button onClick={() => setCompose(true)}>+ Compose new email</button>
        </div>
        {(error || message) && <p className={error ? 'error' : 'success'}>{error || message}</p>}
        <section className="setup">
          <div>
            <b>Sender</b>
            <span>
              {senders.length
                ? `${senders.length} Ethereal sender connected`
                : 'No sender connected yet'}
            </span>
          </div>
          {senders.length ? (
            <button className="link" onClick={() => setCompose(true)}>
              Create campaign
            </button>
          ) : (
            <button className="secondary" onClick={() => void createSender()}>
              Create Ethereal sender
            </button>
          )}
          <div>
            <b>Slack alerts</b>
            <span>{slack ? 'Connected' : 'Not connected'}</span>
          </div>
          {slack ? (
            <button
              className="link"
              onClick={() =>
                void fetch(`${api}/api/slack`, { method: 'DELETE', credentials: 'include' }).then(
                  () => setSlack(false),
                )
              }
            >
              Disconnect
            </button>
          ) : (
            <a className="link" href={`${api}/api/slack/connect`}>
              Connect Slack
            </a>
          )}
        </section>
        <section className="card">
          <div className="toolbar">
            <nav>
              {(['scheduled', 'sent'] as const).map((x) => (
                <button
                  className={view === x ? 'active' : ''}
                  key={x}
                  onClick={() => {
                    setView(x);
                    setPage(1);
                  }}
                >
                  {x === 'scheduled' ? 'Scheduled emails' : 'Sent emails'}
                </button>
              ))}
            </nav>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPage(1);
                setSearch(q);
              }}
            >
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search recipient or subject"
              />
              <button className="link">Search</button>
            </form>
          </div>
          {loading ? (
            <div className="state">Loading email records…</div>
          ) : results?.emails.length ? (
            <>
              <div className="table">
                <table>
                  <thead>
                    <tr>
                      <th>Recipient</th>
                      <th>Subject</th>
                      <th>{view === 'scheduled' ? 'Scheduled time' : 'Delivery time'}</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.emails.map((x) => (
                      <tr key={x.id}>
                        <td>
                          <b>{x.recipientEmail}</b>
                          <small>{x.senderEmail}</small>
                        </td>
                        <td>
                          {x.subject}
                          {x.lastError && <small>Error: {x.lastError}</small>}
                        </td>
                        <td>
                          {date(
                            view === 'sent'
                              ? (x.sentAt ?? x.failedAt ?? x.scheduledAt)
                              : x.scheduledAt,
                          )}
                        </td>
                        <td>
                          <mark className={x.status.toLowerCase()}>{x.status.toLowerCase()}</mark>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <footer className="pages">
                <span>{results.total} records</span>
                <div>
                  <button
                    className="secondary"
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous
                  </button>
                  <button
                    className="secondary"
                    disabled={page * results.pageSize >= results.total}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </button>
                </div>
              </footer>
            </>
          ) : (
            <div className="state">
              <h2>No {view} emails yet</h2>
              <p>
                {search
                  ? 'Try changing your search.'
                  : 'Create a campaign to see delivery records here.'}
              </p>
              {view === 'scheduled' && !search && (
                <button onClick={() => setCompose(true)}>Compose new email</button>
              )}
            </div>
          )}
        </section>
      </section>
      {compose && <Compose senders={senders} done={refresh} close={() => setCompose(false)} />}
    </main>
  );
}
const root = document.querySelector('#root');
if (!root) throw new Error('Root element was not found.');
createRoot(root).render(<App />);
