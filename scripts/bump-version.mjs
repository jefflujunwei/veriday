import fs from 'node:fs';
import path from 'node:path';

const nextVersion = process.argv[2]?.trim().replace(/^v/, '');
if (!nextVersion || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(nextVersion)) {
  console.error('Usage: npm run version:bump -- <semver>  (e.g. npm run version:bump -- 0.2.0)');
  process.exit(1);
}

const rootDir = path.resolve(import.meta.dirname, '..');

// 1. Update all workspace package.json files
const pkgPaths = [
  'package.json',
  'packages/core/package.json',
  'apps/server/package.json',
  'apps/web/package.json',
  'apps/desktop/package.json',
  'apps/mobile/package.json',
];

for (const rel of pkgPaths) {
  const full = path.join(rootDir, rel);
  const pkg = JSON.parse(fs.readFileSync(full, 'utf-8'));
  pkg.version = nextVersion;
  fs.writeFileSync(full, `${JSON.stringify(pkg, null, 2)}\n`, 'utf-8');
  console.log(`Updated ${rel} -> ${nextVersion}`);
}

// 1b. Sync workspace versions in package-lock.json so `npm ci` stays valid on CI
const lockPath = path.join(rootDir, 'package-lock.json');
if (fs.existsSync(lockPath)) {
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf-8'));
  lock.version = nextVersion;
  const lockKeys = ['', 'packages/core', 'apps/server', 'apps/web', 'apps/desktop', 'apps/mobile'];
  for (const key of lockKeys) {
    if (lock.packages?.[key]) {
      lock.packages[key].version = nextVersion;
    }
  }
  fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf-8');
  console.log(`Updated package-lock.json workspace versions -> ${nextVersion}`);
}

// 2. Update APP_VERSION constant in packages/core/src/defaults.ts
const defaultsPath = path.join(rootDir, 'packages/core/src/defaults.ts');
const defaultsText = fs.readFileSync(defaultsPath, 'utf-8');
const nextDefaults = defaultsText.replace(
  /export const APP_VERSION = '[^']+';/,
  `export const APP_VERSION = '${nextVersion}';`,
);
fs.writeFileSync(defaultsPath, nextDefaults, 'utf-8');
console.log(`Updated packages/core/src/defaults.ts -> ${nextVersion}`);

// 3. Update Android build.gradle versionName and increment versionCode
const gradlePath = path.join(rootDir, 'apps/mobile/android/app/build.gradle');
let gradleText = fs.readFileSync(gradlePath, 'utf-8');
const codeMatch = /versionCode\s+(\d+)/.exec(gradleText);
const nextCode = codeMatch ? Number(codeMatch[1]) + 1 : 1;
gradleText = gradleText
  .replace(/versionCode\s+\d+/, `versionCode ${nextCode}`)
  .replace(/versionName\s+"[^"]+"/, `versionName "${nextVersion}"`);
fs.writeFileSync(gradlePath, gradleText, 'utf-8');
console.log(`Updated apps/mobile/android/app/build.gradle -> versionName "${nextVersion}" (versionCode ${nextCode})`);

// 4. Update iOS Xcode project MARKETING_VERSION and CURRENT_PROJECT_VERSION
const pbxprojPath = path.join(rootDir, 'apps/mobile/ios/App/App.xcodeproj/project.pbxproj');
if (fs.existsSync(pbxprojPath)) {
  let pbxText = fs.readFileSync(pbxprojPath, 'utf-8');
  pbxText = pbxText
    .replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${nextVersion};`)
    .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${nextCode};`);
  fs.writeFileSync(pbxprojPath, pbxText, 'utf-8');
  console.log(`Updated apps/mobile/ios/App/App.xcodeproj/project.pbxproj -> MARKETING_VERSION ${nextVersion} (build ${nextCode})`);
}

console.log('\nNext steps to publish a new release:');
console.log(`  1. Update CHANGELOG.md for v${nextVersion}`);
console.log(`  2. git add -A && git commit -m "chore: release v${nextVersion}"`);
console.log(`  3. git tag v${nextVersion} && git push origin main --tags`);
