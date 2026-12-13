"use client";
import Link from "next/link";
import { kst, usd } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Badge, Card, CardHeader, Empty, MockBadge, PageTitle, StatusBadge } from "@/components/ui";

const PAGE: Record<string, string> = { chief: "/chief", market: "/market", finance: "/finance", global: "/global", policy: "/policy", strategy: "/reports", assistant: "/automations" };
const PURPOSE: Record<string, string> = { chief: "chief", market: "research", strategy: "report", finance: "analysis", global: "analysis", policy: "analysis", assistant: "light" };

export default function AgentsPage() {
  const s = useApi<any>("/api/settings");
  const runs = useApi<any[]>("/api/runs?limit=200", 15000);
  const jobs = useApi<any[]>("/api/jobs?status=running,queued", 5000);
  const agents: Record<string, any> = s.data?.agents ?? {};
  const providers: any[] = s.data?.providers ?? [];
  const configured = new Set(providers.filter((p) => p.configured).map((p) => p.provider));
  const routing = s.data?.settings?.routing ?? {};
  return (
    <div>
      <PageTitle title="에이전트 현황" desc="7개 에이전트의 역할, 현재 배정된 모델(키가 있는 첫 번째 후보), 실행 이력" />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {Object.entries(agents).map(([key, a]) => {
          const mine = (runs.data ?? []).filter((r) => r.agent === key);
          const cands: any[] = routing[PURPOSE[key]] ?? [];
          const active = cands.find((c) => configured.has(c.provider));
          const cost = mine.reduce((t, r) => t + (r.cost_usd || 0), 0);
          return (
            <Card key={key}>
              <CardHeader title={`${a.label} · ${a.name}`} right={<Link className="text-xs text-accent" href={PAGE[key] ?? "/chief"}>열기</Link>} />
              <div className="space-y-2 p-4 text-sm">
                <p className="text-muted">{a.role}</p>
                <div className="flex flex-wrap items-center gap-1 text-xs">
                  <span className="text-muted">모델({PURPOSE[key]}):</span>
                  {active ? <Badge tone="good">{active.provider}/{active.model}</Badge> : <><Badge tone="warn">Mock</Badge><MockBadge /></>}
                </div>
                <div className="text-xs text-muted">실행 {mine.length}회 · 실패 {mine.filter((r) => r.status === "failed").length} · 비용 {usd(cost)}</div>
              </div>
            </Card>
          );
        })}
      </div>
      <Card className="mt-4">
        <CardHeader title="실행 중·대기 작업" />
        <ul className="divide-y divide-border">
          {(jobs.data ?? []).map((j) => <li key={j.id} className="flex items-center gap-2 px-4 py-2 text-sm"><Link className="flex-1 hover:text-accent" href={`/automations?job=${j.id}`}>#{j.id} {j.title || j.type}</Link><StatusBadge status={j.status} /></li>)}
        </ul>
        {(jobs.data ?? []).length === 0 && <Empty>실행 중인 작업 없음</Empty>}
      </Card>
      <Card className="mt-4">
        <CardHeader title="최근 에이전트 실행" />
        <ul className="divide-y divide-border">
          {(runs.data ?? []).slice(0, 30).map((r) => (
            <li key={r.id} className="flex items-center gap-2 px-4 py-2 text-sm">
              <Badge>{agents[r.agent]?.label ?? r.agent}</Badge><Badge>{r.kind}</Badge>
              <Link className="min-w-0 flex-1 truncate hover:text-accent" href={`/chief?run=${r.parent_run_id ?? r.id}`}>{r.title}</Link>
              <MockBadge show={r.mock} /><span className="text-xs text-muted">{usd(r.cost_usd)} · {kst(r.started_at)}</span><StatusBadge status={r.status} />
            </li>
          ))}
        </ul>
        {(runs.data ?? []).length === 0 && <Empty>아직 실행 이력이 없습니다</Empty>}
      </Card>
    </div>
  );
}
