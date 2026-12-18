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
  const sensitive = document.querySelector([
    'input[type="password"]', 'input[autocomplete="one-time-code"]', 'input[autocomplete^="cc-"]',
    'input[name*="card" i]', 'input[name*="otp" i]', 'input[id*="otp" i]',
  ].join(',')) !== null
  if (sensitive) return { sensitive, text: '' }
  const url = new URL(expectedUrl)
  if (/^(?:www\.|m\.)?youtube\.com$/u.test(url.hostname) && url.pathname === '/watch') {
    const watch = Array.from(document.querySelectorAll('ytd-watch-flexy[video-id]')).find((node) =>
      node.getAttribute('video-id') === url.searchParams.get('v') && node.checkVisibility())
    const hiddenOrUnrelated = '#secondary, ytd-comments, [hidden], [aria-hidden="true"]'
    const read = (selector: string) => Array.from(watch?.querySelectorAll<HTMLElement>(selector) ?? [])
      .filter((node) => !node.closest(hiddenOrUnrelated) && node.checkVisibility({ visibilityProperty: true }))
      .map((node) => node.innerText.trim()).filter(Boolean)
    const [title] = read('ytd-watch-metadata #title h1')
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
  for (const node of Array.from(document.querySelectorAll('h1, h2, h3, p, li, figcaption'))) {
    if (node.closest('form, pre, code, [contenteditable=""], [contenteditable="true"], textarea, nav, footer, [aria-hidden="true"]')) continue
    const value = (node as HTMLElement).innerText?.trim()
    if (!value) continue
    // 다른 언어 문서로 가는 링크 하나뿐인 항목(위키백과 언어 선택 메뉴 등)은 본문이 아니다.
    if (node.matches('li') && node.querySelector<HTMLElement>('a[hreflang]')?.innerText?.trim() === value) continue
    parts.push(value)
    length += value.length + 1
    if (length >= maxLength * 2) break
  }
  return { sensitive: false, text: parts.join('\n').slice(0, maxLength * 2) }
}
