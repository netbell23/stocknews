"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { api, kst, qs } from "@/lib/api";
import { useApi, waitJob } from "@/lib/hooks";
import { ProjectSelect } from "@/components/common";
import { Badge, Button, Card, CardHeader, Empty, Input, Md, PageTitle } from "@/components/ui";

function Inner() {
  const sp = useSearchParams();
  const [pid, setPid] = useState<number | null>(sp.get("project") ? Number(sp.get("project")) : null);
  const sources = useApi<any[]>(`/api/sources${qs({ project_id: pid, limit: 200 })}`);
  const briefs = useApi<any[]>("/api/reports?kind=briefing&limit=10");
  const runs = useApi<any[]>(`/api/runs${qs({ kind: "research", project_id: pid, limit: 20 })}`);
  const [open, setOpen] = useState<number | null>(null);
  const brief = useApi<any>(open ? `/api/reports/${open}` : null);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const research = async () => {
    setMsg("리서치 대기열 등록…");
    const r = await api.post("/api/research", { query: q, project_id: pid });
    const j = await waitJob(r.job_id, (x) => setMsg(`리서치: ${x.status}`));
    setMsg(j.status === "succeeded" ? `완료 — 출처 ${j.result.sources}건 (${j.result.method === "web_search" ? "Claude 웹검색" : "RSS"})` : `실패: ${j.error}`);
    sources.reload();
    runs.reload();
  };

  return (
    <div>
      <PageTitle title="Market Intelligence" desc="출처 기반 시장조사 · 산업 브리핑. 모든 출처에 URL·작성일·사건일·수집일·신뢰도를 기록합니다." />
      <Card className="mb-4 p-4">
        <div className="flex flex-wrap gap-2">
          <Input className="min-w-64 flex-1" placeholder="조사 주제 (예: 2026 Steam 인터랙티브 무비 장르 동향)" value={q} onChange={(e) => setQ(e.target.value)} />
          <ProjectSelect value={pid} onChange={setPid} />
          <Button disabled={!q.trim()} onClick={research}><Search size={14} /> 웹 리서치</Button>
        </div>
        {msg && <div className="mt-2 text-sm text-accent">{msg}</div>}
        <p className="mt-2 text-xs text-muted">Claude 웹검색(검색 1회 $0.01 + 토큰) 또는 Google News RSS. 방식은 Settings → 리서치에서 선택합니다. 시장 규모 수치는 사실/추정이 구분되어 표시됩니다.</p>
      </Card>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="산업 브리핑" subtitle="Automations의 브리핑 작업 결과" />
          <ul className="divide-y divide-border">
            {(briefs.data ?? []).map((b) => (
              <li key={b.id}><button className={`w-full px-4 py-2 text-left text-sm hover:bg-panel-2 ${open === b.id ? "bg-accent-soft" : ""}`} onClick={() => setOpen(open === b.id ? null : b.id)}>{b.title}</button></li>
            ))}
          </ul>
          {(briefs.data ?? []).length === 0 && <Empty>브리핑 없음 — Automations에서 실행</Empty>}
          {open && brief.data && <div className="border-t border-border p-4"><Md>{brief.data.content_md}</Md></div>}
        </Card>
        <Card>
          <CardHeader title="리서치 실행 이력" />
          <ul className="divide-y divide-border">
            {(runs.data ?? []).map((r) => (
              <li key={r.id} className="px-4 py-2 text-sm">
                <div className="flex justify-between gap-2"><span className="truncate">{r.title}</span><Badge tone={r.status === "succeeded" ? "good" : r.status === "failed" ? "bad" : "neutral"}>{r.status}</Badge></div>
                {r.output_json?.summary && <div className="mt-1 line-clamp-3 text-xs text-muted">{r.output_json.summary}</div>}
                {r.output_json?.findings?.length > 0 && (
                  <details className="mt-1 text-xs"><summary className="cursor-pointer text-accent">발견 사항 {r.output_json.findings.length}건</summary>
                    <ul className="mt-1 space-y-1">{r.output_json.findings.map((f: any, i: number) => (
                      <li key={i}><Badge tone={f.type === "fact" ? "good" : "warn"}>{f.type === "fact" ? "사실" : "추정"}</Badge> {f.claim} <span className="text-muted">— {f.basis}</span></li>))}</ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
          {(runs.data ?? []).length === 0 && <Empty>없음</Empty>}
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="수집 출처" subtitle={`${(sources.data ?? []).length}건`} />
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="border-b border-border text-left text-muted"><th className="px-4 py-2">제목</th><th>매체</th><th>작성일</th><th>사건일</th><th>수집일</th><th>신뢰도</th><th>경로</th></tr></thead>
              <tbody>{(sources.data ?? []).map((s) => (
                <tr key={s.id} className="border-b border-border last:border-0 align-top">
                  <td className="max-w-md px-4 py-2"><a className="hover:text-accent" href={s.url} target="_blank" rel="noreferrer noopener">{s.title}</a></td>
                  <td className="pr-2">{s.publisher}</td><td className="pr-2">{s.published_at ?? "-"}</td><td className="pr-2">{s.event_date ?? "-"}</td>
                  <td className="pr-2">{kst(s.collected_at, false)}</td>
                  <td className="pr-2" title={s.reliability_reason}><Badge tone={s.reliability === "high" ? "good" : s.reliability === "low" ? "bad" : "neutral"}>{s.reliability}</Badge></td>
                  <td className="pr-3 text-muted">{s.provider}</td>
                </tr>))}</tbody>
            </table>
          </div>
          {(sources.data ?? []).length === 0 && <Empty>수집된 출처 없음</Empty>}
        </Card>
      </div>
      <p className="mt-3 text-xs text-muted">Steam 동시접속자·리뷰 데이터 대시보드는 Phase 3(공식 API 연동) 예정 — <Link className="text-accent" href="/settings">기능 상태</Link></p>
    </div>
  );
}

export default function MarketPage() {
  return <Suspense fallback={<div className="text-sm text-muted">불러오는 중…</div>}><Inner /></Suspense>;
}
