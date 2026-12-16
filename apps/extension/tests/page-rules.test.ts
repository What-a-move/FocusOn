import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { inspectPage } from '../extension/content/inspect-page.ts'
import { cleanPageText, hostOf, isExcludedHost, isPrivateHost, isWebPage, messengerIdForHost } from '../extension/shared/page-rules.ts'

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
          assert.equal(selector, 'ytd-watch-flexy[video-id]', '전체 페이지 본문으로 대체하지 않는다')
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
    querySelector: () => (link === undefined ? null : { innerText: link }),
  })
  const href = 'https://en.wikipedia.org/wiki/Pizza'
  const { text } = runInNewContext(`(${inspectPage})(2000, ${JSON.stringify(href)})`, {
    URL, location: { href },
    document: {
      title: 'Pizza',
      querySelector: () => null,
      querySelectorAll: () => [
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
