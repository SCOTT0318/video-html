import { upload } from "@vercel/blob/client";
import { createMaterialPath, materialContentType, parseMaterialPath } from "../lib/materials.js";

const route = "/api/materials";
const labels = { audio: "음향", video: "영상" };
const sizeFormat = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 });
const dateFormat = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "medium",
  timeZone: "Asia/Seoul"
});

let accessCode = "";
let openAccess;

export function authHeaders() {
  return accessCode ? { Authorization: "Bearer " + accessCode } : {};
}

export function promptMaterialsAccess() {
  openAccess?.("자료실 접속 코드를 입력하세요.", true);
}

function apiUrl(parameters) {
  const query = new URLSearchParams(parameters).toString();
  return query ? route + "?" + query : route;
}

async function requestJson(parameters, body, signal) {
  const headers = authHeaders();
  const options = { cache: "no-store", headers, signal };
  if (body) {
    options.method = "POST";
    headers["Content-Type"] = "application/json";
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

function formatSize(size) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return sizeFormat.format(size) + " " + units[unit];
}

function formatDetails(material) {
  const date = new Date(material.uploadedAt);
  const details = [formatSize(material.size)];
  if (Number.isFinite(date.valueOf())) details.push(dateFormat.format(date));
  return details.join(" · ");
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
      // A retried request keeps the same unique pathname.
      if ((xhr.status >= 200 && xhr.status < 300) || xhr.status === 409) resolve();
      else reject(new Error("파일을 저장하지 못했습니다."));
    });
    xhr.addEventListener("error", () => reject(new Error("파일 업로드 중 연결이 끊겼습니다.")));
    xhr.send(file);
  });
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

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

function getPanel(category) {
  const root = document.querySelector('[data-media-panel="' + category + '"]');
  const panel = { category, rows: new Map(), pending: [] };
  for (const [key, selector] of Object.entries({
    library: "library",
    form: "upload-form",
    fileInput: "pick-files",
    uploadButton: "upload-button",
    progress: "upload-progress",
    reloadButton: "reload",
    moreButton: "more",
    status: "status",
    list: "file-list",
    player: "player",
    empty: "player-empty",
    details: "player-details",
    title: "player-title",
    meta: "player-meta",
    download: "player-download"
  })) {
    panel[key] = root.querySelector("[data-" + selector + "]");
  }
  return panel;
}

