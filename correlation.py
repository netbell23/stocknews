"""
투자 판단에 쓸 수 있는 상관관계 분석 → docs/correlation.html

'같은 날짜끼리의 상관'은 한국장과 미국장의 시차 때문에 관계를 놓치므로, 다음 네 가지를 계산한다.
  1) 밤사이 미국장 → 한국 시초가   : 시차를 맞춘 관계 + 과거 자료만으로 매일 예측한 성적표
  2) 관계의 신뢰도                 : 5년을 1년씩 나눠 부호가 유지되는지 (주간 수익률)
  3) 관심종목의 위험               : 반도체지수 민감도, 베타, 변동성, 최대 낙폭
  4) 분산 효과                     : 실질 종목 수, 급락 주간에 버틴 자산
관심종목은 docs/watchlist.json 을 따른다. 특정 종목의 매수·매도 의견은 내지 않는다.

단독 실행:  python correlation.py
"""

import html as _html
import json
import logging
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
import yfinance as yf

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
KST = timezone(timedelta(hours=9))

MARKET = {
    "KOSPI": "^KS11", "필라델피아 반도체": "^SOX", "S&P500": "^GSPC", "나스닥": "^IXIC",
    "VIX": "^VIX", "닛케이": "^N225", "상해종합": "000001.SS", "유로스톡스50": "^STOXX50E",
    "원/달러 환율": "KRW=X", "달러인덱스": "DX-Y.NYB", "미국 10년 금리": "^TNX",
    "금": "GC=F", "WTI 유가": "CL=F", "미국 장기국채": "TLT",
}
# KOSPI 와의 관계를 점검할 지표 (이름, 읽는 법)
DRIVERS = [
    ("필라델피아 반도체", "미국 반도체주"),
    ("닛케이", "일본 증시"),
    ("S&P500", "미국 대형주"),
    ("VIX", "오르면 시장 불안"),
    ("원/달러 환율", "오르면 원화 약세"),
    ("달러인덱스", "오르면 달러 강세"),
    ("상해종합", "중국 증시"),
    ("금", "안전자산"),
    ("WTI 유가", "에너지 가격"),
    ("미국 10년 금리", "오르면 금리 상승"),
]
ROLL_NAMES = ["필라델피아 반도체", "VIX", "원/달러 환율", "금"]
HEAT_NAMES = ["KOSPI", "닛케이", "상해종합", "S&P500", "필라델피아 반도체", "유로스톡스50",
              "VIX", "원/달러 환율", "금", "WTI 유가"]

FIT_DAYS = 250     # 시초가 예측에 쓰는 과거 거래일 수
BIG_GAP = 0.003    # '의미 있는' 예상 갭 기준 0.3%


# ──────────────────────────────────────────────
# 데이터
# ──────────────────────────────────────────────

def _fetch(ticker: str) -> pd.DataFrame | None:
    for _ in range(2):
        try:
            h = yf.Ticker(ticker).history(period="5y")
            if not h.empty:
                h.index = pd.to_datetime([d.date() for d in h.index])
                h = h[~h.index.duplicated(keep="last")]
                return h[h["Close"] > 0]
        except Exception:
            pass
    return None


def _drop_open_us_bar(h: pd.DataFrame) -> pd.DataFrame:
    """미국장이 아직 안 끝났으면 오늘 봉은 확정치가 아니므로 버린다"""
    now = datetime.now(ZoneInfo("America/New_York"))
    if h.index[-1].date() == now.date() and now.time() < time(16, 20):
        return h.iloc[:-1]
    return h


def _watch_stocks() -> list[dict]:
    with open(os.path.join(BASE_DIR, "docs", "watchlist.json"), encoding="utf-8") as f:
        cfg = json.load(f)
    out = []
    for g in cfg["groups"]:
        for it in g["items"]:
            t = it["ticker"]
            if t.endswith((".KS", ".KQ")):
                out.append({"name": it["name"], "ticker": t, "kr": True})
            elif t.replace("-", "").isalpha():     # 지수(^)·환율(=X)·선물(=F) 제외
                out.append({"name": it["name"], "ticker": t, "kr": False})
    return out


def load_data():
    logging.getLogger("yfinance").setLevel(logging.CRITICAL)
    stocks = _watch_stocks()
    tickers = list(MARKET.values()) + [s["ticker"] for s in stocks]
    with ThreadPoolExecutor(max_workers=6) as ex:
        got = dict(zip(tickers, ex.map(_fetch, tickers)))
    mkt = {n: got[t] for n, t in MARKET.items() if got[t] is not None}
    for n in ("필라델피아 반도체", "S&P500", "나스닥", "VIX"):
        if n in mkt:
            mkt[n] = _drop_open_us_bar(mkt[n])
    missing = [s["name"] for s in stocks if got[s["ticker"]] is None]
    if missing:
        print(f"[상관분석] 데이터 없음: {', '.join(missing)}")
    stocks = [dict(s, h=got[s["ticker"]]) for s in stocks if got[s["ticker"]] is not None]
    return mkt, stocks, missing


# ──────────────────────────────────────────────
# 1) 밤사이 미국장 → 한국 시초가
# ──────────────────────────────────────────────

def overnight(us_close: pd.Series, kr_dates) -> pd.Series:
    """한국 t일 개장 전에 끝난 미국장의 수익률 (연휴면 그 사이 여러 날을 누적)"""
    pos = us_close.index.searchsorted(kr_dates, side="left") - 1
    lv = pd.Series([us_close.iloc[p] if p >= 0 else np.nan for p in pos], index=kr_dates)
    return lv.pct_change(fill_method=None)


