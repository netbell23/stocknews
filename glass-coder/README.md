# Glass Coder

메타 레이반 디스플레이와 안드로이드 폰으로 **말해서 Claude Code 에 작업을 시키고, 결과를 듣고 보고,
다시 말로 고치는** 시스템. 작업 PC 에 릴레이 서버 하나, 폰에 앱 하나.

```
 [레이반 디스플레이]            [안드로이드 앱]                [작업 PC]
  600x600 네이티브 HUD    ←DAT→  SpeechRecognizer(STT)          server.py
  뉴럴밴드 제스처                TextToSpeech(TTS)      ←HTTP→   └ claude.exe -p (영속 세션)
  (Display / Inputs / Speech)    포그라운드 서비스                 stdin/stdout JSON
```

클라이언트는 둘 중 하나를 쓴다.

| | 안드로이드 앱 (`android/`) | 웹 PWA (`web/`) |
|---|---|---|
| 글래스 HUD | **네이티브 DAT** (HTTPS 불필요) | 웹앱 등록 필요 (정식 HTTPS 터널 필수) |
| 뉴럴밴드 제스처 | **네이티브 Inputs API** | 화살표 키로만 |
| 마이크 | 안드로이드 STT (+글래스 온디바이스 STT 실험) | Web Speech (보안 컨텍스트 필수) |
| 백그라운드 | 포그라운드 서비스로 유지 | 화면 켜둬야 함 |
| 설치 | APK | 주소만 열면 끝 |

**앱이 기본, PWA 는 폴백**이다. 앱 쪽은 `http://192.168.x.x:8801` 평문으로 붙어도 되므로
인증서도 터널도 필요 없다.

---

## 1. 메타 API 현황 (2026-11 확인, DAT **1.0.1**)

실제 AAR 을 Maven Central 에서 받아 `javap` 로 공개 API 를 떠서 확인한 내용이다.
`glass-minutes` / `glass-interpreter` 시절(0.9.0)의 제약 중 **세 가지가 풀렸다.**

| 모듈 | 좌표 | 상태 | 이 프로젝트에서 쓰는 법 |
|---|---|---|---|
| core | `com.meta.wearable:mwdat-core:1.0.1` | 정식 | `Wearables.initialize / createSession / startRegistration` |
| display | `mwdat-display` | 정식 | `session.addDisplay()` → `display.sendContent { }` (suspend, 전체 교체) |
| inputs | `mwdat-inputs` | **beta** | `session.addInputs()` → `inputs.events: Flow<InputEvent>` |
| speech | `mwdat-speech` | **experimental** | `session.addSpeech()` → `speech.start()`, `transcriptions` |
| motion / camera / mockdevice | `mwdat-motion` 등 | — | 안 씀 |

### 0.9.0 대비 바뀐 것

1. **Maven Central 로 이사했다.** GitHub Packages 개인 토큰(`read:packages`)이 더 이상 필요 없다.
   `settings.gradle.kts` 에 `mavenCentral()` 하나면 끝이다.
2. **뉴럴 밴드 제스처가 네이티브 앱에 열렸다.** 예전에는 "Web Apps 런타임 전용"이었다.
   이제 `InputEvent.Nav(UP/DOWN/LEFT/RIGHT)` / `Select` / `Capture(SHORT_PRESS·HOLD·DOUBLE_PRESS)` /
   `Button` / `Drag` 를 `InputSource.NEURAL_BAND`·`CAPTOUCH` 등에서 직접 받는다.
   → **웹앱 경로 없이 글래스를 조작**할 수 있게 됐다. 사용자 권한 요청도 없다.
3. **글래스 온디바이스 받아쓰기가 생겼다.** `TranscriptionResult(text, isFinal, confidence)` 가
   부분/최종 결과로 흘러온다. HFP 8kHz 로 내려갈 필요가 없다.

### 그래도 남은 제약 (설계에 반영함)

- **Speech 는 experimental, 개발·베타 채널 전용**이라 이걸 쓰는 앱은 **배포할 수 없다.**
  그래서 앱 기본값은 **폰 마이크**이고, 글래스 마이크는 설정의 체크박스로 켜는 실험 기능이다.
