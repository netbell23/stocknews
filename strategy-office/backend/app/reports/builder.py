"""근거·출처 기반 전략 보고서 생성 → 검증 → Markdown/DOCX 저장 → 후속업무 승인요청."""
from __future__ import annotations

import hashlib
import json
import re
import uuid
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from ..agents import runs
from ..agents.context import allowed
from ..agents.guard import wrap_untrusted
from ..agents.prompts import system_for
from ..audit import notify
from ..config import settings
from ..llm.base import LLMRequest
from ..llm.router import CostLimitExceeded, LLMRouter
from ..memory import store
from ..memory.search import index_source, search
from ..models import Approval, Document, Memory, Project, Report, Source
from ..research.web import research
from .docx_writer import write_report_docx

REPORT_SCHEMA = """{
 "title": "보고서 제목",
 "executive_summary": ["경영진용 핵심 3~5줄"],
 "key_analysis": [{"heading": "소제목", "body": "분석 본문"}],
 "evidence": [{"claim": "주장/수치", "figure": "수치(단위·통화·기준일)", "type": "fact | estimate",
               "basis": "근거·산출 방식", "source_ids": ["D1", "S2"]}],
 "implications": ["사업적 시사점(기회·리스크·수익화·경쟁우위)"],
 "strategy": [{"title": "실행 전략", "detail": "구체 내용·조건"}],
 "next_actions": [{"title": "다음 행동", "owner": "담당", "due": "YYYY-MM-DD 또는 null", "priority": "high | medium | low"}]
}"""


def _md(report: dict, sources: list[dict], meta: dict) -> str:
    out = [f"# {report.get('title', '전략 보고서')}", ""]
    if meta.get("mock"):
        out += ["> ⚠️ MOCK 생성물 — 실제 LLM 출력이 아닙니다.", ""]
    if meta.get("web_research_error"):
        out += [f"> ⚠️ 웹 조사 실패로 내부 자료만 근거로 작성됨 ({meta['web_research_error'][:150]})", ""]
    out += ["## Executive Summary"] + [f"- {s}" for s in report.get("executive_summary") or []] + [""]
    out += ["## 핵심 분석"]
    for ka in report.get("key_analysis") or []:
        out += [f"### {ka.get('heading', '')}", str(ka.get("body", "")), ""]
    out += ["## 근거 및 수치", "| 주장/수치 | 구분 | 근거 | 출처 |", "|---|---|---|---|"]
    for e in report.get("evidence") or []:
        out.append(f"| {e.get('claim', '')} {e.get('figure') or ''} | {'사실' if e.get('type') == 'fact' else '추정'} | "
                   f"{e.get('basis', '')} | {', '.join(e.get('source_ids') or []) or '근거 미확인'} |")
    out += ["", "## 사업적 시사점"] + [f"- {s}" for s in report.get("implications") or []]
    out += ["", "## 실행 전략"] + [f"{i}. **{s.get('title', '')}** — {s.get('detail', '')}"
                                  for i, s in enumerate(report.get("strategy") or [], 1)]
    out += ["", "## 다음 액션 아이템"] + [f"- [ ] {a.get('title', '')} (담당 {a.get('owner') or '-'}, 기한 {a.get('due') or '-'},"
                                      f" {a.get('priority', '')})" for a in report.get("next_actions") or []]
    out += ["", "## 출처"] + [f"- **{s['sid']}** {s.get('title', '')} — {s.get('publisher') or ''} {s.get('url') or ''} "
                             f"(작성 {s.get('published_at') or '-'}, 사건 {s.get('event_date') or '-'}, "
                             f"수집 {s.get('collected_at') or '-'}, 신뢰도 {s.get('reliability') or '-'})"
                             for s in sources]
    return "\n".join(out)


def save_generated_file(db: Session, path, filename: str, project_id: int | None, security_level: str,  # noqa: ANN001
                        text: str) -> Document:
    data = path.read_bytes()
    d = Document(project_id=project_id, filename=filename, ext="docx",
                 mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document", size=len(data),
                 sha256=hashlib.sha256(data).hexdigest(), storage_path=str(path), security_level=security_level,
                 kind="generated", parse_status="ok", parser="generated", text=text, char_count=len(text),
                 analysis_status="none")
    db.add(d)
    db.commit()
    index_source(db, "document", d.id, text, project_id, security_level)
    return d


