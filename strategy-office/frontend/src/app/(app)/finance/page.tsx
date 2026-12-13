"use client";
import { AgentPage } from "@/components/agent-page";

export default function FinancePage() {
  return (
    <AgentPage
      agent="finance"
      title="Investment & Finance"
      desc="투자사·기업 조사, 기업가치 평가, 손익분기, 수익성·회수 시뮬레이션, IR. 모든 계산에 계산식·전제·통화·기준일을 표시합니다."
      implemented={["비서실장 계획의 '투자·재무' 단계로 배정되어 프로젝트 문서·기억 기반 분석 수행", "보고서의 수치는 사실/추정 구분 및 근거 출처 검증"]}
      planned={["손익분기·NPV·회수기간 계산 도구", "투자사 DB·기업 데이터 연동", "Excel 재무 모델 생성", "국·영문 IR 자료 생성"]}
      examples={["FMV 신작 1편의 손익분기 판매량을 전제와 함께 추정해줘", "AI 캐릭터 플랫폼 시리즈A 투자 유치 시 밸류에이션 논리 정리", "일본 퍼블리싱 MG 2.5억 조건의 회수 시나리오"]}
    />
  );
}
