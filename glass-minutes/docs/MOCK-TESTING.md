# 실기기 없이 테스트하기

글래스가 없어도 M1의 대부분을 검증할 수 있다. 검증 수단을 네 층으로 나눠 두었고,
아래로 갈수록 실물에 가깝지만 준비 비용이 크다. **위 세 층은 글래스 없이 돌아간다.**

| 층 | 검증 대상 | 필요한 것 |
|---|---|---|
| 1. `core` 단위 테스트 | 키워드 추출, HUD 정책, 파이프라인 | **JDK만** |
| 2. HUD 시뮬레이터 | HUD 디자인·가독성·교체 리듬 | **브라우저만** |
| 3. Mock Device Kit | DAT 세션·디스플레이 연동 | Android 기기/에뮬레이터 |
| 4. 실기기 | 오디오 품질, BLE 지연, 착용감 | 글래스 + Meta AI 앱 |

---

## 1층 — `core` 단위 테스트 (글래스·Android 불필요)

`core`는 순수 JVM 모듈이라 Android SDK 없이 돌아간다.

```bash
./gradlew :core:test
```

검증 내용: 3줄·20자 제한, 3초 최소 유지, 빈 화면 기본, 동일 프레임 재전송 억제,
조사 제거, 용언 필터, partial 중복 집계 방지.

## 2층 — HUD 시뮬레이터 (브라우저만)

600×600 additive 디스플레이를 그대로 재현한다. **검정 = 실제 기기에서 투명.**

```bash
python -m http.server 8796 --directory glass-minutes/sim
```

<http://localhost:8796> 접속 후 **회의 재생**. 대본이 흘러가며 HUD가 어떻게 바뀌는지 보인다.

브라우저 콘솔에서 상태를 직접 읽을 수 있다:

```js
__gm.reset();
__gm.runTo(10000);   // 10초 지점까지 진행
__gm.frame;          // → ["리스크", "계획", "관리"]
__gm.sends;          // sendContent 호출 횟수
```

> ⚠️ 시뮬레이터의 `hud-policy.js`는 `core`의 Kotlin 로직을 **손으로 옮긴 미러**다.
> 정책 상수를 바꾸면 양쪽을 함께 고쳐야 한다. 파이프라인 정확성의 근거는 1층이고,
> 여기는 **디자인 검증용**이다.

## 3층 — Mock Device Kit (Android, 글래스 불필요)

`com.meta.wearable:mwdat-mockdevice:0.9.0`이 가짜 글래스를 만들어 준다.
`debugImplementation`으로만 들어가므로 릴리스 빌드에는 포함되지 않는다.

주요 타입: `MockDeviceKit`, `MockDevice`, `MockGlasses`.

디버그 빌드 진입점에서 Mock 기기를 등록한 뒤 평소처럼 `Wearables.createSession(...)`을 부르면
`AutoDeviceSelector`가 Mock 기기를 잡는다. 즉 **`DatGlassesLink`를 고치지 않고도** 디스플레이
경로 전체를 돌려볼 수 있다.

> Mock 등록 API의 정확한 시그니처는 버전에 따라 다르다. 추측해서 쓰지 말고
> `mwdat-mockdevice` AAR의 `MockDeviceKit`을 IDE에서 열어 확인할 것.

### 오디오는 Mock으로 안 된다

Mock Device Kit은 **디스플레이·카메라 쪽 시뮬레이션**이고, 마이크는 DAT가 아니라
OS의 Bluetooth HFP 경유라 Mock의 사정권 밖이다. 오디오를 글래스 없이 테스트하려면
`AudioSource`를 갈아 끼운다:

```kotlin
// 녹음해 둔 8 kHz mono WAV를 20 ms씩 흘려보내는 테스트용 소스.
class FileAudioSource(private val wav: File) : AudioSource {
    override val sampleRate = 8_000
    // …chunks()가 실시간 속도로 emit하도록 delay(20)를 넣으면 실제와 비슷해진다.
}
```

`MeetingSession`이 `AudioSource` 인터페이스만 알고 있으므로 생성자에서 바꿔 주면 끝이다.
**8 kHz mono로 리샘플링한 파일을 쓸 것** — 고음질 파일로 테스트하면 실제보다 결과가 좋게 나와
STT 정확도를 오판하게 된다.

## 4층 — 실기기

1. Meta AI 앱 → **Settings > App Info → 버전 5회 탭** → 개발자 모드 토글 ON
2. Developer Center에서 조직·릴리스 채널 생성, 앱 등록
3. `strings.xml`의 `dat_application_id`를 등록한 ID로 교체
4. **Developer Center에서 Display capability 승인** — 안 하면 `DisplayError.CAPABILITY_DENIED`
5. 글래스를 폰에 페어링한 상태로 디버그 빌드 실행

### 실기기에서만 확인 가능한 것

- **HFP 전환 부작용**: 녹음을 켜면 글래스 음악이 통화 음질로 떨어진다 (A2DP ↔ HFP 배타)
- **인터럽트**: 통화나 Meta AI 호출이 들어오면 마이크를 뺏긴다
- **표시 지연**: `sendContent` → 실제 표시까지 걸리는 시간 (P95 1.5초 예산의 미측정 항목)
- **20초 dim / 25초 sleep**: 조용한 회의에서 화면이 꺼지는 동작. 정상이며, 다음 `sendContent`로 깨어난다
- **가독성**: 밝은 회의실에서 흰 텍스트가 실제로 읽히는지
