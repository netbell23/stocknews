"""python-docx 로 한국어 경영진 보고서 DOCX 생성 (맑은 고딕, 편집 가능한 일반 문단/표)."""
from __future__ import annotations

from datetime import datetime
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor

FONT = "맑은 고딕"
NAVY = RGBColor(0x1F, 0x2A, 0x44)
GREY = RGBColor(0x6B, 0x72, 0x80)


def _font(run, size: float | None = None, bold: bool | None = None, color: RGBColor | None = None) -> None:  # noqa: ANN001
    run.font.name = FONT
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = rpr.makeelement(qn("w:rFonts"), {})
        rpr.append(rfonts)
    for attr in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
        rfonts.set(qn(attr), FONT)
    if size:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color is not None:
        run.font.color.rgb = color


def _setup_styles(doc: Document) -> None:  # noqa: ANN001
    for name in ("Normal", "Heading 1", "Heading 2", "Heading 3", "Title", "List Bullet", "List Number"):
        try:
            st = doc.styles[name]
        except KeyError:
            continue
        st.font.name = FONT
        rpr = st.element.get_or_add_rPr()
        rfonts = rpr.find(qn("w:rFonts"))
        if rfonts is None:
            rfonts = rpr.makeelement(qn("w:rFonts"), {})
            rpr.append(rfonts)
        for attr in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
            rfonts.set(qn(attr), FONT)
        if name.startswith("Heading") or name == "Title":
            st.font.color.rgb = NAVY
    doc.styles["Normal"].font.size = Pt(10.5)


def _p(doc, text: str, style: str | None = None, size: float | None = None, bold: bool = False,  # noqa: ANN001
       color: RGBColor | None = None):
    para = doc.add_paragraph(style=style) if style else doc.add_paragraph()
    _font(para.add_run(text), size, bold, color)
    return para


def _table(doc, header: list[str], rows: list[list[str]]) -> None:  # noqa: ANN001
    t = doc.add_table(rows=1, cols=len(header))
    t.style = "Light Grid Accent 1"
    for i, h in enumerate(header):
        cell = t.rows[0].cells[i]
        cell.text = ""
        _font(cell.paragraphs[0].add_run(h), 9.5, True)
    for r in rows:
        cells = t.add_row().cells
        for i, v in enumerate(r):
            cells[i].text = ""
            _font(cells[i].paragraphs[0].add_run(str(v or "")), 9.5)
    doc.add_paragraph()


def write_report_docx(path: Path, report: dict, meta: dict, sources: list[dict]) -> Path:
    doc = Document()
    _setup_styles(doc)
    sec = doc.sections[0]
    footer = sec.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _font(footer.add_run(f"Personal AI Strategy Office · {meta.get('security_level', 'internal').upper()} · "
                         "AI 생성 초안 — 사용자 검토 필요"), 8, color=GREY)

    title = doc.add_paragraph(style="Title")
    _font(title.add_run(report.get("title") or "전략 보고서"), 22, True, NAVY)
    info = (f"프로젝트: {meta.get('project') or '-'}   |   작성: {datetime.now().strftime('%Y-%m-%d %H:%M')} (KST)   |   "
            f"생성 모델: {meta.get('model') or '-'}")
    _p(doc, info, size=9, color=GREY)
    if meta.get("mock"):
        _p(doc, "※ MOCK 생성물: 실제 LLM이 아닌 규칙 기반 Mock Provider 출력입니다. 내용을 의사결정에 사용하지 마세요.",
           size=10, bold=True, color=RGBColor(0xB4, 0x23, 0x18))
    if meta.get("web_research_error"):
        _p(doc, "※ 웹 조사에 실패해 내부 자료만 근거로 작성했습니다. 시장 수치는 별도 확인이 필요합니다.",
           size=9, color=RGBColor(0xB4, 0x5F, 0x06))
    if meta.get("unsupported_claims"):
        _p(doc, f"※ 근거 출처가 확인되지 않은 주장 {meta['unsupported_claims']}건에 '근거 미확인' 표시가 있습니다.",
           size=9, color=RGBColor(0xB4, 0x5F, 0x06))

    doc.add_heading("1. Executive Summary", level=1)
    for s in report.get("executive_summary") or []:
        _p(doc, str(s), style="List Bullet")

    doc.add_heading("2. 핵심 분석", level=1)
    for ka in report.get("key_analysis") or []:
        doc.add_heading(str(ka.get("heading", "")), level=2)
        _p(doc, str(ka.get("body", "")))

    doc.add_heading("3. 근거 및 수치", level=1)
    ev = report.get("evidence") or []
    if ev:
        _table(doc, ["주장/수치", "구분", "근거·산출", "출처"],
               [[f"{e.get('claim', '')}" + (f" ({e.get('figure')})" if e.get("figure") else ""),
                 "사실" if e.get("type") == "fact" else "추정", e.get("basis", ""),
                 ", ".join(e.get("source_ids") or []) or "근거 미확인"] for e in ev])
    else:
        _p(doc, "제시된 근거 항목 없음", color=GREY)

    doc.add_heading("4. 사업적 시사점", level=1)
    for s in report.get("implications") or []:
        _p(doc, str(s), style="List Bullet")

    doc.add_heading("5. 실행 전략", level=1)
    for st in report.get("strategy") or []:
        para = doc.add_paragraph(style="List Number")
        _font(para.add_run(f"{st.get('title', '')}: "), bold=True)
        _font(para.add_run(str(st.get("detail", ""))))

    doc.add_heading("6. 다음 액션 아이템", level=1)
    na = report.get("next_actions") or []
    if na:
        _table(doc, ["액션", "담당", "기한", "우선순위"],
               [[a.get("title", ""), a.get("owner", ""), a.get("due") or "-", a.get("priority", "")] for a in na])

    doc.add_heading("7. 출처", level=1)
    if sources:
        _table(doc, ["ID", "제목/문서", "매체·URL", "작성일", "사건일", "수집일", "신뢰도"],
               [[s["sid"], s.get("title", ""), (s.get("publisher") or "") + "\n" + (s.get("url") or ""),
                 s.get("published_at") or "-", s.get("event_date") or "-", s.get("collected_at") or "-",
                 s.get("reliability") or "-"] for s in sources])
    else:
        _p(doc, "인용 출처 없음", color=GREY)
    path.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(path))
    return path
