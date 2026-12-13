"use client";
import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { kst } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Badge, Button, Card, CardHeader, Empty, ErrorText, Md, MockBadge, PageTitle } from "@/components/ui";

function ReportView({ id }: { id: number }) {
  const { data: r, error } = useApi<any>(`/api/reports/${id}`);
  if (error) return <ErrorText error={error} />;
  if (!r) return <div className="text-sm text-muted">불러오는 중…</div>;
  const meta = r.content_json?._meta ?? {};
  return (
    <div>
      <Link href="/reports" className="text-xs text-accent">← 보고서 목록</Link>
      <PageTitle title={r.title} desc={`${kst(r.created_at)} · ${meta.model ?? r.provider ?? ""}`}
        right={<div className="flex items-center gap-2">
          <MockBadge show={meta.mock} />
          {meta.unsupported_claims > 0 && <Badge tone="warn">근거 미확인 {meta.unsupported_claims}건</Badge>}
          {r.docx && <a href={`/api/documents/${r.docx.id}/download`}><Button size="sm"><Download size={14} /> DOCX 다운로드</Button></a>}
        </div>} />
      <Card className="p-5"><Md>{r.content_md}</Md></Card>
    </div>
  );
}

function ReportList() {
  const { data } = useApi<any[]>("/api/reports?limit=100");
  return (
    <div>
      <PageTitle title="보고서" desc="전략 보고서·브리핑·업무 리뷰" />
      <Card>
        <CardHeader title="전체" />
        <ul className="divide-y divide-border">
          {(data ?? []).map((r) => (
            <li key={r.id} className="flex items-center gap-2 px-4 py-2 text-sm">
              <Badge>{r.kind}</Badge>
              <Link href={`/reports?id=${r.id}`} className="min-w-0 flex-1 truncate hover:text-accent">{r.title}</Link>
              <span className="text-xs text-muted">{kst(r.created_at)}</span>
            </li>
          ))}
        </ul>
        {(data ?? []).length === 0 && <Empty>보고서 없음</Empty>}
      </Card>
    </div>
  );
}

function Inner() {
  const id = Number(useSearchParams().get("id"));
  return id ? <ReportView key={id} id={id} /> : <ReportList />;
}

export default function ReportsPage() {
  return <Suspense fallback={<div className="text-sm text-muted">불러오는 중…</div>}><Inner /></Suspense>;
}
