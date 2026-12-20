"use client";
import { useEffect, useState } from "react";
import { api, kst, usd } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { KakaoCard } from "@/components/kakao-settings";
import { Badge, Button, Card, CardHeader, Empty, ErrorText, Input, PageTitle, SECURITY_LEVELS, Select, Textarea } from "@/components/ui";

const PURPOSES: [string, string][] = [["chief", "비서실장·계획"], ["report", "보고서"], ["analysis", "문서 분석"], ["research", "리서치"], ["long_context", "장문 맥락"], ["light", "경량(요약·분류)"], ["vision", "이미지 판독"]];
const FEAT_TONE: Record<string, "good" | "warn" | "neutral" | "bad"> = { done: "good", partial: "warn", unverified: "warn", planned: "neutral" };
const FEAT_LABEL: Record<string, string> = { done: "구현·검증", partial: "일부", unverified: "미검증", planned: "미구현" };

function Keys({ providers, reload }: { providers: any[]; reload: () => void }) {
  const [val, setVal] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader title="LLM API 키" subtitle="서버에서 암호화(Fernet) 저장 · 화면에는 끝 4자리만 표시 · 소비자 구독 계정 연동은 지원하지 않습니다" />
      <div className="divide-y divide-border">
        {providers.map((p) => (
          <div key={p.provider} className="space-y-2 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <b className="w-24">{p.provider}</b>
              {p.configured ? <Badge tone="good">연결됨 …{p.last4} ({p.source === "env" ? "환경변수" : "설정 저장"})</Badge> : <Badge tone="neutral">키 없음 → Mock</Badge>}
              {p.configured && <Button size="sm" variant="outline" onClick={async () => {
                setMsg({ ...msg, [p.provider]: "테스트 중…" });
                const r = await api.post(`/api/settings/providers/${p.provider}/test`, {}).catch((e) => ({ ok: false, error: e.message }));
                setMsg({ ...msg, [p.provider]: r.ok ? `OK · ${r.model} · ${r.latency_ms}ms · ${usd(r.cost_usd)}` : `실패: ${r.error}` });
              }}>연결 테스트</Button>}
              {p.source === "settings" && <Button size="sm" variant="ghost" onClick={async () => { if (confirm(`${p.provider} 키를 삭제할까요?`)) { await api.del(`/api/settings/keys/${p.provider}`); reload(); } }}>삭제</Button>}
              <span className="text-xs text-muted">{msg[p.provider]}</span>
            </div>
            <div className="flex gap-2">
              <Input type="password" autoComplete="off" placeholder={`${p.provider} API 키 입력`} value={val[p.provider] ?? ""} onChange={(e) => setVal({ ...val, [p.provider]: e.target.value })} />
              <Button size="sm" disabled={!val[p.provider]} onClick={async () => {
                setErr(null);
                try { await api.put(`/api/settings/keys/${p.provider}`, { api_key: val[p.provider] }); setVal({ ...val, [p.provider]: "" }); reload(); } catch (e: any) { setErr(e.message); }
              }}>저장</Button>
            </div>
          </div>
        ))}
      </div>
      <div className="px-4 pb-3"><ErrorText error={err} /></div>
    </Card>
  );
}

