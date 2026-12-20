/**
 * `chrome.scripting.executeScript({ func: inspectPage })`로 페이지 안에서 한 번 실행한다 (결정 014).
 * [주의] 함수 본문만 페이지로 넘어가므로 바깥 import·변수를 쓰면 안 된다.
 * - 비밀번호·일회용 코드·카드 입력칸이 있으면 sensitive만 알리고 본문을 읽지 않는다.
 * - maxLength가 0이면 민감 여부만 확인한다.
 * - 본문은 제목·h1~h3·문단·목록·그림·코드 블록 제목(figcaption)에서만 읽는다. 코드 내용(pre·code)은 키·토큰이 섞이기 쉬워 읽지 않는다.
 *   입력칸·textarea·contenteditable 안의 글도 읽지 않는다.
 */
export type PageInspection = { sensitive: boolean; text: string; pending?: true; title?: string }

export function inspectPage(maxLength: number, expectedUrl: string): PageInspection {
  // 탭이 스크립트 실행 직전에 이동했으면 새 페이지의 DOM을 열지 않는다.
  if (location.href.split('#')[0] !== expectedUrl.split('#')[0]) return { sensitive: true, text: '' }
  // 보이지 않는 입력칸(display:none·닫힌 dialog·visibility:hidden 등)은 사용자가 입력할 수 없어 비밀번호·카드 칸 오탐에서 뺀다. 확인할 수 없으면 보이는 것으로 본다.
  const shown = (node: Element) => typeof node.checkVisibility !== 'function' || node.checkVisibility({ visibilityProperty: true })
  // 결제 칸 이름만 본다. flashcard·cardTitle 같은 일반 단어는 결제 칸이 아니다.
  const paymentName = /card[-_ ]?(?:number|num|no|holder|cvc|cvv|exp\w*|security)|cardnumber|credit[-_ ]?card|(?:^|[^a-z])cc[-_ ]?(?:num\w*|csc|exp\w*|cvc|cvv)|^card$|cvc|cvv/iu
  const strict = document.querySelector('input[autocomplete="one-time-code"], input[autocomplete^="cc-"], input[name*="otp" i], input[id*="otp" i]') !== null
  const sensitive = strict
    || Array.from(document.querySelectorAll<HTMLInputElement>('input[type="password"]')).some(shown)
    || Array.from(document.querySelectorAll<HTMLInputElement>('input[name], input[id]')).some((input) => (paymentName.test(input.name) || paymentName.test(input.id)) && shown(input))
  if (sensitive) return { sensitive, text: '' }
  const url = new URL(expectedUrl)
  if (/^(?:www\.|m\.)?youtube\.com$/u.test(url.hostname) && url.pathname === '/watch') {
    const mobile = url.hostname === 'm.youtube.com'
    // 새 레이아웃은 ytd-watch-grid, 모바일 웹은 video-id 속성이 없는 ytm-* 요소를 쓴다.
    const watch = Array.from(document.querySelectorAll('ytd-watch-flexy[video-id], ytd-watch-grid[video-id]')).find((node) =>
      node.getAttribute('video-id') === url.searchParams.get('v') && node.checkVisibility())
      ?? (mobile ? document.querySelector('ytm-watch, #app') : undefined)
    const hiddenOrUnrelated = '#secondary, ytd-comments, [hidden], [aria-hidden="true"]'
    const read = (selector: string) => Array.from(watch?.querySelectorAll<HTMLElement>(selector) ?? [])
      .filter((node) => !node.closest(hiddenOrUnrelated) && node.checkVisibility({ visibilityProperty: true }))
      .map((node) => node.innerText.trim()).filter(Boolean)
    const [title] = read('ytd-watch-metadata #title h1, ytd-watch-metadata h1, yt-watch-metadata h1, h1.slim-video-metadata-title, h2.slim-video-information-title, .slim-video-information-title, ytd-watch-grid h1')
    // The URL may already refer to the next video while the watch DOM still belongs to the previous one.
    if (!title) return { sensitive: false, text: '', pending: true }
    if (maxLength <= 0) return { sensitive: false, text: '', title }
    const [channel] = read('ytd-watch-metadata #owner #channel-name a')
    const description = read('ytd-expandable-video-description-body-renderer yt-attributed-string#attributed-snippet-text')[0]
      ?? read('ytd-watch-metadata #description-inline-expander yt-attributed-string#attributed-description')[0]
      ?? read('ytd-watch-metadata #description-inline-expander yt-attributed-string#attributed-snippet-text')[0]
    const hashtags = read('ytd-watch-metadata #super-title a[href^="/hashtag/"]')
      .filter((tag) => !description?.includes(tag))
    const descriptionLines = new Set(description?.split('\n').map((line) => line.trim().replace(/^\d+(?::\d{2})+\s+/u, '')))
    const chapters = read('ytd-macro-markers-list-item-renderer h4, ytd-macro-markers-list-item-renderer #title')
      .filter((chapter) => !descriptionLines.has(chapter))
    return { sensitive: false, title, text: [...new Set([title, channel, ...hashtags, ...chapters, description].filter(Boolean))].join('\n').slice(0, maxLength * 2) }
  }
  if (maxLength <= 0) return { sensitive: false, text: '' }
  const parts = [document.title]
  let length = document.title.length
  const seen = new Set<string>([document.title])
  for (const node of Array.from(document.querySelectorAll('h1, h2, h3, p, li, figcaption'))) {
    // 사이드바·머리글·메뉴·숨김 영역은 본문이 아니라 2,000자 예산만 쓴다.
    if (node.closest('form, pre, code, [contenteditable=""], [contenteditable="true"], textarea, nav, aside, header, footer, [hidden], [aria-hidden="true"]')) continue
    // 중첩 목록: 안쪽 항목이 따로 읽히므로 바깥 li·문단을 품은 li는 같은 글을 두 번 읽지 않게 건너뛴다.
    if (node.matches('li') && node.querySelector('li, p')) continue
    const value = (node as HTMLElement).innerText?.trim()
    if (!value) continue
    // 다른 언어 문서로 가는 링크 하나뿐인 항목(위키백과 언어 선택 메뉴 등)은 본문이 아니다.
    if (node.matches('li') && node.querySelector<HTMLElement>('a[hreflang]')?.innerText?.trim() === value) continue
    if (seen.has(value)) continue
    seen.add(value)
    parts.push(value)
    length += value.length + 1
    if (length >= maxLength * 2) break
  }
  return { sensitive: false, text: parts.join('\n').slice(0, maxLength * 2) }
}
