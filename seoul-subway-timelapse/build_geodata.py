# -*- coding: utf-8 -*-
"""서울 실제 지형 데이터 수집 → seoul-subway-timelapse/geodata.js 생성
- 구 경계: southkorea/seoul-maps GeoJSON
- 지하철 노선 선형 + 한강: OSM Overpass
"""
import json, math, ssl, sys, time, urllib.request, urllib.parse

OUT = r"D:\git\stocknews\seoul-subway-timelapse\geodata.js"
UA = {"User-Agent": "seoul-subway-timelapse/1.0 (personal project)"}
CTX = ssl.create_default_context()

def fetch(url, data=None, timeout=180):
    req = urllib.request.Request(url, data=data, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout, context=CTX) as r:
        return r.read()

# ── 1. 서울 구 경계 ──────────────────────────────────────────────
BOUNDARY_URLS = [
    "https://raw.githubusercontent.com/southkorea/seoul-maps/master/kostat/2013/json/seoul_municipalities_geo_simple.json",
    "https://raw.githubusercontent.com/southkorea/seoul-maps/master/juso/2015/json/seoul_municipalities_geo_simple.json",
]
gu_raw = None
for u in BOUNDARY_URLS:
    try:
        gu_raw = json.loads(fetch(u).decode("utf-8"))
        print("boundary ok:", u)
        break
    except Exception as e:
        print("boundary fail:", u, e)
if gu_raw is None:
    sys.exit("no boundary data")

def rings_of(geom):
    if geom["type"] == "Polygon":
        yield geom["coordinates"][0]
    elif geom["type"] == "MultiPolygon":
        for poly in geom["coordinates"]:
            yield poly[0]

gu_rings = []
for f in gu_raw["features"]:
    for ring in rings_of(f["geometry"]):
        gu_rings.append([(p[0], p[1]) for p in ring])
print("gu rings:", len(gu_rings), "pts:", sum(len(r) for r in gu_rings))

# ── 2. Overpass: 노선 + 한강 ────────────────────────────────────
BBOX = "37.38,126.72,37.75,127.23"
QUERY = f"""[out:json][timeout:180];
(
  relation["route"~"subway|light_rail|train"]["name"~"호선|공항철도|경의|신분당|우이신설|신림선"]({BBOX});
  way["waterway"="river"]["name"="한강"]({BBOX});
);
out geom;"""
ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
import os
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "overpass_cache.json")
osm = None
if os.path.exists(CACHE):
    with open(CACHE, encoding="utf-8") as f:
        osm = json.load(f)
    print("overpass cache hit, elements:", len(osm.get("elements", [])))
else:
    for ep in ENDPOINTS:
        try:
            print("overpass try:", ep)
            raw = fetch(ep, data=urllib.parse.urlencode({"data": QUERY}).encode(), timeout=240)
            osm = json.loads(raw.decode("utf-8"))
            print("overpass ok, elements:", len(osm.get("elements", [])))
            with open(CACHE, "w", encoding="utf-8") as f:
                json.dump(osm, f)
            break
        except Exception as e:
            print("overpass fail:", ep, e)
            time.sleep(3)
if osm is None:
    sys.exit("no overpass data")

relations = [e for e in osm["elements"] if e["type"] == "relation"]
river_ways = [e for e in osm["elements"] if e["type"] == "way"]
print("relations:", len(relations), "river ways:", len(river_ways))
for r in relations[:80]:
    t = r.get("tags", {})
    print("  rel", r["id"], t.get("route"), "|", t.get("name", "?"), "| ways:",
          sum(1 for m in r.get("members", []) if m["type"] == "way" and "geometry" in m))

# ── 지오메트리 유틸 ─────────────────────────────────────────────
def dist2(a, b):
    return (a[0]-b[0])**2 + (a[1]-b[1])**2

def stitch(ways, gap=0.004):
    """멤버 way 순서대로 이어붙이기. gap(도) 초과 단절 시 청크 분리."""
    chunks = []
    cur = []
    for w in ways:
        pts = [(p["lon"], p["lat"]) for p in w]
        if not cur:
            cur = pts[:]
            continue
        tail = cur[-1]
        cands = [
            (dist2(tail, pts[0]), pts, False),
            (dist2(tail, pts[-1]), pts, True),
            (dist2(cur[0], pts[-1]), pts, "prepend"),
            (dist2(cur[0], pts[0]), pts, "prepend_rev"),
        ]
        cands.sort(key=lambda c: c[0])
        d2, pp, mode = cands[0]
        if d2 > gap*gap:
            chunks.append(cur)
            cur = pts[:]
            continue
        if mode is False:
            cur += pp[1:]
        elif mode is True:
            cur += pp[::-1][1:]
        elif mode == "prepend":
            cur = pp[:-1] + cur
        else:
            cur = pp[::-1][:-1] + cur
    if cur:
        chunks.append(cur)
    return chunks

