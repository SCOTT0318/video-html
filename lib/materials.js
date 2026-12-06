export const MATERIAL_PREFIX = "materials/";

const mediaTypes = new Map([
  ["mp3", "audio/mpeg"], ["wav", "audio/wav"], ["wave", "audio/wav"],
  ["m4a", "audio/mp4"], ["aac", "audio/aac"], ["flac", "audio/flac"],
  ["ogg", "audio/ogg"], ["oga", "audio/ogg"], ["opus", "audio/ogg"],
  ["aiff", "audio/aiff"], ["aif", "audio/aiff"], ["wma", "audio/x-ms-wma"],
  ["mp4", "video/mp4"], ["m4v", "video/mp4"], ["mov", "video/quicktime"],
  ["webm", "video/webm"], ["ogv", "video/ogg"], ["mkv", "video/x-matroska"],
  ["avi", "video/x-msvideo"], ["mpeg", "video/mpeg"], ["mpg", "video/mpeg"],
  ["3gp", "video/3gpp"], ["wmv", "video/x-ms-wmv"], ["ts", "video/mp2t"], ["mts", "video/mp2t"]
]);
const invalidNameCharacters = /[\\/:*?"<>|#%\u0000-\u001f\u007f]/u;
const filenameSubstitutions = new RegExp(invalidNameCharacters.source, "gu");
const filenameMaxBytes = 240;
const encoder = new TextEncoder();
const materialId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function materialContentType(name) {
  const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return name.includes(".") ? mediaTypes.get(extension) || "application/octet-stream" : "application/octet-stream";
}

function categoryForName(name) {
  const mime = materialContentType(name);
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  return "common";
}

function utf8Prefix(value, byteLimit) {
  let result = "";
  for (const character of value) {
    byteLimit -= encoder.encode(character).length;
    if (byteLimit < 0) break;
    result += character;
  }
  return result;
}

export function createMaterialPath(filename) {
  const cleaned = filename.normalize("NFC").replace(filenameSubstitutions, "_").trim();
  const extensionAt = cleaned.lastIndexOf(".");
  const extension = extensionAt > 0 ? utf8Prefix(cleaned.slice(extensionAt), 24) : "";
  const stem = extensionAt > 0 ? cleaned.slice(0, extensionAt) : cleaned;
  const shortStem = utf8Prefix(stem, filenameMaxBytes - encoder.encode(extension).length);
  const name = (shortStem + extension).trim().replace(/^\.+$/, "") || "파일";
  return MATERIAL_PREFIX + categoryForName(name) + "/" + crypto.randomUUID() + "/" + name;
}

export function parseMaterialPath(pathname) {
  if (typeof pathname !== "string" || !pathname.startsWith(MATERIAL_PREFIX)) return null;
  const parts = pathname.slice(MATERIAL_PREFIX.length).split("/");
  if (parts.length !== 3) return null;
  const [category, id, name] = parts;
  if (!materialId.test(id) || !name || name !== name.trim() || /^\.+$/.test(name) ||
      encoder.encode(name).length > filenameMaxBytes || name !== name.normalize("NFC") || invalidNameCharacters.test(name) || category !== categoryForName(name)) return null;
  return { pathname, category, id, name };
}
