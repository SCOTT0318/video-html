import { createReadStream, createWriteStream } from 'node:fs';
import { link, lstat, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { materialContentType, parseMaterialPath } from '../lib/materials.js';

const MATERIALS_PATH = '/api/materials';
const CATEGORIES = ['audio', 'video', 'common'];
const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;
const LOOPBACK_ADDRESS = /^(?:(?:::ffff:)?127\.0\.0\.1|::1)$/i;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(value));
}

function readPath(pathname) {
  const material = parseMaterialPath(pathname);
  if (!material) throw new RequestError(400, '파일 경로를 확인해 주세요.');
  return material;
}

function fileLocation(storage, material) {
  return join(storage, material.category, material.id, material.name);
}

async function listDirectory(path) {
  try {
    return await readdir(path, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function listMaterials(storage) {
  const files = [];
  for (const category of CATEGORIES) {
    const parent = join(storage, category);
    for (const group of await listDirectory(parent)) {
      if (!group.isDirectory()) continue;
      for (const entry of await listDirectory(join(parent, group.name))) {
        if (!entry.isFile()) continue;
        const material = parseMaterialPath(`materials/${category}/${group.name}/${entry.name.normalize('NFC')}`);
        if (!material) continue;
        const file = await lstat(fileLocation(storage, material));
        files.push({
          pathname: material.pathname,
          name: material.name,
          category,
          size: file.size,
          uploadedAt: file.mtime.toISOString(),
        });
      }
    }
  }
  return files.sort((first, second) => second.uploadedAt.localeCompare(first.uploadedAt));
}

async function upload(storage, material, request) {
  await mkdir(storage, { recursive: true });
  const temporaryDirectory = await mkdtemp(join(storage, '.incoming-'));
  const temporaryFile = join(temporaryDirectory, 'upload');
  try {
    await pipeline(request, createWriteStream(temporaryFile, { flags: 'wx' }));
    if (!request.complete) throw new RequestError(400, '파일 전송이 끝나지 않았습니다.');
    const destination = fileLocation(storage, material);
    await mkdir(join(storage, material.category, material.id), { recursive: true });
    try {
      await link(temporaryFile, destination);
    } catch (error) {
      if (error.code === 'EEXIST') throw new RequestError(409, '같은 경로에 파일이 이미 있습니다.');
      throw error;
    }
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 16 * 1024) {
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

async function existingFile(storage, material) {
  const path = fileLocation(storage, material);
  const info = await lstat(path);
  if (!info.isFile()) throw new RequestError(404, '파일을 찾을 수 없습니다.');
  return { path, size: info.size };
}

function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || size === 0 || (!match[1] && !match[2])) return null;

  const first = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const last = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 0 || last < first) return null;
  return { start: first, end: last };
}

function contentDisposition(name, attachment) {
  const encoded = encodeURIComponent(name).replace(/['()*]/g, character => '%' + character.charCodeAt(0).toString(16));
  const fallback = name.replace(/[^a-zA-Z0-9._ -]/g, '_');
  return (attachment ? 'attachment' : 'inline') + `; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

async function serve(storage, material, request, response, download) {
  const { path, size } = await existingFile(storage, material);
  const contentType = materialContentType(material.name);
  const media = contentType.startsWith('audio/') || contentType.startsWith('video/');
  const headers = {
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'Content-Type': contentType,
    'Content-Disposition': contentDisposition(material.name, download || !media),
    'X-Content-Type-Options': 'nosniff',
  };
  let range;
  if (request.headers.range) {
    range = byteRange(request.headers.range, size);
    if (!range) {
      response.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` });
      response.end();
      return;
    }
    headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`;
  }
  headers['Content-Length'] = range ? range.end - range.start + 1 : size;
  response.writeHead(range ? 206 : 200, headers);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  await pipeline(createReadStream(path, range), response);
}

export function localMaterials(rootDirectory) {
  const storage = join(rootDirectory, '.local-materials');
  return async (request, response, next) => {
    const url = new URL(request.url, 'http://vite.local');
    if (url.pathname !== MATERIALS_PATH) return next();
    if (!LOOPBACK_HOST.test(request.headers.host || '') || !LOOPBACK_ADDRESS.test(request.socket.remoteAddress || '')) {
      return json(response, 403, { error: '로컬 자료는 이 컴퓨터에서만 열 수 있습니다.' });
    }

    try {
      const pathname = url.searchParams.get('pathname');
      if (request.method === 'GET' && !pathname) {
        json(response, 200, { storage: 'local', files: await listMaterials(storage), cursor: null });
      } else if (request.method === 'GET' || request.method === 'HEAD') {
        await serve(storage, readPath(pathname), request, response, url.searchParams.get('download') === '1');
      } else if (request.method === 'PUT') {
        const material = readPath(pathname);
        await upload(storage, material, request);
        json(response, 201, { pathname: material.pathname });
      } else if (request.method === 'POST') {
        const data = await readJson(request);
        if (data?.action !== 'read') throw new RequestError(400, '지원하는 자료 요청이 아닙니다.');
        const material = readPath(data.pathname);
        await existingFile(storage, material);
        const query = new URLSearchParams({ pathname: material.pathname });
        if (data.download) query.set('download', '1');
        json(response, 200, { url: MATERIALS_PATH + '?' + query });
      } else {
        response.setHeader('Allow', 'GET, HEAD, POST, PUT');
        json(response, 405, { error: '지원하는 요청 방식이 아닙니다.' });
      }
    } catch (error) {
      if (response.destroyed) return;
      if (response.headersSent) {
        response.destroy();
        return;
      }
      if (error instanceof RequestError) return json(response, error.status, { error: error.message });
      if (error.code === 'ENOENT') return json(response, 404, { error: '파일을 찾을 수 없습니다.' });
      console.error('Local material storage error:', error);
      json(response, 500, { error: '로컬 자료를 처리하지 못했습니다.' });
    }
  };
}
