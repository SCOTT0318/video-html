import { mountAgendaEditor } from "./agenda-editor.js";
import { mountMeetingRecords } from "./meeting-records.js";

const storageKey = "av-meeting-draft-v1:" + location.pathname;
const draftFields = [...document.querySelectorAll("[data-draft]")];
const checkboxes = draftFields.filter(field => field.type === "checkbox");
const saveStatus = document.querySelector("#save-status");

function readDraft() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) || {};
  } catch {
    return {};
  }
}

function captureDraft() {
  return Object.fromEntries(draftFields.map(field => [
    field.id,
    field.type === "checkbox" ? field.checked : field.value
  ]));
}

function saveDraft() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(captureDraft()));
  } catch {
    saveStatus.textContent = "브라우저 임시 저장을 사용할 수 없습니다. 회의록 저장 버튼을 이용하세요.";
  }
}

function applyField(field, data) {
  if (field.type === "checkbox") {
    field.checked = data[field.id] === true;
  } else {
    field.value = typeof data[field.id] === "string" ? data[field.id] : field.defaultValue;
  }
}

const draft = readDraft();
for (const field of draftFields) {
  applyField(field, draft);
  if (field.closest("#minutes")) {
    const printValue = document.createElement("span");
    printValue.className = "print-value";
    field.after(printValue);
    window.addEventListener("beforeprint", () => {
      printValue.textContent = field.value.trim() || "미기입";
    });
  }
  field.addEventListener("input", saveDraft);
}

const agendaEditor = mountAgendaEditor();
const dateInput = document.querySelector("#schedule-day");
const startInput = document.querySelector("#schedule-start");
const endInput = document.querySelector("#schedule-end");
const scheduleMemo = document.querySelector("#schedule-memo");
const scheduleDisplay = document.querySelector("#meeting-schedule");
const scheduleMessage = document.querySelector("#schedule-message");
const agendaInput = document.querySelector("#agenda-text");
const agendaTimeline = document.querySelector("#agenda-timeline");
const tabs = [...document.querySelectorAll(".schedule-tabs [role=tab]")];
const calendarMonth = document.querySelector("#calendar-month");
const calendarDays = document.querySelector("#calendar-days");
const previousMonth = document.querySelector("#previous-month");
const nextMonth = document.querySelector("#next-month");
const saveCalendar = document.querySelector("#save-calendar");
const calendarStatus = document.querySelector("#calendar-status");
const koreanDate = new Intl.DateTimeFormat("ko-KR", {
  year: "numeric", month: "long", day: "numeric", weekday: "short", timeZone: "UTC"
});

function atUTCDate(year, month, day = 1) {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
}

function parseDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return null;
  const date = new Date(value + "T00:00:00Z");
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

