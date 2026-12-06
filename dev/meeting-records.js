import { link, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  createMeetingRecord, isMeetingRecordId, MAX_MEETING_RECORD_BYTES, meetingRecordFilename,
  meetingRecordIdFromFilename, newestMeetingRecords, parseMeetingRecordInput, sameMeetingRecordData,
} from '../lib/meeting-records.js';
import { isLoopbackRequest, json, readJson, RequestError } from './local-http.js';

const route = '/api/meeting-records';

async function listRecords(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }

  const records = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const id = meetingRecordIdFromFilename(entry.name);
    if (!id) continue;
    const details = await stat(join(directory, entry.name));
    records.push({ id, savedAt: details.mtime.toISOString() });
  }
  return newestMeetingRecords(records);
}

async function loadRecord(directory, id) {
  try {
    return JSON.parse(await readFile(join(directory, meetingRecordFilename(id)), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function saveRecord(directory, input) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const scratch = await mkdtemp(join(directory, '.incoming-'));
  const temporaryFile = join(scratch, 'snapshot.json');
  const record = createMeetingRecord(input);

  try {
    await writeFile(temporaryFile, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
    try {
      // Linking a complete file publishes the record atomically without overwriting.
      await link(temporaryFile, join(directory, meetingRecordFilename(record.id)));
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const existing = await loadRecord(directory, record.id);
      if (!existing || !sameMeetingRecordData(existing, record)) {
        throw new RequestError(409, '이미 저장된 기록과 내용이 다릅니다. 다시 저장해 주세요.');
      }
      return { record: existing, created: false };
    }
    return { record, created: true };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

export function localMeetingRecords(rootDirectory) {
  const directory = join(rootDirectory, '.local-materials', 'meeting-records');

  return async (request, response, next) => {
    const url = new URL(request.url, 'http://vite.local');
    if (url.pathname !== route) return next();
    if (!isLoopbackRequest(request)) {
      return json(response, 403, { error: '로컬 회의록은 이 컴퓨터에서만 열 수 있습니다.' });
    }

    try {
      if (request.method === 'GET') {
        const id = url.searchParams.get('id');
        if (id === null) {
          return json(response, 200, { records: await listRecords(directory), storage: 'local' });
        }
        if (!isMeetingRecordId(id)) throw new RequestError(400, '회의록 기록 번호를 확인해 주세요.');
        const record = await loadRecord(directory, id);
        if (!record) throw new RequestError(404, '저장한 회의록을 찾을 수 없습니다.');
        return json(response, 200, record);
      }

      if (request.method !== 'POST') {
        response.setHeader('Allow', 'GET, POST');
        return json(response, 405, { error: '지원하지 않는 요청입니다.' });
      }
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) {
        throw new RequestError(415, '회의록 요청 형식을 확인해 주세요.');
      }
      const input = parseMeetingRecordInput(await readJson(request, MAX_MEETING_RECORD_BYTES));
      if (!input) throw new RequestError(400, '회의록 입력 내용을 확인해 주세요.');
      const saved = await saveRecord(directory, input);
      return json(response, saved.created ? 201 : 200, saved.record);
    } catch (error) {
      if (response.destroyed) return;
      if (response.headersSent) {
        response.destroy();
        return;
      }
      if (error instanceof RequestError) return json(response, error.status, { error: error.message });
      console.error('Local meeting record storage error:', error);
      return json(response, 500, { error: '로컬 회의록 저장소를 열지 못했습니다.' });
    }
  };
}
