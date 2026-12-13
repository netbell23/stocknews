// 게임 런타임 파일을 Capacitor 웹루트(www/)로 복사한다.
// 소스는 루트에 그대로 두고, 빌드 때만 www/로 모은다(단일 소스 유지).
import { rmSync, mkdirSync, cpSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = dirname(fileURLToPath(import.meta.url));
const www = join(root, 'www');

rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });

// 앱에 포함할 항목만 복사 (serve.py·README·node_modules 등은 제외)
for (const item of ['index.html', 'three.min.js', 'js', 'lib']) {
  cpSync(join(root, item), join(www, item), { recursive: true });
}

console.log('✓ www/ 빌드 완료 (index.html, three.min.js, js/)');