export function mountMaterials() {
  const access = document.querySelector("#materials-access");
  const unlockForm = document.querySelector("#materials-unlock");
  const codeInput = document.querySelector("#materials-code");
  const authStatus = document.querySelector("#materials-auth-status");
  const panels = { video: getPanel("video"), audio: getPanel("audio") };
  const materials = new Map();
  const previewUrls = new Map();
  let session = new AbortController();
  let active;
  let storage;
  let cursor;
  let loading;

  // Visible video cards request the first frame without playing the source.
  const thumbnails = new Map();
  const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting || active !== "video") continue;
      observer.unobserve(entry.target);
      const material = thumbnails.get(entry.target);
      thumbnails.delete(entry.target);
      if (material) void loadThumbnail(entry.target, material);
    }
  }, { rootMargin: "24px" }) : null;

  function requestRead(pathname, download) {
    return requestJson({}, { action: "read", pathname, download }, session.signal);
  }

  function previewUrl(pathname) {
    const cached = previewUrls.get(pathname);
    if (cached && Date.now() < cached.expires) return cached.url;
    const url = requestRead(pathname, false).then(data => data.url);
    previewUrls.set(pathname, { url, expires: Date.now() + 45 * 60 * 1000 });
    void url.catch(() => {
      if (previewUrls.get(pathname)?.url === url) previewUrls.delete(pathname);
    });
    return url;
  }

  async function loadThumbnail(frame, material) {
    try {
      const url = await previewUrl(material.pathname);
      if (!frame.isConnected || active !== "video") {
        if (frame.isConnected && observer) {
          thumbnails.set(frame, material);
          observer.observe(frame);
        }
        return;
      }
      const thumbnail = document.createElement("video");
      thumbnail.hidden = true;
      thumbnail.muted = true;
      thumbnail.playsInline = true;
      thumbnail.preload = "metadata";
      thumbnail.tabIndex = -1;
      thumbnail.setAttribute("aria-hidden", "true");
      thumbnail.addEventListener("loadeddata", () => { thumbnail.hidden = false; }, { once: true });
      thumbnail.addEventListener("error", () => thumbnail.remove(), { once: true });
      thumbnail.src = url + "#t=0.1";
      frame.prepend(thumbnail);
    } catch {
      // The play symbol remains available for files whose frame cannot load.
    }
  }

  function lockLibrary(message, focus = false) {
    session.abort();
    session = new AbortController();
    accessCode = "";
    storage = undefined;
    cursor = undefined;
    loading = undefined;
    materials.clear();
    previewUrls.clear();
    observer?.disconnect();
    thumbnails.clear();
    for (const panel of Object.values(panels)) {
      panel.selection = undefined;
      panel.selecting = undefined;
      panel.player.pause();
      panel.player.removeAttribute("src");
      panel.player.load();
      panel.player.hidden = true;
      panel.empty.hidden = false;
      panel.details.hidden = true;
      panel.library.hidden = true;
      panel.reloadButton.hidden = true;
      panel.status.textContent = "";
      panel.rows.clear();
      panel.list.replaceChildren();
    }
    access.hidden = false;
    authStatus.textContent = message;
    if (focus) codeInput.focus();
  }
  openAccess = lockLibrary;

  function showFailure(panel, error, fallback) {
    if (error.name === "AbortError") return;
    if (error.status === 401) {
      lockLibrary("자료실 접속 코드를 입력하세요.");
    } else {
      panel.status.textContent = error.message || fallback;
    }
  }

  function selectionButtons(panel) {
    for (const [path, row] of panel.rows) {
      row.firstElementChild.setAttribute("aria-pressed", String(panel.selection?.pathname === path));
    }
  }

  async function select(panel, material) {
    const selection = {};
    panel.selecting = selection;
    const previous = panel.selection;
    try {
      const url = await previewUrl(material.pathname);
      if (selection !== panel.selecting) return;
      panel.selection = material;
      panel.player.src = url;
      panel.player.setAttribute("aria-label", material.name + " 재생");
      panel.player.hidden = false;
      panel.empty.hidden = true;
      panel.title.textContent = material.name;
      panel.meta.textContent = formatDetails(material);
      panel.download.setAttribute("aria-label", material.name + " 다운로드");
      panel.details.hidden = false;
      selectionButtons(panel);
      if (active === panel.category) void panel.player.play().catch(() => {});
    } catch (error) {
      if (selection !== panel.selecting) return;
      panel.selection = previous;
      showFailure(panel, error, "파일을 열 수 없습니다.");
    }
  }

  function itemRow(panel, material) {
    const item = element("li", "media-item");
    const button = element("button", "media-item-trigger");
    button.type = "button";
    const frame = element("span", "media-thumbnail");
    frame.setAttribute("aria-hidden", "true");
    frame.append(element("span", "media-play", panel.category === "video" ? "▶" : "♪"));
    const details = element("span", "media-item-text");
    details.append(
      element("strong", "media-item-title", material.name),
      element("span", "media-item-meta", formatDetails(material))
    );
    button.append(frame, details);
    button.addEventListener("click", () => void select(panel, material));
    item.append(button);
    if (panel.category === "video" && observer) {
      thumbnails.set(frame, material);
      observer.observe(frame);
    }
    return item;
  }

  function mediaOf(category) {
    return [...materials.values()].filter(material => material.category === category);
  }

  function render(panel) {
    const ordered = mediaOf(panel.category).sort((left, right) => Date.parse(right.uploadedAt) - Date.parse(left.uploadedAt));
    const retained = new Set(ordered.map(material => material.pathname));
    for (const [path, row] of panel.rows) {
      if (retained.has(path)) continue;
      const thumbnail = row.querySelector(".media-thumbnail");
      observer?.unobserve(thumbnail);
      thumbnails.delete(thumbnail);
      panel.rows.delete(path);
    }
    const rows = ordered.map(material => {
      if (!panel.rows.has(material.pathname)) panel.rows.set(material.pathname, itemRow(panel, material));
      return panel.rows.get(material.pathname);
    });
    if (rows.length !== panel.list.children.length || rows.some((row, index) => row !== panel.list.children[index])) {
      panel.list.replaceChildren(...rows);
    }
    selectionButtons(panel);
    panel.library.hidden = false;
    panel.reloadButton.hidden = false;
    panel.moreButton.hidden = !cursor;
    const label = labels[panel.category];
    if (!panel.uploading) {
      panel.status.textContent = ordered.length
        ? label + " " + ordered.length + "개" + (storage === "local" ? " · 이 컴퓨터에 저장" : "")
        : "";
    }
  }

  function updateControls(panel) {
    panel.reloadButton.disabled = Boolean(loading || panel.uploading);
    panel.moreButton.disabled = panel.reloadButton.disabled;
    panel.fileInput.disabled = Boolean(panel.uploading);
    panel.uploadButton.disabled = !storage || !panel.pending.length || Boolean(panel.uploading);
  }

  async function fetchMaterials(category, reset) {
    const signal = session.signal;
    const previous = new Map(materials);
    const next = reset ? new Map() : new Map(previous);
    const count = mediaOf(category).length;
    let nextCursor = reset ? null : cursor;
    let backend;
    const visited = new Set();
    do {
      visited.add(nextCursor);
      const data = await requestJson(nextCursor ? { cursor: nextCursor } : {}, undefined, signal);
      if (!Array.isArray(data.files) || !["local", "blob"].includes(data.storage)) {
        throw new Error("파일 목록을 읽을 수 없습니다.");
      }
      backend = data.storage;
      for (const material of data.files) {
        if (Object.hasOwn(labels, material.category)) next.set(material.pathname, material);
      }
      nextCursor = data.cursor;
    } while (nextCursor && !visited.has(nextCursor) &&
      [...next.values()].filter(material => material.category === category).length <= (reset ? 0 : count));

    if (signal.aborted) return;
    // An upload may have finished while the list request was in flight.
    for (const [path, material] of materials) {
      if (!previous.has(path) && !next.has(path)) next.set(path, material);
    }
    materials.clear();
    for (const [path, material] of next) materials.set(path, material);
    cursor = visited.has(nextCursor) ? null : nextCursor;
    storage = backend;
    access.hidden = true;
    for (const panel of Object.values(panels)) render(panel);
  }

  function load(category, reset = true) {
    if (loading) return loading;
    const panel = panels[category];
    if (!panel.uploading) panel.status.textContent = "파일 목록을 불러오는 중입니다.";
    const task = fetchMaterials(category, reset).catch(error => {
      showFailure(panel, error, "파일 목록을 불러오지 못했습니다.");
      if (error.status !== 401 && error.name !== "AbortError") panel.reloadButton.hidden = false;
      return false;
    }).then(result => result !== false).finally(() => {
      if (loading === task) loading = undefined;
      for (const item of Object.values(panels)) updateControls(item);
    });
    loading = task;
    for (const item of Object.values(panels)) updateControls(item);
    return task;
  }

  unlockForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = unlockForm.querySelector("button");
    button.disabled = true;
    accessCode = codeInput.value.trim();
    authStatus.textContent = "접속 코드를 확인하는 중입니다.";
    try {
      const available = await load(active === "audio" ? "audio" : "video");
      if (available) codeInput.value = "";
      else if (!access.hidden) authStatus.textContent = "자료실에 접속하지 못했습니다. 접속 코드를 확인한 뒤 다시 시도하세요.";
    } finally {
      button.disabled = false;
    }
  });

  async function uploadBatch(panel) {
    const batch = panel.pending;
    const backend = storage;
    if (!backend || !batch.length || panel.uploading) return;
    panel.uploading = true;
    updateControls(panel);
    panel.progress.hidden = false;
    panel.progress.value = 0;
    const failures = [];
    const uploadSession = session;
    try {
      for (const [index, entry] of batch.entries()) {
        const { file, pathname } = entry;
        if (uploadSession.signal.aborted) {
          failures.push(entry);
          continue;
        }
        panel.status.textContent = file.name + " 업로드 중 (" + (index + 1) + "/" + batch.length + ")";
        const track = percentage => { panel.progress.value = (100 * index + percentage) / batch.length; };
        try {
          if (backend === "local") {
            await uploadLocally(pathname, file, track);
          } else {
            await upload(pathname, file, {
              access: "private",
              handleUploadUrl: route,
              contentType: materialContentType(file.name),
              headers: authHeaders(),
              multipart: file.size > 10 * 1024 * 1024,
              abortSignal: uploadSession.signal,
              onUploadProgress: ({ percentage }) => track(percentage)
            });
          }
          if (!uploadSession.signal.aborted) {
            materials.set(pathname, {
              ...parseMaterialPath(pathname),
              size: file.size,
              uploadedAt: new Date().toISOString()
            });
          }
        } catch {
          failures.push(entry);
        }
        panel.progress.value = 100 * (index + 1) / batch.length;
      }

      panel.pending = failures;
      panel.fileInput.value = "";
      if (storage) render(panel);
      const completed = batch.length - failures.length;
      panel.status.textContent = failures.length
        ? "업로드 " + completed + "개 완료 · " + failures.length + "개 실패. 실패한 파일을 다시 올릴 수 있습니다."
        : "파일 " + completed + "개를 업로드했습니다.";
    } finally {
      panel.uploading = false;
      panel.progress.hidden = true;
      panel.uploadButton.textContent = panel.pending.length ? "실패한 파일 다시 올리기" : "업로드";
      updateControls(panel);
    }
  }

  for (const panel of Object.values(panels)) {
    panel.reloadButton.addEventListener("click", () => void load(panel.category));
    panel.moreButton.addEventListener("click", () => void load(panel.category, false));
    panel.fileInput.addEventListener("change", () => {
      const selected = [...panel.fileInput.files];
      panel.pending = selected.map(file => ({ file, pathname: createMaterialPath(file.name) }))
        .filter(entry => parseMaterialPath(entry.pathname)?.category === panel.category);
      const rejected = selected.length - panel.pending.length;
      panel.uploadButton.textContent = "업로드";
      panel.status.textContent = rejected
        ? "이 탭에서 올릴 수 없는 파일 " + rejected + "개를 제외했습니다."
        : panel.pending.length ? "파일 " + panel.pending.length + "개를 선택했습니다." : "";
      updateControls(panel);
    });
    panel.form.addEventListener("submit", event => {
      event.preventDefault();
      void uploadBatch(panel);
    });
    panel.download.addEventListener("click", async () => {
      if (!panel.selection) return;
      const material = panel.selection;
      panel.download.disabled = true;
      try {
        const { url } = await requestRead(material.pathname, true);
        downloadLink(url, material.name);
      } catch (error) {
        showFailure(panel, error, "파일을 내려받을 수 없습니다.");
      } finally {
        panel.download.disabled = false;
      }
    });
    panel.player.addEventListener("error", () => {
      if (panel.selection) {
        panel.status.textContent = "이 파일을 브라우저에서 재생할 수 없습니다. 원본을 내려받을 수 있습니다.";
      }
    });
  }

  return {
    async show(category) {
      if (active && panels[active] && active !== category) panels[active].player.pause();
      active = category;
      if (!Object.hasOwn(panels, category) || !access.hidden) return;
      if (!storage && !await load(category)) return;
      if (category === active && !mediaOf(category).length && cursor) await load(category, false);
    }
  };
}
