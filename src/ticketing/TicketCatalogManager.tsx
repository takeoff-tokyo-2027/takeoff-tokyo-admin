import { OrganizationManagement } from './OrganizationManagement';
import { TicketFlowConfiguration } from './TicketFlowStaff';
import { useEffect, useState } from 'react';
import { TakeoffBadge, TakeoffButton, TakeoffCard, useTakeoffToast } from '@takeoff-tokyo/ui';
import { AccessibleModal } from './AccessibleModal';
import { api, money } from './client';
import { NumberInput } from '../components/NumberInput';
export interface AdminTicketType {
  id: string;
  code: string;
  label: string;
  public_purchase: boolean;
  deleted_at: string | null;
  ever_purchased: boolean;
  purchase_count: number;
  prices: { id: string; amount: number; currency: string; active: boolean; created_at: string }[];
}
interface Catalog {
  salesEnabled: boolean;
  ticketTypes: AdminTicketType[];
}
type Editor = { kind: 'edit' | 'price'; ticket: AdminTicketType; key: string };
export function TicketCatalogManager() {
  const { showToast } = useTakeoffToast();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [amount, setAmount] = useState('');
  const [available, setAvailable] = useState(false);
  async function load() {
    setCatalog(await api<Catalog>('/admin/ticket-types'));
  }
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  function open(kind: Editor['kind'], ticket: AdminTicketType) {
    setError('');
    setAmount(String(ticket.prices.find((p) => p.active)?.amount || ''));
    setAvailable(ticket.public_purchase);
    setEditor({ kind, ticket, key: crypto.randomUUID() });
  }
  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError('');
    try {
      await action();
      setEditor(null);
      showToast({ message, type: 'success' });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (!editor) return;
    if (editor.kind === 'edit')
      await run(
        () =>
          api(`/admin/ticket-types/${editor.ticket.id}`, 'PATCH', {
            label: editor.ticket.label,
            publicPurchase: available,
          }),
        'Ticket type updated',
      );
    else
      await run(
        () =>
          api(`/admin/ticket-types/${editor.ticket.id}/prices`, 'POST', {
            amount: Number(amount),
            requestKey: editor.key,
          }),
        'Price updated',
      );
  }
  return (
    <section className="ticket-form">
      <div className="page-heading">
        <h1>Tickets &amp; prices</h1>
      </div>
      {error && (
        <div className="ticket-error" role="alert">
          {error}
          {!editor && (
            <TakeoffButton
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void load()
                  .then(() => setError(''))
                  .catch((e) => setError(e.message))
              }
            >
              Reload
            </TakeoffButton>
          )}
        </div>
      )}
      {!catalog ? (
        <p>Loading ticket types…</p>
      ) : (
        <>
          <TicketFlowConfiguration />
          <OrganizationManagement />
          <TakeoffCard className="sales-control">
            <div className="page-heading">
              <div>
                <h3>
                  Public ticket sales{' '}
                  <TakeoffBadge variant={catalog.salesEnabled ? 'cyan' : 'neutral'}>
                    {catalog.salesEnabled ? 'Open' : 'Closed'}
                  </TakeoffBadge>
                </h3>
              </div>
              <TakeoffButton
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => api('/admin/ticket-sales', 'PATCH', { enabled: !catalog.salesEnabled }),
                    catalog.salesEnabled ? 'Sales closed' : 'Sales opened',
                  )
                }
              >
                {catalog.salesEnabled ? 'Close sales' : 'Open sales'}
              </TakeoffButton>
            </div>
          </TakeoffCard>
          <div className="ticket-catalog">
            {catalog.ticketTypes
              .filter((t) => !t.deleted_at && ['startup', 'investor', 'crew'].includes(t.code))
              .map((t) => {
                const current = t.prices.find((p) => p.active);
                const crew = t.code === 'crew';
                return (
                  <TakeoffCard key={t.id} className="catalog-card">
                    <div className="page-heading">
                      <h3>{t.label}</h3>
                      <TakeoffBadge variant={t.public_purchase ? 'cyan' : 'neutral'}>
                        {crew ? 'Private' : t.public_purchase ? 'Available' : 'Paused'}
                      </TakeoffBadge>
                    </div>
                    <span className="catalog-code">{t.code}</span>
                    <div className="catalog-price">
                      <strong>
                        {crew
                          ? 'Free'
                          : current
                            ? money(current.amount, current.currency)
                            : 'No price set'}
                      </strong>
                      <span>
                        {t.purchase_count} paid {t.purchase_count === 1 ? 'order' : 'orders'}
                      </span>
                    </div>
                    <div className="ticket-actions">
                      {!crew && (
                        <>
                          <TakeoffButton
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            aria-label={`Edit ${t.label}`}
                            onClick={() => open('edit', t)}
                          >
                            Edit
                          </TakeoffButton>
                          <TakeoffButton
                            variant="cyan"
                            size="sm"
                            disabled={busy}
                            onClick={() => open('price', t)}
                          >
                            {current ? 'Change price' : 'Set price'}
                          </TakeoffButton>
                        </>
                      )}
                    </div>
                    {!!t.prices.length && (
                      <details className="catalog-history">
                        <summary>Price history ({t.prices.length})</summary>
                        <ul>
                          {t.prices.map((p) => (
                            <li key={p.id}>
                              {money(p.amount, p.currency)} · {p.active ? 'Current' : 'Historical'}{' '}
                              · {new Date(p.created_at).toLocaleString()}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </TakeoffCard>
                );
              })}
          </div>
        </>
      )}
      <AccessibleModal
        isOpen={!!editor}
        onClose={() => {
          if (!busy) setEditor(null);
        }}
        title={editor?.kind === 'price' ? 'Set ticket price' : 'Edit ticket availability'}
      >
        {editor && (
          <form
            className="ticket-form"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {editor.kind === 'edit' && editor.ticket.code !== 'crew' && (
              <label className="ticket-checkbox">
                <input
                  type="checkbox"
                  checked={available}
                  disabled={busy || !editor.ticket.prices.some((p) => p.active)}
                  onChange={(e) => setAvailable(e.target.checked)}
                />
                Available for public purchase
                {!editor.ticket.prices.some((p) => p.active) && ' (set a price first)'}
              </label>
            )}
            {editor.kind === 'price' && (
              <NumberInput
                label="Price (JPY)"
                min={50}
                max={99999999}
                step={1}
                required
                value={amount}
                disabled={busy}
                onValueChange={setAmount}
              />
            )}
            {error && (
              <p role="alert" className="ticket-error">
                {error}
              </p>
            )}
            <div className="ticket-actions form-actions">
              <TakeoffButton type="submit" variant="cyan" disabled={busy}>
                {busy ? 'Saving…' : 'Save changes'}
              </TakeoffButton>
              <TakeoffButton
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => setEditor(null)}
              >
                Cancel
              </TakeoffButton>
            </div>
          </form>
        )}
      </AccessibleModal>
    </section>
  );
}
