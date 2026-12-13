"use client";
import { useApi } from "@/lib/hooks";
import { Select } from "./ui";

export function ProjectSelect({
  value,
  onChange,
  allowNone = true,
  className,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  allowNone?: boolean;
  className?: string;
}) {
  const { data } = useApi<any[]>("/api/projects");
  return (
    <Select className={className} value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      {allowNone && <option value="">프로젝트 없음(전체)</option>}
      {(data ?? []).map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </Select>
  );
}

export function SourcesList({ sources }: { sources: any[] }) {
  if (!sources?.length) return null;
  return (
    <div className="mt-2 space-y-1 border-t border-border pt-2">
      <div className="text-[11px] font-semibold text-muted">참고한 내부 자료</div>
      {sources.map((s, i) => (
        <div key={i} className="text-[11px] text-muted">
          R{i + 1}. {s.title} <span className="opacity-60">({s.type}#{s.id})</span>
        </div>
      ))}
    </div>
  );
}