def polyline_len_deg(pts):
    kx = math.cos(math.radians(37.55))
    s = 0.0
    for i in range(1, len(pts)):
        dx = (pts[i][0]-pts[i-1][0]) * kx
        dy = pts[i][1]-pts[i-1][1]
        s += math.hypot(dx, dy)
    return s

CLIP = (126.734, 37.383, 127.214, 37.745)  # lon0, lat0, lon1, lat1
def clip_chunks(pts):
    out, cur = [], []
    for p in pts:
        if CLIP[0] <= p[0] <= CLIP[2] and CLIP[1] <= p[1] <= CLIP[3]:
            cur.append(p)
        else:
            if len(cur) > 1:
                out.append(cur)
            cur = []
    if len(cur) > 1:
        out.append(cur)
    return out

def dp(pts, eps):
    if len(pts) < 3:
        return pts
    keep = [False]*len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts)-1)]
    while stack:
        i0, i1 = stack.pop()
        ax, ay = pts[i0]; bx, by = pts[i1]
        dx, dy = bx-ax, by-ay
        L2 = dx*dx+dy*dy
        best, bi = 0.0, -1
        for i in range(i0+1, i1):
            px, py = pts[i]
            if L2 == 0:
                d2v = (px-ax)**2 + (py-ay)**2
            else:
                t = max(0, min(1, ((px-ax)*dx+(py-ay)*dy)/L2))
                d2v = (px-ax-t*dx)**2 + (py-ay-t*dy)**2
            if d2v > best:
                best, bi = d2v, i
        if best > eps*eps and bi > 0:
            keep[bi] = True
            stack.append((i0, bi)); stack.append((bi, i1))
    return [p for p, k in zip(pts, keep) if k]

# ── 3. 노선 선택 ────────────────────────────────────────────────
TARGETS = [
    ("L1", r"1호선"), ("L2", r"2호선"), ("L3", r"3호선"), ("L4", r"4호선"),
    ("L5", r"5호선"), ("L6", r"6호선"), ("L7", r"7호선"), ("L8", r"8호선"),
    ("L9", r"9호선"), ("AR", r"공항철도"), ("GJ", r"경의"), ("SB", r"신분당"),
    ("UI", r"우이신설"), ("SL", r"신림선"),
]
import re
def rel_ways(rel):
    return [m["geometry"] for m in rel.get("members", [])
            if m["type"] == "way" and m.get("role", "") in ("", "forward", "backward") and "geometry" in m]

line_geo = {}
for key, pat in TARGETS:
    best = None  # (clip내 길이, chunk, closed)
    for rel in relations:
        name = rel.get("tags", {}).get("name", "")
        if not re.search(pat, name):
            continue
        if key == "L2" and re.search(r"지선|성수|신정", name):
            continue
        if key == "L5" and re.search(r"마천", name):
            continue
        ways = rel_ways(rel)
        if not ways:
            continue
        for chunk in stitch(ways):
            for cc in clip_chunks(chunk):
                L = polyline_len_deg(cc)
                if best is None or L > best[0]:
                    closed = dist2(cc[0], cc[-1]) < 0.003**2
                    best = (L, cc, closed, name, rel["id"])
    if best:
        line_geo[key] = best
        print(f"{key}: {best[3]} (rel {best[4]}) len={best[0]:.3f}deg pts={len(best[1])} closed={best[2]}")
    else:
        print(f"{key}: NOT FOUND")

# 5호선 마천지선: 마천행 변형에서 본선(하남행)과 겹치지 않는 구간만 추출
best = None
for rel in relations:
    name = rel.get("tags", {}).get("name", "")
    if "5호선" in name and "마천" in name:
        for chunk in stitch(rel_ways(rel)):
            for cc in clip_chunks(chunk):
                L = polyline_len_deg(cc)
                if best is None or L > best[0]:
                    best = (L, cc, False, name, rel["id"])
