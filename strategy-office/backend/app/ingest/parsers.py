"""파일 포맷별 텍스트 추출. 실패 시 원인과 대체 방법(hint)을 돌려준다."""
from __future__ import annotations

import csv
import io
import re
import struct
import zipfile
import zlib
from dataclasses import dataclass
from pathlib import Path

ALLOWED_EXT = {".pdf", ".docx", ".pptx", ".xlsx", ".csv", ".txt", ".md", ".hwp", ".hwpx", ".png", ".jpg", ".jpeg",
               ".webp", ".gif"}
IMAGE_EXT = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
             ".gif": "image/gif"}


@dataclass
class ParseResult:
    text: str
    status: str  # ok/partial/failed/unsupported/needs_vision
    parser: str
    error: str | None = None
    hint: str | None = None
    pages: int | None = None


def _decode(data: bytes) -> str:
    for enc in ("utf-8-sig", "cp949", "utf-16"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace")


def parse_pdf(path: Path) -> ParseResult:
    from pypdf import PdfReader
    try:
        reader = PdfReader(str(path))
        if reader.is_encrypted:
            try:
                reader.decrypt("")
            except Exception:
                return ParseResult("", "failed", "pypdf", "암호가 걸린 PDF", "암호를 해제한 PDF로 다시 업로드하세요")
        pages = []
        for i, p in enumerate(reader.pages):
            t = p.extract_text() or ""
            pages.append(f"[p.{i + 1}]\n{t.strip()}")
        text = "\n\n".join(pages)
        n = len(reader.pages)
        body_chars = len(re.sub(r"\[p\.\d+\]|\s", "", text))
        if n and body_chars < 20 * n:
            return ParseResult(text, "partial" if body_chars else "failed", "pypdf",
                               "텍스트 레이어가 거의 없음(스캔 문서로 추정)",
                               "페이지를 이미지(PNG/JPG)로 저장해 업로드하면 Claude 비전으로 판독합니다. "
                               "또는 OCR(예: Adobe Acrobat '텍스트 인식') 후 다시 업로드하세요.", n)
        return ParseResult(text, "ok", "pypdf", pages=n)
    except Exception as e:  # noqa: BLE001
        return ParseResult("", "failed", "pypdf", f"PDF 파싱 실패: {e}", "PDF를 다시 저장(인쇄→PDF)한 뒤 업로드하세요")


def parse_docx(path: Path) -> ParseResult:
    import docx
    d = docx.Document(str(path))
    parts = [p.text for p in d.paragraphs if p.text.strip()]
    for ti, table in enumerate(d.tables):
        parts.append(f"[표 {ti + 1}]")
        for row in table.rows:
            parts.append(" | ".join(c.text.strip() for c in row.cells))
    return ParseResult("\n".join(parts), "ok", "python-docx")


def parse_pptx(path: Path) -> ParseResult:
    from pptx import Presentation
    prs = Presentation(str(path))
    out = []
    for i, slide in enumerate(prs.slides, 1):
        out.append(f"[슬라이드 {i}]")
        for shape in slide.shapes:
            if shape.has_text_frame:
                t = shape.text_frame.text.strip()
                if t:
                    out.append(t)
            if getattr(shape, "has_table", False) and shape.has_table:
                for row in shape.table.rows:
                    out.append(" | ".join(c.text.strip() for c in row.cells))
        if slide.has_notes_slide:
            n = slide.notes_slide.notes_text_frame.text.strip()
            if n:
                out.append(f"(노트) {n}")
    return ParseResult("\n".join(out), "ok", "python-pptx", pages=len(prs.slides))


def parse_xlsx(path: Path, max_rows: int = 2000) -> ParseResult:
    from openpyxl import load_workbook
    wb = load_workbook(str(path), read_only=True, data_only=True)
    out, truncated = [], False
    for ws in wb.worksheets:
        out.append(f"[시트 {ws.title}]")
        for ri, row in enumerate(ws.iter_rows(values_only=True)):
            if ri >= max_rows:
                truncated = True
                break
            vals = ["" if v is None else str(v) for v in row]
            if any(vals):
                out.append(" | ".join(vals))
    wb.close()
    return ParseResult("\n".join(out), "partial" if truncated else "ok", "openpyxl",
                       error=f"시트당 {max_rows}행까지만 색인" if truncated else None,
                       hint="큰 시트는 필요한 범위만 CSV로 저장해 업로드하세요" if truncated else None)


def parse_csv(path: Path) -> ParseResult:
    text = _decode(path.read_bytes())
    rows = list(csv.reader(io.StringIO(text)))
    return ParseResult("\n".join(" | ".join(r) for r in rows), "ok", "csv")


def parse_hwpx(path: Path) -> ParseResult:
    try:
        with zipfile.ZipFile(path) as z:
            names = sorted(n for n in z.namelist() if re.match(r"Contents/section\d+\.xml", n))
            if not names:
                return ParseResult("", "failed", "hwpx-zip", "본문 섹션(Contents/section*.xml)이 없음",
                                   "한글에서 '다른 이름으로 저장 → DOCX 또는 PDF' 후 업로드하세요")
            paras = []
            for n in names:
                xml = z.read(n).decode("utf-8", errors="replace")
                for p in re.findall(r"<hp:p[ >].*?</hp:p>", xml, re.S):
                    t = "".join(re.findall(r"<hp:t(?:\s[^>]*)?>(.*?)</hp:t>", p, re.S))
                    t = re.sub(r"<[^>]+>", "", t)
                    if t.strip():
                        paras.append(_unescape(t))
        return ParseResult("\n".join(paras), "ok" if paras else "partial", "hwpx-zip",
                           None if paras else "추출된 텍스트 없음",
                           None if paras else "한글에서 PDF로 저장 후 업로드하세요")
    except zipfile.BadZipFile:
        return ParseResult("", "failed", "hwpx-zip", "HWPX(zip) 형식이 아님", "확장자가 맞는지 확인하세요")


def _unescape(t: str) -> str:
    return t.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"').replace("&apos;", "'").replace(
        "&amp;", "&")


