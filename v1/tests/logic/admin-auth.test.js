import { describe, it, expect } from 'vitest';
import { isAuthorized } from '../../../functions/v1/_shared/adminAuth.js';

function req(headerValue) {
  return { headers: { get: (name) => (name === 'X-Admin-Password' ? headerValue : null) } };
}

describe('isAuthorized', () => {
  it('authorizes when the header exactly matches env.ADMIN_PASSWORD', async () => {
    expect(await isAuthorized(req('secret123'), { ADMIN_PASSWORD: 'secret123' })).toBe(true);
  });

  it('rejects a wrong password', async () => {
    expect(await isAuthorized(req('wrong'), { ADMIN_PASSWORD: 'secret123' })).toBe(false);
  });

  it('rejects a missing header', async () => {
    expect(await isAuthorized(req(null), { ADMIN_PASSWORD: 'secret123' })).toBe(false);
  });

  it('rejects when ADMIN_PASSWORD is not configured, even with a matching-looking header', async () => {
    expect(await isAuthorized(req(''), { ADMIN_PASSWORD: '' })).toBe(false);
    expect(await isAuthorized(req(undefined), {})).toBe(false);
  });
});
