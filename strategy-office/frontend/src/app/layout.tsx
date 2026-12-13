import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Personal AI Strategy Office",
  description: "스토리타코 CSO 전용 AI 경영전략 운영체제",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

// 첫 페인트 전에 저장된 테마를 적용해 깜빡임을 막는다.
const themeScript = `try{if(localStorage.getItem('so-theme')==='dark')document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" suppressHydrationWarning className="h-full antialiased">
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
