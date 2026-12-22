import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { inspectPage } from '../extension/content/inspect-page.ts'
import { cleanPageText, hostOf, isExcludedHost, isPrivateHost, isWebPage, messengerIdForHost, shortFormFeedOf } from '../extension/shared/page-rules.ts'

test('웹 페이지만 분석하고 host만 남긴다', () => {
  assert.equal(isWebPage('https://tanstack.com/query/latest?x=1#a'), true)
  assert.equal(isWebPage('chrome://newtab/'), false)
  assert.equal(isWebPage('chrome-extension://abc/index.html'), false)
  assert.equal(hostOf('https://Docs.Example.com./path?q=secret'), 'docs.example.com')
  assert.equal(hostOf('not a url'), null)
})

test('제외 도메인은 같은 host와 하위 도메인만 맞고, 비슷한 이름은 맞지 않는다', () => {
  assert.equal(isExcludedHost('youtube.com', ['youtube.com']), true)
  assert.equal(isExcludedHost('m.youtube.com', ['youtube.com']), true)
  assert.equal(isExcludedHost('notyoutube.com', ['youtube.com']), false)
  assert.equal(isPrivateHost('mail.google.com'), true)
  assert.equal(isPrivateHost('docs.google.com'), false)
})

test('메신저 호스트를 포함하는 주소에 속지 않고, 탭 이동 직후 새 DOM을 읽지 않는다', () => {
  assert.equal(messengerIdForHost(hostOf('https://discord.com.attacker.example/')!), null)
  assert.equal(messengerIdForHost(hostOf('https://notdiscord.com/')!), null)
  assert.equal(messengerIdForHost(hostOf('https://canary.discord.com/channels/private')!), 'DISCORD')
  const result = runInNewContext(`(${inspectPage})(2000, 'https://example.com/doc')`, {
    location: { href: 'https://discord.com/channels/private' },
    document: { querySelector: () => assert.fail('이동한 페이지의 DOM 접근 금지') },
  })
  assert.equal(result.sensitive, true)
  assert.equal(result.text, '')
})

test('본문은 이메일·전화·주소·긴 토큰을 지우고 2,000자로 자른다', () => {
  const { text, sensitive } = cleanPageText(`React Query   캐시\n문의 me@example.com 010-1234-5678 https://x.io/a token abcd1234efgh5678ijkl9012mnop ${'가'.repeat(3000)}`)
  assert.equal(sensitive, false)
  assert.equal(text.includes('@'), false)
  assert.equal(text.includes('010'), false)
  assert.equal(text.includes('https'), false)
  assert.equal(text.includes('abcd1234'), false)
  assert.ok(text.startsWith('React Query 캐시 문의'))
  assert.equal(text.length, 2000)
})

test('YouTube watch는 현재 영상의 공개 정보만 읽고 이동 중에는 기다린다', () => {
  const node = (innerText: string, blocked = false, visible = true) => ({
    innerText, closest: () => blocked, checkVisibility: () => visible,
  })
  const fields: Record<string, ReturnType<typeof node>[]> = {
    h1: [node('이전 영상', true), node('OAuth 강의')],
    'channel-name': [node('개발 채널')],
    'ytd-expandable-video-description-body-renderer': [node('이전 설명', true), node('설명 #OAuth\n0:00 소개')],
    'description-inline-expander': [node('접힌 설명')],
    'super-title': [node('#OAuth'), node('#API')],
    'macro-markers': [node('소개'), node('토큰'), node('토큰'), node('추천 영상', true), node('댓글 작성자', true), node('이전 챕터', false, false)],
  }
  const inspect = (v: string) => {
    const href = `https://www.youtube.com/watch?v=${v}`
    return runInNewContext(`(${inspectPage})(2000, ${JSON.stringify(href)})`, {
      URL, location: { href },
      document: {
        title: '이전 탭 제목',
        querySelector: () => null,
        querySelectorAll: (selector: string) => {
          if (selector.startsWith('input')) return []
          assert.equal(selector, 'ytd-watch-flexy[video-id], ytd-watch-grid[video-id]', '전체 페이지 본문으로 대체하지 않는다')
          return [{ checkVisibility: () => true, getAttribute: () => 'current', querySelectorAll: (field: string) =>
            Object.entries(fields).find(([key]) => field.includes(key))?.[1] ?? [] }]
        },
      },
    })
  }
  assert.equal(inspect('current').text, 'OAuth 강의\n개발 채널\n#API\n토큰\n설명 #OAuth\n0:00 소개')
  assert.equal(inspect('next').pending, true)
  assert.equal(inspect('next').text, '')
})

