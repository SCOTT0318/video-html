import { upload } from "@vercel/blob/client";
import { createMaterialPath, materialContentType } from "../lib/materials.js";

const route = "/api/materials";
const labels = { audio: "음향", video: "영상", common: "공통" };
const sizeFormat = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 });
const dateFormat = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "medium",
  timeZone: "Asia/Seoul"
});

const status = document.querySelector("#materials-status");
const unlockForm = document.querySelector("#materials-unlock");
const codeInput = document.querySelector("#materials-code");
const library = document.querySelector("#materials-library");
const reloadButton = document.querySelector("#reload-materials");
const moreButton = document.querySelector("#more-materials");
const uploadForm = document.querySelector("#upload-materials");
const fileInput = document.querySelector("#pick-files");
const uploadButton = document.querySelector("#upload-button");
const progress = document.querySelector("#upload-progress");
const list = document.querySelector("#file-list");

let accessCode = "";
let storage;
let cursor;
let pending = [];
const materials = new Map();

export function authHeaders() {
  return accessCode ? { Authorization: "Bearer " + accessCode } : {};
}

function apiUrl(parameters) {
  const query = new URLSearchParams(parameters).toString();
  return query ? route + "?" + query : route;
}

async function requestJson(parameters, body) {
  const options = { cache: "no-store", headers: authHeaders() };
  if (body) {
    options.method = "POST";
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(apiUrl(parameters), options);
  const data = response.headers.get("content-type")?.includes("application/json") ? await response.json() : null;
  if (!response.ok || !data) {
    const error = new Error(data?.error || "자료실에 연결할 수 없습니다.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function lockLibrary(message) {
  accessCode = "";
  storage = undefined;
  materials.clear();
  list.replaceChildren();
  library.hidden = true;
  reloadButton.hidden = true;
  unlockForm.hidden = false;
  status.textContent = message;
}

export function promptMaterialsAccess() {
  lockLibrary("자료실 접속 코드를 입력하세요.");
  codeInput.focus();
}

function handleFailure(error, fallback) {
  if (error.status === 401) {
    lockLibrary("자료실 접속 코드를 입력하세요.");
  } else {
    status.textContent = error.message || fallback;
  }
}

function formatSize(size) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    unit += 1;
    size /= 1024;
  }
  return sizeFormat.format(size) + " " + units[unit];
}

async function requestRead(pathname, download) {
  return requestJson({}, { action: "read", pathname, download });
}

function downloadLink(url, filename) {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.referrerPolicy = "no-referrer";
  document.body.append(link);
  link.click();
  link.remove();
}

async function runFileAction(button, action) {
  button.disabled = true;
  try {
    await action();
  } catch (error) {
    handleFailure(error, "파일을 열 수 없습니다.");
  } finally {
    button.disabled = false;
  }
}

function materialRow(material) {
  const item = document.createElement("li");
  const row = document.createElement("div");
  row.className = "material-row";
  const details = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = material.name;
  const meta = document.createElement("p");
  meta.className = "hint";
  meta.textContent = [
    labels[material.category], formatSize(material.size), dateFormat.format(new Date(material.uploadedAt))
  ].join(" · ");
  details.append(name, meta);

  const actions = document.createElement("div");
  actions.className = "material-actions";
  const download = document.createElement("button");
  download.type = "button";
  download.textContent = "다운로드";
  download.setAttribute("aria-label", material.name + " 다운로드");
  download.addEventListener("click", () => runFileAction(download, async () => {
    const { url } = await requestRead(material.pathname, true);
    downloadLink(url, material.name);
  }));

  if (material.category === "audio" || material.category === "video") {
    const preview = document.createElement("button");
    preview.type = "button";
    preview.textContent = "미리보기";
    preview.setAttribute("aria-label", material.name + " 미리보기");
    preview.setAttribute("aria-expanded", "false");
    let player;
    preview.addEventListener("click", () => runFileAction(preview, async () => {
      if (player) {
        player.remove();
        player = undefined;
        preview.textContent = "미리보기";
        preview.setAttribute("aria-label", material.name + " 미리보기");
        preview.setAttribute("aria-expanded", "false");
        return;
      }
      const { url } = await requestRead(material.pathname, false);
      if (!item.isConnected) return;
      player = document.createElement(material.category);
      player.controls = true;
      player.preload = "metadata";
      if (material.category === "video") player.playsInline = true;
      player.setAttribute("aria-label", material.name + " 재생");
      player.addEventListener("error", () => {
        status.textContent = "이 파일은 브라우저에서 재생할 수 없습니다. 원본 파일을 다운로드할 수 있습니다.";
      });
      player.src = url;
      item.append(player);
      preview.textContent = "닫기";
      preview.setAttribute("aria-label", material.name + " 미리보기 닫기");
      preview.setAttribute("aria-expanded", "true");
    }));
    actions.append(preview);
  }
  actions.append(download);
  row.append(details, actions);
  item.append(row);
  return item;
}

async function loadMaterials(nextCursor) {
  const data = await requestJson(nextCursor ? { cursor: nextCursor } : {});
  storage = data.storage;
  cursor = data.cursor;
  if (!nextCursor) materials.clear();
  for (const material of data.files) materials.set(material.pathname, material);
  const rows = [...materials.values()].sort((left, right) => Date.parse(right.uploadedAt) - Date.parse(left.uploadedAt));
  list.replaceChildren(...rows.map(materialRow));
  unlockForm.hidden = true;
  library.hidden = false;
  reloadButton.hidden = false;
  moreButton.hidden = !cursor;
  return rows.length;
}

async function refreshMaterials(nextCursor) {
  reloadButton.disabled = true;
  moreButton.disabled = true;
  try {
    const count = await loadMaterials(nextCursor);
    status.textContent = count
      ? "등록된 자료 " + count + "개" + (storage === "local" ? " · 이 컴퓨터에 저장" : "")
      : "등록된 자료가 없습니다." + (storage === "local" ? " 올린 파일은 이 컴퓨터에 저장됩니다." : "");
  } catch (error) {
    handleFailure(error, "자료 목록을 불러오지 못했습니다.");
    if (error.status !== 401) reloadButton.hidden = false;
  } finally {
    reloadButton.disabled = false;
    moreButton.disabled = false;
  }
}

function uploadLocally(pathname, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", apiUrl({ pathname }));
    xhr.setRequestHeader("Content-Type", materialContentType(file.name));
    xhr.upload.addEventListener("progress", event => {
      if (event.lengthComputable) onProgress(100 * event.loaded / event.total);
    });
    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(xhr.status === 409 ? "이 파일은 이미 올렸습니다." : "파일을 저장하지 못했습니다."));
      }
    });
    xhr.addEventListener("error", () => reject(new Error("파일 업로드 중 연결이 끊겼습니다.")));
    xhr.send(file);
  });
}

