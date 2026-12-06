import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import * as contracts from '../contracts/http.js';

const schemas = {};
function reference(name, io = 'output') {
  if (!schemas[name]) {
    const schema = z.toJSONSchema(contracts[name], { io, target: 'draft-2020-12' });
    delete schema.$schema;
    schemas[name] = schema;
  }
  return { $ref: '#/components/schemas/' + name };
}
function content(schema) {
  return { 'application/json': { schema } };
}
function operation(operationId, response, { body, status = 200, parameters } = {}) {
  return {
    operationId,
    ...(parameters && { parameters }),
    ...(body && { requestBody: { required: true, content: content(reference(body, 'input')) } }),
    responses: {
      [status]: {
        description: status === 201 ? 'Created' : 'Success',
        content: content(reference(response)),
      },
      default: { description: 'Request failed', content: content(reference('ErrorResponse')) },
    },
  };
}

const info = {
  title: 'Takeoff Tokyo staff API',
  version: '1.0.0',
  description:
    'Staff discount and sponsor invoice operations. Requires an authenticated event administrator.',
};
const id = { name: 'id', in: 'path', required: true, schema: reference('Identifier', 'input') };
const paths = {
  '/api/admin/ticket-flow/payment-reviews': {
    get: operation('listPaymentReviews', 'PaymentReviews'),
  },
  '/api/admin/ticket-flow/organizations': {
    post: operation('manageEventOrganizations', 'OrganizationResult', {
      body: 'StaffOrganization',
    }),
  },
  '/api/admin/ticket-flow/configuration': {
    get: operation('readTicketConfiguration', 'TicketSettings'),
    post: operation('configureTicketFlow', 'TicketSaved', { body: 'TicketConfig' }),
  },
  '/api/admin/ticket-flow/actions': {
    post: operation('manageRegistration', 'TicketSaved', { body: 'StaffTicketAction' }),
  },
  '/api/admin/discounts': {
    get: operation('listDiscounts', 'DiscountList'),
    post: operation('createDiscount', 'DiscountRecord', { body: 'DiscountCreate', status: 201 }),
  },
  '/api/admin/discounts/{id}': {
    parameters: [id],
    patch: operation('updateDiscount', 'DiscountRecord', { body: 'DiscountUpdate' }),
    delete: operation('deleteDiscount', 'DiscountDeleted'),
  },
  '/api/admin/discounts/{id}/uses': {
    parameters: [id],
    get: operation('listDiscountUses', 'DiscountUses', {
      parameters: [
        { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } },
      ],
    }),
  },
  '/api/admin/sponsors': {
    get: operation('listSponsorInvoices', 'InvoiceList'),
    post: operation('createSponsorInvoice', 'StaffInvoice', { body: 'SponsorCreate', status: 201 }),
  },
  '/api/admin/sponsors/{id}': {
    parameters: [id],
    patch: operation('updateSponsorInvoice', 'StaffInvoice', { body: 'SponsorUpdate' }),
    delete: operation('deleteSponsorInvoice', 'InvoiceDeleted', { body: 'InvoiceVersion' }),
  },
  '/api/admin/sponsors/{id}/views': {
    parameters: [id],
    get: operation('listSponsorInvoiceViews', 'InvoiceViews'),
  },
};

const document = {
  openapi: '3.1.0',
  info,
  paths,
  components: {
    schemas,
    securitySchemes: { staffSession: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
  },
  security: [{ staffSession: [] }],
};
const file = new URL('../public/openapi.json', import.meta.url);
const formatted = JSON.stringify(document, null, 2) + '\n';
if (process.argv.includes('--check')) {
  if ((await readFile(file, 'utf8')) !== formatted)
    throw new Error('public/openapi.json is stale. Run npm run openapi:generate.');
} else {
  await writeFile(file, formatted);
}