def kr_moves(h: pd.DataFrame) -> pd.DataFrame:
    """갭(전일 종가→시초가)과 장중(시초가→종가) 수익률. 장이 안 끝난 오늘은 장중을 비운다"""
    o = h["Open"].where(h["Open"] > 0)
    d = pd.DataFrame({"gap": o / h["Close"].shift(1) - 1, "intra": h["Close"] / o - 1})
    now = datetime.now(KST)
    if d.index[-1].date() == now.date() and now.time() < time(15, 45):
        d.loc[d.index[-1], "intra"] = np.nan
    return d


def _ols(x, y):
    b = np.cov(x, y, ddof=1)[0, 1] / np.var(x, ddof=1)
    return y.mean() - b * x.mean(), b


def _tstat(s) -> float:
    s = pd.Series(s).dropna()
    return float(s.mean() / s.std() * np.sqrt(len(s))) if len(s) > 2 and s.std() > 0 else 0.0


def analyze_gap(mkt: dict) -> dict:
    kospi, sox = mkt["KOSPI"], mkt["필라델피아 반도체"]["Close"]
    d = kr_moves(kospi)
    d["x"] = overnight(sox, d.index)
    d["spx_same"] = mkt["S&P500"]["Close"].pct_change(fill_method=None).reindex(d.index)
    d["spx_prev"] = overnight(mkt["S&P500"]["Close"], d.index)
    d["day"] = kospi["Close"].pct_change(fill_method=None)
    fit = d.dropna(subset=["x", "gap"])
    fit = fit[fit["x"] != 0]                       # 미국 휴장으로 새 정보가 없던 날 제외

    # 표본 외 성적: t일은 t일 이전 FIT_DAYS 일만으로 예측
    x, y = fit["x"].to_numpy(), fit["gap"].to_numpy()
    pred = np.full(len(fit), np.nan)
    for t in range(FIT_DAYS, len(fit)):
        a, b = _ols(x[t - FIT_DAYS:t], y[t - FIT_DAYS:t])
        pred[t] = a + b * x[t]
    oos = fit.assign(pred=pred).dropna(subset=["pred"])
    hit = np.sign(oos["pred"]) == np.sign(oos["gap"])
    big = oos["pred"].abs() >= BIG_GAP
    chase = (np.sign(oos["pred"]) * oos["intra"]).dropna()
    err = (oos["gap"] - oos["pred"]).tail(FIT_DAYS)

    # 가장 최근에 끝난 미국장 → 어느 한국 거래일의 시초가에 해당하는가
    us_last, kr_last = sox.index[-1], kospi.index[-1]
    a, b = _ols(x[-FIT_DAYS:], y[-FIT_DAYS:])
    if us_last >= kr_last:                          # 아직 열리지 않은 다음 한국장
        base = lambda c: c.iloc[c.index.searchsorted(kr_last, side="left") - 1]
        move = {n: float(mkt[n]["Close"].iloc[-1] / base(mkt[n]["Close"]) - 1)
                for n in ("필라델피아 반도체", "S&P500")}
        target, actual, intra = None, None, None
    else:                                           # 이미 열린 최근 한국장: 예측 vs 실제
        move = {"필라델피아 반도체": float(d["x"].iloc[-1]), "S&P500": float(d["spx_prev"].iloc[-1])}
        target, actual = kr_last.strftime("%m/%d"), float(d["gap"].iloc[-1])
        intra = None if pd.isna(d["intra"].iloc[-1]) else float(d["intra"].iloc[-1])
        a, b = _ols(x[-FIT_DAYS - 1:-1], y[-FIT_DAYS - 1:-1])   # 그날 자료는 빼고 예측
    p = a + b * move["필라델피아 반도체"]

    edges = [(-9, -.02, "−2% 이하"), (-.02, -.005, "−2 ~−0.5%"), (-.005, .005, "보합 ±0.5%"),
             (.005, .02, "+0.5 ~+2%"), (.02, 9, "+2% 이상")]
    buckets = []
    for lo, hi, lab in edges:
        s = fit[(fit["x"] > lo) & (fit["x"] <= hi)]
        if len(s):
            buckets.append({"label": lab, "n": len(s), "gap": s["gap"].mean() * 100,
                            "gap_up": (s["gap"] > 0).mean() * 100, "intra": s["intra"].mean() * 100,
                            "intra_t": _tstat(s["intra"])})
    return {
        "us_date": us_last.strftime("%m/%d"), "move": move, "target": target,
        "vix": float(mkt["VIX"]["Close"].iloc[-1]) if "VIX" in mkt else None,
        "pred": p, "lo": p + float(err.quantile(.1)), "hi": p + float(err.quantile(.9)),
        "actual": actual, "intra": intra, "beta": b,
        "corr_same": float(d["spx_same"].corr(d["day"])), "corr_spx": float(d["spx_prev"].corr(d["gap"])),
        "corr_sox": float(fit["x"].corr(fit["gap"])), "corr_intra": float(fit["x"].corr(fit["intra"])),
        "oos_n": len(oos), "hit": hit.mean() * 100, "naive": max((oos["gap"] > 0).mean(), (oos["gap"] < 0).mean()) * 100,
        "hit_big": hit[big].mean() * 100 if big.any() else float("nan"), "big_n": int(big.sum()),
        "mae": float((oos["gap"] - oos["pred"]).abs().mean()) * 100,
        "chase": float(chase.mean()) * 100, "chase_t": _tstat(chase), "chase_win": (chase > 0).mean() * 100,
        "buckets": buckets,
    }


