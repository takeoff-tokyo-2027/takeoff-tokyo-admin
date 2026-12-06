import { useState } from 'react';
import { api } from './client';
import { AccessibleModal } from './AccessibleModal';
interface Org {
  id: string;
  name: string;
  kind: string;
  active: boolean;
}
interface Member {
  id: string;
  email: string;
  active: boolean;
  role: string;
}
interface Detail extends Org {
  members: Member[];
  profile: Record<string, unknown> | null;
}
const command = <T,>(operation: string, data: Record<string, unknown> = {}) =>
  api<T>('/admin/ticket-flow/organizations', 'POST', { ...data, operation });
export function OrganizationManagement() {
  const [organizations, setOrganizations] = useState<Org[] | null>(null),
    [detail, setDetail] = useState<Detail | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [action, setAction] = useState(''),
    [member, setMember] = useState(''),
    [reason, setReason] = useState(''),
    [target, setTarget] = useState(''),
    [requestKey, setRequestKey] = useState('');
  async function load() {
    setError('');
    try {
      setOrganizations(await command<Org[]>('mine'));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function show(id: string) {
    try {
      setDetail(await command<Detail>('detail', { id }));
      setAction('');
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const start = (op: string, uid = '') => {
    setReason('');
    setMember(uid);
    setTarget('');
    setAction(op);
    setRequestKey(crypto.randomUUID());
  };
  async function submit() {
    if (!detail || busy) return;
    setBusy(true);
    try {
      await command(action, {
        id: detail.id,
        requestKey,
        reason,
        ...(member ? { member } : {}),
        ...(target ? { target } : {}),
      });
      await show(detail.id);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <button onClick={load}>Manage organizations</button>
      {error && !organizations && <p role="alert">{error}</p>}
      {organizations && (
        <AccessibleModal
          isOpen
          title="Organizations"
          onClose={() => {
            if (!busy) {
              setOrganizations(null);
              setDetail(null);
              setAction('');
            }
          }}
        >
          <div className="ticket-form">
            {error && <p role="alert">{error}</p>}
            <label>
              Organization
              <select value={detail?.id || ''} onChange={(e) => show(e.target.value)}>
                <option value="">Select an organization</option>
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} · {o.kind}
                    {o.active ? '' : ' (suspended)'}
                  </option>
                ))}
              </select>
            </label>
            {detail && !action && (
              <>
                <h3>{detail.name}</h3>
                <dl>
                  {Object.entries(detail.profile || {}).map(([k, v]) => (
                    <div key={k}>
                      <dt>{k.replaceAll('_', ' ')}</dt>
                      <dd>{String(v)}</dd>
                    </div>
                  ))}
                </dl>
                {detail.members.map((m) => (
                  <div key={m.id}>
                    {m.email} · {m.role}{' '}
                    <button onClick={() => start(m.active ? 'remove' : 'restore', m.id)}>
                      {m.active ? 'Remove' : 'Restore'} member
                    </button>
                    {m.active && m.role === 'MEMBER' && (
                      <button onClick={() => start('promote', m.id)}>Promote to admin</button>
                    )}
                  </div>
                ))}
                {detail.active && (
                  <>
                    <button onClick={() => start('merge')}>Merge organization</button>
                    <button onClick={() => start('suspend')}>Suspend organization</button>
                  </>
                )}
              </>
            )}
            {action && (
              <>
                <h3>{action.replace(/^./, (s) => s.toUpperCase())}</h3>
                {action === 'merge' && (
                  <label>
                    Merge into
                    <select value={target} onChange={(e) => setTarget(e.target.value)}>
                      <option value="">Select target</option>
                      {organizations
                        .filter((o) => o.active && o.id !== detail?.id && o.kind === detail?.kind)
                        .map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <label>
                  Reason
                  <textarea value={reason} onChange={(e) => setReason(e.target.value)} required />
                </label>
                <button
                  disabled={busy || !reason.trim() || (action === 'merge' && !target)}
                  onClick={submit}
                >
                  Confirm {action}
                </button>
                <button onClick={() => setAction('')}>Back</button>
              </>
            )}
          </div>
        </AccessibleModal>
      )}
    </section>
  );
}
