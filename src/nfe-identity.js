import { createHmac } from 'node:crypto';

export const protectedIdentityPattern = '^hmac-v1:[0-9a-f]{64}$';

export function protectNfeIdentity(identity) {
  const key = process.env.NFE_IDENTITY_HMAC_KEY;
  if (!/^[0-9a-f]{64}$/i.test(key ?? '')) {
    throw new Error('Configure NFE_IDENTITY_HMAC_KEY com 32 bytes em hexadecimal.');
  }
  return 'hmac-v1:' + createHmac('sha256', Buffer.from(key, 'hex')).update(identity).digest('hex');
}
