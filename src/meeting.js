import { mountAgendaEditor } from "./agenda-editor.js";
import { mountMaterials } from "./materials.js";
import { mountMeetingRecords } from "./meeting-records.js";

const storageKey = "av-meeting-draft-v1:" + location.pathname;
const fields = [...document.querySelectorAll("#agenda [data-draft]")];
const agendaStatus = document.querySelector("#agenda-save-status");

function readDraft() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey));
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

function captureAgenda() {
  return Object.fromEntries(fields.map(field => [field.id, field.value]));
}

function saveDraft() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ ...readDraft(), ...captureAgenda() }));
  } catch {
    agendaStatus.textContent = "브라우저 임시 저장을 사용할 수 없습니다. 안건 저장 버튼을 이용하세요.";
  }
}

const draft = readDraft();
for (const field of fields) {
  if (typeof draft[field.id] === "string") field.value = draft[field.id];
  field.addEventListener("input", saveDraft);
}

const agendaEditor = mountAgendaEditor();

function restoreAgenda(data) {
  const savedFields = fields.filter(field => typeof data[field.id] === "string");
  if (!savedFields.length) return false;
  for (const field of savedFields) field.value = data[field.id];
  agendaEditor.showCurrent();
  saveDraft();
  return true;
}

mountMeetingRecords({ readRecord: captureAgenda, fillRecord: restoreAgenda, onSaved: agendaEditor.finishSaved });

const materials = mountMaterials();
const tabs = [...document.querySelectorAll("[data-workspace-tab]")];

function showTab(current) {
  for (const tab of tabs) {
    const selected = tab === current;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
  }
  materials.show(current.dataset.workspaceTab);
}

function chooseTab(tab) {
  const hash = "#" + tab.dataset.workspaceTab;
  if (location.hash !== hash) history.pushState(null, "", hash);
  showTab(tab);
}

function showCurrentLocation() {
  const current = tabs.find(tab => location.hash === "#" + tab.dataset.workspaceTab);
  showTab(current || tabs[0]);
}

for (const [index, tab] of tabs.entries()) {
  tab.addEventListener("click", () => chooseTab(tab));
  tab.addEventListener("keydown", event => {
    const destinations = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 };
    if (!Object.hasOwn(destinations, event.key)) return;
    event.preventDefault();
    const next = tabs[(destinations[event.key] + tabs.length) % tabs.length];
    chooseTab(next);
    next.focus();
  });
}

window.addEventListener("hashchange", showCurrentLocation);
showCurrentLocation();