# ──────────────────────────────────────────────
# 2) 관계의 신뢰도 (주간 수익률: 시차·휴장일 영향을 없앤다)
# ──────────────────────────────────────────────

def weekly(closes: dict) -> pd.DataFrame:
    w = pd.DataFrame({n: c.resample("W-FRI").last() for n, c in closes.items()})
    return w.pct_change(fill_method=None)


def analyze_drivers(w: pd.DataFrame) -> list[dict]:
    out = []
    for name, note in DRIVERS:
        if name not in w:
            continue
        p = w[[name, "KOSPI"]].dropna()
        yrs = [p.iloc[max(0, len(p) - 52 * (k + 1)):len(p) - 52 * k] for k in range(5)]
        rs = [float(q.corr().iloc[0, 1]) for q in yrs if len(q) >= 40]
        full = float(p.corr().iloc[0, 1])
        same = sum(np.sign(r) == np.sign(full) for r in rs)
        t = full * np.sqrt((len(p) - 2) / (1 - full ** 2))
        if same == len(rs) and abs(full) >= .3 and abs(t) >= 3:
            verdict = "안정"
        elif same == len(rs) and abs(t) >= 2:
            verdict = "약하지만 일관"
        else:
            verdict = "불안정"
        out.append({"name": name, "note": note, "full": full, "y1": rs[0], "min": min(rs), "max": max(rs),
                    "same": int(same), "years": len(rs), "verdict": verdict})
    return sorted(out, key=lambda r: ({"안정": 0, "약하지만 일관": 1, "불안정": 2}[r["verdict"]], -abs(r["full"])))


def analyze_rolling(w: pd.DataFrame, win: int = 26) -> dict:
    names = [n for n in ROLL_NAMES if n in w]
    r = pd.DataFrame({n: w[n].rolling(win).corr(w["KOSPI"]) for n in names}).dropna()
    return {"window": win, "dates": [d.strftime("%Y-%m-%d") for d in r.index],
            "series": {n: [round(float(v), 2) for v in r[n]] for n in names}}


# ──────────────────────────────────────────────
# 3) 관심종목의 위험  4) 분산 효과
# ──────────────────────────────────────────────

def analyze_stocks(mkt: dict, stocks: list, gap: dict) -> list[dict]:
    sox = mkt["필라델피아 반도체"]["Close"]
    bench = {True: mkt["KOSPI"]["Close"], False: mkt["S&P500"]["Close"]}
    rows = []
    for s in stocks:
        c = s["h"]["Close"].tail(253)
        r = c.pct_change(fill_method=None).dropna()
        row = {"name": s["name"], "kr": s["kr"], "days": len(r), "vol": float(r.std() * np.sqrt(252)) * 100,
               "mdd": float((c / c.cummax() - 1).min()) * 100, "now_dd": float(c.iloc[-1] / c.max() - 1) * 100,
               "beta": None, "sox_gap": None, "exp": None}
        w = weekly({"s": s["h"]["Close"], "b": bench[s["kr"]]}).tail(52).dropna()
        if len(w) >= 40:
            row["beta"] = _ols(w["b"].to_numpy(), w["s"].to_numpy())[1]
        if s["kr"]:
            d = kr_moves(s["h"])
            d["x"] = overnight(sox, d.index)
            d = d.dropna(subset=["x", "gap"])
            d = d[d["x"] != 0].tail(FIT_DAYS)
            if len(d) >= 100:
                a, b = _ols(d["x"].to_numpy(), d["gap"].to_numpy())
                row["sox_gap"] = b
                row["exp"] = (a + b * gap["move"]["필라델피아 반도체"]) * 100
        rows.append(row)
    return sorted(rows, key=lambda r: (not r["kr"], -r["vol"]))


def analyze_diversification(mkt: dict, stocks: list) -> dict | None:
    kr = [s for s in stocks if s["kr"]]
    if len(kr) < 2:
        return None
    w = weekly({s["name"]: s["h"]["Close"] for s in stocks})
    names = [s["name"] for s in kr]
    c = w[names].tail(52).corr().to_numpy()
    n = len(names)
    rho = float((c.sum() - n) / (n * n - n))
    basket = w[names].mean(axis=1, skipna=False).dropna()

    fx = mkt["원/달러 환율"]["Close"].resample("W-FRI").last()
    alt = {"달러 현금": fx.pct_change(fill_method=None)}
    for label, key in (("금 (원화 환산)", "금"), ("미국 장기국채 (원화 환산)", "미국 장기국채"),
                       ("S&P500 (원화 환산)", "S&P500"), ("나스닥 (원화 환산)", "나스닥")):
        if key in mkt:
            alt[label] = (mkt[key]["Close"].resample("W-FRI").last() * fx).pct_change(fill_method=None)
    alt = pd.DataFrame(alt).reindex(basket.index)
    bad = basket[basket <= basket.quantile(.1)].index
    rows = [{"name": k, "mean": float(alt.loc[bad, k].mean()) * 100, "up": int((alt.loc[bad, k] > 0).sum()),
             "corr": float(alt[k].corr(basket))} for k in alt]
    allw = w.tail(52)
    heat = allw.corr(min_periods=20)
    return {"n": n, "rho": rho, "eff": n / (1 + (n - 1) * max(rho, 0)), "bad_n": len(bad),
            "bad_mean": float(basket.loc[bad].mean()) * 100, "weeks": len(basket),
            "alts": sorted(rows, key=lambda r: -r["mean"]), "heat": _matrix(heat)}


