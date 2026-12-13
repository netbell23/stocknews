"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ListChecks, MessageSquarePlus, Send } from "lucide-react";
import { api, kst, usd } from "@/lib/api";
import { useApi, waitJob } from "@/lib/hooks";
import { ProjectSelect, SourcesList } from "@/components/common";
import { Badge, Button, Card, CardHeader, Empty, ErrorText, Md, MockBadge, PageTitle, StatusBadge, Textarea } from "@/components/ui";

const AGENT_LABEL: Record<string, string> = {
  market: "시장조사", strategy: "전략기획", finance: "투자·재무", global: "글로벌 사업", policy: "정책·R&D", assistant: "업무 비서",
};

function PlanView({ runId, onClose }: { runId: number; onClose: () => void }) {
  const { data: run, reload } = useApi<any>(`/api/runs/${runId}`, 3000);
  const [err, setErr] = useState<string | null>(null);
  if (!run) return null;
  const plan = run.plan_json ?? {};
  const execute = async () => {
    try {
      const r = await api.post(`/api/runs/${runId}/execute`);
      reload();
      waitJob(r.job_id).then(reload);
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <Card className="mb-4">
      <CardHeader
        icon={<ListChecks size={16} className="text-accent" />}
        title={`작업 계획 #${run.id}`}
        subtitle={plan.intent}
        right={<div className="flex items-center gap-2"><MockBadge show={run.mock} /><StatusBadge status={run.status} /><Button size="sm" variant="ghost" onClick={onClose}>닫기</Button></div>}
      />
      <div className="space-y-3 p-4 text-sm">
        <div><span className="text-muted">목표:</span> {plan.goal}</div>
        <ol className="space-y-2">
          {(plan.steps ?? []).map((s: any) => (
            <li key={s.id} className="rounded-md border border-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="accent">{s.id}</Badge>
                <span className="font-medium">{s.title}</span>
                <Badge>{AGENT_LABEL[s.agent] ?? s.agent}</Badge>
                <Badge tone={s.priority === "high" ? "bad" : "neutral"}>중요 {s.priority}</Badge>
                {s.needs_web && <Badge tone="accent">웹조사</Badge>}
                {s.side_effect === "external" && <Badge tone="bad">외부 영향 — 승인 필요</Badge>}
                {s.depends_on?.length > 0 && <span className="text-xs text-muted">← {s.depends_on.join(", ")}</span>}
                <span className="ml-auto"><StatusBadge status={s.status} /></span>
              </div>
              <div className="mt-1 text-xs text-muted">{s.description}</div>
              {s.output && <details className="mt-2 text-xs"><summary className="cursor-pointer text-accent">단계 결과</summary><div className="mt-1 whitespace-pre-wrap">{s.output}</div></details>}
            </li>
          ))}
        </ol>
        {plan.notes && <div className="text-xs text-muted">메모: {plan.notes}</div>}
        <div className="text-xs text-muted">예상 비용(모델 추정) {usd(plan.estimated_cost_usd)} · 결과물 {plan.deliverable === "report" ? "보고서(DOCX)" : "요약 보고"} · 누적 실제 비용 {usd(run.cost_usd)}</div>
        <ErrorText error={err || run.error} />
        {run.status === "awaiting_approval" && (
          <div className="flex gap-2">
            <Button onClick={execute}>계획 승인하고 실행</Button>
          </div>
        )}
        {run.status === "succeeded" && run.output && (
          <div className="rounded-md bg-panel-2 p-3">
            <div className="mb-1 text-xs font-semibold text-muted">비서실장 최종 보고</div>
            <Md>{run.output}</Md>
            {run.output_json?.report_id && <Link className="text-xs text-accent" href={`/reports?id=${run.output_json.report_id}`}>생성된 보고서 열기 →</Link>}
          </div>
        )}
      </div>
    </Card>
  );
}

function ChiefInner() {
  const sp = useSearchParams();
  const convs = useApi<any[]>("/api/conversations");
  const [convId, setConvId] = useState<number | null>(null);
  const [msgs, setMsgs] = useState<any[]>([]);
  const [text, setText] = useState("");
  const [projectId, setProjectId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [planRun, setPlanRun] = useState<number | null>(null);
  const handled = useRef<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const loadConv = async (id: number) => {
    setConvId(id);
    setMsgs(await api.get(`/api/conversations/${id}/messages`));
  };

  const send = async (message: string) => {
    if (!message.trim()) return;
    setBusy(true);
    setErr(null);
    setMsgs((m) => [...m, { role: "user", content: message, id: `tmp${Date.now()}` }]);
    setText("");
    try {
      const r = await api.post("/api/chat", { message, conversation_id: convId, project_id: projectId });
      setConvId(r.conversation_id);
      setMsgs((m) => [...m, { role: "assistant", content: r.content, meta: r.meta, id: r.message_id }]);
      convs.reload();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const plan = async (request: string) => {
    if (!request.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post("/api/runs/plan", { request, project_id: projectId });
      setPlanRun(r.id);
      setText("");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const key = sp.toString();
    if (!key || handled.current === key) return;
    handled.current = key;
    if (sp.get("q")) send(sp.get("q")!);
    else if (sp.get("plan")) plan(sp.get("plan")!);
    else if (sp.get("run")) setPlanRun(Number(sp.get("run")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp]);

  useEffect(() => bottom.current?.scrollIntoView({ behavior: "smooth" }), [msgs]);

  return (
    <div>
      <PageTitle title="AI 비서실장" desc="질문은 즉시 답하고, 복합 업무는 계획 → 검토 → 실행으로 처리합니다. 과거 프로젝트·결정·문서를 자동으로 찾아 참고합니다." />
      {planRun && <PlanView runId={planRun} onClose={() => setPlanRun(null)} />}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[220px_1fr]">
        <Card className="hidden h-fit lg:block">
          <CardHeader title="대화" right={<Button size="icon" variant="ghost" onClick={() => { setConvId(null); setMsgs([]); }} aria-label="새 대화"><MessageSquarePlus size={16} /></Button>} />
          <ul className="max-h-[60vh] overflow-y-auto">
            {(convs.data ?? []).map((c) => (
              <li key={c.id}>
                <button onClick={() => loadConv(c.id)} className={`block w-full truncate px-4 py-2 text-left text-xs hover:bg-panel-2 ${convId === c.id ? "bg-accent-soft text-accent" : ""}`}>
                  {c.title}
                  <div className="text-[10px] text-muted">{kst(c.updated_at)}</div>
                </button>
              </li>
            ))}
            {(convs.data ?? []).length === 0 && <Empty>대화 없음</Empty>}
          </ul>
        </Card>
        <Card className="flex min-h-[60vh] flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {msgs.length === 0 && <Empty>예: &ldquo;FMV 일본 퍼블리싱 협의에서 지금까지 합의된 조건과 미합의 제안을 정리해줘&rdquo;</Empty>}
            {msgs.map((m) => (
              <div key={m.id} className={m.role === "user" ? "flex justify-end" : ""}>
                <div className={m.role === "user" ? "max-w-[85%] rounded-lg bg-accent px-3 py-2 text-sm text-white" : "max-w-full rounded-lg border border-border bg-panel-2 px-3 py-2 text-sm"}>
                  {m.role === "user" ? <div className="whitespace-pre-wrap">{m.content}</div> : <Md>{m.content}</Md>}
                  {m.meta && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                      <MockBadge show={m.meta.mock} />
                      <span>{m.meta.provider}:{m.meta.model}</span>
                      {m.meta.cost_usd != null && <span>{usd(m.meta.cost_usd)}</span>}
                      {m.meta.excluded_by_level > 0 && <Badge tone="warn">보안등급으로 {m.meta.excluded_by_level}건 제외</Badge>}
                    </div>
                  )}
                  {m.meta?.sources && <SourcesList sources={m.meta.sources} />}
                </div>
              </div>
            ))}
            {busy && <div className="text-xs text-muted">비서실장이 자료를 찾고 답변을 작성 중…</div>}
            <div ref={bottom} />
          </div>
          <div className="border-t border-border p-3">
            <ErrorText error={err} />
            <div className="mb-2 flex items-center gap-2">
              <span className="text-xs text-muted">맥락 프로젝트</span>
              <ProjectSelect value={projectId} onChange={setProjectId} className="h-8 text-xs" />
            </div>
            <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="요청 입력 (Ctrl+Enter 전송)"
              onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send(text); }} />
            <div className="mt-2 flex gap-2">
              <Button disabled={busy || !text.trim()} onClick={() => send(text)}><Send size={14} /> 질문</Button>
              <Button variant="outline" disabled={busy || !text.trim()} onClick={() => plan(text)}><ListChecks size={14} /> 작업 계획 수립</Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

export default function ChiefPage() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">불러오는 중…</div>}>
      <ChiefInner />
    </Suspense>
  );
}
