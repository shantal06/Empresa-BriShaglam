import { isIP } from 'node:net';

export function requestAddress(req, onVercel = Boolean(process.env.VERCEL)) {
  const forwarded = req.headers['x-forwarded-for'];
  if (onVercel && typeof forwarded === 'string') {
    const address = forwarded.split(',')[0].trim();
    if (isIP(address)) return address;
  }
  return req.socket?.remoteAddress || 'unknown';
}
