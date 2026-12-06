export const MEETING_RECORD_PREFIX = 'meeting-records/';
export const MAX_MEETING_RECORD_BYTES = 4 * 1024 * 1024;

const recordIdPattern = /^\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fieldTypes = new Map([
  ['schedule-day', 'string'],
  ['schedule-start', 'string'],
  ['schedule-end', 'string'],
  ['schedule-memo', 'string'],
  ['agenda-text', 'string'],
  ['video-agenda', 'string'],
  ['audio-agenda', 'string'],
  ['discussion', 'string'],
  ['decisions', 'string'],
  ['actions', 'string'],
  ['pending', 'string'],
  ['mic', 'boolean'],
  ['playback', 'boolean'],
  ['sequence', 'boolean'],
  ['backup', 'boolean'],
]);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isMeetingRecordId(value) {
  return typeof value === 'string' && recordIdPattern.test(value);
}

export function parseMeetingRecordInput(value) {
  if (!isObject(value) || !isMeetingRecordId(value.id) || !isObject(value.data)) return null;
  const entries = Object.entries(value.data);
  if (entries.some(([field, entry]) => fieldTypes.get(field) !== typeof entry)) return null;

  // Give equivalent submissions the same representation for retry comparison.
  entries.sort(([left], [right]) => left.localeCompare(right));
  return { id: value.id, data: Object.fromEntries(entries) };
}

export function createMeetingRecord(input) {
  return { ...input, savedAt: new Date().toISOString() };
}

export function meetingRecordFilename(id) {
  return id + '.json';
}

export function meetingRecordIdFromFilename(filename) {
  if (!filename.endsWith('.json')) return null;
  const id = filename.slice(0, -5);
  return isMeetingRecordId(id) ? id : null;
}

export function sameMeetingRecordData(left, right) {
  return JSON.stringify(left.data) === JSON.stringify(right.data);
}

export function newestMeetingRecords(records) {
  return records.sort((left, right) => right.savedAt.localeCompare(left.savedAt) || right.id.localeCompare(left.id));
}
