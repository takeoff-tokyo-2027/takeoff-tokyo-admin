import { HttpError, uuid, text } from './core.js';
export function newTicketInput(data) {
  const code = text(data.code, 40, true).toLowerCase();
  if (!/^[a-z][a-z0-9_]{0,39}$/.test(code) || code === 'crew')
    throw new HttpError(
      400,
      'Use a public ticket code starting with a letter, followed by letters, numbers or underscores',
    );
  return { code, label: text(data.label, 120, true), requestKey: uuid(data.requestKey) };
}
