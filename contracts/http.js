import { z } from 'zod';

export const Identifier = z
  .string()
  .regex(/^[\da-fA-F]{8}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{12}$/);
export const ErrorResponse = z.object({
  error: z.string(),
  code: z.string().optional(),
  details: z
    .object({
      field_errors: z.array(z.object({ path: z.string(), code: z.string() })).optional(),
      row: z.int().optional(),
      line: z.string().optional(),
      masked_email: z.string().optional(),
    })
    .optional(),
});
export const InvoiceVersion = z.object({ version: z.int().positive('Invoice version required') });

const percentage = z.number().min(0.01).max(100).multipleOf(0.01);
const discountFields = {
  code: z
    .string()
    .max(40)
    .regex(/^\s*[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}\s*$/)
    .trim()
    .toUpperCase(),
  // Existing API clients can submit a decimal string, including leading zeroes.
  percentage: z
    .union([
      percentage,
      z.string().regex(/^(?!0+(?:\.0+)?$)(?:100(?:\.0{1,2})?|0?\d{1,2}(?:\.\d{1,2})?)$/),
    ])
    .transform(Number),
  tickets: z.array(z.string().regex(/^(?!crew$)[a-z][a-z0-9_]{0,39}$/)).min(1),
  active: z.boolean().optional(),
};
export const DiscountCreate = z.object({
  maxUses: z.int().min(1).max(2147483647),
  ...discountFields,
});
export const DiscountUpdate = z.object({ ...discountFields, maxUses: z.never().optional() });
export const DiscountRecord = z.looseObject({
  id: Identifier,
  code: z.string(),
  percentage: z.number(),
  active: z.boolean(),
  max_uses: z.int().nullable(),
  deleted_at: z.string().nullable(),
});
export const Discount = DiscountRecord.extend({
  tickets: z.array(z.string()),
  usage_count: z.int(),
});
export const DiscountList = z.object({ discounts: z.array(Discount) });
export const DiscountUse = z.looseObject({
  order_id: Identifier,
  email: z.string(),
  buyer_name: z.string(),
  paid_at: z.string(),
  discount_percentage: z.number(),
  discount_amount: z.int(),
  currency: z.string(),
  status: z.string(),
});
export const DiscountUses = z.object({ uses: z.array(DiscountUse) });
export const DiscountDeleted = z.object({ deleted: z.boolean() });

const sponsorCurrency = z.enum(['JPY', 'USD', 'EUR']);
const sponsorSlug = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/);
const nonblank = (max) => z.string().max(max).regex(/\S/).trim();
export const SponsorCreate = z.object({
  name: nonblank(200),
  slug: sponsorSlug,
  amount: z.int().min(50).max(99999999),
  currency: z
    .string()
    .regex(/^[Jj][Pp][Yy]$|^[Uu][Ss][Dd]$|^[Ee][Uu][Rr]$/)
    .toUpperCase(),
  perks: z.array(nonblank(300)).max(30),
  contactEmail: z
    .union([
      z.literal(''),
      z
        .string()
        .max(254)
        .regex(/^\s*[^\s@]+@[^\s@]+\.[^\s@]+\s*$/)
        .trim()
        .toLowerCase(),
    ])
    .nullish(),
  requestKey: Identifier.toLowerCase(),
});
export const SponsorUpdate = SponsorCreate.extend(InvoiceVersion.shape);
export const StaffInvoice = z.looseObject({
  id: Identifier,
  request_key: Identifier,
  version: z.int(),
  name: z.string(),
  slug: sponsorSlug,
  amount: z.int(),
  currency: sponsorCurrency,
  perks: z.array(z.string()),
  status: z.enum(['pending', 'processing', 'paid', 'needs_review']),
  contact_email: z.string().nullable(),
  created_at: z.string(),
  paid_at: z.string().nullable(),
});
export const ListedInvoice = StaffInvoice.extend({
  view_count: z.int(),
  checkout_locked: z.boolean(),
  checkout_expires_at: z.string().nullable().optional(),
});
export const InvoiceList = z.object({ sponsors: z.array(ListedInvoice) });
export const InvoiceView = z.object({
  viewed_at: z.string(),
  city: z.string().nullable(),
  country: z.string().nullable(),
});
export const InvoiceViews = z.object({ views: z.array(InvoiceView) });
export const InvoiceDeleted = z.strictObject({});

export const StaffTicketAction = z.object({
  action: z.enum(['assign', 'reassign', 'revoke', 'resend', 'transfer', 'void', 'change_org']),
  id: Identifier,
  reason: z.string().trim().min(1).max(1000),
  email: z.email().max(254).optional(),
  override: z.boolean().optional(),
  orgId: Identifier.optional(),
  requestKey: Identifier,
});
export const TicketConfig = z.object({
  reason: z.string().trim().min(1).max(1000),
  requestKey: Identifier,
  enable: z.boolean(),
  salesOpen: z.iso.datetime({ offset: true }),
  salesClose: z.iso.datetime({ offset: true }),
  deadline: z.iso.datetime({ offset: true }),
  closesAt: z.iso.datetime({ offset: true }),
  termsVersion: z.string().trim().min(1),
  sharingVersion: z.string().trim().min(1),
  types: z.array(
    z.object({
      id: Identifier,
      capacity: z.int().nonnegative(),
      orgTypes: z.array(z.enum(['STARTUP', 'INVESTOR_FIRM', 'ANGEL'])),
      transferPolicy: z.enum(['SAME_ORG_ONLY', 'NONE', 'ANY']),
      maxPerOrg: z.int().positive().nullable().optional(),
    }),
  ),
});
export const TicketSettings = z.object({
  event: z.looseObject({}),
  types: z.array(z.looseObject({})),
});
export const TicketSaved = z.object({ saved: z.boolean() });

export const StaffOrganization = z.object({
  operation: z.enum([
    'mine',
    'lookup',
    'detail',
    'profile',
    'merge',
    'suspend',
    'promote',
    'demote',
    'remove',
    'restore',
  ]),
  id: Identifier.optional(),
  member: Identifier.optional(),
  target: Identifier.optional(),
  answers: z.record(z.string(), z.unknown()).optional(),
  reason: z.string().trim().max(1000).optional(),
  requestKey: Identifier.optional(),
});
export const OrganizationResult = z.union([z.looseObject({}), z.array(z.looseObject({}))]);

export const PaymentReviews = z.array(
  z.object({
    id: Identifier,
    email: z.string(),
    amount: z.int(),
    currency: z.string(),
    paidAt: z.string(),
  }),
);