def _matrix(c: pd.DataFrame) -> dict:
    return {"labels": list(c.columns),
            "m": [[None if pd.isna(v) else round(float(v), 2) for v in row] for row in c.to_numpy()]}


# ──────────────────────────────────────────────
# 종합
# ──────────────────────────────────────────────

def _summary(g: dict, drivers: list, dv: dict | None, stocks: list) -> list[str]:
    """그날 통계에 따라 문장이 바뀐다 (효과가 유의하지 않으면 그렇게 쓴다)"""
    out = [f"<b>한국 시초가는 밤사이 미국 반도체주를 따라갑니다.</b> 필라델피아 반도체지수가 1% 움직이면 "
           f"KOSPI 시초가는 평균 {g['beta']:.2f}% 같은 방향으로 열렸습니다."]
    if abs(g["chase_t"]) < 2:
        out.append("<b>그 호재·악재는 시초가에 이미 반영됩니다.</b> 시초가에 같은 방향으로 따라 들어가 종가에 "
                   f"정리했을 때 평균 {g['chase']:+.2f}%로, 우연과 구분되지 않았습니다(수수료·세금을 빼기 전).")
    else:
        out.append(f"<b>시초가 이후에도 같은 방향으로 평균 {g['chase']:+.2f}% 더 움직였습니다.</b> "
                   "통계적으로 유의하지만 수수료·세금을 빼기 전 수치입니다.")
    bad = [d["name"] for d in drivers if d["verdict"] == "불안정"]
    if bad:
        out.append(f"<b>{'·'.join(bad)}</b>{_josa(bad[-1])} KOSPI의 관계는 해에 따라 방향이 바뀌었습니다. "
                   "이 지표만 보고 증시 방향을 판단하기는 어렵습니다.")
    if dv:
        out.append(f"<b>국내 관심종목 {dv['n']}개의 분산 효과는 약 {dv['eff']:.1f}종목 수준입니다.</b> "
                   f"종목 간 평균 상관은 {dv['rho']:.2f}입니다. 높을수록 함께 오르고 함께 내립니다.")
    return out


def _josa(word: str) -> str:
    last = word[-1]
    if "가" <= last <= "힣":
        return "과" if (ord(last) - 0xAC00) % 28 else "와"
    return "와"


def analyze() -> dict:
    mkt, stocks, missing = load_data()
    for need in ("KOSPI", "필라델피아 반도체", "S&P500", "원/달러 환율"):
        if need not in mkt:
            raise RuntimeError(f"필수 데이터 없음: {need}")
    w = weekly({n: h["Close"] for n, h in mkt.items()})
    gap = analyze_gap(mkt)
    drivers = analyze_drivers(w)
    rows = analyze_stocks(mkt, stocks, gap)
    dv = analyze_diversification(mkt, stocks)
    return {
        "generated_at": datetime.now(KST).strftime("%Y-%m-%d %H:%M"),
        "gap": gap, "drivers": drivers, "rolling": analyze_rolling(w), "stocks": rows, "div": dv,
        "heat": _matrix(w[[n for n in HEAT_NAMES if n in w]].tail(52).corr()),
        "missing": missing, "summary": _summary(gap, drivers, dv, rows),
    }


# ──────────────────────────────────────────────
# 웹페이지
# ──────────────────────────────────────────────

BLUE, ORANGE, AQUA, YELLOW = "#3987e5", "#d95926", "#199e70", "#c98500"
UP, DOWN = "#ff7b72", "#6cb0ff"      # 한국식: 상승 빨강 / 하락 파랑 (어두운 배경용 글자색)
_e = _html.escape


def _pct(v, d=2) -> str:
    """부호와 색이 있는 퍼센트 (입력 단위: %)"""
    if v is None:
        return '<span class="na">–</span>'
    v = round(v, d) + 0.0
    color = UP if v > 0 else (DOWN if v < 0 else "inherit")
    return f'<span style="color:{color}">{v:+.{d}f}%</span>'


def _num(v, d=2) -> str:
    return '<span class="na">–</span>' if v is None else f"{v:.{d}f}"


def _heat_html(h: dict) -> str:
    def bg(r):
        base, tgt = (56, 56, 56), ((200, 62, 62) if r >= 0 else (37, 105, 190))
        return "rgb(%d,%d,%d)" % tuple(round(base[k] + (tgt[k] - base[k]) * min(abs(r), 1)) for k in range(3))
    head = "".join(f"<th>{_e(l)}</th>" for l in h["labels"])
    body = ""
    for i, l in enumerate(h["labels"]):
        tds = ""
        for j, v in enumerate(h["m"][i]):
            if i == j:
                tds += '<td class="self">·</td>'
            elif v is None:
                tds += '<td class="na">–</td>'
            else:
                tds += f'<td style="background:{bg(v)}" title="{_e(l)} ↔ {_e(h["labels"][j])}: {v:.2f}">{v:.2f}</td>'
        body += f'<tr><th class="rowh">{_e(l)}</th>{tds}</tr>'
    return f'<div class="scroll"><table class="heat"><thead><tr><th></th>{head}</tr></thead><tbody>{body}</tbody></table></div>'


