"use client";
import { useState } from "react";
import { api, kst } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Badge, Button, Card, CardHeader, Empty, ErrorText, PageTitle, StatusBadge } from "@/components/ui";

function ApprovalCard({ a, onDone }: { a: any; onDone: () => void }) {
  const tasks: any[] = a.payload?.tasks ?? [];
  const [sel, setSel] = useState<number[]>(tasks.map((_, i) => i));
  const [err, setErr] = useState<string | null>(null);
  const pending = a.status === "pending";
  return (
    <Card>
      <CardHeader title={a.title} subtitle={`요청: ${a.requested_by} 에이전트 · ${kst(a.created_at)}${a.project_id ? ` · 프로젝트 #${a.project_id}` : ""}`}
        right={<div className="flex gap-1">{a.impact === "external" ? <Badge tone="bad">외부 영향</Badge> : <Badge>내부</Badge>}<StatusBadge status={a.status} /></div>} />
      <div className="space-y-2 p-4 text-sm">
        <p className="text-muted">{a.description}</p>
        {tasks.length > 0 && (
          <ul className="space-y-1">
            {tasks.map((t, i) => (
              <li key={i} className="flex items-start gap-2">
                {pending && <input type="checkbox" className="mt-1" checked={sel.includes(i)} onChange={(e) => setSel(e.target.checked ? [...sel, i] : sel.filter((x) => x !== i))} />}
                <span>{t.title} <span className="text-xs text-muted">{t.owner && `· ${t.owner}`} {t.due && `· ${t.due}`} · {t.priority}</span></span>
              </li>
            ))}
          </ul>
        )}
        {a.payload?.step && <pre className="whitespace-pre-wrap rounded bg-panel-2 p-2 text-xs">{JSON.stringify(a.payload.step, null, 2)}</pre>}
        {a.impact === "external" && pending && <div className="text-xs text-warn">외부 커넥터(메일·캘린더 등)는 Phase 2입니다. 승인해도 실제 외부 실행은 일어나지 않고 기록만 남습니다.</div>}
        {a.result && <pre className="rounded bg-panel-2 p-2 text-xs">{JSON.stringify(a.result)}</pre>}
        <ErrorText error={err} />
        {pending && (
          <div className="flex gap-2">
            <Button size="sm" onClick={async () => { try { await api.post(`/api/approvals/${a.id}/approve`, { selected: tasks.length ? sel : null }); onDone(); } catch (e: any) { setErr(e.message); } }}>
              승인{tasks.length ? ` (${sel.length}건 등록)` : ""}
            </Button>
            <Button size="sm" variant="outline" onClick={async () => { await api.post(`/api/approvals/${a.id}/reject`, {}); onDone(); }}>거절</Button>
          </div>
        )}
      </div>
    </Card>
  );
}

export default function ApprovalsPage() {
  const [status, setStatus] = useState("pending");
  const { data, reload } = useApi<any[]>(`/api/approvals?status=${status}`);
  return (
    <div>
      <PageTitle title="Approval Center" desc="AI가 제안한 실행성 작업은 여기서 승인해야만 실행됩니다. 이메일 발송·외부 공유·일정 변경·결제·파일 삭제·민감정보 전송은 AI가 직접 수행하지 않습니다." />
      <div className="mb-3 flex gap-2">
        {[["pending", "대기"], ["all", "전체"]].map(([k, l]) => <Button key={k} size="sm" variant={status === k ? "primary" : "outline"} onClick={() => setStatus(k)}>{l}</Button>)}
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {(data ?? []).map((a) => <ApprovalCard key={a.id} a={a} onDone={reload} />)}
      </div>
      {(data ?? []).length === 0 && <Card><Empty>승인할 항목이 없습니다</Empty></Card>}
    </div>
  );
}
