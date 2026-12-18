const { execFileSync } = require('node:child_process')
const { copyFileSync, mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { createRequire } = require('node:module')
const { tmpdir } = require('node:os')
const path = require('node:path')

const builderRequire = createRequire(require.resolve('electron-builder'))
const signRequire = createRequire(builderRequire.resolve('app-builder-lib'))

module.exports = async function signMac(options) {
  const { signAsync } = signRequire('@electron/osx-sign')
  const contents = path.join(options.app, 'Contents')
  const publisher = path.join(contents, 'Resources', 'focuson-widget-publisher')
  const extension = path.join(contents, 'PlugIns', 'FocusOnProgress.appex')
  const group = readFileSync(path.join(contents, 'Resources', 'focuson-widget-group.txt'), 'utf8')
  if (group && (!/^[A-Z0-9]{10}\.com\.focuson\.desktop$/u.test(group) || !options.identity || options.identity === '-')) {
    throw new Error('The widget group requires a Developer ID identity and a team-prefixed App Group.')
  }

  const dir = mkdtempSync(path.join(tmpdir(), 'focuson-sign-'))
  const plistBuddy = (file, commit) => execFileSync('/usr/libexec/PlistBuddy', ['-c', commit, file])
  const addGroup = (file) => {
    plistBuddy(file, 'Add :com.apple.security.application-groups array')
    plistBuddy(file, `Add :com.apple.security.application-groups:0 string ${group}`)
  }
  const sign = (target, entitlements, identifier) => {
    const hardened = options.identity && options.identity !== '-'
    execFileSync('/usr/bin/codesign', [
      '--force', '--sign', options.identity ?? '-',
      ...(hardened ? ['--options', 'runtime', '--timestamp'] : ['--timestamp=none']),
      ...(options.keychain ? ['--keychain', options.keychain] : []),
      ...(identifier ? ['--identifier', identifier] : []),
      ...(entitlements ? ['--entitlements', entitlements] : []),
      target,
    ], { stdio: 'inherit' })
  }

  try {
    let appEntitlements
    if (group) {
      const publisherEntitlements = path.join(dir, 'publisher.plist')
      addGroup(publisherEntitlements)
      const widgetEntitlements = path.join(dir, 'widget.plist')
      copyFileSync(publisherEntitlements, widgetEntitlements)
      plistBuddy(widgetEntitlements, 'Add :com.apple.security.app-sandbox bool true')
      appEntitlements = path.join(dir, 'app.plist')
      copyFileSync(options.optionsForFile(options.app).entitlements, appEntitlements)
      addGroup(appEntitlements)
      sign(publisher, publisherEntitlements, 'com.focuson.desktop.widget-publisher')
      sign(extension, widgetEntitlements)
    } else {
      sign(extension)
    }

    // electron-builder skips Contents/PlugIns; keep the explicitly signed widget and helper signatures.
    await signAsync({
      ...options,
      ignore: (file) => file === extension || file.startsWith(extension + path.sep)
        || (Boolean(group) && file === publisher) || options.ignore?.(file),
      optionsForFile: (file) => {
        const original = options.optionsForFile(file)
        return file === options.app && appEntitlements ? { ...original, entitlements: appEntitlements } : original
      },
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
