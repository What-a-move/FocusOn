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
