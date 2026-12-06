import { SponsorCreate, SponsorUpdate } from '../../contracts/http.js';
import { HttpError } from './core.js';

export function sponsorInput(input, { updating = false } = {}) {
  const result = (updating ? SponsorUpdate : SponsorCreate).safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    const currency = typeof input?.currency === 'string' ? input.currency.toUpperCase() : '';
    if (
      issue.path[0] === 'amount' &&
      issue.code === 'too_small' &&
      input.amount > 0 &&
      Number.isInteger(input.amount) &&
      ['JPY', 'USD', 'EUR'].includes(currency)
    ) {
      const minimum = issue.minimum;
      const formatted = new Intl.NumberFormat('en', { style: 'currency', currency }).format(
        currency === 'JPY' ? minimum : minimum / 100,
      );
      throw new HttpError(400, `Enter at least ${formatted} ${currency} for a sponsor invoice`);
    }
    throw new HttpError(400, `Invalid sponsor invoice field: ${issue.path.join('.') || 'invoice'}`);
  }
  return { ...result.data, contactEmail: result.data.contactEmail || null };
}
