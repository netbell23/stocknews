"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Play, Sparkles, Trash2, XCircle } from "lucide-react";
import { api, kst, usd } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Badge, Button, Card, CardHeader, Empty, ErrorText, Input, PageTitle, StatusBadge } from "@/components/ui";

function JobDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const { data: j } = useApi<any>(`/api/jobs/${id}`, 3000);
  if (!j) return null;
  return (
    <Card className="mb-4">
      <CardHeader title={`작업 #${j.id} · ${j.title || j.type}`} subtitle={`시도 ${j.attempts}/${j.max_attempts} · 생성 ${kst(j.created_at)} · 시작 ${kst(j.started_at)} · 종료 ${kst(j.finished_at)}`}
        right={<div className="flex items-center gap-2"><StatusBadge status={j.status} />
          {["queued", "running"].includes(j.status) && <Button size="sm" variant="outline" onClick={() => api.post(`/api/jobs/${id}/cancel`)}><XCircle size={13} /> 취소</Button>}
          <Button size="sm" variant="ghost" onClick={onClose}>닫기</Button></div>} />
      <div className="space-y-2 p-4 text-xs">
        <ErrorText error={j.error} />
        {j.result && <pre className="overflow-auto rounded bg-panel-2 p-2">{JSON.stringify(j.result, null, 2)}</pre>}
        <div className="font-semibold">실행 로그</div>
        <ul className="space-y-1">{j.logs.map((l: any) => <li key={l.id} className={l.level === "error" ? "text-bad" : l.level === "warn" ? "text-warn" : ""}>{kst(l.created_at)} · {l.message}</li>)}</ul>
      </div>
    </Card>
  );
}