- **Speech 의 언어는 고를 수 없다.** API 가 주는 건 읽기 전용 `locale: StateFlow<String>` 뿐이다.
  한국어가 되는지는 실기기에서 확인해야 한다 — **안 되면 폰 STT 로 돌아오면 된다.**
- **Inputs 는 beta.** 한 손가락 탭(세션 일시정지)과 탭&홀드(세션 종료)는 **기기가 가져가고
  앱에 오지 않는다.** 그래서 "말하기"는 **더블탭/핀치(= `Select`)** 에 걸었다.
  실기기에서 `Back` 은 아직 오지 않고, 이벤트 버퍼는 64개라 밀리면 오래된 것부터 버린다.
- **Display 는 호출마다 전체 교체**(증분 없음), 600×600, 20초 dim / 25초 sleep.
  블루투스 대역폭 때문에 과하게 밀면 느려진다 → 앱에서 **CONFLATED 채널 + 최소 350ms 간격**으로
  최신 한 장만 보낸다.
- 디스플레이 세션은 **Meta AI 앱 + 펌웨어 업데이트 + Dev Mode** 가 있어야 시작된다.
  설치 중(5~10초) Meta AI 앱을 열어 둬야 한다.
- DAT 1.0.1 은 **Kotlin 2.2 메타데이터**로 빌드돼 있다. Kotlin 2.0.x 컴파일러로는
  `Internal compiler error` 가 난다 → 이 프로젝트는 Kotlin 2.2.20 을 쓴다.

