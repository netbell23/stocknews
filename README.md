# 📂 netbell23/stocknews — 프로젝트 모음 저장소

> 이 저장소는 주가 카톡 알림으로 시작했지만, 지금은 여러 개인 프로젝트가 한곳에 모여 있습니다.
> 프로젝트별 이름·설명·링크는 아래 표에서 확인하세요. **웹 허브**: https://netbell23.github.io/stocknews/projects.html

### 🌐 공개 배포된 프로젝트 (바로 접속)
| 프로젝트 | 설명 | 링크 | 폴더 |
|---------|------|------|------|
| **주가·숏츠 알림** | 매일 아침 시황·인기 숏츠를 카톡으로 발송 + 그래프/이슈 웹페이지 | [시황](https://netbell23.github.io/stocknews/) · [상관관계](https://netbell23.github.io/stocknews/correlation.html) · [이슈](https://netbell23.github.io/stocknews/issues.html) · [숏츠](https://netbell23.github.io/stocknews/shorts.html) | 루트(`stock_alert.py` 등) |
| 📖 **StoryMate** | AI 캐릭터와 매일 대화하며 관계·스토리를 키우는 모바일 앱(웹 데모) | [열기](https://netbell23.github.io/stocknews/storymate/) | `storymate/` |
| 🥾 **두마음 산악회** | GPS 등산 기록 + 완등맵 + 계급/뱃지/랭킹 앱 | [열기](https://netbell23.github.io/stocknews/hiking-app/) | `hiking-app/` |
| 🧭 **내 생활 포털** | 날씨·교통·버스·일정·뉴스·증시 생활 대시보드 + 런처 PWA | [열기](https://netbell23.github.io/stocknews/app-portal/) | `app-portal/` |
| 🎪 **차이나조이 부스** | CJ2026 STORYTACO 부스·팬미팅 랜딩 | [열기](https://netbell23.github.io/stocknews/chinajoy-fanmeeting/) | `chinajoy-fanmeeting/` |

### 💻 로컬 실행 프로젝트 (아직 공개 링크 없음)
| 프로젝트 | 설명 | 폴더 | 로컬 포트 |
|---------|------|------|----------|
| 🐙 **문어 디펜스** | 탄막 × 디펜스 Phaser 게임 | `octopus-defense/` | 5173 |
| 👹 **우마왕 디펜스** | Three.js 탄막 × 가챠 디펜스 | `bullking_defense/` | 8744 |
| 🛡️ **영웅 디펜스** | TBH식 레인 디펜스 (7직업·룬 테크트리·5막 50챕터) | `hero-defense/` | 8756 |
| 🧗 **PEAK 협동 등반** | Three.js 3D 협동 등반 멀티플레이 | `peak_game/` | 8741 (서버 8742) |
| 🚀 **제비우스** | 클래식 종스크롤 슈팅 리메이크 | `xevious_game/` | 8753 |
| 🐱 **어항 속 고양이들** | 바탕화면 펫 게임 | `fishbowl-cats/` | 8747 |
| 👾 **몬스터 헌트 AR** | 레이반 디스플레이용 AR 웹앱 (600×600·검정=투명·D-pad) | `ar-monster-hunt/` | 8768 |
| 🔭 **XR 스카우터** | 전투력 측정기 웹앱 (SPU 공식·CAM/SIM 모드) | `xr-scouter/` | 8769 |
| 🚇 **서울 지하철 타임랩스** | 14개 노선 열차 운행 타임랩스 | `seoul-subway-timelapse/` | 8773 |
| 🤖 **카톡 이슈정리 챗봇** | 단톡방 `/정리` 명령으로 대화 요약 (PC 자동화 + Claude) | `kakao-issue-bot/` | (봇) |

> 로컬 프로젝트 실행: `.claude/launch.json`에 각 서버가 등록돼 있습니다.
> 공개 배포된 프로젝트는 `main`에 push하면 GitHub Actions가 `docs/`를 GitHub Pages로 자동 배포합니다.

---

# 주가 카톡 알림 (StockNews → KakaoTalk)

매일 아침 8:30에 다음 시황을 카카오톡 "나에게 보내기"로 전송하고,
그래프가 포함된 웹페이지를 GitHub Pages 로 발행해 링크합니다.

- **지수**: KOSPI, KOSDAQ, S&P500, 나스닥
- **환율**: 미국 USD, 일본 JPY(100엔), 유럽 EUR (원화 기준)
- **원자재**: WTI 국제유가, 금
- **반도체**: 삼성전자, SK하이닉스, 한미반도체, 리노공업, DB하이텍, 원익IPS, 이오테크닉스
- **해외 종목**: 엔비디아(NVDA), 테슬라(TSLA), 알파벳(GOOGL)
- **상관관계 분석**: 밤사이 미국장→한국 시초가 예측과 성적표, 지표별 신뢰도, 관심종목 위험(베타·변동성·낙폭), 분산 효과
- **주요 이슈 정리**: 변곡점 자동감지 + 다가오는 실적 발표 일정 + 국내/글로벌/지정학 뉴스 헤드라인
- **제작지원 공고**: KOCCA·NIPA·RAPA 사업공고에서 영상·인터랙티브·게임·AI 제작지원 키워드 매칭 공고 수집

📊 그래프 페이지: https://netbell23.github.io/stocknews/
🔗 상관관계 분석: https://netbell23.github.io/stocknews/correlation.html
📰 주요 이슈: https://netbell23.github.io/stocknews/issues.html

## 구성 파일
| 파일 | 역할 |
|------|------|
| `stock_alert.py` | 데이터 수집 + 카톡 전송 (토큰 자동 갱신) + 페이지 생성/배포 호출 |
| `web_page.py` | Chart.js 그래프 웹페이지(`docs/index.html`) 생성 |
| `correlation.py` | 투자 판단용 상관관계 분석 → `docs/correlation.html` (관심종목은 `docs/watchlist.json` 기준, 단독 실행 가능) |
| `issues.py` / `issues_page.py` | 변곡점·실적일정·뉴스 수집 → `docs/issues.html` (무료, Google News RSS) |
| `gov_notices.py` | KOCCA·NIPA·RAPA 사업공고 스크래핑 + 키워드 필터 (영상·게임·AI 제작지원) |
| `publish.py` | `docs/` 변경분을 GitHub 에 자동 커밋·푸시 (best-effort) |
| `get_kakao_token.py` | 최초 1회 카카오 토큰 발급 |
| `token_store.py` | 카카오가 새로 준 리프레시 토큰을 GitHub Secret 에 자동 저장 (`GH_SECRET_PAT` 필요: 이 저장소 Secrets 읽기/쓰기) |
| `refresh_token.py` | 토큰 수동 갱신 (보통 불필요 — stock_alert.py가 자동 갱신) |
| `setup_scheduler.ps1` | Windows 작업 스케줄러 등록 |
| `docs/index.html` | 생성된 그래프 페이지 (GitHub Pages 서빙) |
| `stock_alert.log` | 실행 로그 (자동 생성) |

## GitHub Pages 설정 (최초 1회)
1. GitHub 저장소(`netbell23/stocknews`)에 push 한다.
2. 저장소 **Settings → Pages → Build and deployment**
   - Source: **Deploy from a branch**
   - Branch: **main** / **`/docs`** 폴더 선택 → Save
3. 잠시 후 https://netbell23.github.io/stocknews/ 에서 확인.
4. 이후 매일 `stock_alert.py` 실행 시 `docs/index.html` 이 갱신되어 자동 push 됩니다.
   (자동 push 는 Git 자격증명이 캐시돼 있어야 동작 — 최초 1회 수동 `git push` 로 로그인해 두세요.)

## 종목/항목 변경
`stock_alert.py` 의 `SPECS` 리스트를 편집하세요.
형식: `(그룹, 표시이름, 티커, 단위, 소수자릿수, 배수)`
KRX 종목은 `종목코드.KS`(코스피) / `종목코드.KQ`(코스닥) 입니다.

## 환경변수 (User 범위에 등록됨)
- `KAKAO_ACCESS_TOKEN` — 액세스 토큰 (약 6시간 만료, 자동 갱신됨)
- `KAKAO_REFRESH_TOKEN` — 리프레시 토큰 (자동 갱신용)
- `KAKAO_REST_API_KEY` — 카카오 앱 REST API 키
- `KAKAO_CLIENT_SECRET` — 카카오 앱 Client Secret

## 수동 실행 / 테스트
```powershell
cd D:\git\stocknews
python stock_alert.py
```
> 새 PowerShell 창에서 실행해야 User 환경변수가 반영됩니다.

## 스케줄러 동작 확인
```powershell
Start-ScheduledTask -TaskName StockNewsKakao   # 즉시 실행
Get-Content stock_alert.log -Encoding UTF8     # 결과 로그 확인
```

---

# 인기 숏츠 모음 (Shorts → KakaoTalk)

매일 인기 숏츠(YouTube Shorts 등)를 조회수 순으로 모아 썸네일 웹페이지를
GitHub Pages 로 발행하고, TOP 목록과 링크를 카카오톡으로 보냅니다.
(카카오 토큰은 위 주가 알림과 **공유**합니다.)

🔥 숏츠 페이지: https://netbell23.github.io/stocknews/shorts.html

## 구성 파일
| 파일 | 역할 |
|------|------|
| `shorts_collector.py` | 플랫폼별 인기 숏츠 수집 (YouTube 공식 API + yt-dlp 무료 경로 + RapidAPI 어댑터) |
| `shorts_page.py` | 썸네일 카드 그리드 페이지(`docs/shorts.html`) 생성 |
| `shorts_alert.py` | 수집 → 페이지 생성 → GitHub 배포 → 카톡 전송 (메인, `shorts_alert.log` 기록) |
| `setup_shorts_scheduler.ps1` | 숏츠 알림용 작업 스케줄러 등록 (`ShortsKakao`) |

## 플랫폼별 수집 현실
- **YouTube Shorts** ✅ — YouTube Data API v3 로 한국 인기 영상 중 짧은 영상(≤180초)을
  조회수 순으로 수집. **공식·무료**라 그대로 동작합니다.
- **TikTok / Instagram Reels** — **공식 트렌딩 API가 없습니다.** 두 가지 경로를 지원합니다:
  - **무료(권장)**: 오픈소스 [`yt-dlp`](https://github.com/yt-dlp/yt-dlp) 로 **본인 PC에서** 공개
    페이지(해시태그/프로필 등)의 **메타데이터만** 추출. `pip install yt-dlp` 후
    `TIKTOK_YTDLP_URLS` / `INSTAGRAM_YTDLP_URLS` 환경변수에 공개 URL을 넣으면 켜집니다.
    유료 키가 필요 없습니다. (사이트 변경 시 yt-dlp 업데이트 필요, 일부 페이지는 쿠키 필요)
  - **유료(선택)**: 승인된 API 또는 RapidAPI 등 제공자 키(`*_RAPIDAPI_*`)를 꽂으면 사용.
  - 둘 다 미설정이면 해당 플랫폼은 조용히 건너뜁니다(서비스는 정상 동작).
  - ⚠️ 대량·공개 서비스로 스크래핑하면 각 플랫폼 ToS 위반·차단 위험이 있으니
    개인 자동 수집 용도로만 사용하세요.

## 환경변수 (Shorts 전용)
- `YOUTUBE_API_KEY` — **필수.** [Google Cloud Console](https://console.cloud.google.com/)
  에서 *YouTube Data API v3* 사용 설정 후 API 키 발급 → User 환경변수에 등록
- `SHORTS_PAGE_URL` — 배포된 숏츠 페이지 주소 (기본: `.../stocknews/shorts.html`)
- `SHORTS_REGION` — 지역 코드 (기본 `KR`)
- `SHORTS_MAX_SECONDS` — 쇼츠로 간주할 최대 길이 초 (기본 `180`)
- (무료) `TIKTOK_YTDLP_URLS` / `INSTAGRAM_YTDLP_URLS` — yt-dlp 로 긁어올 공개 URL(쉼표 구분)
  - 예) `TIKTOK_YTDLP_URLS="https://www.tiktok.com/tag/fyp,https://www.tiktok.com/@someuser"`
- (선택·유료) `TIKTOK_RAPIDAPI_KEY` / `_HOST` / `_URL`, `INSTAGRAM_RAPIDAPI_KEY` / `_HOST` / `_URL`
  — 외부 제공자를 쓸 때만. 제공자 응답 스키마가 다르면 `shorts_collector.py`의
  `_map_item()` 매핑을 조정하세요.

## 수동 실행 / 테스트
```powershell
cd D:\git\stocknews
$env:YOUTUBE_API_KEY = "발급받은_키"   # 등록 전 임시 테스트용
# (선택) 무료 TikTok/IG: pip install yt-dlp 후 아래처럼 URL 지정
# $env:TIKTOK_YTDLP_URLS = "https://www.tiktok.com/@someuser"
python shorts_collector.py            # 수집만 확인 (콘솔 출력)
python shorts_alert.py                # 전체 파이프라인 실행
```
> GitHub Pages 설정은 위 주가 알림과 동일합니다(이미 켜져 있으면 `shorts.html` 도 함께 서빙됨).

## 매일 자동 실행 (작업 스케줄러)
```powershell
cd D:\git\stocknews
.\setup_shorts_scheduler.ps1              # 기본: 매일 18:00
.\setup_shorts_scheduler.ps1 -At "21:00"  # 시각 변경
```
동작 확인:
```powershell
Start-ScheduledTask -TaskName ShortsKakao    # 즉시 실행
Get-Content shorts_alert.log -Encoding UTF8  # 결과 로그 확인
```

---

## 알아둘 점
- 현재 작업은 **"사용자 로그온 시 실행"(Interactive)** 으로 등록되어 있습니다.
  아침 8:30에 PC가 켜져 있고 로그인된 상태여야 실행됩니다.
- PC가 잠겨 있거나 로그오프 상태에서도 실행하려면, **관리자 PowerShell**에서
  작업을 "로그온 여부와 무관하게 실행"(S4U)으로 변경하세요:
  ```powershell
  $p = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType S4U
  Set-ScheduledTask -TaskName StockNewsKakao -Principal $p
  ```
- 카카오 리프레시 토큰은 약 2개월 유효합니다. 자동 갱신 시 함께 갱신되지만,
  2개월 이상 PC를 안 쓰면 `get_kakao_token.py` 로 재발급이 필요할 수 있습니다.
