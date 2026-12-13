"use client";
import { AgentPage } from "@/components/agent-page";

export default function PolicyPage() {
  return (
    <AgentPage
      agent="policy"
      title="Policy & R&D"
      desc="문체부·콘진원·중기부 정책, 정부지원사업·R&D 공고, 문화기술 동향. 공식 공고문을 우선하고 사업연도·수정공고 여부를 확인합니다."
      implemented={["업로드한 공고문(PDF/HWP/HWPX) 파싱·분석·기억 저장", "비서실장 계획의 '정책·R&D' 단계 배정", "웹 리서치(출처·신뢰도 표시 — go.kr·kocca.kr 등 공식 도메인 high)"]}
      planned={["신규 공고 자동 감지(공식 공고 수집기)", "신청 자격·마감일·제출서류 체크리스트 자동 추출", "R&D 제안서 템플릿 생성"]}
      examples={["업로드한 콘진원 공고문의 신청 자격·지원 규모·마감일·제출서류 정리", "AI 게임 기술 관련 2027 문화기술 R&D 과제 아이디어 3개", "문체부 게임산업 진흥 정책 최신 동향 조사"]}
    />
  );
}
