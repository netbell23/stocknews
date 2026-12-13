"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button, Card, ErrorText, Input } from "@/components/ui";

export default function LoginPage() {
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get("/api/auth/status").then((s) => setNeedsSetup(s.needs_setup)).catch((e) => setErr(`API 서버에 연결할 수 없습니다: ${e.message}`));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (needsSetup) await api.post("/api/auth/setup", { email, name, password: pw });
      else await api.post("/api/auth/login", { email, password: pw });
      window.location.href = "/";
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-sm p-6">
        <div className="text-[11px] font-semibold tracking-widest text-accent">STORYTACO</div>
        <h1 className="mb-1 text-lg font-bold">Personal AI Strategy Office</h1>
        <p className="mb-5 text-xs text-muted">
          {needsSetup ? "최초 실행입니다. 소유자 계정을 만드세요 (이후 추가 가입 불가)." : "로그인"}
        </p>
        <form onSubmit={submit} className="space-y-3">
          <Input type="email" placeholder="이메일" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
          {needsSetup && <Input placeholder="이름" value={name} onChange={(e) => setName(e.target.value)} required />}
          <Input
            type="password"
            placeholder={needsSetup ? "비밀번호 (10자 이상)" : "비밀번호"}
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            required
            minLength={needsSetup ? 10 : 1}
            autoComplete={needsSetup ? "new-password" : "current-password"}
          />
          <ErrorText error={err} />
          <Button className="w-full" disabled={busy || needsSetup === null}>
            {needsSetup ? "계정 만들고 시작" : "로그인"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
