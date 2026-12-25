# Glass Coder

메타 레이반 디스플레이와 안드로이드 폰으로 **말해서 Claude Code 에 작업을 시키고, 결과를 듣고 보고,
다시 말로 고치는** 시스템. 작업 PC 에 릴레이 서버 하나, 폰에 앱 하나.

```
 [레이반 디스플레이]            [안드로이드 앱]                [작업 PC]
  600x600 네이티브 HUD    ←DAT→  SpeechRecognizer(STT)          server.py
  화면 버튼 + 마이크            TextToSpeech(TTS)      ←HTTP→   └ claude.exe -p (영속 세션)
  (뉴럴밴드 핀치로 누름)         포그라운드 서비스                 stdin/stdout JSON
```

클라이언트는 둘 중 하나를 쓴다.

| | 안드로이드 앱 (`android/`) | 웹 PWA (`web/`) |
|---|---|---|
| 글래스 HUD | **네이티브 DAT** (HTTPS 불필요) | 웹앱 등록 필요 (정식 HTTPS 터널 필수) |
| 글래스에서 조작 | **HUD 버튼**(정식 API) + 제스처(실험) | 화살표 키로만 |
| 마이크 | **글래스 마이크** → 안드로이드 한국어 STT, 없으면 폰 마이크 | Web Speech (보안 컨텍스트 필수) |
| 백그라운드 | 포그라운드 서비스로 유지 | 화면 켜둬야 함 |
| 설치 | APK | 주소만 열면 끝 |

**앱이 기본, PWA 는 폴백**이다. 앱 쪽은 `http://192.168.x.x:8801` 평문으로 붙어도 되므로
인증서도 터널도 필요 없다.

---

## 1. 메타 SDK 현황 (2026-12-25 확인, DAT **1.2.0**)

| 모듈 | 상태 | 이 앱에서 쓰는 법 |
|---|---|---|
| `mwdat-core` | 정식 | 등록·기기 감시·세션 |
| `mwdat-display` | 정식 | HUD 와 **그 안의 버튼**. 기본 조작 수단 |
| `mwdat-inputs` | 실험 | 제스처 직접 수신. 설정에서 켤 때만 |
| `mwdat-speech` | 실험 | 글래스 자체 받아쓰기. 설정에서 고를 때만 |
| `mwdat-mockdevice` | 도구 | 글래스 없이 폰에서 HUD 미리보기 (디버그 빌드만) |

전부 Maven Central 에 있어 토큰이 필요 없다.

### 준비물 (하나라도 빠지면 연결되지 않는다)

