"use client";
import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { AgentPage } from "@/components/agent-page";
import { Comparison } from "@/components/comparison";
import { Button, Card, CardHeader, Empty, ErrorText, Select } from "@/components/ui";

function CompareTool() {
  const docs = useApi<any[]>("/api/documents?kind=upload");
  const rel = useApi<any>("/api/memories?type=relationship");
  const analyzed = (docs.data ?? []).filter((d) => d.analysis_status === "done");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Card className="xl:col-span-2">
        <CardHeader title="협의 비교" subtitle="분석이 끝난 두 문서를 골라 이전/현재 협의를 비교합니다 (같은 프로젝트 회의록은 업로드 시 자동 비교)" />
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap gap-2">
            <Select value={a} onChange={(e) => setA(e.target.value)}><option value="">이전 문서</option>{analyzed.map((d) => <option key={d.id} value={d.id}>{d.filename}</option>)}</Select>
            <Select value={b} onChange={(e) => setB(e.target.value)}><option value="">현재 문서</option>{analyzed.map((d) => <option key={d.id} value={d.id}>{d.filename}</option>)}</Select>
            <Button disabled={!a || !b || a === b || busy} onClick={async () => { setBusy(true); setErr(null); try { setRes(await api.post("/api/documents/compare", { previous_id: Number(a), current_id: Number(b) })); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } }}>{busy ? "비교 중…" : "비교"}</Button>
          </div>
          <ErrorText error={err} />
          {res && <Comparison c={res} />}
        </div>
      </Card>
      <Card className="xl:col-span-2">
        <CardHeader title="파트너 협의 이력 (Relationship Memory)" />
        <ul className="divide-y divide-border">
          {(rel.data?.items ?? []).map((m: any) => <li key={m.id} className="px-4 py-2 text-sm"><Link className="hover:text-accent" href={`/knowledge?id=${m.id}`}>{m.title}</Link> <span className="text-xs text-muted">v{m.version}</span></li>)}
        </ul>
        {(rel.data?.items ?? []).length === 0 && <Empty>회의록을 업로드하면 상대 기관별 협의 이력이 쌓입니다</Empty>}
      </Card>
    </>
  );
}

export default function GlobalPage() {
  return (
    <AgentPage
      agent="global"
      title="Global Business"
      desc="해외 파트너 조사, 일·영·중 비즈니스 번역, 회의록 정리, 이전/신규 협의 비교, 계약·협상 이슈 관리. 계약 조건과 미합의 제안을 구분합니다."
      implemented={["회의록 분석: 합의/제안/미결 구분, 결정·액션·리스크 추출", "이전 협의와 자동 비교 → 변경 이력 기억 저장", "상대 기관별 협의 이력 누적(버전 관리)", "액션 아이템 → 승인 후 업무 등록"]}
      planned={["해외 파트너 이메일 초안 → 승인 후 발송(Gmail/Outlook 연동)", "후속 미팅 일정 등록(Calendar 연동)"]}
      examples={["2차 회의록 기준으로 Sakura Interactive에 보낼 영문 후속 메일 초안", "일본 파트너와 미합의 조건 리스트와 협상 전략", "중국 퍼블리셔 후보 5곳 조사"]}
    >
      <CompareTool />
    </AgentPage>
  );
}
