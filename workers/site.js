// @ts-check
import { onRequest } from '../functions/api/[[path]].js';
/**
 * @typedef {object} StaffBindings
 * @property {{ fetch(request: Request): Promise<Response> }} ASSETS
 * @property {'local' | 'staging' | 'production'} APP_ENV
 * @property {Pick<import('website-entry').TicketPricing, 'fetch'>} TICKET_PRICING
 * @property {Pick<import('website-entry').TicketEmail, 'wake'> | Pick<import('email-entry').TicketEmail, 'wake'>} [TICKET_EMAIL]
 */
export default {
  /**
   * @param {Request} request
   * @param {StaffBindings} env
   * @param {{ waitUntil(task: Promise<unknown>): void }} ctx
   */
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname.replace(/\/$/, '');
    if (path !== '/api' && !path.startsWith('/api/')) return env.ASSETS.fetch(request);
    const response = await onRequest({
      request,
      env,
      waitUntil: (/** @type {Promise<unknown>} */ task) => ctx.waitUntil(task),
    });
    if (
      response.ok &&
      request.method === 'POST' &&
      /^\/api\/admin\/tickets(?:\/[^/]+)?\/resend$/.test(path) &&
      env.TICKET_EMAIL
    )
      ctx.waitUntil(env.TICKET_EMAIL.wake(env.APP_ENV));
    return response;
  },
};