def generate_report(db: Session, *, project_id: int | None, topic: str, do_research: bool = True,
                    parent_run_id: int | None = None, check_cancel=lambda: None) -> Report:  # noqa: ANN001
    project = db.get(Project, project_id) if project_id else None
    sec_level = project.security_level if project else "internal"
    run = runs.start(db, "report", "strategy", f"보고서: {topic[:150]}", input_text=topic, project_id=project_id,
                     parent_run_id=parent_run_id)
    router = LLMRouter(db)
    try:
        # 1) 근거 수집: 프로젝트 문서·기억
        doc_refs: list[dict] = []
        if project_id:
            docs = (db.query(Document).filter(Document.project_id == project_id, Document.kind == "upload")
                    .order_by(Document.created_at).all())
            for d in docs:
                if not allowed(db, d.security_level):
                    continue
                a = d.analysis_json or {}
                body = a.get("summary") or (d.text or "")[:1500]
                if a.get("agreements"):
                    body += "\n협의: " + "; ".join(f"[{x.get('status')}] {x.get('item')}" for x in a["agreements"][:15])
                if a.get("comparison"):
                    body += "\n이전 대비 변화: " + a["comparison"].get("summary", "")
                doc_refs.append({"sid": f"D{len(doc_refs) + 1}", "doc": d, "body": body})
        mems = []
        if project_id:
            mems = (db.query(Memory).filter(Memory.project_id == project_id, Memory.status == "active",
                                            Memory.type.in_(["decision", "relationship", "project"]))
                    .order_by(Memory.updated_at.desc()).limit(15).all())
            mems = [m for m in mems if allowed(db, m.security_level)]
        hits = search(db, topic, project_id=project_id, k=6,
                      max_level=(sec_level if allowed(db, sec_level) else "internal"))
        check_cancel()

        # 2) 웹 리서치 (최근 7일 내 프로젝트 출처가 없으면 새로 조사)
        research_result = None
        research_error = None
        recent = []
        if project_id:
            recent = (db.query(Source).filter(Source.project_id == project_id,
                                              Source.collected_at >= datetime.utcnow() - timedelta(days=7))
                      .order_by(Source.collected_at.desc()).limit(25).all())
        if do_research and not recent:
            ctx = "\n".join(r["body"][:500] for r in doc_refs[:4])
            try:
                research_result = research(db, topic, project_id=project_id, parent_run_id=run.id, context_text=ctx)
                recent = db.query(Source).filter(Source.id.in_(research_result.get("source_ids") or [])).all()
            except CostLimitExceeded:
                raise
            except Exception as e:  # noqa: BLE001  웹 조사 실패 → 내부 자료만으로 작성하고 보고서에 명시
                db.rollback()
                research_error = str(e)[:300]
        web_refs = [{"sid": f"S{i + 1}", "src": s} for i, s in enumerate(recent[:25])]
        check_cancel()

        # 3) 보고서 작성
        parts = [f"보고서 주제: {topic}"]
        if project:
            parts.append(f"프로젝트: {project.name} / 목표: {project.goal or '-'}")
        for r in doc_refs:
            parts.append(wrap_untrusted(r["body"], f"{r['sid']} 문서 {r['doc'].filename} ({r['doc'].created_at:%Y-%m-%d})"))
        if mems:
            parts.append(wrap_untrusted("\n".join(f"- [{m.type}] {m.title}: {m.content[:600]}" for m in mems),
                                        "프로젝트 기억(결정·협의 이력)"))
        if hits:
            parts.append(wrap_untrusted("\n---\n".join(h.text[:800] for h in hits), "관련 검색 결과"))
        if research_result:
            parts.append(wrap_untrusted(json.dumps({k: research_result.get(k) for k in ("summary", "findings",
                                                                                         "implications")},
                                                   ensure_ascii=False)[:12000], "웹 리서치 결과"))
        if web_refs:
            parts.append("웹 출처 목록:\n" + "\n".join(
                f"{w['sid']}: {w['src'].title} | {w['src'].publisher} | 작성 {w['src'].published_at or '?'} | {w['src'].url}"
                for w in web_refs))
        valid_ids = {r["sid"] for r in doc_refs} | {w["sid"] for w in web_refs}
        prompt = ("다음 자료만을 근거로 경영진용 전략 보고서를 작성하라. 구조: Executive Summary → 핵심 분석 → 근거 및 수치 → "
                  "사업적 시사점 → 실행 전략 → 다음 액션. evidence 의 source_ids 에는 반드시 위 자료 ID"
                  f"({', '.join(sorted(valid_ids)) or '없음'}) 중 실제 근거만 넣고, 근거가 없으면 빈 배열로 두고 type 을 estimate 로 하라. "
                  "자료에 없는 수치를 지어내지 마라. 합의된 조건과 미합의 제안을 구분하라.\n"
                  f"JSON 스키마:\n{REPORT_SCHEMA}\n\n" + "\n\n".join(parts))
        data, resp = router.complete_json(
            LLMRequest(system=system_for("strategy"), messages=[{"role": "user", "content": prompt}],
                       purpose="report", max_tokens=16000, task="report"),
            run_id=run.id, data_scope={"documents": [r["doc"].id for r in doc_refs], "memories": [m.id for m in mems],
                                       "sources": [w["src"].id for w in web_refs], "chars": len(prompt)})
        runs.account(db, run, resp)

        # 4) 검증: 존재하지 않는 출처 ID 제거, 근거 없는 주장 표시
        unsupported = 0
        for e in data.get("evidence") or []:
            ids = [str(x).strip() for x in (e.get("source_ids") or [])]
            good = [x for x in ids if x in valid_ids]
            if len(good) != len(ids):
                e["removed_invalid_ids"] = [x for x in ids if x not in valid_ids]
            e["source_ids"] = good
            if not good:
                unsupported += 1
        cited = {x for e in data.get("evidence") or [] for x in e.get("source_ids", [])}
        text_cites = set(re.findall(r"\b([DS]\d+)\b", json.dumps(data, ensure_ascii=False)))
        used = (cited | text_cites) & valid_ids
        source_rows = []
        for r in doc_refs:
            if r["sid"] in used or not web_refs:
                d = r["doc"]
                source_rows.append({"sid": r["sid"], "title": d.filename, "publisher": "내부 문서", "url": "",
                                    "published_at": (d.analysis_json or {}).get("meeting_date"),
                                    "event_date": (d.analysis_json or {}).get("meeting_date"),
                                    "collected_at": d.created_at.strftime("%Y-%m-%d"), "reliability": "내부"})
        for w in web_refs:
            if w["sid"] in used:
                s = w["src"]
                source_rows.append({"sid": w["sid"], "title": s.title, "publisher": s.publisher, "url": s.url,
                                    "published_at": s.published_at, "event_date": s.event_date,
                                    "collected_at": s.collected_at.strftime("%Y-%m-%d"), "reliability": s.reliability})
        meta = {"project": project.name if project else None, "model": f"{resp.provider}:{resp.model}",
                "mock": resp.is_mock, "unsupported_claims": unsupported, "security_level": sec_level,
                "web_research_error": research_error}
        md = _md(data, source_rows, meta)
        check_cancel()

        # 5) 파일 저장
        safe = re.sub(r'[\\/:*?"<>|]+', "_", data.get("title") or "report")[:80]
        path = settings.generated_dir / f"{uuid.uuid4().hex}.docx"
        write_report_docx(path, data, meta, source_rows)
        gen = save_generated_file(db, path, f"{safe}.docx", project_id, sec_level, md)
        rep = Report(project_id=project_id, run_id=run.id, title=data.get("title") or topic, kind="strategy",
                     content_md=md, content_json={**data, "_meta": meta, "sources": source_rows},
                     docx_document_id=gen.id, provider=resp.provider)
        db.add(rep)
        db.commit()

        # 6) 지식 저장 + 후속 업무 승인 요청
        store.create(db, type="project", title=f"보고서: {rep.title}",
                     content="\n".join(data.get("executive_summary") or [])[:3000], project_id=project_id,
                     source_type="report", source_ref=f"report:{rep.id}", security_level=sec_level,
                     created_by="agent:strategy")
        actions = [a for a in data.get("next_actions") or [] if a.get("title")]
        if actions:
            db.add(Approval(kind="create_tasks", title=f"보고서 '{rep.title[:60]}' 후속 업무 {len(actions)}건 등록",
                            description="보고서의 다음 액션 아이템입니다. 승인하면 업무로 등록됩니다.",
                            payload={"project_id": project_id, "source_type": "report", "source_id": str(rep.id),
                                     "tasks": [{"title": a["title"], "owner": a.get("owner") or "",
                                                "due": a.get("due"), "priority": a.get("priority") or "medium"}
                                               for a in actions]},
                            requested_by="strategy", run_id=run.id, project_id=project_id))
            db.commit()
        runs.finish(db, run, output=md[:4000], output_json={"report_id": rep.id, "document_id": gen.id,
                                                            "unsupported_claims": unsupported})
        notify(db, f"보고서 생성 완료: {rep.title}", f"근거 미확인 {unsupported}건", link=f"/reports?id={rep.id}")
        return rep
    except Exception as e:
        runs.finish(db, run, status="failed", error=str(e))
        raise
