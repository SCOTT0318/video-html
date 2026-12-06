import fontkit from "@pdf-lib/fontkit";
import { PageSizes, PDFDocument, rgb } from "pdf-lib";

const FONT_URL = new URL("./fonts/NanumGothic-Regular.ttf", import.meta.url);
const [PAGE_WIDTH, PAGE_HEIGHT] = PageSizes.A4;
const MARGIN = 48;
const CONTENT_WIDTH = PAGE_WIDTH - 2 * MARGIN;
const CONTENT_BOTTOM = 65;
const BODY_SIZE = 11;
const LINE_HEIGHT = 17;
const TITLE = "영상.오디오 회의록";
const COLORS = {
  title: rgb(0.1, 0.15, 0.26),
  body: rgb(0.15, 0.2, 0.3),
  muted: rgb(0.3, 0.34, 0.42),
  accent: rgb(0.15, 0.27, 0.54),
  rule: rgb(0.83, 0.87, 0.93)
};

function createTextLayout(font) {
  const supported = new Set(font.getCharacterSet());
  const unitWidths = new Map();
  const graphemes = new Intl.Segmenter("ko", { granularity: "grapheme" });

  function clean(text) {
    const normalized = text.normalize("NFC")
      .replace(/\r\n?|[\u2028\u2029]/g, "\n")
      .replace(/\t/g, "    ")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .replace(/[‐‑‒–—]/g, "-");
    return Array.from(graphemes.segment(normalized), ({ segment }) => {
      if (segment === "\n") return segment;
      return Array.from(segment).every(character => supported.has(character.codePointAt(0))) ? segment : "?";
    }).join("");
  }

  function width(text, size) {
    let units = 0;
    for (const character of text) {
      if (!unitWidths.has(character)) unitWidths.set(character, font.widthOfTextAtSize(character, 1));
      units += unitWidths.get(character);
    }
    return units * size;
  }

  function wrap(text, size) {
    const lines = [];
    for (const paragraph of clean(text).split("\n")) {
      let line = "";
      let usedWidth = 0;
      function pushLine() {
        lines.push(line.trimEnd());
        line = "";
        usedWidth = 0;
      }
      for (const token of paragraph.match(/\s+|\S+/gu) || []) {
        const tokenWidth = width(token, size);
        if (/^\s/u.test(token)) {
          line += token;
          usedWidth += tokenWidth;
          continue;
        }
        if (line && usedWidth + tokenWidth > CONTENT_WIDTH) pushLine();
        if (tokenWidth <= CONTENT_WIDTH) {
          line += token;
          usedWidth += tokenWidth;
          continue;
        }
        for (const character of token) {
          const characterWidth = width(character, size);
          if (line && usedWidth + characterWidth > CONTENT_WIDTH) pushLine();
          line += character;
          usedWidth += characterWidth;
        }
      }
      pushLine();
    }
    return lines;
  }

  return { wrap };
}

export async function createMeetingPdf(data, fontBytes) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  // The full face avoids missing Hangul glyphs in some PDF renderers.
  const font = await pdf.embedFont(fontBytes);
  const { wrap } = createTextLayout(font);
  pdf.setTitle(TITLE);
  pdf.setSubject("회의 일정, 진행 순서와 결과 기록");

  let page;
  let y;

  function addPage(first = false) {
    page = pdf.addPage(PageSizes.A4);
    const headerY = PAGE_HEIGHT - (first ? 68 : 49);
    page.drawText(TITLE, { x: MARGIN, y: headerY, size: first ? 25 : 12, font, color: COLORS.title });
    if (first) {
      let scheduleY = headerY - 24;
      for (const line of wrap(data.schedule || "회의 일시 미지정", 11)) {
        page.drawText(line, { x: MARGIN, y: scheduleY, size: 11, font, color: COLORS.muted });
        scheduleY -= LINE_HEIGHT;
      }
      y = scheduleY - 24;
    } else {
      page.drawLine({ start: { x: MARGIN, y: headerY - 11 }, end: { x: PAGE_WIDTH - MARGIN, y: headerY - 11 }, thickness: 0.7, color: COLORS.rule });
      y = headerY - 34;
    }
  }

  function drawSection(title, content) {
    if (!content.trim()) return;
    if (y < CONTENT_BOTTOM + 27) addPage();
    page.drawText(title, { x: MARGIN, y, size: 14, font, color: COLORS.accent });
    y -= 24;
    for (const line of wrap(content, BODY_SIZE)) {
      if (y < CONTENT_BOTTOM) addPage();
      if (line) page.drawText(line, { x: MARGIN, y, size: BODY_SIZE, font, color: COLORS.body });
      y -= LINE_HEIGHT;
    }
    y -= 14;
  }

  addPage(true);
  drawSection("진행 순서", data.agenda.map(({ time, text }) => [time, text].filter(Boolean).join("  ")).join("\n"));
  drawSection("영상 및 오디오 안건", data.videoAgenda ?? "");
  drawSection("오디오 안건", data.audioAgenda ?? "");
  drawSection("일정 메모", data.memo);
  drawSection("논의 내용", data.discussion);
  drawSection("결정 사항", data.decisions);
  drawSection("후속 작업", data.actions);
  drawSection("추가 확인 사항", data.pending);
  drawSection("리허설 점검", data.checks.map(({ label, checked }) => (checked ? "[완료] " : "[미완료] ") + label).join("\n"));

  const pages = pdf.getPages();
  pages.forEach((finishedPage, index) => {
    const number = (index + 1) + " / " + pages.length;
    finishedPage.drawLine({ start: { x: MARGIN, y: 46 }, end: { x: PAGE_WIDTH - MARGIN, y: 46 }, thickness: 0.7, color: COLORS.rule });
    finishedPage.drawText(number, {
      x: PAGE_WIDTH - MARGIN - font.widthOfTextAtSize(number, 9), y: 29,
      size: 9, font, color: COLORS.muted
    });
  });
  return pdf.save();
}

export async function downloadMeetingPdf(data, meetingDay) {
  const response = await fetch(FONT_URL);
  if (!response.ok) throw new Error("PDF 글꼴을 불러오지 못했습니다.");
  const bytes = await createMeetingPdf(data, await response.arrayBuffer());
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  const dateSuffix = /^\d{4}-\d{2}-\d{2}$/.test(meetingDay || "") ? "-" + meetingDay : "";
  link.href = url;
  link.download = TITLE + dateSuffix + ".pdf";
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
