"use client";
import Link from "next/link";
import { AlertTriangle, CalendarDays, CheckSquare, Lightbulb, ListTodo, Newspaper, Radio, Sparkles } from "lucide-react";
import { kst, usd } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Badge, Card, CardHeader, Empty, ErrorText, MockBadge, PageTitle, StatusBadge } from "@/components/ui";

const PRIO: Record<string, string> = { high: "높음", medium: "보통", low: "낮음" };

export default function CommandCenter() {
  const { data: d, error } = useApi<any>("/api/dashboard", 20000);
  if (error) return <ErrorText error={error} />;
  if (!d) return <div className="text-sm text-muted">불러오는 중…</div>;

  return (
    <div>
      <PageTitle
        title="Command Center"
        desc="오늘의 브리핑·의사결정·우선순위·프로젝트·에이전트 상태 (실데이터만 표시)"
        right={<div className="text-xs text-muted">이번 달 AI 비용 {usd(d.usage?.month_usd)} · 오늘 {usd(d.usage?.today_usd)}</div>}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            icon={<Sparkles size={16} className="text-accent" />}
            title="오늘의 AI 브리핑"
            subtitle={d.briefing ? kst(d.briefing.created_at) : "아직 생성된 브리핑 없음"}
            right={d.briefing && <MockBadge show={d.briefing.mock} />}
          />
          {d.briefing ? (
            <div className="p-4">
              <div className="font-medium">{d.briefing.headline || d.briefing.title}</div>
              <Link href="/market" className="mt-2 inline-block text-xs text-accent">전체 브리핑 보기 →</Link>
            </div>
          ) : (
            <Empty>
              Automations에서 &lsquo;산업 브리핑&rsquo;을 활성화하거나 <Link className="text-accent" href="/automations">지금 실행</Link>하세요.
            </Empty>
          )}
        </Card>

        <Card>
          <CardHeader icon={<CheckSquare size={16} className="text-warn" />} title="중요 의사결정 (승인 대기)" right={<Badge tone="warn">{d.decisions.length}</Badge>} />
          {d.decisions.length === 0 ? (
            <Empty>승인 대기 없음</Empty>
          ) : (
            <ul className="divide-y divide-border">
              {d.decisions.map((a: any) => (
                <li key={a.id} className="px-4 py-2.5 text-sm">
                  <Link href="/approvals" className="hover:text-accent">{a.title}</Link>
                  <div className="text-xs text-muted">{a.requested_by} · {kst(a.created_at)} {a.impact === "external" && <Badge tone="bad">외부 영향</Badge>}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            icon={<ListTodo size={16} className="text-accent" />}
            title="업무 우선순위"
            subtitle="마감일 → 우선순위 순"
            right={d.overdue > 0 && <Badge tone="bad">지연 {d.overdue}</Badge>}
          />
          {d.priorities.length === 0 ? (
            <Empty>미결 업무 없음</Empty>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {d.priorities.map((t: any) => (
                  <tr key={t.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2">
                      <Link href={`/projects?id=${t.project_id ?? ""}`} className="hover:text-accent">{t.title}</Link>
                      {t.created_by === "ai" && <Badge tone="accent" className="ml-1">AI 제안·승인됨</Badge>}
                    </td>
                    <td className="px-2 py-2 text-xs text-muted">{PRIO[t.priority]}</td>
                    <td className={`px-2 py-2 text-xs ${t.due_date && t.due_date < d.today ? "text-bad" : "text-muted"}`}>{t.due_date ?? "-"}</td>
                    <td className="px-4 py-2 text-right"><StatusBadge status={t.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card>
          <CardHeader icon={<Radio size={16} className="text-good" />} title="에이전트 실행 상태"
            right={<Badge tone={d.agents.worker_alive ? "good" : "bad"}>워커 {d.agents.worker_alive ? "동작" : "중지"}</Badge>} />
          <ul className="divide-y divide-border">
            {d.agents.running_jobs.map((j: any) => (
              <li key={`j${j.id}`} className="flex items-center justify-between gap-2 px-4 py-2 text-xs">
                <span className="truncate">{j.title || j.type}</span>
                <StatusBadge status={j.status} />
              </li>
            ))}
            {d.agents.recent_runs.map((r: any) => (
              <li key={`r${r.id}`} className="px-4 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">{r.title}</span>
                  <StatusBadge status={r.status} />
                </div>
                <div className="mt-0.5 text-muted">{r.agent} · {kst(r.started_at)} · {usd(r.cost_usd)} {r.mock && <MockBadge />}</div>
              </li>
            ))}
            {d.agents.recent_runs.length === 0 && <Empty>실행 이력 없음</Empty>}
          </ul>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="현재 프로젝트 현황" subtitle="진행률 = 완료 업무 / 전체 업무 (AI 추정치 아님)" right={<Link href="/projects" className="text-xs text-accent">전체 →</Link>} />
          <div className="grid grid-cols-1 gap-px bg-border sm:grid-cols-2">
            {d.projects.map((p: any) => (
              <Link key={p.id} href={`/projects?id=${p.id}`} className="bg-panel px-4 py-3 hover:bg-panel-2">
                <div className="flex items-center justify-between gap-2 text-sm font-medium">
                  <span className="truncate">{p.name}</span>
                  {p.is_demo && <Badge tone="warn">DEMO</Badge>}
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded bg-panel-2">
                  <div className="h-full bg-accent" style={{ width: `${p.progress_pct ?? 0}%` }} />
                </div>
                <div className="mt-1 text-xs text-muted">
                  {p.tasks_total ? `${p.tasks_done}/${p.tasks_total} 완료` : "등록된 업무 없음"} · 미결 {p.open_tasks}
                </div>
              </Link>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader icon={<CalendarDays size={16} />} title="다가오는 일정 (14일)" subtitle="업무 마감·마일스톤 기준 · 캘린더 미연동(Phase 2)" />
          {d.upcoming.length === 0 ? <Empty>예정 없음</Empty> : (
            <ul className="divide-y divide-border">
              {d.upcoming.map((u: any, i: number) => (
                <li key={i} className="flex gap-3 px-4 py-2 text-sm">
                  <span className="w-20 shrink-0 text-xs text-muted">{u.date}</span>
                  <span className="min-w-0 flex-1 truncate">{u.title}</span>
                  <Badge>{u.type}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader icon={<Lightbulb size={16} className="text-warn" />} title="신규 사업 기회" subtitle="최근 브리핑·보고서에서 추출" />
          {d.opportunities.length === 0 ? <Empty>아직 없음</Empty> : (
            <ul className="divide-y divide-border">
              {d.opportunities.map((o: any, i: number) => (
                <li key={i} className="px-4 py-2 text-sm">{o.text} {o.mock && <MockBadge />}
                  <div className="text-xs text-muted">{o.report_title}</div></li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader icon={<Newspaper size={16} />} title="중요 산업 뉴스·수집 출처" right={<Link href="/market" className="text-xs text-accent">더보기 →</Link>} />
          {d.news.length === 0 ? <Empty>수집된 출처 없음</Empty> : (
            <ul className="divide-y divide-border">
              {d.news.map((s: any) => (
                <li key={s.id} className="flex items-center gap-2 px-4 py-2 text-sm">
                  <Badge tone={s.reliability === "high" ? "good" : s.reliability === "low" ? "bad" : "neutral"}>{s.reliability}</Badge>
                  <a href={s.url} target="_blank" rel="noreferrer noopener" className="min-w-0 flex-1 truncate hover:text-accent">{s.title}</a>
                  <span className="shrink-0 text-xs text-muted">{s.publisher} · {s.published_at ?? "-"}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {!d.agents.worker_alive && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-warn/40 bg-warn/5 px-4 py-3 text-sm text-warn">
          <AlertTriangle size={16} /> 백그라운드 워커가 실행 중이 아닙니다 — 문서 분석·리서치·보고서·자동화가 대기합니다.
        </div>
      )}
    </div>
  );
}
