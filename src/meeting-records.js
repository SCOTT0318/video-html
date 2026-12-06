import { authHeaders, promptMaterialsAccess } from "./materials.js";

const route = "/api/meeting-records";
const savedTime = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "Asia/Seoul"
});

class MeetingRecordsError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function requestRecord({ id, data } = {}) {
  const saving = data !== undefined;
  const url = id && !saving ? route + "?" + new URLSearchParams({ id }) : route;
  const headers = authHeaders();
  const options = { headers, cache: "no-store" };
  if (saving) {
    options.method = "POST";
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify({ id, data });
  }

  const response = await fetch(url, options);
  const json = response.headers.get("content-type")?.includes("application/json") ? await response.json() : null;
  if (response.ok && json) return json;

  throw new MeetingRecordsError(json?.error || "회의록 저장소에 연결할 수 없습니다.", response.status);
}

function timestamp(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "저장 시각 미확인" : savedTime.format(date);
}

function createOption(value, title) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = title;
  return option;
}

export function mountMeetingRecords({ readRecord, fillRecord, onSaved = () => {} }) {
  const history = document.querySelector("#saved-meetings");
  const choice = document.querySelector("#record-choice");
  const restore = document.querySelector("#restore-record");
  const status = document.querySelector("#save-status");
  const saveControls = [
    { button: document.querySelector("#store-record"), output: status },
    { button: document.querySelector("#store-agenda"), output: document.querySelector("#agenda-save-status") }
  ];
  let busy = false;
  let listRequested = false;
  let records = [];
  let pendingSave;

  function updateControls() {
    for (const { button } of saveControls) button.disabled = busy;
    choice.disabled = busy || !records.length;
    restore.disabled = busy || !choice.value;
  }

  function renderList(selectedId = choice.value) {
    const emptyTitle = records.length ? "불러올 회의록을 선택하세요." : "저장한 회의록이 없습니다.";
    choice.replaceChildren(
      createOption("", emptyTitle),
      ...records.map(record => createOption(record.id, timestamp(record.savedAt)))
    );
    choice.value = records.some(record => record.id === selectedId) ? selectedId : "";
  }

  async function run(loadingMessage, failureMessage, operation, output = status) {
    if (busy) return;
    busy = true;
    updateControls();
    output.textContent = loadingMessage;
    try {
      await operation();
    } catch (error) {
      if (error instanceof MeetingRecordsError && error.status === 401) {
        records = [];
        renderList();
        history.open = false;
        output.textContent = "자료실 접속 코드를 입력한 뒤 다시 시도하세요.";
        promptMaterialsAccess();
      } else {
        output.textContent = error instanceof MeetingRecordsError ? error.message : failureMessage;
      }
    } finally {
      busy = false;
      updateControls();
      if (listRequested) {
        listRequested = false;
        if (history.open) void loadList();
      }
    }
  }

  async function loadList() {
    if (busy) {
      listRequested = true;
      return;
    }
    await run("저장한 회의록을 불러오는 중입니다.", "저장한 회의록을 확인하지 못했습니다.", async () => {
      const result = await requestRecord();
      if (!Array.isArray(result.records)) throw new MeetingRecordsError("저장한 회의록 목록을 읽을 수 없습니다.");
      records = result.records;
      renderList();
      status.textContent = "";
    });
  }

  function saveRecord(output) {
    void run("회의록을 저장하는 중입니다.", "회의록을 저장하지 못했습니다.", async () => {
      const data = readRecord();
      const serialized = JSON.stringify(data);
      if (pendingSave?.serialized !== serialized) {
        pendingSave = { id: Date.now() + "-" + crypto.randomUUID(), serialized };
      }
      const record = await requestRecord({ id: pendingSave.id, data });
      if (record.id !== pendingSave.id) throw new MeetingRecordsError("저장 결과를 확인할 수 없습니다. 다시 시도하세요.");
      pendingSave = undefined;
      records = [record, ...records.filter(item => item.id !== record.id)];
      renderList(record.id);
      onSaved(data);
      output.textContent = JSON.stringify(readRecord()) === serialized
        ? "회의록에 저장했습니다. " + timestamp(record.savedAt)
        : "회의록에 저장했습니다. 이후 수정한 내용은 다시 저장하세요.";
    }, output);
  }

  for (const { button, output } of saveControls) {
    button.addEventListener("click", () => saveRecord(output));
  }

  history.addEventListener("toggle", () => {
    if (history.open) void loadList();
  });

  choice.addEventListener("change", updateControls);
  restore.addEventListener("click", () => {
    void run("선택한 회의록을 불러오는 중입니다.", "회의록을 불러오지 못했습니다.", async () => {
      const current = JSON.stringify(readRecord());
      const record = await requestRecord({ id: choice.value });
      if (!record.data || typeof record.data !== "object" || Array.isArray(record.data)) {
        throw new MeetingRecordsError("저장한 회의록 내용을 읽을 수 없습니다.");
      }
      if (JSON.stringify(readRecord()) !== current) {
        status.textContent = "작성 중인 내용이 바뀌었습니다. 불러오기를 다시 눌러 주세요.";
        return;
      }
      fillRecord(record.data);
      status.textContent = "저장한 회의록을 불러왔습니다. " + timestamp(record.savedAt);
    });
  });

  updateControls();
}