test('본문에서 언어 선택 목록 항목은 건너뛰고 일반 목록·문단은 읽는다', () => {
  const node = (innerText: string, tag: string, link?: string) => ({
    innerText, closest: () => false, matches: (selector: string) => selector === tag,
    querySelector: (selector: string) => (link === undefined || selector !== 'a[hreflang]' ? null : { innerText: link }),
  })
  const href = 'https://en.wikipedia.org/wiki/Pizza'
  const { text } = runInNewContext(`(${inspectPage})(2000, ${JSON.stringify(href)})`, {
    URL, location: { href },
    document: {
      title: 'Pizza',
      querySelector: () => null,
      querySelectorAll: (selector: string) => selector.startsWith('input') ? [] : [
        node('Afrikaans', 'li', 'Afrikaans'),
        node('한국어', 'li', '한국어'),
        node('Pizza is a dish of Italian origin.', 'p'),
        node('Smith, J. Pizza history. (in French)', 'li', 'Fr'),
        node('Toppings', 'li'),
      ],
    },
  })
  assert.equal(text, 'Pizza\nPizza is a dish of Italian origin.\nSmith, J. Pizza history. (in French)\nToppings')
})

test('민감한 단어나 카드 번호가 보이면 본문을 보내지 않는다', () => {
  assert.deepEqual(cleanPageText('새 비밀번호를 입력하세요'), { text: '', sensitive: true })
  assert.deepEqual(cleanPageText('Enter the verification code'), { text: '', sensitive: true })
  assert.deepEqual(cleanPageText('결제 카드 4111 1111 1111 1111'), { text: '', sensitive: true })
})

type FakeInput = { name: string; id: string; visible: boolean }
function inspectInputs(inputs: Array<FakeInput & { type?: string }>, tail: Record<string, unknown> = {}) {
  const href = 'https://example.com/doc'
  const nodes = inputs.map((input) => ({ type: input.type ?? 'text', name: input.name, id: input.id, checkVisibility: () => input.visible }))
  return runInNewContext(`(${inspectPage})(2000, ${JSON.stringify(href)})`, {
    URL, location: { href },
    document: {
      title: 'Doc',
      querySelector: () => null,
      querySelectorAll: (selector: string) => selector === 'input[type="password"]' ? nodes.filter((node) => node.type === 'password')
        : selector === 'input[name], input[id]' ? nodes : (tail[selector] as unknown[] | undefined) ?? [],
    },
  })
}

test('숨겨진 로그인 모달의 비밀번호 칸은 막지 않지만 보이는 비밀번호·결제 칸은 계속 막는다', () => {
  assert.equal(inspectInputs([{ type: 'password', name: 'pw', id: 'pw', visible: false }]).sensitive, false)
  assert.equal(inspectInputs([{ type: 'password', name: 'pw', id: 'pw', visible: true }]).sensitive, true)
  assert.equal(inspectInputs([{ name: 'cardNumber', id: 'x', visible: true }]).sensitive, true)
  assert.equal(inspectInputs([{ name: 'cc-number', id: 'x', visible: true }]).sensitive, true)
})

test('flashcard·cardTitle 같은 결제와 무관한 입력칸 이름은 막지 않는다', () => {
  assert.equal(inspectInputs([{ name: 'flashcard', id: 'flashcard-front', visible: true }, { name: 'cardTitle', id: 'cardTitle', visible: true }]).sensitive, false)
})

test('본문은 aside·header·nav·hidden을 건너뛰고 중첩 li와 같은 글을 한 번만 읽는다', () => {
  const node = (innerText: string, tag: string, options: { skip?: boolean; nested?: boolean } = {}) => ({
    innerText, closest: (selector: string) => options.skip && selector.includes('aside') && selector.includes('header') && selector.includes('[hidden]'),
    matches: (selector: string) => selector === tag, querySelector: (selector: string) => (options.nested && selector === 'li, p' ? {} : null),
  })
  const href = 'https://example.com/doc'
  const { text } = runInNewContext(`(${inspectPage})(2000, ${JSON.stringify(href)})`, {
    URL, location: { href },
    document: {
      title: 'Doc', querySelector: () => null,
      querySelectorAll: (selector: string) => selector.startsWith('input') ? [] : [
        node('사이드 추천', 'p', { skip: true }), node('바깥 항목\n안쪽 항목', 'li', { nested: true }), node('안쪽 항목', 'li'), node('본문', 'p'), node('본문', 'p'),
      ],
    },
  })
  assert.equal(text, 'Doc\n안쪽 항목\n본문')
})

test('YouTube 새 레이아웃(ytd-watch-grid)과 m.youtube.com 제목을 읽는다', () => {
  const field = (innerText: string) => ({ innerText, closest: () => false, checkVisibility: () => true })
  const root = { checkVisibility: () => true, getAttribute: () => 'abc', querySelectorAll: (selector: string) => selector.includes('ytd-watch-grid h1') ? [field('새 레이아웃 제목')] : [] }
  const mobileRoot = { querySelectorAll: (selector: string) => selector.includes('slim-video-information-title') ? [field('모바일 제목')] : [] }
  const run = (href: string, ytm: boolean) => runInNewContext(`(${inspectPage})(0, ${JSON.stringify(href)})`, {
    URL, location: { href },
    document: { title: 'x', querySelector: (selector: string) => selector === 'ytm-watch, #app' && ytm ? mobileRoot : null, querySelectorAll: (selector: string) => selector.startsWith('input') ? [] : ytm ? [] : [root] },
  })
  assert.equal(run('https://www.youtube.com/watch?v=abc', false).title, '새 레이아웃 제목')
  assert.equal(run('https://m.youtube.com/watch?v=abc', true).title, '모바일 제목')
})

