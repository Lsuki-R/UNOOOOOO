import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const gameCoreBundle = path.join(
  rootDir,
  'packages',
  'game-core',
  'dist',
  'game-core.quickjs.global.js'
);
const webClientDist = path.join(rootDir, 'packages', 'web-client', 'dist');

const androidAssetsRoot = path.join(
  rootDir,
  'apps',
  'android-app',
  'app',
  'src',
  'main',
  'assets'
);
const androidEngineAssets = path.join(androidAssetsRoot, 'engine');
const androidWebAssets = path.join(androidAssetsRoot, 'web-client');

function ensureExists(targetPath, hintCommand) {
  if (!fs.existsSync(targetPath)) {
    console.error(`[sync-android-assets] 找不到构建产物: ${targetPath}`);
    console.error(`[sync-android-assets] 请先执行: ${hintCommand}`);
    process.exit(1);
  }
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function hashDirectory(dir, hash) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  for (const entry of entries) {
    if (entry.name === 'manifest.json') continue;
    const full = path.join(dir, entry.name);
    hash.update(entry.name);
    if (entry.isDirectory()) {
      hashDirectory(full, hash);
    } else {
      hash.update(fs.readFileSync(full));
    }
  }
}

ensureExists(gameCoreBundle, 'pnpm build');
ensureExists(webClientDist, 'pnpm build');

// 清理旧的同步目录
fs.rmSync(androidEngineAssets, { recursive: true, force: true });
fs.rmSync(androidWebAssets, { recursive: true, force: true });

fs.mkdirSync(androidEngineAssets, { recursive: true });
fs.mkdirSync(androidWebAssets, { recursive: true });

// 1. 拷贝 QuickJS 引擎沙盒 bundle
fs.copyFileSync(
  gameCoreBundle,
  path.join(androidEngineAssets, 'game-core.quickjs.global.js')
);

// 2. 拷贝 web-client 静态前端资源
copyDirRecursive(webClientDist, androidWebAssets);

// 3. 计算资源指纹（用于旧版 APK 进新版房主房间时的增量热加载比对）
const sha = crypto.createHash('sha256');
sha.update(fs.readFileSync(gameCoreBundle));
hashDirectory(webClientDist, sha);
const bundleHash = sha.digest('hex').slice(0, 16);

const manifest = {
  app: 'uno-party',
  bundleHash,
  supportedMods: ['classic', 'flip', 'no-mercy', 'collab-starlight'],
  builtAt: new Date().toISOString(),
};

const manifestJson = JSON.stringify(manifest, null, 2);
fs.writeFileSync(path.join(androidAssetsRoot, 'manifest.json'), manifestJson, 'utf-8');
fs.writeFileSync(path.join(webClientDist, 'manifest.json'), manifestJson, 'utf-8');

console.log(`[sync-android-assets] 同步完成！bundleHash = ${bundleHash}`);
console.log(` - Engine -> ${path.relative(rootDir, androidEngineAssets)}`);
console.log(` - Web UI -> ${path.relative(rootDir, androidWebAssets)}`);