def _gap_html(g: dict) -> str:
    when = f"{g['target']} 한국장" if g["target"] else "다음 한국 거래일"
    third = (f'<div class="tile"><span>실제 시초가</span><b>{_pct(g["actual"] * 100)}</b>'
             f'<small>이후 장중 {_pct(None if g["intra"] is None else g["intra"] * 100)}</small></div>'
             if g["actual"] is not None else
             f'<div class="tile"><span>VIX (시장 불안)</span><b>{_num(g["vix"], 1)}</b><small>미국 {g["us_date"]} 종가</small></div>')
    return f"""
      <div class="tiles">
        <div class="tile"><span>필라델피아 반도체</span><b>{_pct(g['move']['필라델피아 반도체'] * 100)}</b>
          <small>S&amp;P500 {_pct(g['move']['S&P500'] * 100)} · 미국 {g['us_date']}</small></div>
        <div class="tile main"><span>KOSPI 예상 시초가 ({when})</span><b>{_pct(g['pred'] * 100)}</b>
          <small>{'방향을 말하기엔 폭이 작음 · ' if abs(g['pred']) < BIG_GAP else ''}10번 중 8번은 {g['lo'] * 100:+.1f}% ~ {g['hi'] * 100:+.1f}% 안</small></div>
        {third}
      </div>"""


def generate_corr_html(data: dict, out_path: str) -> str:
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    g, dv = data["gap"], data["div"]

    bucket_rows = "".join(
        f"<tr><td>{b['label']}</td><td>{b['n']}일</td><td>{_pct(b['gap'])}</td><td>{b['gap_up']:.0f}%</td>"
        f"<td>{_pct(b['intra'])}</td><td>{'있음' if abs(b['intra_t']) >= 2 else '없음'}</td></tr>" for b in g["buckets"])

    badge = {"안정": ("ok", "✓"), "약하지만 일관": ("mid", "△"), "불안정": ("bad", "✕")}
    driver_rows = "".join(
        f"<tr><td>{_e(r['name'])}<small>{_e(r['note'])}</small></td>"
        f"<td><span class='badge {badge[r['verdict']][0]}'>{badge[r['verdict']][1]} {r['verdict']}</span></td>"
        f"<td>{r['full']:+.2f}</td><td>{r['y1']:+.2f}</td><td>{r['min']:+.2f} ~ {r['max']:+.2f}</td>"
        f"<td>{r['years']}년 중 {r['same']}년</td></tr>" for r in data["drivers"])

    def stock_rows(kr):
        return "".join(
            f"<tr><td>{_e(r['name'])}{'' if r['days'] >= 240 else '<small>자료 ' + str(r['days']) + '일</small>'}</td>"
            + (f"<td>{_pct(r['exp'])}</td><td>{_pct(None if r['sox_gap'] is None else r['sox_gap'] * -3)}</td>" if kr else "")
            + f"<td>{_num(r['beta'])}</td><td>{r['vol']:.0f}%</td><td>{r['mdd']:.0f}%</td><td>{r['now_dd']:.0f}%</td></tr>"
            for r in data["stocks"] if r["kr"] == kr)

    kr_rows, us_rows = stock_rows(True), stock_rows(False)
    us_table = f"""
      <h3>해외 종목 <small>베타 기준: S&amp;P500</small></h3>
      <div class="scroll"><table class="tab"><thead><tr><th>종목</th><th>베타</th><th>연 변동성</th>
      <th>1년 최대 낙폭</th><th>고점 대비 현재</th></tr></thead><tbody>{us_rows}</tbody></table></div>""" if us_rows else ""

    div_html = ""
    if dv:
        alt_rows = "".join(f"<tr><td>{_e(r['name'])}</td><td>{_pct(r['mean'], 1)}</td>"
                           f"<td>{dv['bad_n']}번 중 {r['up']}번</td><td>{r['corr']:+.2f}</td></tr>" for r in dv["alts"])
        div_html = f"""
    <section>
      <h2>분산은 실제로 되고 있나</h2>
      <div class="tiles">
        <div class="tile"><span>국내 관심종목</span><b>{dv['n']}개</b><small>같은 비중 가정</small></div>
        <div class="tile main"><span>실질 분산 효과</span><b>약 {dv['eff']:.1f}종목</b><small>종목 간 평균 상관 {dv['rho']:.2f} (최근 1년)</small></div>
        <div class="tile"><span>급락 주간 평균</span><b>{_pct(dv['bad_mean'], 1)}</b><small>최근 5년 중 최악의 10% ({dv['bad_n']}주)</small></div>
      </div>
      <h3>국내 관심종목이 급락한 주에 다른 자산은</h3>
      <p class="desc">관심종목을 같은 비중으로 담은 바구니가 가장 많이 빠진 {dv['bad_n']}주 동안의 평균 수익률입니다. 원화 투자자 기준으로 환율까지 반영했습니다.</p>
      <div class="chartbox short"><canvas id="alts" role="img" aria-label="급락 주간의 자산별 평균 수익률"></canvas></div>
      <details><summary>표로 보기</summary><div class="scroll"><table class="tab"><thead><tr><th>자산</th><th>급락 주 평균</th><th>오른 횟수</th><th>5년 상관</th></tr></thead><tbody>{alt_rows}</tbody></table></div></details>
      <h3>종목끼리 얼마나 같이 움직이나 <small>최근 1년 주간</small></h3>
      <p class="desc">숫자가 1에 가까울수록 사실상 같은 종목을 하나 더 산 것과 비슷합니다.</p>
      {_heat_html(dv['heat'])}
    </section>"""

    ro = data["rolling"]
    payload = {
        "buckets": {"labels": [b["label"] for b in g["buckets"]], "gap": [round(b["gap"], 2) for b in g["buckets"]],
                    "intra": [round(b["intra"], 2) for b in g["buckets"]], "n": [b["n"] for b in g["buckets"]]},
        "roll": {"dates": ro["dates"], "series": ro["series"]},
        "alts": {"labels": [r["name"] for r in dv["alts"]], "v": [round(r["mean"], 2) for r in dv["alts"]]} if dv else None,
    }
    miss = f"<p class='desc'>데이터를 받지 못해 제외한 종목: {_e(', '.join(data['missing']))}</p>" if data["missing"] else ""

    page = PAGE
    for k, v in {
        "TS": data["generated_at"], "SUMMARY": "".join(f"<li>{s}</li>" for s in data["summary"]),
        "GAP": _gap_html(g), "C_SAME": f"{g['corr_same']:+.2f}", "C_SPX": f"{g['corr_spx']:+.2f}",
        "C_SOX": f"{g['corr_sox']:+.2f}", "C_INTRA": f"{g['corr_intra']:+.2f}",
        "HIT": f"{g['hit']:.0f}%", "NAIVE": f"{g['naive']:.0f}%", "OOS_N": f"{g['oos_n']:,}",
        "HITBIG": f"{g['hit_big']:.0f}%", "BIGN": f"{g['big_n']:,}", "MAE": f"{g['mae']:.2f}%p",
        "CHASE": _pct(g["chase"]) if abs(g["chase_t"]) >= 2 else f"{g['chase']:+.2f}%", "CHASEWIN": f"{g['chase_win']:.0f}%",
        "VERDICT": ("시초가 방향은 맞히는 편이지만, 시초가에 따라 사고파는 것만으로는 의미 있는 이익이 나지 않았습니다. "
                    "매매 신호보다는 장 시작 전 주문 가격을 점검하는 용도에 맞습니다." if abs(g["chase_t"]) < 2 else
                    "시초가 이후에도 같은 방향의 움직임이 통계적으로 남아 있었습니다. 다만 수수료·세금과 체결 오차를 빼면 달라질 수 있습니다."),
        "BUCKETS": bucket_rows, "DRIVERS": driver_rows, "ROLLWIN": str(ro["window"]),
        "KRROWS": kr_rows, "USTABLE": us_table, "DIV": div_html, "HEAT": _heat_html(data["heat"]), "MISSING": miss,
        "DATA": json.dumps(payload, ensure_ascii=False).replace("</", "<\\/"),
        "BLUE": BLUE, "ORANGE": ORANGE, "AQUA": AQUA, "YELLOW": YELLOW,
    }.items():
        page = page.replace(f"@@{k}@@", v)
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(page)
    return out_path


