import { CONFIG } from '../config.js';

// =============================================================================
// BulletPool — 적 탄 오브젝트 풀.
// 생성/삭제 없이 고정 슬롯을 재사용한다(사양: 탄 풀 최소 2000발).
// 렌더와 무관한 순수 로직(타입드 배열)이라 결정론적이고 빠르다.
// 슬롯 인덱스는 GameScene 의 Blitter bob 과 1:1 정렬된다.
//
// grazeState 비트:
//   bit0 (1) = 지난 스텝에 그레이즈 링 안에 있었음
//   bit1 (2) = 이미 그레이즈 점수를 받음(중복 방지)
// =============================================================================
export default class BulletPool {
  constructor(capacity = CONFIG.bullet.poolSize) {
    this.cap = capacity;
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.radius = new Float32Array(capacity);
    this.active = new Uint8Array(capacity);
    this.grazeState = new Uint8Array(capacity);
    this.kind = new Uint8Array(capacity); // 0=danger, 2=item(아이템 픽업)
    this.itemCat = new Int8Array(capacity); // kind===2 일 때 카테고리 인덱스(아니면 -1)

    this._free = new Int32Array(capacity);
    for (let i = 0; i < capacity; i++) this._free[i] = capacity - 1 - i;
    this._freeTop = capacity; // _free[0.._freeTop-1] 이 가용 슬롯
    this.live = 0; // 현재 활성 탄 수 (HUD/디버그용)
  }

  spawn(x, y, vx, vy, radius = CONFIG.bullet.radius, kind = 0) {
    if (this._freeTop === 0) return -1; // 풀 고갈 (드물게)
    const i = this._free[--this._freeTop];
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.radius[i] = radius;
    this.kind[i] = kind;
    this.itemCat[i] = -1;
    this.active[i] = 1;
    this.grazeState[i] = 0;
    this.live++;
    return i;
  }

  // 아이템 픽업 탄 (적 탄막 사이에 섞여 날아온다). catIndex = CONFIG.loadout 카테고리 인덱스
  spawnItem(x, y, vx, vy, catIndex) {
    const i = this.spawn(x, y, vx, vy, CONFIG.itemDrop.radius, 2);
    if (i >= 0) this.itemCat[i] = catIndex;
    return i;
  }

  free(i) {
    if (!this.active[i]) return;
    this.active[i] = 0;
    this._free[this._freeTop++] = i;
    this.live--;
  }

  // 고정 dt 만큼 전진 + 아레나 밖으로 나간 탄 회수
  update(dt, bounds) {
    const m = 24; // 화면 밖 여유
    const minX = bounds.x - m;
    const maxX = bounds.x + bounds.w + m;
    const minY = bounds.y - m;
    const maxY = bounds.y + bounds.h + m;
    for (let i = 0; i < this.cap; i++) {
      if (!this.active[i]) continue;
      const nx = this.x[i] + this.vx[i] * dt;
      const ny = this.y[i] + this.vy[i] * dt;
      this.x[i] = nx;
      this.y[i] = ny;
      if (nx < minX || nx > maxX || ny < minY || ny > maxY) this.free(i);
    }
  }
}