if best and "L5" in line_geo:
    main_s = line_geo["L5"][1][::3]
    var = best[1]
    def mind2(p):
        return min(dist2(p, q) for q in main_s)
    far = [mind2(p) > 0.0018**2 for p in var]
    run, i = (0, 0, 0), 0
    while i < len(var):
        if far[i]:
            j = i
            while j < len(var) and far[j]:
                j += 1
            if j - i > run[0]:
                run = (j - i, i, j)
            i = j
        else:
            i += 1
    if run[0] > 5:
        seg = var[max(0, run[1]-2):min(len(var), run[2]+2)]
        line_geo["L5b"] = (polyline_len_deg(seg), seg, False, best[3] + " (지선부)", best[4])
        print(f"L5b: 지선부 추출 len={line_geo['L5b'][0]:.3f} pts={len(seg)}")
    else:
        print("L5b: 지선부 추출 실패, 생략")
else:
    print("L5b: not found (지선 생략)")

# ── 4. 한강 ─────────────────────────────────────────────────────
river_chunks = stitch([w["geometry"] for w in river_ways if "geometry" in w], gap=0.02)
river_chunks = [cc for c in river_chunks for cc in clip_chunks(c)]
river_chunks.sort(key=polyline_len_deg, reverse=True)
river_chunks = river_chunks[:3]
print("river chunks:", [(len(c), round(polyline_len_deg(c), 3)) for c in river_chunks])

# ── 5. 투영 + 리샘플 ────────────────────────────────────────────
kx = math.cos(math.radians(37.55))
lons, lats = [], []
for r in gu_rings:
    lons += [p[0] for p in r]; lats += [p[1] for p in r]
minLon, maxLon = min(lons), max(lons)
minLat, maxLat = min(lats), max(lats)
padLon, padLat = 0.012, 0.010
minLon -= padLon; maxLon += padLon; minLat -= padLat; maxLat += padLat
S = 1000.0 / ((maxLon - minLon) * kx)
W = 1000.0
H = (maxLat - minLat) * S
print(f"view {W:.0f}x{H:.0f}  S={S:.0f}")

def proj(p):
    return ((p[0]-minLon)*kx*S, (maxLat-p[1])*S)

def resample(pts, step=3.0, close=False):
    pp = [proj(p) for p in pts]
    if close and dist2(pp[0], pp[-1]) > 1e-9:
        pp.append(pp[0])
    out = [pp[0]]
    acc = 0.0
    for i in range(1, len(pp)):
        x0, y0 = pp[i-1]; x1, y1 = pp[i]
        seg = math.hypot(x1-x0, y1-y0)
        while acc + seg >= step:
            t = (step - acc) / seg
            nx, ny = x0+(x1-x0)*t, y0+(y1-y0)*t
            out.append((nx, ny))
            x0, y0 = nx, ny
            seg = math.hypot(x1-x0, y1-y0)
            acc = 0.0
        acc += seg
    out.append(pp[-1])
    return out

def flat(pts, nd=1):
    return [round(v, nd) for p in pts for v in p]

gu_out = []
for r in gu_rings:
    simp = dp(r, 0.0004)
    gu_out.append(flat([proj(p) for p in simp]))

river_out = [flat([proj(p) for p in dp(c, 0.0004)]) for c in river_chunks]

lines_out = {}
for key, (L, pts, closed, name, rid) in line_geo.items():
    simp = dp(pts, 0.00025)
    rs = resample(simp, 3.0, close=closed)
    lines_out[key] = {"pts": flat(rs), "closed": closed, "src": name, "km": round(L * 111.0, 1)}
    print(f"{key}: resampled {len(rs)} pts")

STATIONS = [
    ("서울역",  126.9707, 37.5547,  8, -7),
    ("청량리",  127.0479, 37.5801,  8, -5),
    ("홍대입구", 126.9240, 37.5568, -62, -4),
    ("여의도",  126.9245, 37.5216, -50, 14),
    ("강남",   127.0276, 37.4979,  8, 12),
    ("잠실",   127.1000, 37.5133,  8, -7),
    ("왕십리",  127.0378, 37.5613,  8, -7),
    ("김포공항", 126.8014, 37.5623, -12, 20),
]
st_out = []
for n, lon, lat, dx, dy in STATIONS:
    x, y = proj((lon, lat))
    st_out.append({"n": n, "x": round(x, 1), "y": round(y, 1), "dx": dx, "dy": dy})

geo = {
    "view": [round(W, 1), round(H, 1)],
    "gu": gu_out,
    "river": river_out,
    "riverW": round(1.0/111000*950*S/1000*12, 2),
    "lines": lines_out,
    "stations": st_out,
}
# 한강 폭 ~900m → view 단위
geo["riverW"] = round(0.0085 * kx * S, 1)

js = "const GEO = " + json.dumps(geo, ensure_ascii=False, separators=(",", ":")) + ";\n"
with open(OUT, "w", encoding="utf-8") as f:
    f.write(js)
print("written:", OUT, len(js)//1024, "KB")
