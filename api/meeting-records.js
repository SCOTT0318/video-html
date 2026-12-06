import { get, list, put } from '@vercel/blob';
import {
  createMeetingRecord, isMeetingRecordId, MAX_MEETING_RECORD_BYTES, meetingRecordFilename,
  meetingRecordIdFromFilename, MEETING_RECORD_PREFIX, newestMeetingRecords, parseMeetingRecordInput,
  sameMeetingRecordData,
} from '../lib/meeting-records.js';
import { json, matchesCode } from '../lib/server-http.js';

function recordPath(id) {
  return MEETING_RECORD_PREFIX + meetingRecordFilename(id);
}

async function listRecords(token) {
  const records = [];
  let cursor;
  do {
    const result = await list({ token, prefix: MEETING_RECORD_PREFIX, limit: 1000, cursor });
    for (const blob of result.blobs) {
      const id = meetingRecordIdFromFilename(blob.pathname.slice(MEETING_RECORD_PREFIX.length));
      if (id) records.push({ id, savedAt: new Date(blob.uploadedAt).toISOString() });
    }
    cursor = result.hasMore ? result.cursor : undefined;
  } while (cursor);

  return json({ records: newestMeetingRecords(records), storage: 'blob' });
}

async function loadRecord(token, id) {
  const result = await get(recordPath(id), { token, access: 'private', useCache: false });
  if (!result) return null;
  return new Response(result.stream).json();
}

async function saveRecord(token, input) {
  const record = createMeetingRecord(input);
  try {
    await put(recordPath(record.id), JSON.stringify(record), {
      token,
      access: 'private',
      contentType: 'application/json',
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    return json(record, 201);
  } catch (error) {
    // The same request may have succeeded before a transport failure.
    const existing = await loadRecord(token, record.id);
    if (!existing) throw error;
    if (sameMeetingRecordData(existing, record)) return json(existing);
    return json({ error: '이미 저장된 기록과 내용이 다릅니다. 다시 저장해 주세요.' }, 409);
  }
}

async function handleMeetingRecords(request) {
  if (request.method !== 'GET' && request.method !== 'POST') {
    return json({ error: '지원하지 않는 요청입니다.' }, 405, { Allow: 'GET, POST' });
  }

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const accessCode = process.env.MEETING_ACCESS_CODE;
  if (!token || !accessCode) {
    return json({ error: 'Vercel의 자료 저장소와 접속 코드를 먼저 설정해 주세요.' }, 503);
  }
  if (!matchesCode(request, accessCode)) return json({ error: '자료 접속 코드를 확인해 주세요.' }, 401);

  try {
    if (request.method === 'GET') {
      const id = new URL(request.url).searchParams.get('id');
      if (id === null) return await listRecords(token);
      if (!isMeetingRecordId(id)) return json({ error: '회의록 기록 번호를 확인해 주세요.' }, 400);
      const record = await loadRecord(token, id);
      return record ? json(record) : json({ error: '저장한 회의록을 찾을 수 없습니다.' }, 404);
    }

    if (Number(request.headers.get('content-length')) > MAX_MEETING_RECORD_BYTES) {
      return json({ error: '회의록이 너무 큽니다.' }, 413);
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: '회의록 내용을 읽을 수 없습니다.' }, 400);
    }
    const input = parseMeetingRecordInput(body);
    if (!input) return json({ error: '회의록 입력 내용을 확인해 주세요.' }, 400);
    if (Buffer.byteLength(JSON.stringify(input)) > MAX_MEETING_RECORD_BYTES) {
      return json({ error: '회의록이 너무 큽니다.' }, 413);
    }
    return await saveRecord(token, input);
  } catch {
    return json({ error: '회의록 저장소에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 502);
  }
}

export default { fetch: handleMeetingRecords };
