import Phaser from 'phaser';
import { CONFIG } from './config.js';
import GameScene from './scenes/GameScene.js';

// 게임 부트스트랩. 한 곳에서 Phaser 게임 인스턴스를 만든다.
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: CONFIG.width,
  height: CONFIG.height,
  backgroundColor: '#02141f',
  // 우리 시뮬레이션은 직접 만든 고정 timestep 으로 돈다(아래 GameScene 참고).
  // Phaser의 물리엔진은 M1~ 단계에서 쓰지 않는다.
  scene: [GameScene],
  render: { antialias: true, roundPixels: false },
});

// 인게임 라이브 튜닝/디버그용 전역 핸들.
// 콘솔에서 CONFIG 값을 바꾸거나(game.scene.restart 후 반영) 상태를 확인할 수 있다.
//   예) CONFIG.player.speed = 400
//       octo.game.scene.keys.Game.core.takeDamage(20)  // 패배 테스트
window.octo = { game, CONFIG };

export default game;