export default function SettingsPage() {
  const s = useApi<any>("/api/settings");
  const usage = useApi<any>("/api/usage?days=30");
  const feats = useApi<any[]>("/api/features");
  const audit = useApi<any[]>("/api/audit?limit=50");
  const [cfg, setCfg] = useState<any>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [feeds, setFeeds] = useState("");
  useEffect(() => {
    if (s.data && !cfg) {
      setCfg(structuredClone(s.data.settings));
      setFeeds((s.data.settings.research?.rss_feeds ?? []).map((f: any) => `${f.name} | ${f.url}`).join("\n"));
    }
  }, [s.data, cfg]);
  if (!s.data || !cfg) return <PageTitle title="설정" desc="불러오는 중…" />;

  const set = (path: string[], v: any) => {
    const next = structuredClone(cfg);
    let o = next;
    for (const k of path.slice(0, -1)) o = o[k] ??= {};
    o[path[path.length - 1]] = v;
    setCfg(next);
  };
  const save = async () => {
    setErr(null); setSaved(null);
    const rss = feeds.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const [name, url] = l.includes("|") ? l.split("|").map((x) => x.trim()) : [l, l];
      return { name, url };
    });
    try {
      const r = await api.put("/api/settings", { routing: cfg.routing, effort: cfg.effort, cost: cfg.cost, security: cfg.security, research: { ...cfg.research, rss_feeds: rss }, embedding: cfg.embedding });
      setCfg(structuredClone(r.settings)); setSaved("저장했습니다"); usage.reload();
    } catch (e: any) { setErr(e.message); }
  };

  return (
    <div>
      <PageTitle title="설정" desc={`시간대 ${s.data.timezone}${s.data.force_mock ? " · SO_FORCE_MOCK 켜짐 (모든 호출 Mock)" : ""}`} right={<Button onClick={save}>설정 저장</Button>} />
      {saved && <p className="mb-2 text-sm text-good">{saved}</p>}
      <ErrorText error={err} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Keys providers={s.data.providers} reload={s.reload} />
        <KakaoCard />

        <Card>
          <CardHeader title="비용·사용량" subtitle="한도 초과 시 LLM 호출이 차단되고 알림이 남습니다" />
          <div className="space-y-3 p-4 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <label>일 한도(USD)<Input type="number" step="0.5" value={cfg.cost.daily_limit_usd} onChange={(e) => set(["cost", "daily_limit_usd"], Number(e.target.value))} /></label>
              <label>월 한도(USD)<Input type="number" step="1" value={cfg.cost.monthly_limit_usd} onChange={(e) => set(["cost", "monthly_limit_usd"], Number(e.target.value))} /></label>
            </div>
            <p>오늘 {usd(usage.data?.today_usd)} · 이번 달 {usd(usage.data?.month_usd)}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-muted"><tr><th className="text-left">모델(30일)</th><th>호출</th><th>오류</th><th>평균 지연</th><th>토큰 in/out</th><th>비용</th></tr></thead>
                <tbody>{(usage.data?.by_model ?? []).map((m: any) => (
                  <tr key={m.provider + m.model} className="border-t border-border"><td>{m.provider}/{m.model}</td><td className="text-center">{m.calls}</td><td className="text-center">{m.errors}</td><td className="text-center">{m.avg_latency_ms}ms</td><td className="text-center">{m.tokens_in}/{m.tokens_out}</td><td className="text-right">{usd(m.cost_usd)}</td></tr>
                ))}</tbody>
              </table>
              {(usage.data?.by_model ?? []).length === 0 && <Empty>호출 기록 없음</Empty>}
            </div>
          </div>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="용도별 모델 라우팅" subtitle="위에서부터 키가 있는 첫 후보를 사용 · 없으면 Mock · OpenAI/Gemini 모델명은 실호출 미검증" />
          <div className="divide-y divide-border">
            {PURPOSES.map(([k, label]) => (
              <div key={k} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
                <span className="w-32 shrink-0">{label}</span>
                {(cfg.routing[k] ?? []).map((c: any, i: number) => (
                  <span key={i} className="flex items-center gap-1">
                    <Select value={c.provider} onChange={(e) => { const arr = [...cfg.routing[k]]; arr[i] = { ...c, provider: e.target.value }; set(["routing", k], arr); }}>
                      <option>anthropic</option><option>openai</option><option>gemini</option>
                    </Select>
                    <Input className="w-44" value={c.model} onChange={(e) => { const arr = [...cfg.routing[k]]; arr[i] = { ...c, model: e.target.value }; set(["routing", k], arr); }} />
                    <button className="text-xs text-muted hover:text-bad" onClick={() => set(["routing", k], cfg.routing[k].filter((_: any, j: number) => j !== i))}>✕</button>
                  </span>
                ))}
                <button className="text-xs text-accent" onClick={() => set(["routing", k], [...(cfg.routing[k] ?? []), { provider: "anthropic", model: "claude-sonnet-5-5" }])}>+ 후보</button>
                {cfg.effort?.[k] !== undefined && (
                  <Select value={cfg.effort[k]} onChange={(e) => set(["effort", k], e.target.value)}>
                    {["low", "medium", "high", "xhigh"].map((x) => <option key={x}>{x}</option>)}
                  </Select>
                )}
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title="외부 전송·보안" />
          <div className="space-y-3 p-4 text-sm">
            <label className="block">외부 LLM에 보낼 수 있는 최고 보안등급
              <Select value={cfg.security.max_external_level} onChange={(e) => set(["security", "max_external_level"], e.target.value)}>
                {SECURITY_LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </label>
            <p className="text-xs text-muted">이 등급을 넘는 문서·기억은 LLM 컨텍스트에서 제외되고, 각 호출의 전송 범위가 기록됩니다. 외부 웹·문서 내용은 명령으로 실행되지 않습니다.</p>
          </div>
        </Card>

        <Card>
          <CardHeader title="리서치·임베딩" />
          <div className="space-y-3 p-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={!!cfg.research.web_search_enabled} onChange={(e) => set(["research", "web_search_enabled"], e.target.checked)} /> Claude 웹 검색 사용 (검색 1회당 $0.01 추가)</label>
            <label className="block">요청당 최대 검색 수<Input type="number" min={1} max={20} value={cfg.research.max_searches} onChange={(e) => set(["research", "max_searches"], Number(e.target.value))} /></label>
            <label className="block">RSS 피드 (한 줄에 `이름 | URL`)<Textarea rows={5} value={feeds} onChange={(e) => setFeeds(e.target.value)} /></label>
            <label className="block">임베딩
              <Select value={cfg.embedding.provider} onChange={(e) => set(["embedding"], { provider: e.target.value, model: { local: "local-hash-v1", openai: "text-embedding-3-small", gemini: "text-embedding-004" }[e.target.value as "local"] })}>
                <option value="local">local (어휘 해시, 무료)</option><option value="openai">openai (미검증)</option><option value="gemini">gemini (미검증)</option>
              </Select>
            </label>
            <p className="text-xs text-muted">임베딩을 바꾼 뒤에는 지식 메뉴에서 재색인을 실행하세요.</p>
          </div>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="기능 구현 상태" subtitle="미구현 기능을 동작하는 것처럼 표시하지 않습니다" />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>{(feats.data ?? []).map((f) => (
                <tr key={f.key} className="border-t border-border"><td className="px-4 py-1.5">{f.name}</td><td><Badge tone={FEAT_TONE[f.status]}>{FEAT_LABEL[f.status] ?? f.status}</Badge></td><td className="px-4 text-xs text-muted">{f.note}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="감사 로그 (최근 50건)" />
          <ul className="divide-y divide-border text-xs">
            {(audit.data ?? []).map((a) => (
              <li key={a.id} className="flex gap-2 px-4 py-1.5"><span className="w-36 shrink-0 text-muted">{kst(a.created_at)}</span><b>{a.action}</b><span className="text-muted">{a.target_type} {a.target_id}</span><span className="truncate text-muted">{a.detail ? JSON.stringify(a.detail) : ""}</span></li>
            ))}
          </ul>
          {(audit.data ?? []).length === 0 && <Empty>기록 없음</Empty>}
        </Card>
      </div>
    </div>
  );
}
