# Glass Minutes — 아키텍처

Meta Ray-Ban Display 글래스용 실시간 회의 어시스턴트 + 회의록 앱.

## 확정된 설계 결정

| 쟁점 | 플랫폼 제약 | 결정 |
|---|---|---|
| 북마크 트리거 | Neural Band 제스처는 네이티브 앱에서 수신 불가 | **음성 키워드 + 폰 버튼 병행** |
| 오디오 소스 | 8 kHz mono 빔포밍 단일 스트림이 한계 | **글래스 마이크만 사용** |
| HUD 갱신 | 길이·주기 상한 미공개 | **3줄 / 20자 / 3초 유지** 자체 정책 (항상 더 보수적) |

### ⚠️ 추가로 발견된 프라이버시 충돌 (설계에 반영함)

> 요구사항: *"오디오 원본은 로컬 저장, 서버 전송은 텍스트만"*

**클라우드 STT를 쓰면 이 원칙이 자동으로 깨집니다** — 클라우드 STT는 본질적으로 오디오를 서버로 보냅니다.
따라서:

- **기본 STT = 온디바이스 엔진** (오디오가 기기를 절대 벗어나지 않음)
- 클라우드 STT는 **명시적 opt-in**으로만 선택 가능하며, 코드에서 `@LeavesDevice`로 표시되고
  세션 시작 화면에 별도 고지가 뜬다.
- **LLM 요약(P1)은 텍스트만 전송** → Claude API 사용은 원칙에 부합.

---

## 물리적 역할 분담

```
 ┌─────────────────┐        ┌──────────────────┐       ┌─────────────┐
 │  글래스          │        │  폰 (Android)     │       │  서버        │
 │                 │        │                  │       │             │
 │  5-mic 어레이    │─HFP──▶ │  오디오 수신       │       │             │
 │  (8kHz mono로   │  SCO   │  ↓               │       │             │
 │   빔포밍 후 출력) │        │  STT (온디바이스)  │       │             │
 │                 │        │  ↓               │       │             │
 │  600×600 HUD    │◀─BLE── │  키워드/HUD 정책   │       │             │
 │  (additive)     │ sendContent               │       │             │
 └─────────────────┘        │  전사 누적 ───텍스트만──▶ │  LLM 요약    │
                            │  오디오 원본        │       │  (Claude)   │
                            │  = 로컬에만 저장 🔒 │       │             │
                            └──────────────────┘       └─────────────┘
```

## 2트랙 파이프라인

```
                        ┌──────────────────────────────────────────┐
   AudioSource          │ 실시간 트랙  (목표: 발화→표시 P95 1.5s)     │
   (HFP 8kHz)  ──chunk──▶ SttEngine.partial ─▶ KeywordExtractor ─▶ │
                        │                              ↓           │
                        │                        HudPolicy ─▶ HUD  │
                        └──────────────────────────────────────────┘
                        ┌──────────────────────────────────────────┐
                   ──final──▶ TranscriptStore (append-only)         │
                        │ 배치 트랙 — 회의 종료 후 LLM 구조화 요약    │
                        └──────────────────────────────────────────┘
```

### 지연 예산 (P95 1.5초)

| 단계 | 예산 | 근거 |
|---|---|---|
| 글래스 → 폰 HFP 전송 | ~100 ms | SCO 링크 |
| STT partial 방출 | ~400 ms | 온디바이스 스트리밍 partial 주기 |
| 키워드 추출 | < 10 ms | 규칙 기반, 순수 함수 |
| HUD 정책 판단 | < 1 ms | 인메모리 |
| `sendContent` → 표시 | ~300 ms | BLE 왕복 (측정 필요) |
| **합계** | **~810 ms** | 여유 ~690 ms |

> HUD 정책의 **3초 유지 규칙**은 지연이 아니라 *교체 억제*다.
> 새 키워드는 이전 프레임이 3초를 채운 뒤에 표시되므로, 최악의 경우 표시가 최대 3초 밀릴 수 있다.
> 이는 의도된 트레이드오프 — 깜빡임 방지가 지연보다 우선.

