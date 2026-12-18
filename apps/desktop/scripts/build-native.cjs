const { execFileSync } = require('node:child_process')
const { copyFileSync, mkdirSync, writeFileSync } = require('node:fs')
const path = require('node:path')

// 화면 관측 도우미(Swift)를 빌드한다. 지원 macOS는 14 이상이다(결정 024).
// 빌드하는 Mac의 CPU 구조로 만든다. 배포 Build는 arm64·x64를 각각 만든다(ELECTRON_ARCHITECTURE.md).
if (process.platform !== 'darwin') process.exit(0)
const out = path.join(__dirname, '../build/native/focuson-observer')
mkdirSync(path.dirname(out), { recursive: true })
const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64'
execFileSync('xcrun', ['swiftc', '-O', '-target', `${arch}-apple-macos14.0`, path.join(__dirname, '../native/observer/main.swift'), '-o', out], { stdio: 'inherit' })

// WidgetKit과 스냅샷 발행기는 같은 App Group을 사용한다. 임시 서명 QA에서는 그룹을 비워 둔다.
const nativeOut = path.dirname(out)
const widgetSources = path.join(__dirname, '../native/widget')
const widgetContents = path.join(nativeOut, 'FocusOnProgress.appex', 'Contents')
const widgetBin = path.join(widgetContents, 'MacOS', 'FocusOnProgress')
const publisherBin = path.join(nativeOut, 'focuson-widget-publisher')
const group = process.env.FOCUSON_WIDGET_APP_GROUP?.trim() ?? ''
if (group && !/^[A-Z0-9]{10}\.com\.focuson\.desktop$/u.test(group)) {
  throw new Error('Invalid FocusOn Widget App Group')
}
mkdirSync(path.dirname(widgetBin), { recursive: true })
const plist = path.join(widgetContents, 'Info.plist')
copyFileSync(path.join(widgetSources, 'Info.plist'), plist)
if (group) execFileSync('/usr/libexec/PlistBuddy', ['-c', `Set :FocusOnWidgetAppGroup ${group}`, plist])
const version = require('../package.json').version
execFileSync('/usr/libexec/PlistBuddy', ['-c', `Set :CFBundleShortVersionString ${version}`, plist])
execFileSync('/usr/libexec/PlistBuddy', ['-c', `Set :CFBundleVersion ${version}`, plist])
writeFileSync(path.join(nativeOut, 'focuson-widget-group.txt'), group)
const swift = ['swiftc', '-O', '-parse-as-library', '-target', `${arch}-apple-macos14.0`, path.join(widgetSources, 'ProgressSnapshot.swift')]
// Match Xcode's App Extension entry point so WidgetKit can serve gallery descriptors.
execFileSync('xcrun', [...swift, '-application-extension', '-Xlinker', '-e', '-Xlinker', '_NSExtensionMain', path.join(widgetSources, 'FocusOnProgress.swift'), '-o', widgetBin], { stdio: 'inherit' })
execFileSync('xcrun', [...swift, path.join(widgetSources, 'PublishProgress.swift'), '-o', publisherBin], { stdio: 'inherit' })
