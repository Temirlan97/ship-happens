import { describe, it, expect } from 'vitest';
import { isAuthorized } from '../../../functions/v2/_shared/adminAuth.js';

function req(headerValue) {
  return { headers: { get: (name) => (name === 'X-Admin-Password' ? headerValue : null) } };
}

describe('isAuthorized', () => {
  it('authorizes when the header exactly matches env.ADMIN_PASSWORD_V2', async () => {
    expect(await isAuthorized(req('secret123'), { ADMIN_PASSWORD_V2: 'secret123' })).toBe(true);
  });

  it('rejects a wrong password', async () => {
    expect(await isAuthorized(req('wrong'), { ADMIN_PASSWORD_V2: 'secret123' })).toBe(false);
  });

  it('rejects a missing header', async () => {
    expect(await isAuthorized(req(null), { ADMIN_PASSWORD_V2: 'secret123' })).toBe(false);
  });

  it('rejects when ADMIN_PASSWORD_V2 is not configured, even with a matching-looking header', async () => {
    expect(await isAuthorized(req(''), { ADMIN_PASSWORD_V2: '' })).toBe(false);
    expect(await isAuthorized(req(undefined), {})).toBe(false);
  });
});
