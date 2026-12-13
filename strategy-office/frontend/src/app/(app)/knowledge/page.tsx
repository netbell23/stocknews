"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { History, Plus, Search, Trash2 } from "lucide-react";
import { api, kst, qs } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { ProjectSelect } from "@/components/common";
import { Badge, Button, Card, CardHeader, Empty, ErrorText, Input, PageTitle, Select, SECURITY_LEVELS, Textarea } from "@/components/ui";

const TYPES: [string, string][] = [
  ["user_profile", "User Profile"], ["company", "Company Knowledge"], ["project", "Project Memory"], ["decision", "Decision Memory"],
  ["relationship", "Relationship Memory"], ["document", "Document Memory"], ["feedback", "Feedback Memory"], ["task", "Task Memory"],
];

function MemoryEditor({ id, onChanged }: { id: number; onChanged: () => void }) {
  const { data: m, reload } = useApi<any>(`/api/memories/${id}`);
  const [edit, setEdit] = useState<{ title: string; content: string; security_level: string; reason: string } | null>(null);
  if (!m) return null;
  return (
    <Card>
      <CardHeader title={m.title} subtitle={`${m.type} · v${m.version} · 출처 ${m.source_type}${m.source_ref ? ` (${m.source_ref})` : ""} · 등록 ${kst(m.created_at)} · 수정 ${kst(m.updated_at)}`}
        right={<div className="flex gap-1"><Badge>{m.security_level}</Badge><Badge tone={m.status === "active" ? "good" : "neutral"}>{m.status}</Badge></div>} />
      <div className="p-4">
        {edit ? (
          <div className="space-y-2">
            <Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            <Textarea rows={10} value={edit.content} onChange={(e) => setEdit({ ...edit, content: e.target.value })} />
            <div className="flex flex-wrap gap-2">
              <Select value={edit.security_level} onChange={(e) => setEdit({ ...edit, security_level: e.target.value })}>{SECURITY_LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
              <Input className="flex-1" placeholder="수정 사유" value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} />
              <Button onClick={async () => { await api.patch(`/api/memories/${id}`, edit); setEdit(null); reload(); onChanged(); }}>저장(새 버전)</Button>
              <Button variant="ghost" onClick={() => setEdit(null)}>취소</Button>
            </div>
          </div>
        ) : (
          <>
            <pre className="whitespace-pre-wrap text-sm">{m.content}</pre>
            {m.status === "active" && (
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setEdit({ title: m.title, content: m.content, security_level: m.security_level, reason: "" })}>수정</Button>
                <Button size="sm" variant="outline" onClick={async () => { if (confirm("이 기억을 삭제합니다. 검색·AI 참고에서 제외되며 이력은 보존됩니다.")) { await api.del(`/api/memories/${id}`); reload(); onChanged(); } }}><Trash2 size={13} /> 삭제</Button>
              </div>
            )}
          </>
        )}
        <details className="mt-4"><summary className="flex cursor-pointer items-center gap-1 text-xs text-accent"><History size={12} /> 변경 이력 {m.revisions.length}건</summary>
          <ul className="mt-2 space-y-2">{m.revisions.map((r: any) => (
            <li key={r.id} className="rounded-md border border-border p-2 text-xs"><div className="text-muted">v{r.version} · {r.changed_by} · {kst(r.created_at)} · {r.change_reason}</div>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap">{r.content}</pre></li>))}</ul>
        </details>
      </div>
    </Card>
  );
}

function Inner() {
  const sp = useSearchParams();
  const [type, setType] = useState<string>("");
  const [q, setQ] = useState("");
  const [pid, setPid] = useState<number | null>(null);
  const [sel, setSel] = useState<number | null>(sp.get("id") ? Number(sp.get("id")) : null);
  const list = useApi<any>(`/api/memories${qs({ type, project_id: pid, q })}`);
  const [hits, setHits] = useState<any[] | null>(null);
  const [form, setForm] = useState<any | null>(null);
  const [err, setErr] = useState<string | null>(null);

  return (
    <div>
      <PageTitle title="Knowledge Base" desc="장기 기억 8분류. 모든 항목에 출처·등록일·수정일·프로젝트·보안등급이 있고, 수정 시 이전 버전이 보존됩니다."
        right={<Button onClick={() => setForm({ type: "company", title: "", content: "", security_level: "internal", project_id: null })}><Plus size={14} /> 기억 추가</Button>} />
      {form && (
        <Card className="mb-4 space-y-2 p-4">
          <div className="flex flex-wrap gap-2">
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
            <ProjectSelect value={form.project_id} onChange={(v) => setForm({ ...form, project_id: v })} />
            <Select value={form.security_level} onChange={(e) => setForm({ ...form, security_level: e.target.value })}>{SECURITY_LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          </div>
          <Input placeholder="제목" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Textarea rows={5} placeholder="내용" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} />
          <ErrorText error={err} />
          <div className="flex gap-2"><Button onClick={async () => { try { const m = await api.post("/api/memories", form); setForm(null); setSel(m.id); list.reload(); } catch (e: any) { setErr(e.message); } }}>저장</Button><Button variant="ghost" onClick={() => setForm(null)}>취소</Button></div>
        </Card>
      )}
      <div className="mb-3 flex flex-wrap gap-1">
        <Button size="sm" variant={type === "" ? "primary" : "outline"} onClick={() => setType("")}>전체</Button>
        {TYPES.map(([k, l]) => <Button key={k} size="sm" variant={type === k ? "primary" : "outline"} onClick={() => setType(k)}>{l} <span className="opacity-70">{list.data?.counts?.[k] ?? 0}</span></Button>)}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <Input className="min-w-64 flex-1" placeholder="키워드 필터 또는 하이브리드 검색(Enter)" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={async (e) => { if (e.key === "Enter" && q.trim()) setHits(await api.get(`/api/search${qs({ q, project_id: pid })}`)); }} />
        <ProjectSelect value={pid} onChange={setPid} />
        <Button variant="outline" disabled={!q.trim()} onClick={async () => setHits(await api.get(`/api/search${qs({ q, project_id: pid })}`))}><Search size={14} /> RAG 검색</Button>
      </div>
      {hits && (
        <Card className="mb-4"><CardHeader title={`하이브리드 검색 결과 ${hits.length}건`} subtitle="BM25(키워드) + 임베딩 벡터 → RRF 결합" right={<Button size="sm" variant="ghost" onClick={() => setHits(null)}>닫기</Button>} />
          <ul className="divide-y divide-border">{hits.map((h) => (
            <li key={h.chunk_id} className="px-4 py-2 text-sm"><div className="flex flex-wrap items-center gap-2"><Badge>{h.source_type}</Badge><span className="font-medium">{h.title}</span>
              <span className="text-xs text-muted">score {h.score} · 키워드순위 {h.kw_rank ?? "-"} · 벡터순위 {h.vec_rank ?? "-"} · {h.security_level}</span></div>
              <div className="mt-1 line-clamp-3 text-xs text-muted">{h.text}</div></li>))}</ul>
          {hits.length === 0 && <Empty>결과 없음</Empty>}</Card>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <Card>
          <ul className="max-h-[70vh] divide-y divide-border overflow-y-auto">
            {(list.data?.items ?? []).map((m: any) => (
              <li key={m.id}><button onClick={() => setSel(m.id)} className={`w-full px-4 py-2 text-left text-sm hover:bg-panel-2 ${sel === m.id ? "bg-accent-soft" : ""}`}>
                <div className="flex items-center gap-2"><Badge>{m.type}</Badge><span className="truncate">{m.title}</span>{m.is_demo && <Badge tone="warn">DEMO</Badge>}</div>
                <div className="mt-0.5 text-[11px] text-muted">v{m.version} · {m.created_by} · {kst(m.updated_at)}</div></button></li>
            ))}
          </ul>
          {(list.data?.items ?? []).length === 0 && <Empty>기억 없음</Empty>}
        </Card>
        <div>{sel ? <MemoryEditor key={sel} id={sel} onChanged={list.reload} /> : <Card><Empty>왼쪽에서 항목을 선택하세요</Empty></Card>}</div>
      </div>
    </div>
  );
}

export default function KnowledgePage() {
  return <Suspense fallback={<div className="text-sm text-muted">불러오는 중…</div>}><Inner /></Suspense>;
}