function minutesSinceMidnight(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function timeLabel(minutes) {
  const hours = Math.floor(minutes / 60) % 24;
  const clock = String(hours).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0");
  return minutes >= 1440 ? "다음 날 " + clock : clock;
}

function getSchedule() {
  const date = parseDate(dateInput.value);
  if (!date || !startInput.value || !endInput.value || startInput.value === endInput.value) return null;
  const start = minutesSinceMidnight(startInput.value);
  const endClock = minutesSinceMidnight(endInput.value);
  const end = endClock < start ? endClock + 1440 : endClock;
  return {
    date: koreanDate.format(date),
    time: timeLabel(start) + "–" + timeLabel(end),
    start,
    end
  };
}

function monthStart(date) {
  return atUTCDate(date.getUTCFullYear(), date.getUTCMonth() + 1);
}

let visibleMonth = monthStart(parseDate(dateInput.value) || parseDate(dateInput.defaultValue));
let calendarExporting = false;

function monthWeeks(year, month, selectedDate, hasMeeting) {
  const first = atUTCDate(year, month);
  const blanks = first.getUTCDay();
  const days = atUTCDate(year, month + 1, 0).getUTCDate();
  const weeks = [];
  for (let offset = 0; offset < blanks + days; offset += 7) {
    weeks.push(Array.from({ length: 7 }, (_, index) => {
      const day = offset + index - blanks + 1;
      if (day < 1 || day > days) return null;
      const date = atUTCDate(year, month, day).toISOString().slice(0, 10);
      return { day, date, isMeeting: hasMeeting && date === selectedDate };
    }));
  }
  return weeks;
}

function visibleWeeks() {
  return monthWeeks(visibleMonth.getUTCFullYear(), visibleMonth.getUTCMonth() + 1, dateInput.value, Boolean(getSchedule()));
}

function selectDay(day) {
  dateInput.value = day;
  dateInput.dispatchEvent(new Event("input"));
  calendarDays.querySelector('[data-date="' + day + '"]').focus();
}

function renderCalendar() {
  const year = visibleMonth.getUTCFullYear();
  const month = visibleMonth.getUTCMonth() + 1;
  calendarMonth.textContent = year + "년 " + month + "월";
  previousMonth.disabled = year === 1 && month === 1;
  nextMonth.disabled = year === 9999 && month === 12;
  const cells = document.createDocumentFragment();

  for (const entry of visibleWeeks().flat()) {
    const cell = document.createElement("li");
    if (!entry) {
      cell.className = "calendar-empty";
      cell.setAttribute("aria-hidden", "true");
    } else {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.date = entry.date;
      button.textContent = entry.day;
      button.setAttribute("aria-pressed", String(entry.date === dateInput.value));
      button.setAttribute("aria-label", koreanDate.format(parseDate(entry.date)) + (entry.isMeeting ? " 회의" : ""));
      if (entry.isMeeting) {
        const marker = document.createElement("small");
        marker.textContent = "회의";
        marker.setAttribute("aria-hidden", "true");
        button.append(marker);
      }
      button.addEventListener("click", () => selectDay(entry.date));
      cell.append(button);
    }
    cells.append(cell);
  }
  calendarDays.replaceChildren(cells);
}

function refreshSchedule() {
  const schedule = getSchedule();
  scheduleDisplay.textContent = schedule ? schedule.date + " " + schedule.time + " · 한국 시간" : "회의 일시 미지정";
  const sameTime = Boolean(startInput.value && startInput.value === endInput.value);
  endInput.setAttribute("aria-invalid", String(sameTime));
  scheduleMessage.hidden = !sameTime;
  scheduleMessage.textContent = sameTime ? "종료 시간은 시작 시간과 다르게 입력하세요." : "";
  saveCalendar.disabled = calendarExporting || !schedule;
  renderAgenda(schedule);
  renderCalendar();
}

function agendaEntries(schedule) {
  const topics = agendaInput.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const duration = schedule ? schedule.end - schedule.start : 0;
  return topics.map((text, index) => {
    if (duration < topics.length) return { text, time: "" };
    const from = schedule.start + Math.round(duration * index / topics.length);
    const to = schedule.start + Math.round(duration * (index + 1) / topics.length);
    return { text, time: timeLabel(from) + "–" + timeLabel(to) };
  });
}

function renderAgenda(schedule) {
  const items = document.createDocumentFragment();
  for (const entry of agendaEntries(schedule)) {
    const item = document.createElement("li");
    if (entry.time) {
      const time = document.createElement("span");
      time.textContent = entry.time;
      item.append(time);
    }
    const text = document.createElement("strong");
    text.textContent = entry.text;
    item.append(text);
    items.append(item);
  }
  agendaTimeline.replaceChildren(items);
}

function changeCalendarMonth(offset) {
  visibleMonth = atUTCDate(visibleMonth.getUTCFullYear(), visibleMonth.getUTCMonth() + 1 + offset);
  renderCalendar();
}

function activateTab(active) {
  for (const tab of tabs) {
    const selected = tab === active;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
  }
}

tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => activateTab(tab));
  tab.addEventListener("keydown", event => {
    const nextIndex = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (!Number.isInteger(nextIndex)) return;
    event.preventDefault();
    const nextTab = tabs[(nextIndex + tabs.length) % tabs.length];
    activateTab(nextTab);
    nextTab.focus();
  });
});

dateInput.addEventListener("input", () => {
  const date = parseDate(dateInput.value);
  if (date) visibleMonth = monthStart(date);
  refreshSchedule();
});
startInput.addEventListener("input", refreshSchedule);
endInput.addEventListener("input", refreshSchedule);
agendaInput.addEventListener("input", () => renderAgenda(getSchedule()));
previousMonth.addEventListener("click", () => changeCalendarMonth(-1));
nextMonth.addEventListener("click", () => changeCalendarMonth(1));

