import { createHash, timingSafeEqual } from 'node:crypto';

const noStore = { 'Cache-Control': 'private, no-store' };

export function json(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { ...noStore, ...headers } });
}

export function matchesCode(request, accessCode) {
  const received = request.headers.get('authorization');
  if (!received?.startsWith('Bearer ')) return false;
  const hash = (value) => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(received.slice('Bearer '.length)), hash(accessCode));
}