---

## 모듈 구조

```
glass-minutes/
├─ core/                    ← 순수 Kotlin/JVM. Android·DAT 의존성 0. 단위 테스트 대상
│   ├─ audio/AudioSource.kt        AudioChunk, AudioSource 인터페이스
│   ├─ stt/SttEngine.kt            SttEngine 인터페이스, SttEvent  ← 교체 가능 지점
│   ├─ keyword/KeywordExtractor.kt 한국어 조사 제거 + 명사 스코어링
│   ├─ hud/HudPolicy.kt            3줄·20자·3초·빈화면·서열 선점의 단일 진실 원천
│   ├─ hud/TextWidth.kt            한글 1.0 / ASCII 0.5 폭 계산
│   ├─ glossary/                   기능 2 — 용어집 + n-gram·조사 대응 매처
│   ├─ mention/                    기능 3 — 이름·직책 감지 (편집거리 1)
│   ├─ transcript/RecentTranscript 직전 15초 버퍼 + 빈도 기반 요약
│   └─ privacy/DataBoundary.kt     @LocalOnly / @LeavesDevice 마커
│
├─ app/                     ← Android. 여기서만 DAT·마이크·UI를 만진다
│   ├─ glasses/DatGlassesLink.kt   ★ DAT SDK를 호출하는 유일한 파일
│   ├─ audio/HfpAudioSource.kt     ★ 마이크를 만지는 유일한 파일
│   ├─ stt/VoskSttEngine.kt        온디바이스 STT 구현 (@LocalOnly)
│   ├─ pipeline/RealtimeTrack.kt   실시간 트랙 배선
│   ├─ glossary/GlossaryStore.kt   사용자 용어집 JSON (추가·수정 가능)
│   ├─ settings/ProfileStore.kt    내 이름·직책
│   ├─ session/MeetingService.kt   포그라운드 서비스 + 상시 녹음 인디케이터
│   ├─ ui/SettingsActivity.kt      용어집·호명 편집 화면
│   └─ MainActivity.kt             녹음 고지 + 명시적 시작 (자동 시작 금지)
│
└─ sim/                     ← 실기기·JDK 없이 HUD 디자인 정책을 눈으로 검증하는 웹 시뮬레이터
```

### 왜 `core`를 분리했나

- `core`는 **Android SDK도 DAT SDK도 모른다** → JDK만 있으면 `./gradlew :core:test`로 검증 가능.
- DAT는 개발자 프리뷰라 API가 바뀐다. 바뀌면 `DatGlassesLink.kt` 한 파일만 고친다.
- STT/LLM 교체가 요구사항이므로 인터페이스는 `core`에, 구현은 `app`에.

### 교체 가능 지점 (요구사항)

| 인터페이스 | 위치 | 초기 구현 | 교체 예시 |
|---|---|---|---|
| `SttEngine` | `core/stt` | Vosk 한국어 (온디바이스) | Google STT v2, Whisper |
| `Summarizer` | `core/summary` *(P1)* | Claude API | 로컬 LLM |
| `AudioSource` | `core/audio` | `HfpAudioSource` | `FileAudioSource`(테스트) |
| `GlassesDisplay` | `core/hud` | `DatGlassesLink` | `MockGlassesDisplay` |

---

## 마일스톤

- **M1 (완료)**: 글래스 연결 → 오디오 수신 → STT → HUD 키워드 표시
- **M2 (본 단계)**: 용어 해석(2) + 호명 감지(3) + HUD 서열 중재
- M3: 번역(4) + 북마크(5, 음성+버튼)
- M4: P1 회의록 생성(6) + 전문 저장(7) + 마크다운(8)

## M2 범위 밖 (의도적으로 구현하지 않음)

번역 · 북마크 · 회의록 생성 · 화자 분리 · 마크다운 내보내기.
`core`의 인터페이스는 이들을 받아들일 자리를 비워 두되, 구현은 넣지 않는다.
