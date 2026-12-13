# 설원의 광전사 — 탄막 디펜스 (Berserker Bullet Defense)

눈 덮인 노르드 마을을 무대로 한 **탄막(비행슈팅) × 디펜스** 게임.
바이킹 광전사 히어로가 골짜기에서 몰려오는 몹들의 빨간 탄막을 도끼로 스치며(그레이즈) 포인트를 모아 유닛을 소환한다.
Three.js 기반 3D, PBR 머티리얼·환경광 반사(IBL)·ACES 톤매핑·시네마틱 비네트. **PC(웹) + iOS/Android(Capacitor)** 동시 지원.

> 블룸(발광) 후처리 코드는 `lib/`에 포함돼 있으나 **기본 OFF**입니다 — 설원이 매우 밝아 고DPI 실기에서 화면 전체가 화이트아웃되기 때문. 실험적으로 켜려면 `js/world.js` 상단의 `W.BLOOM = true`로 바꾸고 강도/임계값을 조정하세요(선택적 발광은 HDR/레이어 분리가 필요).

## 실행 (개발/웹)
- `index.html` 더블클릭(오프라인 동작) 또는 정적 서버로 서빙
- 개발 프리뷰: launch.json의 `bullking` 서버 (포트 8744, `serve.py` — JS 캐시 방지 no-store)
- 터치/마우스 모두 지원: 빈 곳 드래그=이동, 유닛 드래그=배치, 휠/두 손가락=줌

## iOS / Android 앱 빌드 (Capacitor)
사전 준비: Node, Xcode(iOS)·Android Studio(AOS).
```bash
npm install                 # Capacitor 의존성
npm run build               # 게임 파일을 www/ 로 모음 (build-www.mjs)
npx cap add ios             # 최초 1회 (플랫폼 추가)
npx cap add android         # 최초 1회
npm run ios                 # = build + cap sync + Xcode 열기
npm run android             # = build + cap sync + Android Studio 열기
```
- 소스는 루트(index.html·js/·three.min.js)에 그대로 두고, `npm run build`가 `www/`로 복사 → `cap sync`가 네이티브 프로젝트에 반영. 코드 수정 후엔 `npm run sync`만 다시.
- 앱 ID/이름은 `capacitor.config.json`에서 변경.
- **가로 고정 권장**: iOS는 Xcode > Target > Deployment Info의 Device Orientation을 Landscape만, Android는 `AndroidManifest.xml`의 `<activity ... android:screenOrientation="sensorLandscape">`로 설정.

## 게임 방법
1. 타이틀에서 **모드**(1인=AI 파트너 / 2인=한 PC)와 **난이도**(Easy/Normal/Hard) 선택
2. 맵은 **3D 골짜기/언덕** — 몹은 파인 길(골짜기)을 따라 몰려오며 **탄막게임처럼 빨간 탄을 분사**, 유닛은 솟은 언덕에 배치 (마우스 휠로 줌)
3. 우마왕(빈 곳 드래그로 이동)이 가까운 탄을 바라보며 **오른팔 도끼를 버서커처럼 위아래로 내려침** — 탄을 없애지 않고 **살짝 스치면(그레이즈)** 에너지+포인트가 차오름. 스친 탄은 주황으로 표시되며 여전히 위험 (아슬아슬하게 비켜라!)
4. 몸에 정통으로 맞으면 **에너지바 감소**(피탄 12, 그레이즈 +1.4, 초당 1.5 회복) — 0이 되면 5초 기절 후 풀 에너지로 부활
5. **포인트를 모아 등급을 직접 소환** — 충분히 모이면 해당 등급 버튼이 반짝(일반→희귀→영웅→전설). 등급 내 유닛 종류는 랜덤
6. 유닛: 전사 / 궁수 / 마법사 / 흑마법사 / 슬라임 (등급별 외형·사거리·광역범위 다름). **소환 후 드래그로 자유 배치**
7. **같은 유닛 위에 드래그해 겹치면 머지** → 일반→희귀→영웅→전설 성장 (F = 자동 머지)
8. 적은 양쪽에서 대칭 스폰되어 길을 돌아 중앙 캐슬로 — 리크되면 캐슬 HP 감소
9. **전설 3개 보유 시 우마왕 무적 모드** — 황금 오라 + 도끼로 적을 직접 처치
10. 30웨이브(10/20/30 보스) 완주 시 승리 — 한 판 약 35~50분

## 조작
| 키 | 동작 |
|---|---|
| 빈 곳 드래그 | P1 우마왕 이동 |
| 유닛 드래그 | 자유 배치 · 같은 유닛 위에 놓으면 머지 |
| 마우스 휠 | 줌 인/아웃 |
| 등급 버튼 / Space / 우클릭 | 소환(버튼=해당 등급, Space=일반, 우클릭=최고 등급) |
| F | P1 자동 머지 |
| WASD/방향키, E, Q | P2 이동/소환/머지 (2인 모드) |
| N | 웨이브 바로 시작 |
| P / M / Esc | 일시정지 / 음소거 / 선택해제 |

## 구조
```
index.html      UI(타이틀/HUD/결과) + 스타일
three.min.js    Three.js r137 (로컬, 오프라인용)
js/config.js    모든 튜닝값
js/world.js     씬/카메라/조명/맵(길·그리드·캐슬·장식)
js/particles.js 스파크(Points 셰이더)·충격파 링·플래시
js/coins.js     동전 탄막(InstancedMesh 700발)·적 히어로 패턴 4종
js/units.js     가챠/머지/유닛 외형·전투·투사체
js/enemies.js   크립(고블린/늑대/골렘/보스)·웨이브 매니저
js/heroes.js    우마왕 히어로·도끼 공전·무적 모드·AI 파트너
js/main.js      입력/UI 바인딩/게임 루프
js/sfx.js       Web Audio 합성 효과음 + BGM
```

## 디버그
콘솔 전역 `G`(게임 상태), `window.update(dt)` / `window.step(dt)`로 수동 스텝.
프리뷰 탭이 hidden이면 rAF가 멈추므로 검증은 `step()` 루프 + `gl.readPixels`로.
