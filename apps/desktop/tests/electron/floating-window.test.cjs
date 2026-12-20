const assert = require('node:assert/strict')
const test = require('node:test')
const Module = require('node:module')

test('포키 창은 화면 흐림 여부와 관계없이 modal-panel 높이를 사용한다', () => {
  const originalLoad = Module._load
  const levels = []
  class Window {
    webContents = { setWindowOpenHandler() {}, on() {} }
    setAlwaysOnTop(...args) { levels.push(args) }
    setVisibleOnAllWorkspaces() {}
    setIgnoreMouseEvents() {}
  }
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return { BrowserWindow: Window, screen: { getPrimaryDisplay: () => ({ bounds: {} }) } }
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    const { createFloatingWindow } = require('../../dist-electron/main/floating-window.cjs')
    createFloatingWindow('', true)
    createFloatingWindow('', false)
    assert.deepEqual(levels, [[true, 'modal-panel'], [true, 'modal-panel']])
  } finally {
    Module._load = originalLoad
  }
})

test('포키는 커서가 있는 디스플레이 기준으로 놓이고, 알 수 없으면 주 디스플레이를 쓴다', () => {
  const originalLoad = Module._load
  const bounds = []
  const second = { bounds: { x: 1440, y: 0, width: 1920, height: 1080 } }
  let screenApi = { getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1440, height: 900 } }), getCursorScreenPoint: () => ({ x: 1500, y: 10 }), getDisplayNearestPoint: () => second }
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return { BrowserWindow: class {}, screen: new Proxy({}, { get: (_t, key) => screenApi[key] }) }
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    delete require.cache[require.resolve('../../dist-electron/main/floating-window.cjs')]
    const { pinFloatingWindow } = require('../../dist-electron/main/floating-window.cjs')
    const window = { setBounds: (value) => bounds.push(value) }
    pinFloatingWindow(window, { presentation: { stage: 'passive', side: 'right' } })
    assert.equal(bounds[0].x, 1440 + 1920 - 720)
    assert.equal(bounds[0].y, 1080 - 380)
    screenApi = { getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1440, height: 900 } }), getCursorScreenPoint: () => { throw new Error('no cursor') } }
    pinFloatingWindow(window, { presentation: { stage: 'passive', side: 'left' } })
    assert.equal(bounds[1].x, 0)
  } finally {
    Module._load = originalLoad
  }
})
