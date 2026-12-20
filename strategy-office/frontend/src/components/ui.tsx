"use client";
// shadcn/ui 규약(cva + tailwind-merge)을 따른 최소 컴포넌트 세트
import { cva, type VariantProps } from "class-variance-authority";
import clsx, { type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import * as React from "react";

export const cn = (...c: ClassValue[]) => twMerge(clsx(c));

const buttonV = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-sm font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-accent cursor-pointer",
  {
    variants: {
      variant: {
        primary: "bg-accent text-white hover:opacity-90",
        outline: "border border-border bg-panel hover:bg-panel-2",
        ghost: "hover:bg-panel-2",
        danger: "bg-bad text-white hover:opacity-90",
      },
      size: { sm: "h-7 px-2.5 text-xs", md: "h-9 px-3.5", icon: "h-8 w-8" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export function Button({
  className,
  variant,
  size,
  ...p
}: React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonV>) {
  return <button className={cn(buttonV({ variant, size }), className)} {...p} />;
}

export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("min-w-0 rounded-xl border border-border bg-panel", className)} {...p} />;
}

export function CardHeader({
  title,
  subtitle,
  right,
  icon,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  right?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-2 border-b border-border px-4 py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2 font-semibold">
          {icon}
          {title}
        </div>
        {subtitle && <div className="mt-0.5 text-xs text-muted">{subtitle}</div>}
      </div>
      {right}
    </div>
  );
}

const badgeV = cva("inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap", {
  variants: {
    tone: {
      neutral: "bg-panel-2 text-muted",
      accent: "bg-accent-soft text-accent",
      good: "bg-good/10 text-good",
      warn: "bg-warn/10 text-warn",
      bad: "bg-bad/10 text-bad",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ tone, className, ...p }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeV>) {
  return <span className={cn(badgeV({ tone }), className)} {...p} />;
}

export function MockBadge({ show = true }: { show?: boolean }) {
  if (!show) return null;
  return (
    <Badge tone="warn" title="실제 LLM이 아닌 규칙 기반 Mock Provider 출력">
      MOCK 응답
    </Badge>
  );
}

const STATUS: Record<string, [string, "neutral" | "accent" | "good" | "warn" | "bad"]> = {
  done: ["완료", "good"],
  succeeded: ["성공", "good"],
  ok: ["정상", "good"],
  executed: ["실행됨", "good"],
  approved: ["승인", "good"],
  active: ["진행", "accent"],
  running: ["실행 중", "accent"],
  doing: ["진행 중", "accent"],
  queued: ["대기", "neutral"],
  todo: ["할 일", "neutral"],
  pending: ["대기", "warn"],
  planning: ["계획 중", "neutral"],
  awaiting_approval: ["검토 대기", "warn"],
  blocked: ["막힘", "bad"],
  failed: ["실패", "bad"],
  rejected: ["거절", "neutral"],
  cancelled: ["취소", "neutral"],
  partial: ["부분", "warn"],
  unsupported: ["미지원", "bad"],
  needs_vision: ["비전 필요", "warn"],
  unverified: ["미검증", "warn"],
  planned: ["미구현", "neutral"],
  none: ["미분석", "neutral"],
};

export function StatusBadge({ status }: { status?: string | null }) {
  const [label, tone] = STATUS[status ?? ""] ?? [status ?? "-", "neutral"];
  return <Badge tone={tone}>{label}</Badge>;
}

export function Input({ className, ...p }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-9 w-full rounded-md border border-border bg-panel px-3 text-sm outline-none focus:border-accent",
        className,
      )}
      {...p}
    />
  );
}

export function Textarea({ className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "w-full rounded-md border border-border bg-panel px-3 py-2 text-sm outline-none focus:border-accent",
        className,
      )}
      {...p}
    />
  );
}

export function Select({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn("h-9 rounded-md border border-border bg-panel px-2 text-sm outline-none focus:border-accent", className)}
      {...p}
    />
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="px-4 py-6 text-center text-sm text-muted">{children}</div>;
}

export function PageTitle({ title, desc, right }: { title: string; desc?: string; right?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h1 className="text-xl font-bold">{title}</h1>
        {desc && <p className="mt-1 text-sm text-muted">{desc}</p>}
      </div>
      {right}
    </div>
  );
}

export function PhaseNotice({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-4 rounded-lg border border-dashed border-warn/50 bg-warn/5 px-4 py-3 text-sm text-warn">{children}</div>
  );
}

export function Md({ children }: { children: string }) {
  return (
    <div className="md">
      <Markdown remarkPlugins={[remarkGfm]} components={{ a: (p) => <a {...p} target="_blank" rel="noreferrer noopener" /> }}>
        {children}
      </Markdown>
    </div>
  );
}

export function ErrorText({ error }: { error?: string | null }) {
  if (!error) return null;
  return <div className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">{error}</div>;
}

export const SECURITY_LEVELS = [
  ["public", "공개"],
  ["internal", "내부"],
  ["confidential", "대외비"],
  ["secret", "극비(외부 LLM 전송 불가)"],
] as const;