unlockForm.addEventListener("submit", async event => {
  event.preventDefault();
  const button = unlockForm.querySelector("button");
  button.disabled = true;
  accessCode = codeInput.value.trim();
  try {
    const count = await loadMaterials();
    codeInput.value = "";
    status.textContent = count ? "등록된 자료 " + count + "개" : "등록된 자료가 없습니다.";
  } catch (error) {
    if (error.status === 401) lockLibrary("접속 코드가 일치하지 않습니다.");
    else handleFailure(error, "자료실을 열지 못했습니다.");
  } finally {
    button.disabled = false;
  }
});

reloadButton.addEventListener("click", () => refreshMaterials());
moreButton.addEventListener("click", () => refreshMaterials(cursor));

fileInput.addEventListener("change", () => {
  pending = [...fileInput.files].map(file => ({ file, pathname: createMaterialPath(file.name) }));
  uploadButton.disabled = pending.length === 0;
  uploadButton.textContent = "업로드";
});

uploadForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!storage || !pending.length || uploadButton.disabled) return;
  const batch = pending;
  const failures = [];
  uploadButton.disabled = true;
  fileInput.disabled = true;
  reloadButton.disabled = true;
  moreButton.disabled = true;
  progress.hidden = false;
  progress.value = 0;

  for (const [index, entry] of batch.entries()) {
    const { file, pathname } = entry;
    status.textContent = file.name + " 업로드 중 (" + (index + 1) + "/" + batch.length + ")";
    const track = percentage => { progress.value = (100 * index + percentage) / batch.length; };
    try {
      if (storage === "local") {
        await uploadLocally(pathname, file, track);
      } else {
        await upload(pathname, file, {
          access: "private",
          handleUploadUrl: route,
          contentType: materialContentType(file.name),
          headers: authHeaders(),
          multipart: file.size > 10 * 1024 * 1024,
          onUploadProgress: ({ percentage }) => track(percentage)
        });
      }
    } catch {
      failures.push(entry);
    }
    progress.value = 100 * (index + 1) / batch.length;
  }

  pending = failures;
  fileInput.value = "";
  const completed = batch.length - failures.length;
  try {
    await loadMaterials();
    pending = failures.filter(failure => !materials.has(failure.pathname));
    const recorded = batch.length - pending.length;
    const firstFailure = pending[0];
    status.textContent = firstFailure
      ? "업로드 완료 " + recorded + "개 · 실패 " + pending.length + "개 (" + firstFailure.file.name + "). 다시 시도할 수 있습니다."
      : "파일 " + recorded + "개를 업로드했습니다.";
  } catch (error) {
    if (error.status === 401) handleFailure(error);
    else status.textContent = "업로드 완료 " + completed + "개 · 실패 " + failures.length + "개. 자료 목록을 새로고침하세요.";
  } finally {
    progress.hidden = true;
    fileInput.disabled = false;
    reloadButton.disabled = false;
    moreButton.disabled = false;
    uploadButton.disabled = pending.length === 0;
    uploadButton.textContent = pending.length ? "실패한 파일 다시 올리기" : "업로드";
  }
});

refreshMaterials();