PAGE = """<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>증시 상관관계 — 투자 판단용</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
<style>
  :root { color-scheme:dark; --bg:#0f1115; --card:#1a1d24; --line:#2b303a; --txt:#e6e8eb; --sub:#a3a9b4; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--txt); line-height:1.6; word-break:keep-all;
         font-family:-apple-system,'Segoe UI','Malgun Gothic',sans-serif; }
  header, main { max-width:960px; margin:0 auto; padding:0 14px; }
  header { padding-top:22px; }
  h1 { margin:0; font-size:22px; }
  .ts, .desc { color:var(--sub); font-size:13px; }
  a { color:#6cb0ff; } .back { display:inline-block; margin-top:8px; font-size:13px; text-decoration:none; }
  section { margin-top:18px; background:var(--card); border:1px solid var(--line); border-radius:14px; padding:18px 16px; }
  h2 { font-size:17px; margin:0 0 6px; }
  h3 { font-size:14px; margin:24px 0 4px; } h3 small { color:var(--sub); font-weight:400; margin-left:6px; }
  .desc { margin:0 0 12px; }
  .sum { margin:8px 0 0; padding-left:20px; font-size:14px; } .sum li { margin:7px 0; }
  .tiles { display:grid; gap:10px; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); margin:12px 0; }
  .tile { background:#13161c; border-radius:10px; padding:12px 14px; }
  .tile.main { outline:1px solid #3b4454; }
  .tile span { font-size:12px; color:var(--sub); } .tile b { display:block; font-size:24px; line-height:1.35; }
  .tile b span { font-size:inherit; } .tile small { color:var(--sub); font-size:12px; } .tile small span { font-size:inherit; }
  .chartbox { height:290px; margin:10px 0; } .chartbox.short { height:220px; }
  .scroll { overflow-x:auto; }
  table { border-collapse:collapse; width:100%; font-size:13px; font-variant-numeric:tabular-nums; }
  .tab th, .tab td { padding:8px; text-align:right; border-bottom:1px solid var(--line); white-space:nowrap; }
  .tab th { color:var(--sub); font-weight:600; font-size:12px; }
  .tab th:first-child, .tab td:first-child { text-align:left; }
  .tab th:first-child, .tab td:first-child { position:sticky; left:0; background:var(--card); }
  .tab td small { display:block; color:var(--sub); font-size:11px; }
  .badge { font-size:12px; padding:2px 8px; border-radius:99px; border:1px solid; }
  .ok { color:#5fd07a; } .mid { color:#f0b93a; } .bad { color:#f18a59; } .na { color:var(--sub); }
  .heat th { color:var(--sub); font-weight:500; font-size:11px; padding:4px; min-width:46px; }
  .heat .rowh { text-align:right; white-space:nowrap; position:sticky; left:0; background:var(--card); padding-right:8px; }
  .heat td { text-align:center; font-size:12px; padding:7px 4px; border:1px solid var(--card); color:#fff; }
  .heat td.self, .heat td.na { color:var(--sub); }
  details { margin-top:12px; } summary { cursor:pointer; color:#6cb0ff; font-size:13px; }
  dl { font-size:13px; margin:8px 0 0; } dt { font-weight:600; margin-top:8px; } dd { margin:0; color:var(--sub); }
  footer { max-width:960px; margin:0 auto; color:var(--sub); font-size:12px; padding:20px 14px 40px; }
</style>
</head>
<body>
  <header>
    <h1>증시 상관관계 — 투자 판단용</h1>
    <div class="ts">@@TS@@ (한국시간) 계산 · 최근 5년 자료</div>
    <a class="back" href="index.html">← 시황으로</a>
  </header>
  <main>
    <section>
      <h2>지금 데이터가 말하는 것</h2>
      <ul class="sum">@@SUMMARY@@</ul>
    </section>

    <section>
      <h2>밤사이 미국장으로 본 한국 시초가</h2>
      @@GAP@@
      <p class="desc">같은 날짜의 S&amp;P500과 KOSPI를 비교하면 상관이 @@C_SAME@@뿐입니다. 한국장이 먼저 닫히기 때문입니다.
      전날 밤 미국장과 다음 날 시초가로 맞추면 S&amp;P500 @@C_SPX@@, 필라델피아 반도체 <b>@@C_SOX@@</b>로 올라갑니다.
      반면 시초가 이후 장중 흐름과의 상관은 @@C_INTRA@@입니다.</p>

      <h3>미국 반도체지수가 이만큼 움직인 다음 날, KOSPI는</h3>
      <div class="chartbox"><canvas id="buckets" role="img" aria-label="필라델피아 반도체지수 등락 구간별 KOSPI 시초가 갭과 장중 수익률"></canvas></div>
      <details><summary>표로 보기</summary><div class="scroll"><table class="tab"><thead><tr><th>미국 반도체 등락</th><th>표본</th>
      <th>시초가 평균</th><th>상승 출발 비율</th><th>시초가→종가 평균</th><th>장중 효과의 통계적 의미</th></tr></thead><tbody>@@BUCKETS@@</tbody></table></div></details>

      <h3>이 예측, 믿을 만한가 <small>매일 그 전 자료만으로 예측한 @@OOS_N@@일의 성적</small></h3>
      <div class="tiles">
        <div class="tile"><span>시초가 방향 적중</span><b>@@HIT@@</b><small>항상 한쪽만 찍으면 @@NAIVE@@</small></div>
        <div class="tile"><span>예상 폭 0.3% 이상인 날</span><b>@@HITBIG@@</b><small>@@BIGN@@일 · 평균 오차 @@MAE@@ (전체)</small></div>
        <div class="tile"><span>시초가에 따라가면</span><b>@@CHASE@@</b><small>종가까지 하루 평균 · 이익 난 날 @@CHASEWIN@@</small></div>
      </div>
      <p class="desc">@@VERDICT@@</p>
    </section>

    <section>
      <h2>어떤 지표를 믿어도 되나</h2>
      <p class="desc">KOSPI와의 주간 상관을 1년씩 나눠, 관계의 방향이 매년 유지됐는지 확인했습니다. 함께 움직이는 정도를 보는 표이며, 미리 알려주는 신호는 아닙니다.</p>
      <div class="scroll"><table class="tab"><thead><tr><th>지표</th><th>판정</th><th>5년 상관</th><th>최근 1년</th><th>연도별 범위</th><th>방향 유지</th></tr></thead><tbody>@@DRIVERS@@</tbody></table></div>
      <h3>KOSPI와의 관계 변화 <small>최근 @@ROLLWIN@@주 기준 상관</small></h3>
      <p class="desc">선이 0을 자주 넘나드는 지표는 방향을 판단하는 근거로 쓰기 어렵습니다.</p>
      <div class="chartbox"><canvas id="roll" role="img" aria-label="KOSPI와 주요 지표의 이동 상관 추이"></canvas></div>
    </section>

    <section>
      <h2>관심종목의 위험 크기</h2>
      <p class="desc">같은 금액을 넣어도 흔들리는 폭은 종목마다 다릅니다. 변동성이 두 배인 종목은 절반만 담아야 위험이 비슷해집니다.</p>
      <h3>국내 종목 <small>베타 기준: KOSPI</small></h3>
      <div class="scroll"><table class="tab"><thead><tr><th>종목</th><th>예상 시초가</th><th>미 반도체 −3%일 때</th><th>베타</th><th>연 변동성</th><th>1년 최대 낙폭</th><th>고점 대비 현재</th></tr></thead><tbody>@@KRROWS@@</tbody></table></div>
      @@USTABLE@@
      @@MISSING@@
    </section>
    @@DIV@@
    <section>
      <h2>시장 전체 상관표</h2>
      <p class="desc">최근 1년 주간 수익률. 빨강은 같은 방향, 파랑은 반대 방향, 회색에 가까울수록 관계가 없습니다.</p>
      @@HEAT@@
      <details><summary>용어와 계산 방법</summary>
        <dl>
          <dt>예상 시초가</dt><dd>최근 250거래일 동안 미국 반도체지수 등락과 다음 날 시초가의 관계를 직선으로 맞춘 값입니다. 한국장이 닫힌 뒤 나온 뉴스나 실적은 반영하지 못합니다.</dd>
          <dt>베타</dt><dd>기준 지수가 1% 움직일 때 종목이 평균 몇 % 움직였는지 (최근 1년 주간).</dd>
          <dt>연 변동성</dt><dd>하루 등락폭을 1년으로 환산한 값. 클수록 많이 흔들립니다.</dd>
          <dt>실질 분산 효과</dt><dd>종목들이 함께 움직이는 정도를 감안하면 서로 무관한 종목 몇 개를 가진 것과 같은지를 나타냅니다.</dd>
          <dt>한계</dt><dd>지금 관심종목을 과거로 거슬러 계산해, 그동안 잘 살아남은 종목 쪽으로 결과가 치우칠 수 있습니다. 과거의 관계가 앞으로도 유지된다는 보장은 없습니다.</dd>
        </dl></details>
    </section>
  </main>
  <footer>데이터: Yahoo Finance (지연 시세) · 과거 통계이며 특정 종목의 매수·매도 권유가 아닙니다 · 투자 판단과 책임은 본인에게 있습니다</footer>

<script>
const D = @@DATA@@, SUB = '#a3a9b4', GRID = '#2b303a', TXT = '#e6e8eb';
const C = ['@@BLUE@@', '@@ORANGE@@', '@@AQUA@@', '@@YELLOW@@'];
Chart.defaults.animation = false; Chart.defaults.color = SUB; Chart.defaults.font.size = 12;
Chart.defaults.font.family = "-apple-system,'Segoe UI','Malgun Gothic',sans-serif";
const pct = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + '%';
const zero = c => c.tick.value === 0 ? '#6b7382' : GRID;
const legend = { position:'top', align:'start', labels:{ color:TXT, boxWidth:12, boxHeight:12 } };

// 막대 끝에 값을 적는다
const barLabels = { id:'barLabels', afterDatasetsDraw(ch) {
  const x = ch.ctx, hor = ch.options.indexAxis === 'y'; x.save(); x.fillStyle = TXT; x.font = '11px sans-serif';
  ch.data.datasets.forEach((ds, i) => { if (!ch.isDatasetVisible(i) || (i > 0 && ch.width < 600)) return;  // 좁은 화면은 첫 계열만 표기
    ch.getDatasetMeta(i).data.forEach((b, k) => { const v = ds.data[k], up = v >= 0;
      if (hor) { x.textAlign = up ? 'left' : 'right'; x.textBaseline = 'middle'; x.fillText(pct(v), b.x + (up ? 6 : -6), b.y); }
      else { x.textAlign = 'center'; x.textBaseline = up ? 'bottom' : 'top'; x.fillText(pct(v).replace('%',''), b.x, b.y + (up ? -3 : 3)); } }); });
  x.restore(); } };

const bar = (label, data, color) => ({ label, data, backgroundColor:color, borderRadius:4, maxBarThickness:24 });
new Chart('buckets', { type:'bar', plugins:[barLabels],
  data:{ labels:D.buckets.labels.map(l => l.split(' ')), datasets:[ bar('시초가 (전일 종가 대비)', D.buckets.gap, C[0]), bar('장중 (시초가→종가)', D.buckets.intra, C[1]) ] },
  options:{ responsive:true, maintainAspectRatio:false, interaction:{ mode:'index', intersect:false },
    plugins:{ legend, tooltip:{ callbacks:{ title:i => '미국 반도체 ' + D.buckets.labels[i[0].dataIndex], label:c => ' ' + c.dataset.label + ': ' + pct(c.raw), footer:i => '표본 ' + D.buckets.n[i[0].dataIndex] + '일' } } },
    scales:{ x:{ grid:{ display:false }, ticks:{ maxRotation:0, autoSkip:false } }, y:{ grace:'12%', grid:{ color:zero }, ticks:{ callback:v => v + '%' } } } } });

new Chart('roll', { type:'line',
  data:{ labels:D.roll.dates, datasets:Object.entries(D.roll.series).map(([n, v], i) => ({ label:n, data:v, borderColor:C[i], backgroundColor:C[i], borderWidth:2, pointRadius:0, pointHoverRadius:4, tension:.2 })) },
  options:{ responsive:true, maintainAspectRatio:false, interaction:{ mode:'index', intersect:false },
    plugins:{ legend, tooltip:{ callbacks:{ label:c => ' ' + c.dataset.label + ': ' + c.raw.toFixed(2) } } },
    scales:{ x:{ grid:{ display:false }, ticks:{ maxTicksLimit:6, maxRotation:0, callback(v) { return this.getLabelForValue(v).slice(2, 7).replace('-', '.'); } } },
             y:{ min:-1, max:1, ticks:{ stepSize:.5 }, grid:{ color:zero } } } } });

if (D.alts) new Chart('alts', { type:'bar', plugins:[barLabels],
  data:{ labels:D.alts.labels, datasets:[ bar('급락 주 평균', D.alts.v, C[0]) ] },
  options:{ indexAxis:'y', responsive:true, maintainAspectRatio:false,
    plugins:{ legend:{ display:false }, tooltip:{ callbacks:{ label:c => ' ' + pct(c.raw) } } },
    scales:{ y:{ grid:{ display:false }, ticks:{ color:TXT } }, x:{ grace:'25%', grid:{ color:zero }, ticks:{ callback:v => v + '%' } } } } });
</script>
</body>
</html>
"""


if __name__ == "__main__":
    data = analyze()
    for s in data["summary"]:
        print("- " + s.replace("<b>", "").replace("</b>", ""))
    print("생성:", generate_corr_html(data, os.path.join(BASE_DIR, "docs", "correlation.html")))
