# Meta Wearables Device Access Toolkit — 조사 결과 및 제약 (2026-09-01 기준)

> **조사 방법 고지**: 요청된 `wearables MCP`의 `search_webapps_docs` 툴은 **이 환경에 존재하지 않습니다**
> (ToolSearch 조회 결과 매칭 없음). 따라서 지시사항 2번에 따라
> <https://wearables.developer.meta.com/docs/develop/dat/> 및 공식 GitHub 저장소를 직접 조회했습니다.
> 아래 "미확인" 항목은 추측하지 않고 미확인으로 남겨 둡니다.

- **SDK 버전**: Android DAT **v0.9.0** (Display는 v0.7부터 서드파티 공개)
- **아티팩트**: `com.meta.wearable:mwdat-core` / `mwdat-camera` / `mwdat-display` / `mwdat-mockdevice`
- ⚠️ **`mwdat-audio` 아티팩트는 존재하지 않음** → 마이크는 SDK가 아닌 OS 경유임을 방증

---

## 1. 오디오 — 글래스 마이크 접근 방법

| 항목 | 사실 |
|---|---|
| 접근 경로 | **DAT SDK 직접 접근 ❌ / OS Bluetooth 프로파일 경유 ✅** |
| 프로파일 | **HFP (Hands-Free Profile)** |
| 포맷 | **8 kHz · mono · 글래스 내부 빔포밍 처리 완료** |
| 5-mic raw 어레이 | **접근 불가.** 처리된 단일 채널만 노출 |
| Android API | `AudioManager.setCommunicationDevice(...)` + `AudioDeviceInfo.TYPE_BLUETOOTH_SCO`, **API 31+** |
| 캡처 | 표준 `AudioRecord` (`MediaRecorder.AudioSource.VOICE_COMMUNICATION`) |
| 충돌 | **HFP ↔ A2DP 상호 배타.** HFP 활성화 시 고음질 출력 중단 |
| 공유 | 시스템 Bluetooth 스택과 마이크 공유 → 통화/Meta AI 호출 시 인터럽트 가능 |

**설계 영향**: 8 kHz는 전화 음질. 한국어 STT 정확도 상한을 결정하며,
화자 분리(P1-7)는 공간 정보가 없어 정확도가 구조적으로 제한됨.

## 2. 디스플레이 (HUD)

| 항목 | 사실 |
|---|---|
| 서드파티 렌더링 | **v0.7부터 지원 ✅** |
| 해상도 | **600 × 600** |
| 진입점 | `session.addDisplay(DisplayConfiguration())` |
| 렌더 방식 | `display.sendContent { ... }` — **호출마다 화면 전체 교체. 증분 갱신 없음** |
| 컴포넌트 | `flexBox` / `text` / `image` / `button` / `icon` / `video` |
| 텍스트 스타일 | `TextStyle.HEADING·BODY·META`, `TextColor.PRIMARY·SECONDARY` |
| **텍스트 길이 제한** | **공식 문서에 수치 미명시 (미확인)** |
| **갱신 주기 제한** | **공식 문서에 수치 미명시 (미확인)** |
| 절전 | **20초 무활동 시 dim, 25초에 sleep.** 세션은 유지됨 |
| 종료 제스처 | 안경다리 **두 손가락 탭**(back) → 디스플레이 세션 종료 |
| 에러 | `DisplayError.CAPABILITY_DENIED / DEVICE_DISCONNECTED / INVALID_SESSION_STATE / RENDERING_FAILED / UNEXPECTED_ERROR` |

**설계 영향**: 길이·주기 상한이 미공개이므로 **우리 쪽 정책이 항상 더 보수적이어야 함**
(3줄 / 20자 / 3초 유지). 이 정책은 상한이 나중에 밝혀져도 안전한 쪽에 있음.

## 3. Neural Band 제스처

| 항목 | 사실 |
|---|---|
| **네이티브 앱(DAT) 제스처 API** | **없음 ❌** |
| DAT가 주는 입력 | 세션 제어용 **탭 / 착용 감지 / 힌지 닫힘**, 그리고 `button(onClick)` |
| 핀치·스와이프 | **Web Apps 런타임 전용** (검지 핀치=enter, 중지 핀치=cancel, 4방향 스와이프) |

**설계 영향**: **P0-5(핀치 북마크)는 네이티브 경로에서 구현 불가.**
→ 사용자 결정에 따라 **음성 키워드 + 폰 버튼 병행**으로 대체.

## 4. 개발자 모드 / attestation

| 항목 | 사실 |
|---|---|
| 개발자 모드 | Meta AI 앱 → **Settings > App Info → 버전 5회 탭 → 토글 활성화** |
| 효과 | 심사 없이 미출시 앱을 글래스에 등록·연동 |
| 배포 모델 | Developer Center의 **organization + release channel** |
| 앱 식별 | `AndroidManifest.xml`의 `APPLICATION_ID` 메타데이터 필수 |
| 선택 플래그 | `ANALYTICS_OPT_OUT`, `CRASH_REPORTING_OPT_OUT` |
| 요구 버전 | Android 10+ / **오디오 라우팅 때문에 실질 API 31+**, Android Studio Flamingo+ |
| **attestation 키 절차 상세** | **조회한 문서에 미노출 (미확인)** — Developer Center 콘솔에서 capability 승인 필요 |

> `DisplayError.CAPABILITY_DENIED`는 Developer Center에서 Display capability가
> 승인되지 않았을 때 발생 → 콘솔 설정이 사실상의 attestation 관문.

## 5. Mock Device Kit

- 아티팩트 `com.meta.wearable:mwdat-mockdevice:0.9.0`
- 클래스: `MockDeviceKit`, `api.MockDevice`, `api.MockGlasses`, `api.camera.MockCameraKit`
- **실기기 없이 세션/디스플레이 검증 가능** → `docs/MOCK-TESTING.md` 참조

---

## 출처

- <https://wearables.developer.meta.com/docs/develop/dat/>
- <https://wearables.developer.meta.com/docs/develop/dat/microphones-and-speakers/>
- <https://wearables.developer.meta.com/docs/develop/dat/build-overview/>
- <https://wearables.developer.meta.com/docs/develop/dat/display-android/>
- <https://wearables.developer.meta.com/docs/reference/android/dat/0.9>
- <https://github.com/facebook/meta-wearables-dat-android>
- <https://github.com/facebook/meta-wearables-dat-android/discussions/95> (v0.7 Display 공개)
- <https://developers.meta.com/wearables/faq/> (Neural Band = Web Apps 전용)