_HWP_EXT_CTRL = {1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23}


def _hwp_para_text(data: bytes) -> str:
    chars = struct.unpack(f"<{len(data) // 2}H", data[: len(data) // 2 * 2])
    out, i = [], 0
    while i < len(chars):
        c = chars[i]
        if c in _HWP_EXT_CTRL:
            i += 8
            continue
        if c in (10, 13):
            out.append("\n")
        elif c >= 32:
            out.append(chr(c))
        i += 1
    return "".join(out)


def parse_hwp(path: Path) -> ParseResult:
    """HWP 5.0 바이너리: BodyText/Section* 레코드의 PARA_TEXT(tag 67)만 추출. 표·각주 일부는 누락될 수 있다."""
    import olefile
    if not olefile.isOleFile(str(path)):
        return ParseResult("", "failed", "hwp5-ole", "HWP 5.0(OLE) 형식이 아님 (HWP 3.x 등 구버전 가능)",
                           "한글에서 HWPX/PDF/DOCX로 다시 저장해 업로드하세요")
    ole = olefile.OleFileIO(str(path))
    try:
        header = ole.openstream("FileHeader").read()
        flags = struct.unpack("<I", header[36:40])[0]
        compressed, encrypted, distribution = bool(flags & 1), bool(flags & 2), bool(flags & 4)
        if encrypted:
            return ParseResult("", "failed", "hwp5-ole", "암호화된 HWP", "암호를 해제하고 저장한 뒤 업로드하세요")
        if distribution:
            return ParseResult("", "unsupported", "hwp5-ole", "배포용(읽기 전용) HWP 문서 — 본문이 암호화됨",
                               "한글에서 PDF로 인쇄(저장)해 업로드하세요")
        sections = sorted([e for e in ole.listdir() if len(e) == 2 and e[0] == "BodyText"],
                          key=lambda e: int(re.sub(r"\D", "", e[1]) or 0))
        texts = []
        for sec in sections:
            raw = ole.openstream(sec).read()
            if compressed:
                raw = zlib.decompress(raw, -15)
            pos = 0
            while pos + 4 <= len(raw):
                h = struct.unpack("<I", raw[pos:pos + 4])[0]
                tag, size = h & 0x3FF, (h >> 20) & 0xFFF
                pos += 4
                if size == 0xFFF:
                    size = struct.unpack("<I", raw[pos:pos + 4])[0]
                    pos += 4
                if tag == 67:
                    t = _hwp_para_text(raw[pos:pos + size]).strip()
                    if t:
                        texts.append(t)
                pos += size
        text = "\n".join(texts)
        return ParseResult(text, "partial" if text else "failed", "hwp5-ole",
                           "실험적 파서: 본문 문단만 추출(표 구조·각주·그림 설명 일부 누락 가능)" if text else "텍스트 없음",
                           "정확한 표 구조가 필요하면 HWPX 또는 PDF로 저장해 업로드하세요")
    except Exception as e:  # noqa: BLE001
        return ParseResult("", "failed", "hwp5-ole", f"HWP 파싱 실패: {e}", "한글에서 HWPX/PDF로 다시 저장해 업로드하세요")
    finally:
        ole.close()


def parse_file(path: Path, ext: str) -> ParseResult:
    ext = ext.lower()
    try:
        if ext == ".pdf":
            return parse_pdf(path)
        if ext == ".docx":
            return parse_docx(path)
        if ext == ".pptx":
            return parse_pptx(path)
        if ext == ".xlsx":
            return parse_xlsx(path)
        if ext == ".csv":
            return parse_csv(path)
        if ext in (".txt", ".md"):
            return ParseResult(_decode(path.read_bytes()), "ok", "text")
        if ext == ".hwpx":
            return parse_hwpx(path)
        if ext == ".hwp":
            return parse_hwp(path)
        if ext in IMAGE_EXT:
            return ParseResult("", "needs_vision", "image", "이미지 — 텍스트 레이어 없음",
                               "'분석' 실행 시 Claude 비전으로 판독합니다(외부 전송, 보안등급 상한 적용)")
    except Exception as e:  # noqa: BLE001
        return ParseResult("", "failed", ext.lstrip("."), f"파싱 실패: {e}", "파일을 다른 형식(PDF/DOCX)으로 저장해 다시 업로드하세요")
    return ParseResult("", "unsupported", "-", f"지원하지 않는 형식: {ext}", f"지원 형식: {', '.join(sorted(ALLOWED_EXT))}")