출처: [DAT Android 저장소](https://github.com/meta/meta-wearables-dat-android) ·
[Inputs 문서](https://wearables.developer.meta.com/docs/develop/dat/inputs/) ·
[Speech 문서](https://wearables.developer.meta.com/docs/develop/dat/speech/) ·
[Display 개요](https://wearables.developer.meta.com/docs/develop/dat/display-overview/) ·
[Wearables 개발자 센터](https://developers.meta.com/wearables/)

---

## 2. 기능 정의

### 음성 입력 (STT)
| 기능 | 구현 |
|---|---|
| 한국어 받아쓰기 | 안드로이드 `SpeechRecognizer` (`ko-KR`), 부분 결과 표시 |
| 글래스 마이크 | DAT `Speech` (실험, 기본 꺼짐) — 켜면 안경이 직접 받아쓴다 |
| 개발 용어 보정 | 앱 내 사전(깃허브→GitHub, 피알→PR …) + **모델 쪽 2차 교정** |
| 제어어 분리 | "중단/취소/스톱" 은 서버로 안 보내고 **앱에서 즉시** 처리 |
| 연속 대화 | TTS 가 끝나는 순간 마이크를 다시 연다 |
| 타이핑 폴백 | 같은 경로로 들어간다 |

### 음성 출력 (TTS)
| 기능 | 구현 |
|---|---|
| 한국어 읽어주기 | 안드로이드 `TextToSpeech` (`ko-KR`) |
| **들을 수 있는 요약** | 모델이 매 턴 끝에 `<speak>…</speak>` 로 한두 문장 보고를 직접 만든다 |
| 안경 스피커 출력 | 글래스가 A2DP 로 붙어 있으면 폰 TTS 가 **그대로 안경에서 난다** |
| 에코 차단 | 읽는 동안 인식을 **반드시** 끈다 (안 끄면 자기 소리를 받아써서 무한 루프) |

### 폰 ↔ PC 연동
| 기능 | 구현 |
|---|---|
| 명령 전송 | `POST /api/say` |
| 실시간 결과 | SSE `/api/events` — 도구 호출·부분 응답·완료가 흐른다 |
| 재접속 복구 | 이벤트 id + 링버퍼 400개. 끊기면 `since` 로 놓친 것만 받는다 |
| 백그라운드 유지 | 포그라운드 서비스(`microphone|connectedDevice`) |
| 멀티 프로젝트 | 디렉터리별 독립 세션, 드롭다운으로 전환 |
| 인증 | 공유 토큰(`?k=`) — 없으면 401 |
| 감사 로그 | `logs/YYYY-MM-DD.jsonl` 에 모든 발화·턴·비용 |

### 글래스 HUD / 제스처
| | 동작 |
|---|---|
| 화면 | 상태 · 프로젝트 / 한 줄 보고(HEADING) / 현재 도구(META) |
| 더블탭 · 핀치 (`Select`) | 말하기 토글 |
| 좌 (`Nav.LEFT`) | 진행 중인 작업 중단 |
| 우 (`Nav.RIGHT`) | 마지막 보고 다시 띄우기 |
| 캡처 버튼 | 중단 |

### Claude Code 실행 (서버)
- `claude -p --input-format stream-json --output-format stream-json` 으로 **한 번 띄워두고 계속 쓴다.**
- 중단하면 프로세스를 죽였다가 `--resume <session_id>` 로 되살린다 → 대화는 이어진다.
- 음성용 시스템 프롬프트를 `--append-system-prompt` 로 주입 (STT 오타 관용 + `<speak>` 규칙).

---

## 3. 설치

### ① claude CLI 로그인 — **딱 한 번, 반드시 먼저**

평범한 PowerShell 창에서 `claude` 를 띄우고 `/login` 한 뒤 빠져나온다.
(안 하면 서버는 돌지만 모든 턴이 `Not logged in` 으로 끝난다.)

### ② 서버

`config.json` 의 `projects` 만 손보면 된다. 토큰은 이미 들어 있다.

```bash
powershell -ExecutionPolicy Bypass -File D:\git\stocknews\glass-coder\tools\start.ps1
```

> Claude Code 데스크톱 앱 안의 터미널에서 띄우지 말 것. 앱이 심는 `CLAUDE_CODE_*` 가
> 자식 `claude` 의 키체인 조회를 막는다(server.py 가 걷어내긴 한다).

방화벽은 최초 1회, 관리자 PowerShell에서:

```bash
New-NetFirewallRule -DisplayName "Glass Coder" -Direction Inbound -Protocol TCP -LocalPort 8801,8802 -Action Allow -Profile Private
```

### ③ 안드로이드 앱

빌드(이 PC 기준, 툴체인은 `D:\tools\`):

```bash
powershell -ExecutionPolicy Bypass -File D:\git\stocknews\glass-coder\android\tools\build.ps1
```

산출물: `android/app/build/outputs/apk/debug/app-debug.apk` (약 37MB)

설치:

```bash
D:\tools\android-sdk\platform-tools\adb.exe install -r D:\git\stocknews\glass-coder\android\app\build\outputs\apk\debug\app-debug.apk
```

앱을 열고 **설정** 에서 서버 주소(`http://<PC IP>:8801`)와 토큰을 넣고 **저장하고 연결**.
마이크·알림 권한을 허용하면 바로 쓸 수 있다. 여기까지가 **글래스 없이** 되는 전부다.

### ④ 글래스 연결 (선택)

1. [Wearables Developer Center](https://developers.meta.com/wearables/) 에서 앱을 등록하고
   숫자 **App ID** 를 받는다.
2. `android/local.properties` 의 `dat_application_id=` 에 넣고 다시 빌드한다.
   (매니페스트 `com.meta.wearable.mwdat.APPLICATION_ID` 로 들어간다.)
3. 폰에 **Meta AI 앱**을 깔고 글래스를 페어링한 뒤 **Dev Mode** 를 켠다
   (설정 → App Info → 버전 5회 탭).
4. 앱 설정의 **글래스 등록** 을 누르면 Meta AI 앱의 등록 플로우가 뜬다.
   끝나면 상단에 `글래스 ●` 가 켜지고 HUD 가 뜬다.
5. 글래스 마이크로 받아쓰고 싶으면 설정의 체크박스를 켠다 — **실험 기능**이고
   한국어 지원 여부는 실기기에서 확인해야 한다.

---

## 4. 쓰는 법

| 조작 | 하는 일 |
|---|---|
| **말하기** (앱 버튼 / 글래스 더블탭·핀치) | 한 번 받아쓰고 전송 |
| **연속 대화** | 읽어주기가 끝나면 마이크가 자동으로 다시 열린다 |
| **중단** (앱 버튼 / 글래스 좌 스와이프) | 진행 중인 턴을 즉시 죽인다 |

### 음성 제어어 (서버로 안 가고 즉시 처리)
| 말 | 동작 |
|---|---|
| 중단 / 취소 / 스톱 / 그만 / 멈춰 | 작업 중단 |
| 새 세션 / 세션 초기화 / 리셋 | 대화 맥락 버리고 새로 시작 |
| 조용히 / 읽지 마 | TTS 끄기 |
| 읽어줘 / 소리 켜 | TTS 켜기 |

그 밖의 말은 전부 Claude Code 로 간다. 수정 지시도 그냥 말하면 된다 —
"방금 그거 말고 포트를 8080 으로 바꿔", "아까 그 파일에 주석 달아줘".

---

## 5. 웹 PWA (폴백)

앱을 못 쓰는 상황(아이폰, 설치 불가)에서는 `http://<IP>:8801/?k=<토큰>` 을 연다.
단, **Web Speech 는 보안 컨텍스트에서만 열린다.**

| | 방식 | 폰 음성 | 글래스 | 설치 |
|---|---|---|---|---|
| A | `http://<IP>:8801` + Chrome 플래그 | ✅ | ❌ | 0분 |
| B | `https://<IP>:8802` 자가서명 (`tools\make-cert.ps1`) | ✅ (경고 1회) | ❌ | 2분 |
| C | cloudflared / tailscale funnel | ✅ | ✅ | 10분 |

A 는 폰 Chrome 에서 `chrome://flags/#unsafely-treat-insecure-origin-as-secure` 에
그 주소를 넣는다(앱 화면에 안내가 자동으로 뜬다).
C 만 글래스 웹앱(`/glass`)을 등록할 수 있다 — **안드로이드 앱을 쓰면 C 가 필요 없다.**

---

## 6. 안전

- `permission_mode` 가 제일 중요한 손잡이다.
  - `acceptEdits` (기본) — 파일 편집만 자동 승인. 음성 운전에 무난하다.
  - `bypassPermissions` — 전부 통과. **말 한마디가 그대로 실행된다.** 신뢰하는 폴더에서만.
  - `plan` — 계획만. 설계 대화용.
- `disallowed_tools` 로 도구를 막을 수 있다. 예: `["WebFetch", "Bash(git push:*)"]`
- 프로젝트는 `config.json` 에 적힌 디렉터리만. 음성으로 임의 경로를 열 수 없다.
- 토큰 없는 요청은 401. `config.json`·`certs/`·`logs/`·`android/local.properties` 는 gitignore.
- 앱은 평문 HTTP 를 허용한다(`usesCleartextTraffic`). **LAN 안에서만 쓰고, 공유기 바깥으로
  포트를 열지 마라.** 밖에서 쓰려면 터널 + 토큰 교체.

---

## 7. 검증된 것 / 안 된 것

**검증됨 (이 PC 에서 실제로 돌림)**
- 서버 ↔ claude CLI 전 구간: 명령 → 도구 실행 → 본문 → `<speak>` 한 줄 보고 → 완료/비용
- 중단 → `--resume` 세션 재개, 한국어 UTF-8, 토큰 401, SSE 재접속
- 웹 PWA(폰 375×812)와 웹 HUD(600×600) 화면, D-pad 키 조작
- **안드로이드 APK 빌드 성공** (37.3MB). 병합된 매니페스트에 DAT `APPLICATION_ID`,
  `foregroundServiceType=microphone|connectedDevice`, Meta AI 앱 `<queries>` 가 들어간 것까지 확인.

**안 됨 (물리적으로 불가)**
- 이 PC 에 연결된 안드로이드 기기가 없어 **앱을 설치해 돌려보지 못했다.** 런타임 동작
  (STT/TTS/서비스/화면)은 미검증이다.
- 글래스 실기기 검증 0. DAT 세션·HUD·제스처·글래스 STT 는 전부 코드만 있는 상태다.
- 글래스 Speech 의 **한국어 지원 여부 미확인** (API 가 언어 설정을 제공하지 않는다).

## 8. 다음에 할 것

1. 실기기 설치 → 폰 단독 모드부터 확인 (STT/TTS/연속 대화)
2. 글래스 등록 → HUD 글자 수 상한과 갱신 주기 실측 (공식 미공개)
3. 글래스 Speech 의 `locale` 값 확인 → 한국어면 글래스 마이크를 기본값으로 승격
4. 권한 승인 카드 (SDK `can_use_tool`) — "지울까요?" 를 음성으로 묻고 핀치로 승인
