"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { kst, usd } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Badge, Button, Card, CardHeader, Empty, MockBadge, PageTitle, PhaseNotice, StatusBadge, Textarea } from "./ui";

export function AgentPage({ agent, title, desc, implemented, planned, examples, children }: {
  agent: string; title: string; desc: string; implemented: string[]; planned: string[]; examples: string[]; children?: React.ReactNode;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const runs = useApi<any[]>("/api/runs?limit=100");
  const mine = (runs.data ?? []).filter((r) => r.agent === agent).slice(0, 10);
  return (
    <div>
      <PageTitle title={title} desc={desc} />
      {planned.length > 0 && <PhaseNotice>미구현(Phase 2+): {planned.join(" · ")} — 아래 요청은 비서실장이 계획을 세워 이 에이전트의 일반 분석 단계로 배정합니다(전용 도구·데이터 연동 없음).</PhaseNotice>}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="이 에이전트에게 업무 요청" subtitle="비서실장이 계획을 수립하고, 사용자가 검토 후 실행합니다" />
          <div className="space-y-2 p-4">
            <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={examples[0]} />
            <div className="flex flex-wrap gap-1">{examples.map((e) => <button key={e} className="rounded border border-border px-2 py-0.5 text-xs text-muted hover:bg-panel-2" onClick={() => setText(e)}>{e}</button>)}</div>
            <Button disabled={!text.trim()} onClick={() => router.push(`/chief?plan=${encodeURIComponent(`[${title}] ${text}`)}`)}>계획 수립 요청</Button>
          </div>
        </Card>
        <Card>
          <CardHeader title="구현된 기능" />
          <ul className="list-disc space-y-1 p-4 pl-8 text-sm">{implemented.map((x) => <li key={x}>{x}</li>)}</ul>
        </Card>
        {children}
        <Card className="xl:col-span-2">
          <CardHeader title="최근 실행" />
          <ul className="divide-y divide-border">
            {mine.map((r) => (
              <li key={r.id} className="flex items-center gap-2 px-4 py-2 text-sm">
                <Badge>{r.kind}</Badge><span className="min-w-0 flex-1 truncate">{r.title}</span>
                <MockBadge show={r.mock} /><span className="text-xs text-muted">{usd(r.cost_usd)} · {kst(r.started_at)}</span><StatusBadge status={r.status} />
              </li>
            ))}
          </ul>
          {mine.length === 0 && <Empty>실행 이력 없음 · <Link className="text-accent" href="/agents">전체 에이전트 현황</Link></Empty>}
        </Card>
      </div>
    </div>
  );
}
