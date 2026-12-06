import { useState } from 'react';
import { api } from './client';
import { AccessibleModal } from './AccessibleModal';

interface History {
  id: number;
  at: string;
  action: string;
  actor_kind: string;
  actor_id: string | null;
  reason: string | null;
}
export interface FlowRegistration {
  id: string;
  state?: string;
  history?: History[];
  invite?: { email: string; kind: string } | null;
}
export function FlowRegistrationActions({
  ticket,
  onSaved,
}: {
  ticket: FlowRegistration;
  onSaved: () => void;
}) {
  const [action, setAction] = useState(''),
    [key, setKey] = useState(''),
    [reason, setReason] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const options =
    ticket.state === 'UNASSIGNED'
      ? ['assign', 'void']
      : ticket.state === 'INVITED'
        ? ['reassign', 'revoke', 'resend', 'void']
        : ticket.state === 'CLAIMED'
          ? [...(ticket.invite ? ['revoke', 'resend'] : ['transfer']), 'change_org', 'void']
          : [];
  const label = (v: string) => v.replaceAll('_', ' ').replace(/^./, (s) => s.toUpperCase());
  return (
    <section>
      <p>
        {ticket.state} {ticket.invite && ' · ' + ticket.invite.email}
      </p>
      <div className="ticket-actions">
        {options.map((op) => (
          <button
            key={op}
            onClick={() => {
              setAction(op);
              setKey(crypto.randomUUID());
              setReason('');
              setError('');
            }}
          >
            {label(op)}
          </button>
        ))}
      </div>
      <h3>Ticket history</h3>
      <ol>
        {ticket.history?.map((h) => (
          <li key={h.id}>
            {h.action} · {h.actor_kind} {h.actor_id} ·{' '}
            {new Date(h.at).toLocaleString('en-GB', { timeZone: 'Asia/Tokyo' })} JST{' '}
            {h.reason && ' · ' + h.reason}
          </li>
        ))}
      </ol>
      {action && (
        <AccessibleModal
          isOpen
          title={label(action)}
          onClose={() => {
            if (!busy) setAction('');
          }}
        >
          <form
            className="ticket-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              const data = new FormData(e.currentTarget);
              setBusy(true);
              setError('');
              try {
                await api('/admin/ticket-flow/actions', 'POST', {
                  ...Object.fromEntries(data),
                  reason,
                  action,
                  id: ticket.id,
                  requestKey: key,
                  override: data.has('override'),
                });
                setAction('');
                onSaved();
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {['assign', 'transfer', 'reassign'].includes(action) && (
              <label>
                Recipient email
                <input type="email" name="email" required />
              </label>
            )}
            {action === 'change_org' && (
              <label>
                New organization ID
                <input name="orgId" required />
              </label>
            )}
            {action === 'transfer' && (
              <label>
                <input type="checkbox" name="override" /> Override transfer policy
              </label>
            )}
            <label>
              Reason
              <textarea
                required
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button disabled={busy || !reason.trim()} type="submit">
              Confirm {label(action).toLowerCase()}
            </button>
          </form>
        </AccessibleModal>
      )}
    </section>
  );
}
interface EventConfig {
  sales_open_at: string;
  sales_close_at: string;
  assignment_deadline: string;
  assignment_closes_at: string;
  starts_at: string;
  terms_version: string;
  sharing_version: string;
  new_checkout_open: boolean;
}
interface ConfigType {
  id: string;
  code: string;
  label: string;
  capacity: number | null;
  remaining: number | null;
  org_types: string[] | null;
  transfer_policy: string | null;
  max_per_org: number | null;
}
interface Config {
  event: EventConfig;
  types: ConfigType[];
}
const dateFields = [
  ['salesOpen', 'sales_open_at', 'Sales open'],
  ['salesClose', 'sales_close_at', 'Sales close'],
  ['deadline', 'assignment_deadline', 'Invite release deadline'],
  ['closesAt', 'assignment_closes_at', 'Final assignment close'],
] as const;
const inputTime = (v: string) =>
  v ? new Date(Date.parse(v) + 9 * 3600000).toISOString().slice(0, 16) : '';
export function TicketFlowConfiguration() {
  const [config, setConfig] = useState<Config | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [key, setKey] = useState('');
  async function load() {
    setError('');
    try {
      setConfig(await api<Config>('/admin/ticket-flow/configuration'));
      setKey(crypto.randomUUID());
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section>
      <button onClick={load}>Configure ticket sales and assignment</button>
      {error && !config && <p role="alert">{error}</p>}
      {config && (
        <AccessibleModal
          isOpen
          title="Ticket sales and assignment"
          onClose={() => {
            if (!busy) setConfig(null);
          }}
        >
          <form
            className="ticket-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              const form = new FormData(e.currentTarget);
              setBusy(true);
              setError('');
              try {
                const times = Object.fromEntries(
                  dateFields.map(([key]) => [
                    key,
                    new Date(String(form.get(key)) + ':00+09:00').toISOString(),
                  ]),
                );
                const types = config.types
                  .filter((t) => form.get(t.id + 'capacity') !== '')
                  .map((t) => ({
                    id: t.id,
                    capacity: Number(form.get(t.id + 'capacity')),
                    orgTypes: form.getAll(t.id + 'orgTypes'),
                    transferPolicy: form.get(t.id + 'policy'),
                    maxPerOrg: t.max_per_org,
                  }));
                await api('/admin/ticket-flow/configuration', 'POST', {
                  ...times,
                  types,
                  reason: form.get('reason'),
                  termsVersion: form.get('termsVersion'),
                  sharingVersion: form.get('sharingVersion'),
                  enable: form.has('enable'),
                  requestKey: key,
                });
                setConfig(null);
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {dateFields.map(([key, field, label]) => (
              <label key={key}>
                {label} (JST)
                <input
                  type="datetime-local"
                  name={key}
                  defaultValue={inputTime(
                    config.event[field] || (key === 'closesAt' ? config.event.starts_at : ''),
                  )}
                  required
                />
              </label>
            ))}
            <label>
              Terms document version
              <input required name="termsVersion" defaultValue={config.event.terms_version || ''} />
            </label>
            <label>
              Profile sharing document version
              <input
                required
                name="sharingVersion"
                defaultValue={config.event.sharing_version || ''}
              />
            </label>
            {config.types.map((t) => (
              <fieldset key={t.id}>
                <legend>{t.label}</legend>
                <label>
                  Total capacity
                  <input
                    type="number"
                    min="0"
                    name={t.id + 'capacity'}
                    defaultValue={t.capacity ?? ''}
                  />
                </label>
                <label>
                  Organization types
                  <select multiple name={t.id + 'orgTypes'} defaultValue={t.org_types || []}>
                    {['STARTUP', 'INVESTOR_FIRM', 'ANGEL'].map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Transfer policy
                  <select name={t.id + 'policy'} defaultValue={t.transfer_policy || ''}>
                    <option value="">Choose policy</option>
                    {['NONE', 'ANY', 'SAME_ORG_ONLY'].map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </label>
              </fieldset>
            ))}
            <label>
              <input
                type="checkbox"
                name="enable"
                defaultChecked={config.event.new_checkout_open}
              />{' '}
              Open new version 2 checkouts
            </label>
            <label>
              Reason
              <textarea required name="reason" />
            </label>
            {error && <p role="alert">{error}</p>}
            <button disabled={busy}>Save configuration</button>
          </form>
        </AccessibleModal>
      )}
    </section>
  );
}

interface Review {
  id: string;
  email: string;
  amount: number;
  currency: string;
  paidAt: string;
}
export function PaymentReviews() {
  const [rows, setRows] = useState<Review[] | null>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState('');
  async function load() {
    setLoading(true);
    setError('');
    try {
      setRows(await api<Review[]>('/admin/ticket-flow/payment-reviews'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  return (
    <div>
      <button onClick={load} disabled={loading}>
        {loading ? 'Loading payments…' : 'Payments requiring external review'}
      </button>
      {error && <p role="alert">{error}</p>}
      {rows && (
        <AccessibleModal
          isOpen
          title="Payments requiring external review"
          onClose={() => setRows(null)}
        >
          {rows.length === 0 ? (
            <p>No payments require review.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  {['Order', 'Buyer', 'Payment', 'Received (JST)'].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    <td>{r.email}</td>
                    <td>
                      {r.amount.toLocaleString()} {r.currency}
                    </td>
                    <td>
                      {new Date(r.paidAt).toLocaleString('en-GB', { timeZone: 'Asia/Tokyo' })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </AccessibleModal>
      )}
    </div>
  );
}
