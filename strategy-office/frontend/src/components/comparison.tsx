"use client";
import { Badge } from "./ui";

export const ST: Record<string, string> = { agreed: "합의", proposed: "제안(미합의)", open: "미결" };
export const TONE: Record<string, "good" | "warn" | "neutral"> = { agreed: "good", proposed: "warn", open: "neutral" };

export function Comparison({ c }: { c: any }) {
  return (
    <div className="space-y-3 text-sm">
      <div className="rounded-md bg-accent-soft p-3 text-accent">{c.summary}</div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {(["agreed", "proposed", "open"] as const).map((k) => (
          <div key={k} className="rounded-md border border-border p-3">
            <div className="mb-1 text-xs font-semibold"><Badge tone={TONE[k]}>{ST[k]}</Badge></div>
            <ul className="list-disc space-y-1 pl-4 text-xs">{(c.agreed_vs_proposed?.[k] ?? []).map((x: string, i: number) => <li key={i}>{x}</li>)}</ul>
          </div>
        ))}
      </div>
      {c.changed?.length > 0 && (
        <table className="w-full text-xs"><thead><tr className="text-left text-muted"><th className="py-1">변경 항목</th><th>이전</th><th>현재</th></tr></thead>
          <tbody>{c.changed.map((x: any, i: number) => <tr key={i} className="border-t border-border align-top"><td className="py-1 pr-2">{x.item}</td><td className="pr-2 text-muted">{x.before}</td><td>{x.after}</td></tr>)}</tbody></table>
      )}
      {c.new?.length > 0 && <div className="text-xs"><b>신규:</b> {c.new.map((x: any) => `${x.item} (${ST[x.status] ?? x.status})`).join(" / ")}</div>}
      {c.dropped?.length > 0 && <div className="text-xs text-muted"><b>이번에 언급 없음:</b> {c.dropped.map((x: any) => x.item).join(" / ")}</div>}
      {c.watch_points?.length > 0 && <div className="text-xs text-warn"><b>확인 필요:</b> {c.watch_points.join(" / ")}</div>}
    </div>
  );
}

