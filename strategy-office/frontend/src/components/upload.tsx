"use client";
import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { api } from "@/lib/api";
import { waitJob } from "@/lib/hooks";
import { ProjectSelect } from "./common";
import { Button, ErrorText, Select, SECURITY_LEVELS } from "./ui";

const ACCEPT = ".pdf,.docx,.pptx,.xlsx,.csv,.txt,.md,.hwp,.hwpx,.png,.jpg,.jpeg,.webp,.gif";

export function UploadBox({ projectId, defaultLevel = "internal", onDone, chooseProject = false }: {
  projectId?: number | null; defaultLevel?: string; onDone?: () => void; chooseProject?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [level, setLevel] = useState(defaultLevel);
  const [pid, setPid] = useState<number | null>(projectId ?? null);
  const [status, setStatus] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setErr(null);
    for (const f of Array.from(files)) {
      const fd = new FormData();
      fd.append("file", f);
      if (pid) fd.append("project_id", String(pid));
      fd.append("security_level", level);
      fd.append("analyze", "true");
      try {
        setStatus(`${f.name} 업로드·파싱 중…`);
        const d = await api.upload("/api/documents", fd);
        if (d.parse_status !== "ok") setErr(`${f.name}: ${d.parse_error ?? d.parse_status}${d.parse_hint ? ` → ${d.parse_hint}` : ""}`);
        onDone?.();
        if (d.job_id) {
          const j = await waitJob(d.job_id, (x) => setStatus(`${f.name} AI 분석: ${x.status}`));
          setStatus(j.status === "succeeded" ? `${f.name} 분석 완료${j.result?.compared ? " (이전 협의와 비교 포함)" : ""}` : `${f.name} 분석 ${j.status}: ${j.error ?? ""}`);
        } else setStatus(`${f.name} 업로드 완료`);
        onDone?.();
      } catch (e: any) {
        setErr(`${f.name}: ${e.message}`);
        setStatus(null);
      }
    }
    if (ref.current) ref.current.value = "";
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {chooseProject && <ProjectSelect value={pid} onChange={setPid} className="h-8 text-xs" />}
        <Select className="h-8 text-xs" value={level} onChange={(e) => setLevel(e.target.value)} title="보안등급">
          {SECURITY_LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
        <Button size="sm" onClick={() => ref.current?.click()}><Upload size={14} /> 파일 업로드</Button>
        <input ref={ref} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => upload(e.target.files)} />
      </div>
      <div className="text-[11px] text-muted">PDF·DOCX·PPTX·XLSX·CSV·TXT·MD·HWPX·HWP(실험)·이미지(Claude 비전) · 최대 50MB</div>
      {status && <div className="text-xs text-accent">{status}</div>}
      <ErrorText error={err} />
    </div>
  );
}
