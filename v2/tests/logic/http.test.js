// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { networkOf, hashIp, int, json, readBody } from '../../../functions/v2/_shared/http.js';

describe('http helpers', () => {
  it('networkOf keeps IPv4 whole and cuts IPv6 to its /64, however it is written', () => {
    expect(networkOf('1.2.3.4')).toBe('1.2.3.4');
    for (const ip of ['2001:db8:0:7::1', '2001:0DB8:0000:0007:1:2:3:4', '2001:db8::7:0:0:0:9']) expect(networkOf(ip)).toBe('2001:db8:0:7');
    expect(networkOf('::1')).toBe('0:0:0:0');
  });
  it('hashIp depends on the secret and passes a missing address through', async () => {
    const a = await hashIp('1.2.3.4', { ADMIN_PASSWORD_V2: 'a' });
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashIp('1.2.3.4', { IP_HASH_SECRET: 'b', ADMIN_PASSWORD_V2: 'a' })).not.toBe(a);
    expect(await hashIp('1.2.3.4', {})).not.toBe(a);
    expect(await hashIp(null, {})).toBe(null);
  });
  it('int only lets storable whole numbers through', () => {
    expect([1.6, '5', NaN, Infinity, 1e300, {}, null, undefined].map(int)).toEqual([2, null, null, null, null, null, null, null]);
  });
  it('answers are never cached, bodies are optional', async () => {
    expect(json({}).headers.get('cache-control')).toBe('no-store');
    expect(await readBody(new Request('https://x.test'))).toBe(null);
  });
});