async function downloadCalendarImage({ year, month, weeks, meetingDate, meetingTime, memo }) {
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("캘린더 이미지를 그릴 수 없습니다.");

  const font = '"Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif';
  const width = 1080;
  const margin = 46;
  const gap = 8;
  const cellWidth = (width - margin * 2 - gap * 6) / 7;
  const cellHeight = 82;
  const gridTop = 177;
  const gridBottom = gridTop + weeks.length * (cellHeight + gap) - gap;
  const containsMeeting = weeks.some(week => week.some(cell => cell?.isMeeting));
  const note = containsMeeting ? (memo || "").trim() : "";

  pen.font = `21px ${font}`;
  const memoLines = [];
  const memoWidth = width - 2 * (margin + 24);
  if (note) {
    for (const paragraph of note.split(/\r?\n/)) {
      let line = "";
      for (const letter of paragraph) {
        if (line && pen.measureText(line + letter).width > memoWidth) {
          memoLines.push(line.trimEnd());
          line = letter.trimStart();
        } else {
          line += letter;
        }
      }
      memoLines.push(line);
    }
  }

  const footerTop = gridBottom + 24;
  const footerHeight = 101 + (memoLines.length ? 33 + memoLines.length * 31 : 0);
  canvas.width = width;
  canvas.height = (containsMeeting ? footerTop + footerHeight : gridBottom) + margin;
  pen.textBaseline = "top";

  function panel(x, y, w, h, color, radius = 10) {
    pen.beginPath();
    pen.roundRect(x, y, w, h, radius);
    pen.fillStyle = color;
    pen.fill();
  }

  function text(value, x, y, size, color, weight = 400) {
    pen.font = `${weight} ${size}px ${font}`;
    pen.fillStyle = color;
    pen.fillText(value, x, y);
  }

  pen.fillStyle = "#f5f4ef";
  pen.fillRect(0, 0, width, canvas.height);
  text("영상.오디오 회의", margin, 37, 25, "#4d576b", 600);
  text(`${year}년 ${month}월`, margin, 72, 44, "#192642", 700);

  const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
  weekdays.forEach((day, index) => {
    const x = margin + index * (cellWidth + gap);
    const color = index === 0 ? "#95364c" : index === 6 ? "#29579c" : "#4d576b";
    pen.textAlign = "center";
    text(day, x + cellWidth / 2, 141, 20, color, 600);
  });
  pen.textAlign = "start";

  weeks.forEach((week, row) => {
    week.forEach((cell, column) => {
      const x = margin + column * (cellWidth + gap);
      const y = gridTop + row * (cellHeight + gap);
      panel(x, y, cellWidth, cellHeight, cell?.isMeeting ? "#dfeaff" : cell ? "#ffffff" : "#eeeee9");
      if (!cell) return;
      const color = column === 0 ? "#95364c" : column === 6 ? "#29579c" : "#192642";
      text(String(cell.day), x + 14, y + 12, 22, color, 700);
      if (cell.isMeeting) {
        panel(x + 13, y + 43, 57, 25, "#27458a", 6);
        pen.textAlign = "center";
        text("회의", x + 41.5, y + 47, 15, "#ffffff", 700);
        pen.textAlign = "start";
      }
    });
  });

  if (containsMeeting) {
    panel(margin, footerTop, width - 2 * margin, footerHeight, "#ffffff");
    const inset = margin + 24;
    text(meetingDate, inset, footerTop + 19, 26, "#192642", 700);
    text(meetingTime, inset, footerTop + 56, 22, "#4d576b", 600);
    if (memoLines.length) {
      text("일정 메모", inset, footerTop + 98, 18, "#4d576b", 700);
      memoLines.forEach((line, index) => {
        text(line, inset, footerTop + 129 + index * 31, 21, "#192642");
      });
    }
  }

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(result => {
      if (result) resolve(result);
      else reject(new Error("캘린더 PNG를 만들 수 없습니다."));
    }, "image/png");
  });
  const url = URL.createObjectURL(blob);
  const download = document.createElement("a");
  download.href = url;
  download.download = `영상.오디오-캘린더-${year}-${String(month).padStart(2, "0")}.png`;
  document.body.append(download);
  try {
    download.click();
  } finally {
    download.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

saveCalendar.addEventListener("click", async () => {
  const schedule = getSchedule();
  if (!schedule || calendarExporting) return;
  calendarExporting = true;
  saveCalendar.disabled = true;
  calendarStatus.hidden = true;
  try {
    await downloadCalendarImage({
      year: visibleMonth.getUTCFullYear(),
      month: visibleMonth.getUTCMonth() + 1,
      weeks: visibleWeeks(),
      meetingDate: schedule.date,
      meetingTime: schedule.time + " · 한국 시간",
      memo: scheduleMemo.value.trim()
    });
    calendarStatus.textContent = "PNG 이미지 다운로드를 시작했습니다.";
  } catch {
    calendarStatus.textContent = "PNG 이미지를 만들지 못했습니다. 다시 시도해 주세요.";
  } finally {
    calendarStatus.hidden = false;
    calendarExporting = false;
    saveCalendar.disabled = !getSchedule();
  }
});

refreshSchedule();

function textField(id) {
  return document.getElementById(id).value.trim();
}

function meetingDocument() {
  return {
    schedule: scheduleDisplay.textContent,
    agenda: agendaEntries(getSchedule()),
    videoAgenda: textField("video-agenda"),
    audioAgenda: textField("audio-agenda"),
    memo: scheduleMemo.value.trim(),
    discussion: textField("discussion"),
    decisions: textField("decisions"),
    actions: textField("actions"),
    pending: textField("pending"),
    checks: checkboxes.map(box => ({ label: box.nextElementSibling.textContent, checked: box.checked }))
  };
}

function restoreRecord(data) {
  for (const field of draftFields) applyField(field, data);
  agendaEditor.showCurrent();
  const date = parseDate(dateInput.value) || parseDate(dateInput.defaultValue);
  visibleMonth = monthStart(date);
  refreshSchedule();
  saveDraft();
}

mountMeetingRecords({ readRecord: captureDraft, fillRecord: restoreRecord, onSaved: agendaEditor.finishSaved });

document.querySelector("#save").addEventListener("click", () => {
  const meeting = meetingDocument();
  const lines = [
    "# 영상.오디오 회의록", "",
    "- " + meeting.schedule, "",
    "## 진행 순서", "",
    ...meeting.agenda.map(entry => "- " + [entry.time, entry.text].filter(Boolean).join(" ")), "",
    ...(meeting.memo ? ["## 일정 메모", "", meeting.memo, ""] : []),
    ...(meeting.videoAgenda ? ["## 영상 및 오디오 안건", "", meeting.videoAgenda, ""] : []),
    ...(meeting.audioAgenda ? ["## 오디오 안건", "", meeting.audioAgenda, ""] : []),
    "## 회의 내용", "", meeting.discussion || "미기입", "",
    "## 결정 사항", "", meeting.decisions || "미기입", "",
    "## 후속 작업", "", meeting.actions || "미기입", "",
    "## 추가 확인 사항", "", meeting.pending || "미기입", "",
    "## 리허설 점검", "",
    ...meeting.checks.map(item => "- [" + (item.checked ? "x" : " ") + "] " + item.label),
    ""
  ];
  const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "영상.오디오 회의록.md";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  saveStatus.textContent = "회의록 파일 다운로드를 시작했습니다.";
});

const pdfButton = document.querySelector("#download-pdf");
pdfButton.addEventListener("click", async () => {
  const documentData = meetingDocument();
  const fileDate = dateInput.value;
  pdfButton.disabled = true;
  saveStatus.textContent = "회의록 PDF를 만드는 중입니다.";
  try {
    const { downloadMeetingPdf } = await import("./meeting-pdf.js");
    await downloadMeetingPdf(documentData, fileDate);
    saveStatus.textContent = "회의록 PDF 다운로드를 시작했습니다.";
  } catch {
    saveStatus.textContent = "PDF를 만들지 못했습니다. 다시 시도해 주세요.";
  } finally {
    pdfButton.disabled = false;
  }
});
