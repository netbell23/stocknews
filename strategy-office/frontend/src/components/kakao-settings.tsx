"use client";
import { useEffect, useState } from "react";
import { api, kst } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Badge, Button, Card, CardHeader, ErrorText, Input } from "./ui";

const EVENTS: [string, string][] = [
  ["approval", "승인 요청"], ["briefing", "브리핑"], ["review", "일·주·월간 보고"], ["report", "보고서 완료"],
  ["run", "계획 실행 완료"], ["job_failed", "작업 실패"], ["analysis", "문서 분석 완료"],
];
const BRIDGE_STATE: Record<string, string> = {
  ok: "동작 중", disabled: "꺼짐", no_room: "창 제목 미설정", no_window: "채팅방 창 없음",
  waiting_idle: "PC 사용 중 — 대기", send_error: "답장 실패",
};

export function KakaoCard() {
  const st = useApi<any>("/api/kakao/status", 10000);
  const s = useApi<any>("/api/settings");
  const [cfg, setCfg] = useState<any>(null);
  const [keys, setKeys] = useState({ rest_api_key: "", client_secret: "" });
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (s.data && !cfg) setCfg(structuredClone(s.data.settings.kakao)); }, [s.data, cfg]);
  const d = st.data;
  const run = async (f: () => Promise<any>, ok: string) => {
    setErr(null); setMsg(null);
    try { await f(); setMsg(ok); st.reload(); } catch (e: any) { setErr(e.message); }
  };
  const save = (next: any) => run(async () => { const r = await api.put("/api/settings", { kakao: next }); setCfg(structuredClone(r.settings.kakao)); }, "카카오 설정을 저장했습니다");
  if (!d || !cfg) return <Card className="xl:col-span-2"><CardHeader title="카카오톡" subtitle="불러오는 중…" /></Card>;
  const b = cfg.bridge;

  return (
    <Card className="xl:col-span-2">
      <CardHeader title="카카오톡" subtitle="알림은 공식 '나에게 보내기'로 내 카톡에 오고, 명령은 '나와의 채팅'에 /명령 을 쓰면 PC 브리지가 읽어 답합니다"
        right={d.connected ? <Badge tone="good">연결됨</Badge> : <Badge tone="neutral">미연결</Badge>} />
      <div className="grid grid-cols-1 gap-4 p-4 text-sm lg:grid-cols-3">
        <section className="space-y-2">
          <h3 className="font-medium">1. 연결 (Strategy Office 전용 토큰)</h3>
          <p className="text-xs text-muted">카카오 앱 키: {d.app_key_configured ? `설정됨 (${d.app_key_source === "env" ? "환경변수" : "설정 저장"})` : "없음"}</p>
          {!d.app_key_configured && (
            <div className="space-y-1">
              <Input placeholder="REST API 키" value={keys.rest_api_key} onChange={(e) => setKeys({ ...keys, rest_api_key: e.target.value })} />
              <Input type="password" placeholder="Client Secret (사용 시)" value={keys.client_secret} onChange={(e) => setKeys({ ...keys, client_secret: e.target.value })} />
              <Button size="sm" onClick={() => run(() => api.put("/api/kakao/app-keys", keys), "앱 키를 저장했습니다")}>앱 키 저장</Button>
            </div>
          )}
          <ol className="list-decimal space-y-1 pl-4 text-xs text-muted">
            <li>아래 버튼으로 카카오 로그인 창을 열고 &apos;카카오톡 메시지 전송&apos;에 동의</li>
            <li>로그인 후 열리는 <code>http://localhost/?code=…</code> 페이지는 연결 오류가 나도 정상입니다 — 주소창 URL 전체를 복사</li>
            <li>아래 칸에 붙여넣고 연결</li>
          </ol>
          <Button size="sm" variant="outline" disabled={!d.app_key_configured} onClick={async () => {
            try { const r = await api.get<any>("/api/kakao/authorize-url"); window.open(r.url, "_blank", "noopener"); } catch (e: any) { setErr(e.message); }
          }}>카카오 로그인 열기</Button>
          <div className="flex gap-2">
            <Input placeholder="http://localhost/?code=..." value={url} onChange={(e) => setUrl(e.target.value)} />
            <Button size="sm" disabled={!url} onClick={() => run(async () => { await api.post("/api/kakao/connect", { redirected_url: url }); setUrl(""); }, "카카오에 연결했습니다")}>연결</Button>
          </div>
          {d.connected && (
            <div className="space-y-1 text-xs text-muted">
              <p>연결 {kst(d.connected_at)} · 재연결 필요 시점 {kst(d.refresh_expires_at, false)} · 오늘 발송 {d.sent_today}/{cfg.daily_limit}</p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => run(() => api.post("/api/kakao/test", {}), "테스트 메시지를 보냈습니다 — 카톡 '나와의 채팅'을 확인하세요")}>테스트 메시지</Button>
                <Button size="sm" variant="ghost" onClick={() => { if (confirm("카카오 연결을 해제할까요?")) run(() => api.del("/api/kakao"), "연결을 해제했습니다"); }}>연결 해제</Button>
              </div>
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">2. 알림 보내기</h3>
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!cfg.enabled} onChange={(e) => save({ ...cfg, enabled: e.target.checked })} /> 카카오톡 알림 켜기</label>
          <div className="grid grid-cols-2 gap-1 text-xs">
            {EVENTS.map(([k, l]) => (
              <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={!!cfg.events?.[k]} onChange={(e) => save({ ...cfg, events: { ...cfg.events, [k]: e.target.checked } })} /> {l}</label>
            ))}
          </div>
          <label className="block text-xs">하루 최대 메시지 수
            <Input type="number" min={1} max={90} value={cfg.daily_limit} onChange={(e) => setCfg({ ...cfg, daily_limit: Number(e.target.value) })} onBlur={() => save(cfg)} />
          </label>
          <p className="text-xs text-muted">켠 뒤 생긴 알림만 보냅니다. 4건 이상 몰리면 1통으로 묶습니다. 카톡 텍스트는 200자까지 보여서 긴 글은 나눠 보냅니다. 메시지의 링크는 이 PC에서만 열립니다.</p>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">3. 카톡으로 명령 (나와의 채팅)</h3>
          <p className="text-xs">
            브리지: {d.bridge.alive ? <Badge tone={d.bridge.state === "ok" ? "good" : "warn"}>{BRIDGE_STATE[d.bridge.state] ?? d.bridge.state}</Badge> : <Badge tone="neutral">실행 안 됨</Badge>}
            {d.bridge.message && <span className="ml-1 text-muted">{d.bridge.message}</span>}
          </p>
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!b.enabled} onChange={(e) => save({ ...cfg, bridge: { ...b, enabled: e.target.checked } })} /> 명령 받기 켜기</label>
          <label className="block text-xs">&apos;나와의 채팅&apos; 창 제목 (보통 내 카톡 이름)
            <Input value={b.room_title} onChange={(e) => setCfg({ ...cfg, bridge: { ...b, room_title: e.target.value } })} onBlur={() => save(cfg)} />
          </label>
          <label className="block text-xs">PC 미사용 몇 초 후 읽을지
            <Input type="number" min={0} max={600} value={b.idle_sec} onChange={(e) => setCfg({ ...cfg, bridge: { ...b, idle_sec: Number(e.target.value) } })} onBlur={() => save(cfg)} />
          </label>
          <p className="text-xs text-muted">
            실행: <code>scripts\run-kakao-bridge.ps1</code>. PC 카톡에서 &apos;나와의 채팅&apos;을 더블클릭해 창으로 띄워 두세요.
            읽을 때 카톡 창이 잠깐 앞으로 나옵니다(비공식 자동화). 외부에 영향을 주는 승인은 카톡으로 할 수 없습니다.
            폰에서 <code>/도움</code> 을 보내 보세요.
          </p>
        </section>
      </div>
      <div className="px-4 pb-3">
        {msg && <p className="text-sm text-good">{msg}</p>}
        <ErrorText error={err} />
      </div>
    </Card>
  );
}