- **Meta Ray-Ban Display**. 화면 없는 Ray-Ban Meta 는 HUD 없이 음성(블루투스)만 된다.
- 폰의 **Meta AI 앱 302 이상**, 글래스 **펌웨어 130 이상**
- Meta AI 앱의 **개발자 모드**
- 2026-12-09 부터 [Wearables Developer Center](https://wearables.developer.meta.com/) 계정은
  **본인(또는 사업자) 인증**을 마치고 테스트 계정을 지정해야 한다.

개발자 모드에서는 앱 ID 와 Client Token 이 모두 `0` 이면 된다(이미 그렇게 들어 있다).
다른 사람에게 배포할 때만 개발자 센터의 값을 `android/local.properties` 에 넣고 다시 빌드한다.

### 실기기 때문에 코드에 박아 둔 규칙

- `Wearables.initialize` 는 **블루투스 권한을 받은 뒤**에 부른다.
- 세션의 `STOPPED` 는 되살릴 수 없다 → 늘 **새 세션**을 만든다. 벗기·접기·꺼짐에서 스스로 돌아오고
  간격은 2초에서 60초까지 벌어진다. **글래스에서 직접 끝낸 세션은 자동으로 되살리지 않는다.**
- 화면은 `DisplayState.STARTED` 일 때만 보낸다. 실패는 예외가 아니라 `DatResult` 로 온다.
- HUD 는 호출마다 전체 교체라 350ms 간격으로 최신 한 장만 보낸다.
- 제스처를 켜면 HUD 버튼을 감춘다. 둘 다 두면 핀치 한 번이 두 번 처리된다.
- 자체 받아쓰기는 시작 1분 뒤 말없이 멈추는 알려진 문제가 있어 50초에서 끊는다.
- DAT 1.2.0 은 compileSdk 36 과 AGP 8.9.1 이상, Kotlin 2.2 이상을 요구한다.

출처: [DAT Android 저장소](https://github.com/meta/meta-wearables-dat-android) ·
[개발자 센터 문서](https://wearables.developer.meta.com/docs/)

---

## 2. 기능 정의

### 음성 입력 (STT)
| 기능 | 구현 |
|---|---|
| 한국어 받아쓰기 | 안드로이드 `SpeechRecognizer` (`ko-KR`), 부분 결과 표시 |
| 글래스 마이크 | 듣는 동안만 글래스를 블루투스 마이크로 잡아 위 인식기에 넣는다. 이어폰은 건드리지 않는다 |
| 글래스 자체 받아쓰기 | DAT `Speech` (실험). 실패하면 폰 인식기로 자동 전환 |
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
| 전송 실패 안내 | PC 에 못 보내면 화면과 **소리로** 알린다 |
| 재접속 복구 | 이벤트 id + 링버퍼 400개. 끊기면 `since` 로 놓친 것만 받는다 |
| 백그라운드 유지 | 포그라운드 서비스(`microphone|connectedDevice`) |
| 멀티 프로젝트 | 디렉터리별 독립 세션, 드롭다운으로 전환 |
| 인증 | 공유 토큰(`?k=`) — 없으면 401 |
| 감사 로그 | `logs/YYYY-MM-DD.jsonl` 에 모든 발화·턴·비용 |

### 글래스 HUD
| 상태 | 화면 버튼 (첫 번째에 초점) |
|---|---|
| 대기 | **말하기** · 다시 듣기 |
| 듣는 중 | **끝내기** · 취소 |
| 읽는 중 | **그만 읽기** |
| 작업 중 | **말하기** · 중단 |

뉴럴밴드로 고르고 핀치로 누른다. 버튼은 "토글"이 아니라 한 가지 뜻만 갖는다.
설정에서 **제스처(실험)** 를 켜면 버튼 대신 핀치 = 말하기, ← = 중단, → = 다시 듣기, 캡처 버튼 = 중단.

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

산출물: `android/app/build/outputs/apk/debug/app-debug.apk` (약 31MB). 테스트는 `build.ps1 -Test`.

설치:

```bash
D:\tools\android-sdk\platform-tools\adb.exe install -r D:\git\stocknews\glass-coder\android\app\build\outputs\apk\debug\app-debug.apk
```

앱을 열고 **설정** 에서 서버 주소(`http://<PC IP>:8801`)와 토큰을 넣고 **저장하고 연결**.
마이크·알림 권한을 허용하면 바로 쓸 수 있다. 여기까지가 **글래스 없이** 되는 전부다.

### ④ 글래스 연결

1. 폰의 **Meta AI 앱**에서 글래스를 페어링하고, 앱과 펌웨어를 최신으로 올린다.
2. Meta AI 앱 **설정 → 앱 정보 → 앱 버전을 5번 탭 → 개발자 모드 켜기**.
   앱이나 펌웨어를 업데이트하면 풀릴 수 있다.
3. Glass Coder 를 열어 **근처 기기·마이크·알림** 권한을 허용한다.
4. **글래스 등록**을 누르고 Meta AI 앱에서 승인한다.
5. 글래스를 쓴다. 상단에 `글래스 ●` 가 뜨고 HUD 에 "무엇을 할까요?"가 나오면 끝이다.

**안 붙으면** 상단 안내 문구와 그 옆 버튼을 따라간다. 설정 아래쪽 진단 칸에 권한, Meta AI 앱 버전,
개발자 모드, 펌웨어, 착용 상태, 세션·화면 상태, 마지막 오류가 모두 나온다.

글래스가 아직 없으면 설정의 **모의 글래스로 미리보기**로 같은 HUD 를 폰에서 볼 수 있다.

---

## 4. 쓰는 법

| 조작 | 하는 일 |
|---|---|
| **말하기** (앱 버튼 / HUD 버튼) | 한 번 받아쓰고 전송 |
| **연속 대화** | 읽어주기가 끝나면 마이크가 자동으로 다시 열린다 |
| **중단** (앱 버튼 / HUD 버튼) | 진행 중인 턴을 즉시 죽인다 |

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
- **APK 빌드 성공** (DAT 1.2.0, 31.1MB). 최종 매니페스트의 앱 ID·Client Token·콜백 주소·권한 확인
- **자동 테스트 31개 통과** (`build.ps1 -Test`): 연결·끊김·재연결·일시정지·벗고 쓰기, HUD 내용,
  받아쓰기 종료 조건, 앱 첫 실행, 서비스 권한, 지난 보고를 다시 읽지 않는 것.
  SDK 의 바깥 경계는 문서대로 흉내 낸 가짜다 — **실제 글래스의 동작을 증명하지는 않는다.**

**안 됨**
- **폰과 글래스에서 한 번도 돌려 보지 못했다.** 이 PC 에 연결된 기기가 없고 에뮬레이터도 못 돌린다.
- 모의 글래스 미리보기도 SDK 가 안드로이드용 네이티브 라이브러리를 써서 폰에서만 확인할 수 있다.

### 실기기에서 먼저 볼 것
1. HUD 에 **한글이 제대로 나오는가** (SDK 문서에 언급이 없다)
2. HUD 버튼이 핀치로 눌리는가
3. **글래스 마이크로 듣는 동안 HUD 가 끊기지 않는가** — 블루투스 통화 모드와 화면이 같이 도는지
   문서에 없다. 문제가 있으면 설정에서 폰 마이크로 바꾼다.
4. 폰 화면을 끄고 주머니에 넣은 채로 말하기 → 결과 듣기가 되는가
5. 벗었다 다시 썼을 때 스스로 붙는가

## 8. 다음에 할 것

1. 위 다섯 가지를 실기기에서 확인
2. HUD 글자 수 상한과 갱신 주기 실측 (공식 미공개)
3. 자체 받아쓰기의 `locale` 확인 (진단 칸에 나온다)
4. 권한 승인 카드 (SDK `can_use_tool`) — "지울까요?" 를 음성으로 묻고 핀치로 승인
