const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;
const LOOPBACK_ADDRESS = /^(?:(?:::ffff:)?127\.0\.0\.1|::1)$/i;

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function isLoopbackRequest(request) {
  return LOOPBACK_HOST.test(request.headers.host || '') && LOOPBACK_ADDRESS.test(request.socket.remoteAddress || '');
}

export function json(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(value));
}

export async function readJson(request, maximumBytes = 16 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maximumBytes) {
      request.resume();
      throw new RequestError(413, '요청 정보가 너무 큽니다.');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, '요청 형식을 확인해 주세요.');
  }
}