function Inner() {
  const sp = useSearchParams();
  const autos = useApi<any[]>("/api/automations", 15000);
  const jobs = useApi<any[]>("/api/jobs?limit=40", 5000);
  const usage = useApi<any>("/api/usage");
  const [job, setJob] = useState<number | null>(sp.get("job") ? Number(sp.get("job")) : null);
  const [nl, setNl] = useState("");
  const [parsed, setParsed] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [queries, setQueries] = useState<Record<number, string>>({});

  const act = async (fn: () => Promise<any>) => {
    setErr(null);
    try { await fn(); } catch (e: any) { setErr(e.message); }
    autos.reload();
    jobs.reload();
  };

  return (
    <div>
      <PageTitle title="Automations" desc="정기 업무 자동화 (Asia/Seoul). 별도 워커 프로세스가 실행하며 중복 실행 방지·재시도·취소·로그·실패 알림·비용 한도를 지원합니다."
        right={<div className="text-xs text-muted">오늘 {usd(usage.data?.today_usd)} / 일 한도 {usd(usage.data?.limits?.daily_limit_usd)}</div>} />
      <Card className="mb-4 p-4">
        <div className="mb-2 text-sm font-semibold">자연어로 자동화 등록</div>
        <div className="flex flex-wrap gap-2">
          <Input className="min-w-72 flex-1" placeholder="예: 매주 금요일 오후 5시 경쟁사 뉴스 감지: 넷마블, 크래프톤" value={nl} onChange={(e) => { setNl(e.target.value); setParsed(null); }} />
          <Button variant="outline" disabled={!nl.trim()} onClick={() => act(async () => setParsed(await api.post("/api/automations/parse", { nl_text: nl })))}><Sparkles size={14} /> 해석</Button>
        </div>
        {parsed && (
          <div className="mt-3 rounded-md border border-border p-3 text-sm">
            {parsed.valid ? (
              <>
                <div>일정: <b>{parsed.schedule_text}</b> <code className="text-xs">{parsed.cron}</code> ({parsed.timezone}) · 작업: <Badge tone={parsed.implemented ? "accent" : "neutral"}>{parsed.task_type}</Badge> · 해석: {parsed.method}</div>
                {parsed.queries?.length > 0 && <div className="mt-1 text-xs">감시 대상: {parsed.queries.join(", ")}</div>}
                {!parsed.implemented && <div className="mt-1 text-xs text-warn">이 작업 유형은 아직 구현되지 않았습니다(Phase 2). 저장은 되지만 활성화할 수 없습니다.</div>}
                <div className="mt-2 flex gap-2">
                  <Button size="sm" onClick={() => act(async () => { await api.post("/api/automations", { nl_text: nl, enabled: false }); setNl(""); setParsed(null); })}>저장(비활성)</Button>
                  {parsed.implemented && <Button size="sm" variant="outline" onClick={() => act(async () => { await api.post("/api/automations", { nl_text: nl, enabled: true }); setNl(""); setParsed(null); })}>저장 후 활성화</Button>}
                </div>
              </>
            ) : <div className="text-warn">일정을 해석하지 못했습니다. 예: &ldquo;매일 오전 7시&rdquo;, &ldquo;매주 월요일 9시&rdquo;, &ldquo;매월 1일 8시&rdquo;</div>}
          </div>
        )}
        <ErrorText error={err} />
      </Card>
      {job && <JobDetail id={job} onClose={() => setJob(null)} />}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.3fr_1fr]">
        <Card>
          <CardHeader title="자동화 목록" subtitle="활성화하면 LLM 비용이 발생할 수 있습니다 (자동화별 일 한도 적용)" />
          <ul className="divide-y divide-border">
            {(autos.data ?? []).map((a) => (
              <li key={a.id} className="px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 font-medium">{a.name}</span>
                  {!a.implemented && <Badge>미구현 · Phase 2</Badge>}
                  <label className={`flex items-center gap-1 text-xs ${a.implemented ? "" : "opacity-40"}`}>
                    <input type="checkbox" checked={a.enabled} disabled={!a.implemented} onChange={(e) => act(() => api.patch(`/api/automations/${a.id}`, { enabled: e.target.checked }))} /> 활성
                  </label>
                  <Button size="sm" variant="outline" disabled={!a.implemented} onClick={() => act(async () => { const r = await api.post(`/api/automations/${a.id}/run`); setJob(r.job_id); })}><Play size={12} /> 지금 실행</Button>
                  <Button size="icon" variant="ghost" aria-label="삭제" onClick={() => { if (confirm(`'${a.name}' 자동화를 삭제할까요?`)) act(() => api.del(`/api/automations/${a.id}`)); }}><Trash2 size={13} /></Button>
                </div>
                <div className="mt-1 text-xs text-muted">{a.schedule_text} <code>{a.cron}</code> · {a.task_type} · 일 한도 {usd(a.cost_limit_usd)} · 다음 {a.enabled ? kst(a.next_fire_at) : "-"} · 마지막 {kst(a.last_fire_at)}</div>
                {a.task_type === "watch_news" && (
                  <div className="mt-2 flex gap-2">
                    <Input className="h-8 text-xs" placeholder="감시 대상(쉼표 구분)" defaultValue={(a.params?.queries ?? []).join(", ")} onChange={(e) => setQueries({ ...queries, [a.id]: e.target.value })} />
                    <Button size="sm" variant="outline" onClick={() => act(() => api.patch(`/api/automations/${a.id}`, { queries: (queries[a.id] ?? "").split(",").map((s) => s.trim()).filter(Boolean) }))}>저장</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="실행 기록" subtitle="모든 백그라운드 작업" />
          <ul className="max-h-[70vh] divide-y divide-border overflow-y-auto">
            {(jobs.data ?? []).map((j) => (
              <li key={j.id}><button className="w-full px-4 py-2 text-left text-xs hover:bg-panel-2" onClick={() => setJob(j.id)}>
                <div className="flex items-center justify-between gap-2"><span className="truncate">#{j.id} {j.title || j.type}</span><StatusBadge status={j.status} /></div>
                <div className="mt-0.5 text-muted">{kst(j.created_at)} · 시도 {j.attempts}{j.error ? ` · ${j.error.slice(0, 80)}` : ""}</div></button></li>
            ))}
          </ul>
          {(jobs.data ?? []).length === 0 && <Empty>기록 없음</Empty>}
        </Card>
      </div>
    </div>
  );
}

export default function AutomationsPage() {
  return <Suspense fallback={<div className="text-sm text-muted">불러오는 중…</div>}><Inner /></Suspense>;
}