test('숏폼 피드 주소만 구분한다', () => {
  assert.deepEqual(['https://m.youtube.com/shorts/a', 'https://www.instagram.com/reel/a', 'https://instagram.com/reels/a', 'https://tiktok.com/@a',
    'https://youtube.com/watch?v=a', 'https://instagram.com/p/a', 'https://notyoutube.com/shorts/a', 'chrome://newtab/'].map(shortFormFeedOf),
  ['YOUTUBE_SHORTS', 'INSTAGRAM_REELS', 'INSTAGRAM_REELS', 'TIKTOK', null, null, null, null])
})

// 2026-12 실제 YouTube 구조: 활성 표시 속성이 없고, 설명은 영상 밖의 닫힌 패널에 있다.
function shorts(options: { reels: Array<{ id: string; fields?: Record<string, string[]> }>; panel?: { title: string; description: string }; max?: number }) {
  const href = 'https://www.youtube.com/shorts/A-12FksV_aA'
  const node = (innerText: string) => ({ innerText, closest: () => null, checkVisibility: () => true })
  const reels = options.reels.map(({ id, fields = {} }) => ({
    getBoundingClientRect: () => ({ top: 0, bottom: 0 }), hasAttribute: () => false,
    querySelectorAll: (selector: string) => selector.startsWith('a[href*="/shorts/"]')
      ? [{ getAttribute: () => `https://www.youtube.com/shorts/${id}` }]
      : Object.entries(fields).filter(([key]) => selector.includes(key)).flatMap(([, values]) => values.map(node)),
  }))
  const panel = options.panel && { querySelector: (selector: string) => ({ textContent: selector.includes('header') ? options.panel?.title : options.panel?.description }) }
  return runInNewContext(`(${inspectPage})(${options.max ?? 2000}, '${href}')`, {
    URL, innerHeight: 800, location: { href },
    document: {
      title: '(3) 이전 쇼츠 - YouTube', querySelector: () => null,
      querySelectorAll: (selector: string) => selector.startsWith('ytd-reel') ? reels : selector.startsWith('ytd-engagement') && panel ? [panel] : [],
    },
  })
}
const preloaded = { id: 'QJtLe2CEZos', fields: { 'video-title': ['다음 쇼츠'], 'channel-bar': ['다른 채널'] } }
const current = { id: 'A-12FksV_aA', fields: { 'video-title': ['useEffect  정리 #Shorts #react'], 'channel-bar': ['개발 채널'] } }

test('YouTube Shorts는 주소와 같은 영상의 제목·채널·설명만 읽고 플랫폼 태그를 뺀다', () => {
  const description = '의존성 배열을 빼먹으면 생기는 무한 반복까지 정리했어요. #useEffect #쇼츠 #reels #릴스 #YouTubeShorts #shortcircuit'
  const result = shorts({ reels: [preloaded, current], panel: { title: 'useEffect 정리 #Shorts #react', description } })
  assert.equal(result.title, 'useEffect 정리 #react')
  assert.equal(result.text, 'useEffect 정리 #react\n개발 채널\n의존성 배열을 빼먹으면 생기는 무한 반복까지 정리했어요. #useEffect #shortcircuit')
  assert.doesNotMatch(result.title, /YouTube/u)
  // AI는 본문 앞의 pageTitle을 떼어 내므로 본문이 제목으로 시작해야 한다.
  assert.ok(result.text.startsWith(result.title))
})

test('설명 패널이 이전 쇼츠 것이면 설명을 섞지 않는다', () => {
  const result = shorts({ reels: [current], panel: { title: '이전 쇼츠', description: '이전 설명' } })
  assert.equal(result.text, 'useEffect 정리 #react\n개발 채널')
})

test('주소의 쇼츠가 아직 안 떴거나 제목이 없으면 기다린다', () => {
  for (const reels of [[], [preloaded], [{ id: 'A-12FksV_aA' }]]) {
    const result = shorts({ reels })
    assert.equal(result.pending, true)
    assert.equal(result.text, '')
  }
})

test('TikTok·Reels도 제목 배지와 플랫폼 태그를 뺀다', () => {
  const href = 'https://www.tiktok.com/@dev/video/1'
  const result = runInNewContext(`(${inspectPage})(2000, '${href}')`, {
    URL, location: { href },
    document: { title: '(2) 클로저 설명 #틱톡 #javascript', querySelector: () => null, querySelectorAll: () => [] },
  })
  assert.equal(result.title, '클로저 설명 #javascript')
  assert.equal(result.text, '클로저 설명 #javascript')
})
