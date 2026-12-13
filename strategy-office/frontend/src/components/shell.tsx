"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Bell, Bot, Briefcase, CheckSquare, FileText, FolderKanban, Globe2, Landmark, LayoutDashboard, LineChart,
  Library, LogOut, Menu, Moon, PanelRight, Settings, Sun, Timer, UserRoundCog, X,
} from "lucide-react";
import { api, kst } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Badge, Button, cn, StatusBadge, Textarea } from "./ui";

export const NAV = [
  { href: "/", label: "Command Center", icon: LayoutDashboard },
  { href: "/chief", label: "AI 비서실장", icon: UserRoundCog },
  { href: "/agents", label: "AI Agents", icon: Bot },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/market", label: "Market Intelligence", icon: LineChart },
  { href: "/finance", label: "Investment & Finance", icon: Briefcase },
  { href: "/global", label: "Global Business", icon: Globe2 },
  { href: "/policy", label: "Policy & R&D", icon: Landmark },
  { href: "/knowledge", label: "Knowledge Base", icon: Library },
  { href: "/automations", label: "Automations", icon: Timer },
  { href: "/documents", label: "Documents", icon: FileText },
  { href: "/approvals", label: "Approval Center", icon: CheckSquare },
  { href: "/settings", label: "Settings", icon: Settings },
];

function Sidebar({ onNavigate, pending }: { onNavigate?: () => void; pending: number }) {
  const path = usePathname();
  return (
    <nav className="flex h-full flex-col gap-0.5 p-3">
      <div className="mb-4 px-2">
        <div className="text-[11px] font-semibold tracking-widest text-accent">STORYTACO</div>
        <div className="text-[15px] font-bold leading-tight">Personal AI<br />Strategy Office</div>
      </div>
      {NAV.map((n) => {
        const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
        const Icon = n.icon;
        return (
          <Link
            key={n.href}
            href={n.href}
            onClick={onNavigate}
            className={cn(
              "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px]",
              active ? "bg-accent-soft font-semibold text-accent" : "text-muted hover:bg-panel-2 hover:text-text",
            )}
          >
            <Icon size={16} />
            <span className="flex-1">{n.label}</span>
            {n.href === "/approvals" && pending > 0 && <Badge tone="warn">{pending}</Badge>}
          </Link>
        );
      })}
    </nav>
  );
}

