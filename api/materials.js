import { createHash, timingSafeEqual } from 'node:crypto';
import { getDownloadUrl, issueSignedToken, list, presignUrl } from '@vercel/blob';
import { handleUpload } from '@vercel/blob/client';
import { MATERIAL_PREFIX, materialContentType, parseMaterialPath } from '../lib/materials.js';

const responseHeaders = { 'Cache-Control': 'private, no-store' };
const uploadTokenRequest = 'blob.generate-client-token';
const uploadCallback = 'blob.upload-completed';

function json(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { ...responseHeaders, ...headers } });
}

function matchesCode(request, accessCode) {
  const received = request.headers.get('authorization');
  if (!received?.startsWith('Bearer ')) return false;
  const hash = (value) => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(received.slice('Bearer '.length)), hash(accessCode));
}

async function listMaterials(request, token) {
  const cursor = new URL(request.url).searchParams.get('cursor') || undefined;
  const result = await list({ token, prefix: MATERIAL_PREFIX, limit: 100, cursor });
  const files = [];
  for (const blob of result.blobs) {
    const material = parseMaterialPath(blob.pathname);
    if (material) {
      const { pathname, name, category } = material;
      files.push({ pathname, name, category, size: blob.size, uploadedAt: blob.uploadedAt });
    }
  }
  return json({ storage: 'blob', files, cursor: result.hasMore ? result.cursor : null });
}

async function materialUrl(body, token) {
  const material = parseMaterialPath(body.pathname);
  if (!material) return json({ error: '요청한 파일 경로를 확인해 주세요.' }, 400);

  const expiresAt = Date.now() + 60 * 60 * 1000;
  const { pathname } = material;
  const signedToken = await issueSignedToken({
    token,
    pathname,
    operations: ['get'],
    validUntil: expiresAt,
  });
  const { presignedUrl } = await presignUrl(signedToken, {
    pathname,
    operation: 'get',
    access: 'private',
    validUntil: expiresAt,
  });
  return json({ url: body.download === true ? getDownloadUrl(presignedUrl) : presignedUrl });
}

async function uploadProtocol(request, body, token) {
  const material = body.type === uploadTokenRequest && parseMaterialPath(body.payload?.pathname);
  if (body.type === uploadTokenRequest && !material) {
    return json({ error: '올릴 파일 경로를 확인해 주세요.' }, 400);
  }

  try {
    const result = await handleUpload({
      request,
      body,
      token,
      onBeforeGenerateToken: () => ({
        addRandomSuffix: false,
        allowOverwrite: false,
        allowedContentTypes: [materialContentType(material.name)],
      }),
    });
    return json(result);
  } catch {
    if (body.type === uploadCallback) return json({ error: '업로드 알림을 검증하지 못했습니다.' }, 401);
    return json({ error: '업로드 권한을 발급하지 못했습니다.' }, 502);
  }
}

async function handleMaterials(request) {
  if (request.method !== 'GET' && request.method !== 'POST') {
    return json({ error: '지원하지 않는 요청입니다.' }, 405, { Allow: 'GET, POST' });
  }

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const accessCode = process.env.MEETING_ACCESS_CODE;
  if (!token || !accessCode) {
    return json({ error: 'Vercel의 자료 저장소와 접속 코드를 먼저 설정해 주세요.' }, 503);
  }

  const authorized = matchesCode(request, accessCode);
  const maybeUploadCallback = request.method === 'POST' && request.headers.has('x-vercel-signature');
  if (!authorized && !maybeUploadCallback) return json({ error: '자료 접속 코드를 확인해 주세요.' }, 401);

  try {
    if (request.method === 'GET') return await listMaterials(request, token);

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: '요청 내용을 읽을 수 없습니다.' }, 400);
    }
    if (!body || typeof body !== 'object') return json({ error: '요청 내용을 확인해 주세요.' }, 400);

    if (maybeUploadCallback && body.type === uploadCallback) {
      return await uploadProtocol(request, body, token);
    }
    if (!authorized) return json({ error: '자료 접속 코드를 확인해 주세요.' }, 401);
    if (body.type === uploadTokenRequest) return await uploadProtocol(request, body, token);
    if (body.action === 'read') return await materialUrl(body, token);
    return json({ error: '지원하지 않는 요청입니다.' }, 400);
  } catch {
    return json({ error: '자료 저장소에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 502);
  }
}

export default { fetch: handleMaterials };
