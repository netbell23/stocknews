"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FilePlus2, FileText, Plus, Search } from "lucide-react";
import { api, kst } from "@/lib/api";
import { useApi, waitJob } from "@/lib/hooks";
import { Badge, Button, Card, CardHeader, Empty, ErrorText, Input, PageTitle, Select, SECURITY_LEVELS, StatusBadge, Textarea } from "@/components/ui";
import { UploadBox } from "@/components/upload";

const TASK_STATUSES = ["todo", "doing", "blocked", "done", "cancelled"];

function ProjectList() {
  const router = useRouter();
  const { data, reload, error } = useApi<any[]>("/api/projects");
  const tpl = useApi<any[]>("/api/projects/templates");
  const [form, setForm] = useState({ name: "", template_key: "", goal: "", security_level: "internal" });
  const [open, setOpen] = useState(false);
  const create = async () => {
    const p = await api.post("/api/projects", { ...form, template_key: form.template_key || null });
    setOpen(false);
    reload();
    router.push(`/projects?id=${p.id}`);
  };
  return (
    <div>
      <PageTitle title="Projects" desc="프로젝트별 목표·문서·파트너·업무·의사결정·리스크·다음 행동" right={<Button onClick={() => setOpen(!open)}><Plus size={14} /> 새 프로젝트</Button>} />
      <ErrorText error={error} />
      {open && (
        <Card className="mb-4 space-y-2 p-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Input placeholder="프로젝트 이름" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <Select value={form.template_key} onChange={(e) => {
              const t = tpl.data?.find((x) => x.key === e.target.value);
              setForm({ ...form, template_key: e.target.value, goal: t?.goal ?? form.goal, name: form.name || (t?.name ?? "") });
            }}>
              <option value="">템플릿 선택(선택)</option>
              {(tpl.data ?? []).map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
            </Select>
          </div>
          <Textarea rows={2} placeholder="사업 목표" value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} />
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted">보안등급</span>
            <Select value={form.security_level} onChange={(e) => setForm({ ...form, security_level: e.target.value })}>
              {SECURITY_LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
            <Button disabled={!form.name.trim()} onClick={create}>생성</Button>
          </div>
        </Card>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {(data ?? []).map((p) => (
          <Link key={p.id} href={`/projects?id=${p.id}`}>
            <Card className="h-full p-4 hover:border-accent">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold">{p.name}</div>
                <div className="flex gap-1">{p.is_demo && <Badge tone="warn">DEMO</Badge>}<StatusBadge status={p.status} /></div>
              </div>
              <div className="mt-1 line-clamp-2 text-xs text-muted">{p.goal || "-"}</div>
              <div className="mt-3 h-1.5 overflow-hidden rounded bg-panel-2"><div className="h-full bg-accent" style={{ width: `${p.progress_pct ?? 0}%` }} /></div>
              <div className="mt-1 flex justify-between text-xs text-muted">
                <span>{p.tasks_total ? `업무 ${p.tasks_done}/${p.tasks_total}` : "업무 없음"}</span>
                <span>문서 {p.documents} · 리스크 {p.open_risks}</span>
              </div>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}

function TaskRow({ t, onChange }: { t: any; onChange: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [evidence, setEvidence] = useState("");
  const save = async () => {
    await api.patch(`/api/tasks/${t.id}`, { status: editing, note, evidence_type: evidence ? "link" : "note", evidence_id: evidence || null });
    setEditing(null);
    onChange();
  };
  return (
    <li className="px-4 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1">{t.title}</span>
        {t.created_by === "ai" && <Badge tone="accent" title={`근거: ${t.source_type} #${t.source_id}`}>AI 제안 · {t.source_type}#{t.source_id}</Badge>}
        <span className="text-xs text-muted">{t.owner || "-"} · {t.due_date ?? "기한 없음"}</span>
        <Select className="h-7 text-xs" value={editing ?? t.status} onChange={(e) => setEditing(e.target.value === t.status ? null : e.target.value)}>
          {TASK_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
      </div>
      {editing && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Input className="h-8 flex-1 text-xs" placeholder="상태 변경 근거(메모)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Input className="h-8 w-56 text-xs" placeholder="근거 링크/문서 ID(선택)" value={evidence} onChange={(e) => setEvidence(e.target.value)} />
          <Button size="sm" disabled={!note.trim()} onClick={save}>근거와 함께 변경</Button>
        </div>
      )}
    </li>
  );
}

function ProjectDetail({ id }: { id: number }) {
  const { data: p, reload, error } = useApi<any>(`/api/projects/${id}`);
  const [task, setTask] = useState({ title: "", due_date: "", priority: "medium", owner: "" });
  const [risk, setRisk] = useState("");
  const [ms, setMs] = useState({ title: "", due_date: "" });
  const [person, setPerson] = useState({ name: "", organization: "", role: "" });
  const [topic, setTopic] = useState("");
  const [query, setQuery] = useState("");
  const [jobMsg, setJobMsg] = useState<string | null>(null);
  if (error) return <ErrorText error={error} />;
  if (!p) return <div className="text-sm text-muted">불러오는 중…</div>;

  const runJob = async (path: string, body: any, label: string) => {
    setJobMsg(`${label} 작업 대기열 등록…`);
    try {
      const r = await api.post(path, body);
      const j = await waitJob(r.job_id, (x) => setJobMsg(`${label}: ${x.status}`));
      setJobMsg(j.status === "succeeded" ? `${label} 완료` : `${label} ${j.status}: ${j.error ?? ""}`);
      reload();
    } catch (e: any) {
      setJobMsg(e.message);
    }
  };

  return (
    <div>
      <Link href="/projects" className="text-xs text-accent">← 프로젝트 목록</Link>
      <PageTitle title={p.name} desc={p.goal} right={<div className="flex items-center gap-2"><Badge>{p.security_level}</Badge><StatusBadge status={p.status} /></div>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Card className="p-3"><div className="text-xs text-muted">진행률(업무 완료 기준)</div><div className="text-xl font-bold">{p.progress_pct == null ? "-" : `${p.progress_pct}%`}</div><div className="text-[11px] text-muted">{p.tasks_done}/{p.tasks_total}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted">문서</div><div className="text-xl font-bold">{p.documents.length}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted">의사결정 기록</div><div className="text-xl font-bold">{p.decisions.length}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted">승인 대기</div><div className="text-xl font-bold">{p.pending_approvals}</div>{p.pending_approvals > 0 && <Link href="/approvals" className="text-[11px] text-accent">승인 센터 →</Link>}</Card>
      </div>
      {jobMsg && <div className="mb-3 rounded-md bg-accent-soft px-3 py-2 text-sm text-accent">{jobMsg}</div>}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="관련 문서 · 회의록" subtitle="업로드하면 자동 분석 → 프로젝트 기억 저장 → 이전 협의와 비교" />
          <div className="p-4"><UploadBox projectId={id} defaultLevel={p.security_level} onDone={reload} /></div>
          <ul className="divide-y divide-border">
            {p.documents.map((d: any) => (
              <li key={d.id} className="flex items-center gap-2 px-4 py-2 text-sm">
                <FileText size={14} className="text-muted" />
                <Link href={`/documents?id=${d.id}`} className="min-w-0 flex-1 truncate hover:text-accent">{d.filename}</Link>
                {d.kind === "generated" && <Badge tone="accent">생성</Badge>}
                <StatusBadge status={d.kind === "generated" ? "ok" : d.analysis_status === "done" ? "done" : d.analysis_status} />
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title="리서치 · 보고서" />
          <div className="space-y-3 p-4">
            <div className="flex gap-2">
              <Input placeholder="시장조사 주제 (예: 일본 FMV 게임 시장 2026)" value={query} onChange={(e) => setQuery(e.target.value)} />
              <Button variant="outline" disabled={!query.trim()} onClick={() => runJob("/api/research", { query, project_id: id }, "웹 리서치")}><Search size={14} /> 조사</Button>
            </div>
            <div className="flex gap-2">
              <Input placeholder="보고서 주제 (예: FMV 일본 퍼블리싱 계약 전략)" value={topic} onChange={(e) => setTopic(e.target.value)} />
              <Button disabled={!topic.trim()} onClick={() => runJob("/api/reports", { topic, project_id: id, research: true }, "전략 보고서")}><FilePlus2 size={14} /> 보고서</Button>
            </div>
            <ul className="divide-y divide-border text-sm">
              {p.reports.map((r: any) => (
                <li key={r.id} className="flex items-center justify-between py-2">
                  <Link href={`/reports?id=${r.id}`} className="hover:text-accent">{r.title}</Link>
                  <span className="text-xs text-muted">{kst(r.created_at)}</span>
                </li>
              ))}
            </ul>
            {p.sources.length > 0 && <div className="text-xs text-muted">수집 출처 {p.sources.length}건 — <Link className="text-accent" href={`/market?project=${id}`}>보기</Link></div>}
          </div>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="업무 · 다음 실행 항목" subtitle="상태 변경 시 근거를 남깁니다" />
          <div className="flex flex-wrap gap-2 border-b border-border p-3">
            <Input className="min-w-48 flex-1" placeholder="업무 제목" value={task.title} onChange={(e) => setTask({ ...task, title: e.target.value })} />
            <Input className="w-32" placeholder="담당" value={task.owner} onChange={(e) => setTask({ ...task, owner: e.target.value })} />
            <Input className="w-40" type="date" value={task.due_date} onChange={(e) => setTask({ ...task, due_date: e.target.value })} />
            <Select value={task.priority} onChange={(e) => setTask({ ...task, priority: e.target.value })}><option value="high">높음</option><option value="medium">보통</option><option value="low">낮음</option></Select>
            <Button disabled={!task.title.trim()} onClick={async () => { await api.post("/api/tasks", { ...task, due_date: task.due_date || null, project_id: id }); setTask({ title: "", due_date: "", priority: "medium", owner: "" }); reload(); }}>추가</Button>
          </div>
          <ul className="divide-y divide-border">
            {p.tasks.map((t: any) => <TaskRow key={t.id} t={t} onChange={reload} />)}
            {p.tasks.length === 0 && <Empty>업무 없음</Empty>}
          </ul>
        </Card>

        <Card>
          <CardHeader title="의사결정 기록" subtitle="문서 분석·비교에서 자동 기록, 변경 이력 보존" />
          <ul className="max-h-80 divide-y divide-border overflow-y-auto">
            {p.decisions.map((m: any) => (
              <li key={m.id} className="px-4 py-2 text-sm"><Link href={`/knowledge?id=${m.id}`} className="hover:text-accent">{m.title}</Link>
                <div className="text-xs text-muted">v{m.version} · {m.source_ref ?? "사용자"} · {kst(m.updated_at)}</div></li>
            ))}
            {p.decisions.length === 0 && <Empty>기록 없음</Empty>}
          </ul>
        </Card>

        <Card>
          <CardHeader title="담당자 · 파트너 · 협의 이력" />
          <div className="flex flex-wrap gap-2 border-b border-border p-3">
            <Input className="w-32" placeholder="이름" value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} />
            <Input className="w-40" placeholder="회사/기관" value={person.organization} onChange={(e) => setPerson({ ...person, organization: e.target.value })} />
            <Input className="w-28" placeholder="역할" value={person.role} onChange={(e) => setPerson({ ...person, role: e.target.value })} />
            <Button size="sm" disabled={!person.name.trim()} onClick={async () => { await api.post(`/api/projects/${id}/people`, person); setPerson({ name: "", organization: "", role: "" }); reload(); }}>추가</Button>
          </div>
          <ul className="divide-y divide-border text-sm">
            {p.people.map((x: any) => <li key={x.id} className="px-4 py-2">{x.name} <span className="text-xs text-muted">{x.organization} · {x.role}</span></li>)}
            {p.relationships.map((m: any) => (
              <li key={`m${m.id}`} className="px-4 py-2"><Link href={`/knowledge?id=${m.id}`} className="hover:text-accent">{m.title}</Link> <span className="text-xs text-muted">v{m.version}</span></li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title="리스크" />
          <div className="flex gap-2 border-b border-border p-3">
            <Input placeholder="리스크" value={risk} onChange={(e) => setRisk(e.target.value)} />
            <Button size="sm" disabled={!risk.trim()} onClick={async () => { await api.post(`/api/projects/${id}/risks`, { title: risk }); setRisk(""); reload(); }}>추가</Button>
          </div>
          <ul className="max-h-72 divide-y divide-border overflow-y-auto text-sm">
            {p.risks.map((r: any) => <li key={r.id} className="flex justify-between gap-2 px-4 py-2"><span>{r.title}</span><span className="shrink-0 text-xs text-muted">{r.source_ref}</span></li>)}
            {p.risks.length === 0 && <Empty>없음</Empty>}
          </ul>
        </Card>

        <Card>
          <CardHeader title="주요 일정 (마일스톤)" />
          <div className="flex gap-2 border-b border-border p-3">
            <Input placeholder="일정" value={ms.title} onChange={(e) => setMs({ ...ms, title: e.target.value })} />
            <Input className="w-40" type="date" value={ms.due_date} onChange={(e) => setMs({ ...ms, due_date: e.target.value })} />
            <Button size="sm" disabled={!ms.title.trim()} onClick={async () => { await api.post(`/api/projects/${id}/milestones`, { ...ms, due_date: ms.due_date || null }); setMs({ title: "", due_date: "" }); reload(); }}>추가</Button>
          </div>
          <ul className="divide-y divide-border text-sm">
            {p.milestones.map((m: any) => <li key={m.id} className="flex justify-between px-4 py-2"><span>{m.title}</span><span className="text-xs text-muted">{m.due_date ?? "-"}</span></li>)}
            {p.milestones.length === 0 && <Empty>없음</Empty>}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function Inner() {
  const sp = useSearchParams();
  const id = Number(sp.get("id"));
  return id ? <ProjectDetail key={id} id={id} /> : <ProjectList />;
}

export default function ProjectsPage() {
  return <Suspense fallback={<div className="text-sm text-muted">불러오는 중…</div>}><Inner /></Suspense>;
}
