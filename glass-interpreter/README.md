# Glass Interpreter

Meta Ray-Ban Display 글래스용 실시간 양방향 통역 앱. Android 네이티브(Kotlin) + Meta Wearables Device Access Toolkit v0.9.0 + 네이버 클로바.

**현재 상태: M0 (오디오 경로 기술 검증 스파이크). 실기기 측정 대기 중.**

통역 기능은 아직 없다. 지금 있는 것은 오디오 경로와 디스플레이 한계를 재는 측정 앱뿐이다.
→ [docs/M0-SPIKE.md](docs/M0-SPIKE.md) 를 읽고 그 절차대로 실기기에서 돌릴 것.

빌드는 두 갈래다. `audio` 플레이버는 오디오 측정 전부를 담고 **토큰 없이 빌드된다.**
`full` 플레이버는 디스플레이 실측까지 담지만 DAT 아티팩트를 받기 위해 GitHub PAT가 필요하다.

```
gradle assembleAudioDebug   # 토큰 불필요
gradle assembleFullDebug    # local.properties 에 github_token 필요
```

## 마일스톤

| | 내용 | 상태 |
|---|---|---|
| M0 | 오디오 경로 검증 (듀플렉스·에코·빔포밍·디스플레이 한계 실측) | 코드 작성 완료, **측정 대기** |
| M1 | 폰 마이크 → CLOVA 스트리밍 STT → 폰 화면에 원문 | 미착수 |
| M2 | + Papago 번역 → 글래스 디스플레이 한국어 자막 | 미착수 |
| M3 | + CLOVA Voice TTS + 에코 방지 3종 | 미착수 |
| M4 | + 내 턴 방향 (한국어 → 외국어, 폰 출력) | 미착수 |
| M5 | + LID 턴 라우팅, 제스처 오버라이드, 세션 로그 | 미착수 |

## 확정된 설계 전제 (조사 2026-09-07)

- 오디오는 **DAT SDK가 아니라 OS 블루투스 프로파일** 경유다. `mwdat-audio` 같은 아티팩트는 없다.
- A2DP(출력 전용·고음질)와 HFP(양방향·8 kHz mono)는 **상호 배타**다.
- 글래스 마이크는 **빔포밍으로 착용자 목소리를 뽑고 주변음을 억제**한다 → 상대방 발화 캡처에 부적합.
- 그래서 **C안 채택**: 입력은 폰 마이크 하나(16 kHz, 양쪽 화자), 출력은 글래스 A2DP + 글래스 디스플레이. 프로파일 전환 0회.
- 네이티브 앱에 **원시 제스처 API가 없다.** 탭은 디스플레이 콘텐츠의 `onClick`으로만 들어오고, 두 손가락 템플 탭(back)은 디스플레이 세션을 끝내며 가로챌 수 없다. Neural Band 커스텀 제스처는 불가.
  → "캡터치로 턴 강제 전환"은 **화면에 버튼이 떠 있을 때만** 가능하다. 대기 상태 빈 화면 방침과 충돌하므로 M5에서 재설계가 필요하다.

## 코드 지도

- `app/src/main/kotlin/.../spike/AudioProbe.kt` — **오디오를 만지는 유일한 파일.**
- `app/src/main/kotlin/.../spike/DisplayProbe.kt` — **DAT SDK를 호출하는 유일한 파일.**
- `app/src/main/kotlin/.../spike/Tone.kt` — 신호 생성·분석(Goertzel). 안드로이드 의존 없음.
