// A Windows test build that installs next to the real Keepfin and never touches it: "Keepfin Test" with its own app id,
// install folder, profile (%APPDATA%\Keepfin Test), Keepfin folder (%USERPROFILE%\Keepfin Test) and Music shortcut, and no
// self-updating (apps/desktop/main.ts reads keepfinEdition). The setup goes to releases/test/Keepfin-Test-Setup.exe.
import {spawnSync} from 'node:child_process'

function run(command) {
  const result = spawnSync(command, {stdio: 'inherit', shell: true})
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run('npm run gui:build')
run('npm run tools:fetch')
run('node scripts/build/stage-release-notes.mjs')
run(
  [
    'npx electron-builder --config apps/desktop/electron-builder.yml --win nsis --publish never',
    '-c.appId=app.keepfin.desktop.test',
    '"-c.productName=Keepfin Test"',
    '-c.extraMetadata.keepfinEdition=test',
    '-c.directories.output=releases/test',
    '"-c.nsis.artifactName=Keepfin-Test-Setup.${ext}"',
    '"-c.nsis.shortcutName=Keepfin Test"',
    '"-c.nsis.uninstallDisplayName=Keepfin Test"',
  ].join(' '),
)
console.log('Keepfin Test setup: releases/test/Keepfin-Test-Setup.exe')