function AssistantPanel() {
  const router = useRouter();
  const [text, setText] = useState("");
  const jobs = useApi<any[]>("/api/jobs?status=queued,running,failed&limit=8", 4000);
  const health = useApi<any>("/api/dashboard", 30000);
  const worker = health.data?.agents?.worker_alive;
  return (
    <div className="flex h-full flex-col gap-4 p-4">
      <div>
        <div className="mb-2 text-sm font-semibold">AI 업무 비서</div>
        <Textarea
          rows={4}
          placeholder="무엇이든 요청하세요. 예: FMV 일본 퍼블리싱 협상 현황 정리"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && text.trim()) {
              router.push(`/chief?q=${encodeURIComponent(text)}`);
              setText("");
            }
          }}
        />
        <div className="mt-2 flex gap-2">
          <Button size="sm" disabled={!text.trim()} onClick={() => { router.push(`/chief?q=${encodeURIComponent(text)}`); setText(""); }}>
            질문하기
          </Button>
          <Button size="sm" variant="outline" disabled={!text.trim()} onClick={() => { router.push(`/chief?plan=${encodeURIComponent(text)}`); setText(""); }}>
            작업 계획 수립
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <div className="mb-2 flex items-center justify-between text-sm font-semibold">
          실행 중인 업무
          <Badge tone={worker ? "good" : "bad"} title="백그라운드 워커 하트비트(2분 이내)">
            워커 {worker ? "동작" : "중지"}
          </Badge>
        </div>
        <div className="space-y-2 overflow-y-auto">
          {(jobs.data ?? []).length === 0 && <div className="text-xs text-muted">대기·실행 중인 작업 없음</div>}
          {(jobs.data ?? []).map((j) => (
            <Link key={j.id} href={`/automations?job=${j.id}`} className="block rounded-md border border-border p-2 text-xs hover:bg-panel-2">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{j.title || j.type}</span>
                <StatusBadge status={j.status} />
              </div>
              <div className="mt-1 text-muted">#{j.id} · {kst(j.created_at)}{j.error ? ` · ${j.error.slice(0, 60)}` : ""}</div>
            </Link>
          ))}
        </div>
        {!worker && (
          <p className="mt-3 text-xs text-warn">
            워커가 꺼져 있으면 분석·리서치·보고서·자동화가 대기 상태로 남습니다. README의 실행 절차를 확인하세요.
          </p>
        )}
      </div>
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<any>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [showNoti, setShowNoti] = useState(false);
  const noti = useApi<any>("/api/notifications", 15000);
  const approvals = useApi<any[]>("/api/approvals", 15000);

  useEffect(() => {
    api.get("/api/auth/me").then(setMe).catch(() => {});
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("so-theme", next ? "dark" : "light");
  };

  if (!me) return <div className="p-10 text-sm text-muted">불러오는 중…</div>;
  const pending = approvals.data?.length ?? 0;

  return (
    <div className="flex h-dvh overflow-hidden">
      <aside className="hidden w-60 shrink-0 overflow-y-auto border-r border-border bg-panel lg:block">
        <Sidebar pending={pending} />
      </aside>
      {navOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setNavOpen(false)}>
          <div className="absolute inset-0 bg-black/30" />
          <aside className="absolute left-0 top-0 h-full w-64 overflow-y-auto bg-panel" onClick={(e) => e.stopPropagation()}>
            <Sidebar pending={pending} onNavigate={() => setNavOpen(false)} />
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-panel px-3">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setNavOpen(true)} aria-label="메뉴">
            <Menu size={18} />
          </Button>
          <div className="flex-1 truncate text-xs text-muted">
            {new Date().toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "full" })} · Asia/Seoul
          </div>
          <div className="relative">
            <Button variant="ghost" size="icon" aria-label="알림" onClick={() => { setShowNoti(!showNoti); if (!showNoti) api.post("/api/notifications/read").then(() => noti.reload()); }}>
              <Bell size={17} />
              {(noti.data?.unread ?? 0) > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-bad" />}
            </Button>
            {showNoti && (
              <div className="absolute right-0 top-10 z-30 max-h-96 w-80 overflow-y-auto rounded-lg border border-border bg-panel shadow-lg">
                {(noti.data?.items ?? []).length === 0 && <div className="p-4 text-xs text-muted">알림 없음</div>}
                {(noti.data?.items ?? []).map((n: any) => (
                  <Link key={n.id} href={n.link || "#"} onClick={() => setShowNoti(false)} className="block border-b border-border p-3 text-xs hover:bg-panel-2">
                    <div className={cn("font-medium", n.level === "error" && "text-bad")}>{n.title}</div>
                    {n.body && <div className="mt-0.5 line-clamp-2 text-muted">{n.body}</div>}
                    <div className="mt-1 text-[10px] text-muted">{kst(n.created_at)}</div>
                  </Link>
                ))}
              </div>
            )}
          </div>
          <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="테마">
            {dark ? <Sun size={17} /> : <Moon size={17} />}
          </Button>
          <Button variant="ghost" size="icon" className="xl:hidden" onClick={() => setRightOpen(true)} aria-label="AI 업무 비서">
            <PanelRight size={17} />
          </Button>
          <span className="hidden text-xs text-muted sm:inline">{me.name}</span>
          <Button variant="ghost" size="icon" aria-label="로그아웃" onClick={async () => { await api.post("/api/auth/logout"); location.href = "/login"; }}>
            <LogOut size={16} />
          </Button>
        </header>
        <div className="flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 overflow-y-auto p-4 md:p-6">{children}</main>
          <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-border bg-panel xl:block">
            <AssistantPanel />
          </aside>
        </div>
      </div>
      {rightOpen && (
        <div className="fixed inset-0 z-40 xl:hidden" onClick={() => setRightOpen(false)}>
          <div className="absolute inset-0 bg-black/30" />
          <aside className="absolute right-0 top-0 h-full w-80 max-w-[90vw] overflow-y-auto bg-panel" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-end p-2"><Button variant="ghost" size="icon" onClick={() => setRightOpen(false)}><X size={16} /></Button></div>
            <AssistantPanel />
          </aside>
        </div>
      )}
    </div>
  );
}
