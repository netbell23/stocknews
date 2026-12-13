"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Download, RefreshCw, Trash2 } from "lucide-react";
import { api, kst } from "@/lib/api";
import { useApi, waitJob } from "@/lib/hooks";
import { UploadBox } from "@/components/upload";
import { Comparison, ST, TONE } from "@/components/comparison";
import { Badge, Button, Card, CardHeader, Empty, ErrorText, MockBadge, PageTitle, StatusBadge } from "@/components/ui";

function DocDetail({ id }: { id: number }) {
  const { data: d, reload, error } = useApi<any>(`/api/documents/${id}`);
  const [msg, setMsg] = useState<string | null>(null);
  if (error) return <ErrorText error={error} />;
  if (!d) return <div className="text-sm text-muted">불러오는 중…</div>;
  const a = d.analysis_json;
  return (
    <div>
      <Link href="/documents" className="text-xs text-accent">← 문서 목록</Link>
      <PageTitle title={d.filename} desc={`${d.ext.toUpperCase()} · ${(d.size / 1024).toFixed(0)}KB · ${d.char_count.toLocaleString()}자 · 청크 ${d.chunks} · ${kst(d.created_at)}`}
        right={<div className="flex gap-2">
          <a href={`/api/documents/${id}/download`}><Button variant="outline" size="sm"><Download size={14} /> 다운로드</Button></a>
          {d.kind === "upload" && <Button size="sm" variant="outline" onClick={async () => { const r = await api.post(`/api/documents/${id}/analyze`); setMsg("분석 중…"); const j = await waitJob(r.job_id, (x) => setMsg(`분석: ${x.status}`)); setMsg(j.status === "succeeded" ? "분석 완료" : j.error); reload(); }}><RefreshCw size={14} /> 재분석</Button>}
          <Button size="sm" variant="danger" onClick={async () => { if (confirm(`'${d.filename}'을(를) 영구 삭제합니다. 원본 파일과 검색 색인이 지워지며 되돌릴 수 없습니다.`)) { await api.del(`/api/documents/${id}?confirm=true`); location.href = "/documents"; } }}><Trash2 size={14} /> 삭제</Button>
        </div>} />
      {msg && <div className="mb-3 text-sm text-accent">{msg}</div>}
      <div className="mb-3 flex flex-wrap gap-2">
        <StatusBadge status={d.parse_status} /><Badge>파서 {d.parser}</Badge><Badge>보안 {d.security_level}</Badge><Badge>분석 {d.analysis_status}</Badge>
      </div>
      {(d.parse_error || d.parse_hint) && <div className="mb-3 rounded-md border border-warn/40 bg-warn/5 p-3 text-sm text-warn">{d.parse_error}{d.parse_hint && <div className="mt-1">대체 방법: {d.parse_hint}</div>}</div>}
      {d.injection_flags?.length > 0 && <div className="mb-3 flex items-center gap-2 rounded-md bg-bad/10 p-3 text-sm text-bad"><AlertTriangle size={14} /> 문서에 지시문처럼 보이는 문구가 있어 데이터로만 처리했습니다: {d.injection_flags.join(", ")}</div>}
      {a && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card className="xl:col-span-2"><CardHeader title="AI 분석 요약" subtitle={`${a._meta?.provider}:${a._meta?.model}${a._meta?.truncated ? ` · 앞 ${a._meta.analyzed_chars}자만 분석` : ""}`} right={<MockBadge show={a._meta?.mock} />} />
            <div className="space-y-2 p-4 text-sm"><p>{a.summary}</p>
              <div className="text-xs text-muted">유형 {a.doc_type} · 회의일 {a.meeting_date ?? "미상"} · 기관 {(a.organizations ?? []).join(", ") || "-"}</div>
              {a.business_implications?.length > 0 && <ul className="list-disc pl-5">{a.business_implications.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul>}
            </div></Card>
          <Card><CardHeader title="협의 항목" subtitle="합의 / 제안(미합의) / 미결 구분" />
            <ul className="divide-y divide-border text-sm">{(a.agreements ?? []).map((x: any, i: number) => <li key={i} className="flex gap-2 px-4 py-2"><Badge tone={TONE[x.status]}>{ST[x.status] ?? x.status}</Badge><span>{x.item}{x.detail && <span className="text-xs text-muted"> — {x.detail}</span>}</span></li>)}</ul>
            {!(a.agreements ?? []).length && <Empty>없음</Empty>}</Card>
          <Card><CardHeader title="결정 · 액션 · 수치" />
            <div className="space-y-3 p-4 text-sm">
              <div><b className="text-xs">결정</b><ul className="list-disc pl-5">{(a.decisions ?? []).map((x: any, i: number) => <li key={i}>{x.decision}</li>)}</ul></div>
              <div><b className="text-xs">액션 아이템</b> <span className="text-xs text-muted">(승인 센터에서 업무로 등록)</span><ul className="list-disc pl-5">{(a.action_items ?? []).map((x: any, i: number) => <li key={i}>{x.title} {x.owner && `· ${x.owner}`} {x.due && `· ${x.due}`}</li>)}</ul></div>
              <div><b className="text-xs">수치</b><ul className="list-disc pl-5">{(a.numbers ?? []).map((x: any, i: number) => <li key={i}>{x.label}: {x.value} <Badge>{x.type === "fact" ? "사실" : "추정"}</Badge></li>)}</ul></div>
              <div><b className="text-xs">리스크</b><ul className="list-disc pl-5">{(a.risks ?? []).map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></div>
            </div></Card>
          {a.comparison && <Card className="xl:col-span-2"><CardHeader title="이전 협의와 비교" subtitle={`비교 대상: ${a.comparison.previous_filename}`} right={<MockBadge show={a.comparison._meta?.mock} />} /><div className="p-4"><Comparison c={a.comparison} /></div></Card>}
        </div>
      )}
      <Card className="mt-4"><CardHeader title="추출 텍스트 (앞 5,000자)" /><pre className="max-h-96 overflow-auto whitespace-pre-wrap p-4 text-xs">{d.text_preview || "(텍스트 없음)"}</pre></Card>
    </div>
  );
}

function DocList() {
  const { data, reload } = useApi<any[]>("/api/documents");
  const [kind, setKind] = useState<"upload" | "generated">("upload");
  const rows = (data ?? []).filter((d) => d.kind === kind);
  return (
    <div>
      <PageTitle title="Documents" desc="업로드 자료와 AI가 생성한 결과물(DOCX). 원본 파일은 로컬 data/ 폴더에 UUID 이름으로 저장됩니다." />
      <Card className="mb-4 p-4"><UploadBox chooseProject onDone={reload} /></Card>
      <div className="mb-2 flex gap-2">
        <Button size="sm" variant={kind === "upload" ? "primary" : "outline"} onClick={() => setKind("upload")}>업로드 자료</Button>
        <Button size="sm" variant={kind === "generated" ? "primary" : "outline"} onClick={() => setKind("generated")}>생성된 결과물</Button>
      </div>
      <Card>
        <table className="w-full text-sm">
          <thead><tr className="border-b border-border text-left text-xs text-muted"><th className="px-4 py-2">파일</th><th>파싱</th><th>분석</th><th>보안</th><th className="hidden md:table-cell">등록</th><th></th></tr></thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.id} className="border-b border-border last:border-0">
                <td className="max-w-xs truncate px-4 py-2"><Link className="hover:text-accent" href={`/documents?id=${d.id}`}>{d.filename}</Link>{d.injection_flags && <Badge tone="bad" className="ml-1">주의 문구</Badge>}</td>
                <td><StatusBadge status={d.parse_status} /></td>
                <td><StatusBadge status={d.analysis_status} /></td>
                <td className="text-xs">{d.security_level}</td>
                <td className="hidden text-xs text-muted md:table-cell">{kst(d.created_at)}</td>
                <td className="pr-3 text-right"><a href={`/api/documents/${d.id}/download`} className="text-xs text-accent">다운로드</a></td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>문서 없음</Empty>}
      </Card>
    </div>
  );
}

function Inner() {
  const id = Number(useSearchParams().get("id"));
  return id ? <DocDetail key={id} id={id} /> : <DocList />;
}

export default function DocumentsPage() {
  return <Suspense fallback={<div className="text-sm text-muted">불러오는 중…</div>}><Inner /></Suspense>;
}
