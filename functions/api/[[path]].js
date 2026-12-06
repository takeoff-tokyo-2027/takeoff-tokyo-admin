import {
  StaffInvoice,
  StaffTicketAction,
  StaffOrganization,
  TicketConfig,
  TicketSaved,
  PaymentReviews,
  TicketSettings,
  InvoiceList,
  InvoiceDeleted,
  DiscountDeleted,
  InvoiceViews,
  InvoiceVersion,
  DiscountList,
  DiscountRecord,
  DiscountUses,
} from '../../contracts/http.js';
import { newTicketInput } from '../lib/ticket-pricing.js';
import {
  orderPayment,
  sponsorInvoice,
  registrationPayment,
  registrationPaymentStatus,
} from '../lib/payment-status.js';
import { requestSignIn } from '../lib/sign-in.js';
import { ensureBootstrapAdmin } from '../lib/admin-bootstrap.js';
import { sponsorInput } from '../lib/sponsor-invoices.js';
import { environment, allowedOrigin } from '../lib/environment.js';
import {
  HttpError,
  required,
  json,
  rpc,
  authenticate,
  body,
  uuid,
  email,
  text,
  verifyCredential,
  discountInput,
  readInput,
} from '../lib/core.js';

export async function onRequest({ request, env, waitUntil }) {
  try {
    return await route(request, env, waitUntil);
  } catch (error) {
    if (!(error instanceof HttpError))
      console.error('Ticket API failure', error.name, error.message);
    return json(
      {
        error:
          error instanceof HttpError
            ? error.message
            : 'Unable to complete request. Please try again.',
        ...(error instanceof HttpError && error.code ? { code: error.code } : {}),
        ...(error instanceof HttpError && error.details ? { details: error.details } : {}),
      },
      error.status || 500,
    );
  }
}
async function route(request, env, waitUntil) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, '');
  const method = request.method;
  if (
    request.headers.has('X-Takeoff-Environment') &&
    request.headers.get('X-Takeoff-Environment') !== environment(env)
  )
    throw new HttpError(409, 'Frontend and API environments do not match');
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method))
    throw new HttpError(405, 'Method not allowed');
  if (method !== 'GET' && request.headers.get('Origin') && !allowedOrigin(env, request))
    throw new HttpError(403, 'Origin not allowed');
  if (method === 'POST' && path === '/api/auth/request-code')
    return json(await requestSignIn(env, await body(request), waitUntil));
  const user = await authenticate(env, request);
  if (path === '/api/me' || path.startsWith('/api/admin/')) await ensureBootstrapAdmin(env, user);
  const command = (action, data = {}) =>
    rpc(env, 'ticket_command', { p_action: action, p_user: user.id, p_data: data });
  const sponsorCommand = (action, data = {}) =>
    rpc(env, 'sponsor_command', { p_action: action, p_user: user.id, p_data: data });
  if (
    path === '/api/admin/ticket-flow/configuration' ||
    path === '/api/admin/ticket-flow/actions'
  ) {
    const call = (action, data = {}) =>
      rpc(env, 'staff_ticket_operation', { p_user: user.id, p_action: action, p_data: data });
    if (method === 'GET' && path.endsWith('/configuration'))
      return json(TicketSettings.parse(await call('configuration')));
    if (method === 'POST') {
      const config = path.endsWith('/configuration');
      const input = readInput(config ? TicketConfig : StaffTicketAction, await body(request));
      return json(TicketSaved.parse(await call(config ? 'configure' : input.action, input)));
    }
  }
  if (path === '/api/admin/ticket-flow/payment-reviews' && method === 'GET')
    return json(
      PaymentReviews.parse(
        await rpc(env, 'staff_ticket_operation', {
          p_user: user.id,
          p_action: 'payment_reviews',
          p_data: {},
        }),
      ),
    );
  if (path === '/api/admin/ticket-flow/organizations' && method === 'POST') {
    const data = readInput(StaffOrganization, await body(request));
    return json(
      await rpc(env, 'organization_operation', {
        p_user: user.id,
        p_action: data.operation,
        p_data: { ...data, staff: true },
      }),
    );
  }
  if (path === '/api/admin/sponsors') {
    if (method === 'GET') {
      const list = await sponsorCommand('list');
      return json(InvoiceList.parse({ sponsors: list.sponsors.map(sponsorInvoice) }));
    }
    if (method === 'POST')
      return json(
        StaffInvoice.parse(
          sponsorInvoice(await sponsorCommand('create', sponsorInput(await body(request)))),
        ),
        201,
      );
  }
  const adminSponsor = path.match(/^\/api\/admin\/sponsors\/([^/]+)(\/views)?$/);
  if (adminSponsor) {
    const id = uuid(adminSponsor[1]);
    if (method === 'GET' && adminSponsor[2])
      return json(InvoiceViews.parse(await sponsorCommand('views', { id })));
    if (!adminSponsor[2] && (method === 'PATCH' || method === 'DELETE')) {
      const input = await body(request);

      if (method === 'DELETE')
        return json(
          InvoiceDeleted.parse(
            await sponsorCommand('delete', { id, ...readInput(InvoiceVersion, input) }),
          ),
        );
      return json(
        StaffInvoice.parse(
          sponsorInvoice(
            await sponsorCommand('update', { ...sponsorInput(input, { updating: true }), id }),
          ),
        ),
      );
    }
  }
  if (method === 'GET' && path === '/api/me') {
    const profile = await command('me');
    return json({ email: user.email, staffRole: profile.staffRole });
  }
  if (path === '/api/admin/discounts') {
    if (method === 'GET')
      return json(DiscountList.parse({ discounts: await command('discount:list') }));
    if (method === 'POST')
      return json(
        DiscountRecord.parse(await command('discount:create', discountInput(await body(request)))),
        201,
      );
  }
  let match;
  if ((match = path.match(/^\/api\/admin\/discounts\/([^/]+)(\/uses)?$/))) {
    const id = uuid(match[1]);
    if (method === 'GET' && match[2]) {
      const offset = Number(url.searchParams.get('offset') || 0);
      if (!Number.isSafeInteger(offset) || offset < 0)
        throw new HttpError(400, 'Invalid pagination offset');
      return json(
        DiscountUses.parse({
          uses: (await command('discount:uses', { id, offset })).map(orderPayment),
        }),
      );
    }
    if (!match[2] && method === 'PATCH')
      return json(
        DiscountRecord.parse(
          await command('discount:update', {
            ...discountInput(await body(request), { creating: false }),
            id,
          }),
        ),
      );
    if (!match[2] && method === 'DELETE')
      return json(DiscountDeleted.parse(await command('discount:delete', { id })));
  }
  if (method === 'POST' && path === '/api/checkins') {
    const { credential } = await body(request);
    return json(await command('checkin', { tokenHash: await verifyCredential(env, credential) }));
  }
  if (method === 'GET' && path === '/api/admin/tickets') {
    const offset = Number(url.searchParams.get('offset') || 0);
    if (!Number.isSafeInteger(offset) || offset < 0)
      throw new HttpError(400, 'Invalid pagination offset');
    const filter = Object.fromEntries(
      ['type', 'status', 'payment', 'checkin', 'day'].map((k) => [
        k,
        url.searchParams.get(k) || '',
      ]),
    );
    if (
      filter.checkin &&
      (!['yes', 'no'].includes(filter.checkin) ||
        !['2027-03-17', '2027-03-18'].includes(filter.day))
    )
      throw new HttpError(400, 'Select a valid event day');
    if (filter.payment && registrationPaymentStatus(filter.payment) !== filter.payment)
      throw new HttpError(400, 'Invalid payment status');
    const list = await rpc(env, 'admin_read', {
      p_user: user.id,
      p_kind: 'list',
      p_data: { ...filter, q: text(url.searchParams.get('q') || '', 200), offset },
    });
    return json({ ...list, tickets: list.tickets.map(registrationPayment) });
  }
  const registration = (action, data) =>
    rpc(env, 'admin_registration', { p_user: user.id, p_action: action, p_data: data });
  if (
    (method === 'POST' && path === '/api/admin/tickets') ||
    (method === 'PATCH' && (match = path.match(/^\/api\/admin\/tickets\/([^/]+)$/)))
  ) {
    const data = await body(request);
    const fields = {
      name: text(data.name, 200, true),
      email: email(data.email),
      type: text(data.type, 40, true),
      company: text(data.company),
      role: text(data.role),
    };
    if (method === 'POST')
      return json(
        await registration('create', { ...fields, requestKey: uuid(data.requestKey) }),
        201,
      );
    return json(
      await registration('edit', {
        ...fields,
        id: uuid(match[1]),
        previousEmail: text(data.previousEmail, 254, true),
        previousUpdate: text(data.previousUpdate, 50),
      }),
    );
  }
  if (method === 'POST' && path === '/api/admin/tickets/resend') {
    const data = await body(request);
    if (!Array.isArray(data.ids) || !data.ids.length || data.ids.length > 100)
      throw new HttpError(400, 'Select between 1 and 100 tickets.');
    return json(
      await registration('resend_selected', {
        ids: data.ids.map(uuid),
        requestKey: uuid(data.requestKey),
      }),
      202,
    );
  }
  if (method === 'POST' && (match = path.match(/^\/api\/admin\/tickets\/([^/]+)\/resend$/))) {
    const data = await body(request);
    return json(
      await registration('resend', { id: uuid(match[1]), requestKey: uuid(data.requestKey) }),
      202,
    );
  }
  const catalogCommand = (action, data = {}) =>
    rpc(env, 'ticket_catalog_admin', { p_user: user.id, p_action: action, p_data: data });
  if (path === '/api/admin/ticket-types') {
    if (method === 'GET') return json(await catalogCommand('list'));
    if (method === 'POST')
      return json(await catalogCommand('create', newTicketInput(await body(request))), 201);
  }
  if (method === 'PATCH' && path === '/api/admin/ticket-sales') {
    const data = await body(request);
    if (typeof data.enabled !== 'boolean') throw new HttpError(400, 'Sales state required');
    return json(await catalogCommand('sales', { enabled: data.enabled }));
  }
  if ((match = path.match(/^\/api\/admin\/ticket-types\/([^/]+)(?:\/(prices|restore))?$/))) {
    const id = uuid(match[1]);
    if ((!match[2] && method === 'PATCH') || (match[2] === 'prices' && method === 'POST')) {
      const headers = new Headers(request.headers);
      headers.set('X-Takeoff-Environment', environment(env));
      return required(env, 'TICKET_PRICING').fetch(new Request(request, { headers }));
    }
    if (!match[2] && method === 'DELETE') return json(await catalogCommand('delete', { id }));
    if (match[2] === 'restore' && method === 'POST')
      return json(await catalogCommand('restore', { id }));
  }
  if (method === 'GET' && (match = path.match(/^\/api\/admin\/tickets\/([^/]+)$/)))
    return json(
      registrationPayment(
        await rpc(env, 'admin_read', {
          p_user: user.id,
          p_kind: 'detail',
          p_data: { id: uuid(match[1]) },
        }),
      ),
    );
  if (method === 'POST' && path === '/api/admin/crew-tickets') {
    const data = await body(request);
    return json(
      await rpc(env, 'issue_crew_ticket', {
        p_user: user.id,
        p_name: text(data.name, 200, true),
        p_email: email(data.email),
        p_request_key: uuid(data.requestKey),
      }),
      201,
    );
  }
  if (method === 'POST' && (match = path.match(/^\/api\/admin\/tickets\/([^/]+)\/revoke$/)))
    return json(await command('ticket:revoke', { id: uuid(match[1]) }));
  throw new HttpError(404, 'Endpoint not found');
}
