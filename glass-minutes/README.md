# Glass Minutes

Meta Ray-Ban Display 글래스용 실시간 회의 어시스턴트 + 회의록 앱.

**현재 상태: 마일스톤 2** — 키워드 HUD(1) + 용어 해석(2) + 호명 감지(3).

## 문서

| 문서 | 내용 |
|---|---|
| [DAT-CONSTRAINTS.md](docs/DAT-CONSTRAINTS.md) | 플랫폼 제약 조사 결과 — **먼저 읽을 것** |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | 아키텍처, 모듈 구조, 지연 예산 |
| [MOCK-TESTING.md](docs/MOCK-TESTING.md) | 실기기 없이 테스트하는 4가지 방법 |

## 플랫폼 제약이 설계를 바꾼 지점

조사 결과 요구사항 중 셋이 플랫폼과 충돌했다. 추측으로 API를 만들어 내는 대신 설계를 바꿨다.

| 요구 | 제약 | 대응 |
|---|---|---|
| 핀치 제스처 북마크 | **Neural Band 제스처는 네이티브 앱에 노출되지 않음** (Web Apps 전용) | 음성 키워드 + 폰 버튼 (M3) |
| 5-mic 어레이 | **8 kHz mono 빔포밍 단일 채널만 제공** | 그대로 수용, STT를 저음질에 맞춰 선택 |
| "오디오는 로컬, 텍스트만 서버로" | **클라우드 STT는 정의상 오디오를 전송** | **온디바이스 STT를 기본**으로, 매니페스트에 인터넷 권한 없음 |

## 빠른 시작

### HUD를 지금 바로 보기 (글래스·JDK 불필요)

```bash
python -m http.server 8796 --directory glass-minutes/sim
```

<http://localhost:8796> → **회의 재생**

### 로직 테스트 (JDK만 필요)

```bash
./gradlew :core:test
```

### 앱 빌드

Android Studio Flamingo+ / JDK 17 / Android SDK 35 필요.

빌드 전에 준비할 것:
1. `settings.gradle.kts`에 DAT 아티팩트 저장소 URL 추가 (파일 안 TODO 참조)
2. `app/src/main/assets/vosk-model-ko/`에 [Vosk 한국어 소형 모델](https://alphacephei.com/vosk/models) 압축 해제
3. `app/src/main/res/values/strings.xml`의 `dat_application_id`를 Developer Center 앱 ID로 교체

## 프라이버시 경계

코드에서 눈으로 찾을 수 있도록 만들었다.

- **오디오를 만지는 파일은 하나** — `app/audio/HfpAudioSource.kt`, `@LocalOnly` 표시
- **매니페스트에 `INTERNET` 권한이 없다** — 오디오가 나갈 경로가 시스템 수준에서 없음
- **자동 시작 경로가 없다** — `MainActivity`의 명시적 동작이 유일한 진입점, 서비스는 `START_NOT_STICKY`, `exported=false`
- **녹음 인디케이터** — 포그라운드 서비스의 제거 불가 알림(`setOngoing(true)`)
- **얼굴 인식 없음** — 카메라 아티팩트(`mwdat-camera`)를 의존성에 넣지 않았다

P1에서 LLM 요약을 붙일 때 `INTERNET` 권한이 추가된다. 그때 전송되는 것은 **텍스트뿐**이며,
전송 지점은 `@LeavesDevice(payload = TRANSCRIPT_TEXT)`로 표시해야 한다.

## 구현 상태

- [x] **M1** — 글래스 연결, 오디오, STT, 키워드 HUD
- [x] **M2** — 용어 해석(2), 호명 감지(3), HUD 서열 중재
- [ ] M3 — 번역(4), 북마크(5)
- [ ] M4 — 회의록 생성(6), 화자 분리·전문 저장(7), 마크다운(8)

## HUD 서열 (M2에서 추가)

기능이 셋이 되면서 화면 하나를 두고 경쟁하기 시작했다. `HudPriority`가 중재한다.

| 서열 | 기능 | 화면 유지 | 선점 |
|---|---|---|---|
| **호명** | 이름·직책이 불림 | 6초 | 무엇이든 즉시 밀어냄 |
| **용어** | 용어집 항목 등장 | 4초 | 키워드를 밀어냄 |
| **키워드** | 배경 정보 | 3초 | 없음 |

"호명은 즉시"라는 요구와 "최소 3초 유지"라는 요구는 정면으로 충돌한다.
**위 서열은 유지 시간을 무시한다**는 규칙으로 해소했다 — 이름이 불렸는데 3초를 기다리는 표시는 쓸모가 없다.
반대로 아래 서열은 위 프레임의 수명이 끝날 때까지 기다리므로, 호명 요약을 읽는 도중 키워드가 끼어들지 않는다.

## 알려진 한계

- **키워드 추출은 형태소 분석기가 아니다.** 조사 제거·용언 필터는 규칙 기반이라
  드물게 오절단이 난다. 교체하려면 `KeywordExtractor`만 바꾸면 된다.
- **시뮬레이터 로직이 Kotlin과 중복돼 있다.** 정책 상수를 바꾸면 양쪽을 함께 고쳐야 한다.
- **`sendContent` 왕복 지연이 미측정이다.** P95 1.5초 예산에서 유일하게 실측이 필요한 항목.
- **호명 요약은 LLM이 아니라 빈도 기반 명사 추출이다.** 실시간 예산(1.5초) 안에 LLM 왕복이 들어오지 않는다.
  문장 요약이 필요하면 배치 트랙(M4)에서 다룬다.
- **호명 감지는 8 kHz STT의 고유명사 인식률에 좌우된다.** 편집거리 1까지 보정하지만
  2자 이름은 오탐 위험 때문에 정확 접두 일치만 허용한다.
