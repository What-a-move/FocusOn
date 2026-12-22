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
  // 플랫폼 이름 태그는 AI가 피드 신호로 세므로 뺀다(#react 같은 주제 태그는 둔다). AI가 본문 앞 제목을 떼어 내도록 공백도 맞춘다.
  const clean = (value: string) => value.replace(/#(?:(?:youtube|yt)?shorts?|reels?|tiktok|쇼츠|릴스|틱톡)(?![\p{L}\p{N}_])/giu, ' ').replace(/[^\S\n]+/gu, ' ').trim()
  const cleanTitle = (value: string) => clean(value.replace(/^\(\d+\)\s*/u, '').replace(/\s*-\s*YouTube\s*$/iu, ''))
  if (/^(?:www\.|m\.)?youtube\.com$/u.test(url.hostname) && url.pathname.startsWith('/shorts/')) {
    // 앞뒤 영상이 미리 로드되거나 이전 영상이 남아 있을 수 있어, 주소의 영상 ID와 같은 링크를 가진 컨테이너만 읽는다.
    const id = url.pathname.split('/')[2]
    const reels = Array.from(document.querySelectorAll('ytd-reel-video-renderer, reel-item-view-model, ytm-reel-item-renderer'))
    const linksOf = (node: Element) => Array.from(node.querySelectorAll('a[href*="/shorts/"]')).map((link) => /\/shorts\/([\w-]{11})/u.exec(link.getAttribute('href') ?? '')?.[1]).filter(Boolean)
    const reel = reels.find((node) => linksOf(node).includes(id)) ?? reels.find((node) => {
      const box = node.getBoundingClientRect()
      return !linksOf(node).length && (node.hasAttribute('is-active') || (box.top <= innerHeight / 2 && box.bottom >= innerHeight / 2))
    })
    const read = (selector: string) => Array.from(reel?.querySelectorAll<HTMLElement>(selector) ?? [])
      .filter((node) => !node.closest('ytd-comments, [hidden], [aria-hidden="true"]') && node.checkVisibility({ visibilityProperty: true }))
      .map((node) => node.innerText.trim()).filter(Boolean)
    // 쉼표 선택자는 문서 순서로 반환하므로 전용 제목을 먼저 찾는다.
    const rawTitle = read('yt-shorts-video-title-view-model, h2.ytShortsVideoTitleViewModelShortsVideoTitle, ytd-reel-player-header-renderer h2')[0] ?? read('h2, h1')[0]
    // document.title은 직전 영상 제목일 수 있어 대신 쓰지 않는다.
    if (!rawTitle) return { sensitive: false, text: '', pending: true }
    const title = cleanTitle(rawTitle) || rawTitle
    if (maxLength <= 0) return { sensitive: false, text: '', title }
    const [channel] = read('yt-reel-channel-bar-view-model a, ytd-channel-name a')
    // 설명은 닫혀 있는 패널에 있다. 패널 제목이 지금 영상과 같을 때만 읽어 이전 영상 설명이 섞이지 않게 한다.
    // 조회수·구독자 수·'더보기'는 AI가 피드 신호로 세므로 설명 본문 요소만 고른다.
    const same = (value?: string | null) => value?.replace(/\s+/gu, ' ').trim()
    const panel = Array.from(document.querySelectorAll('ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-structured-description"]'))
      .find((node) => same(node.querySelector('yt-video-title-header-view-model h2, h2#title')?.textContent) === same(rawTitle))
    const description = read('#description, ytd-expandable-video-description-body-renderer')[0]
      ?? panel?.querySelector('yt-rich-text-list-view-model truncated-text-content > span, ytd-expandable-video-description-body-renderer yt-attributed-string')?.textContent?.trim()
    const extra = read('reel-sound-metadata-view-model, yt-shorts-suggested-action-view-model')
    const hashtags = read('a[href^="/hashtag/"]').filter((tag) => !rawTitle.includes(tag) && !description?.includes(tag))
    const text = [title, channel, ...hashtags, description, ...extra].map((value) => clean(value ?? '')).filter(Boolean)
    return { sensitive: false, title, text: [...new Set(text)].join('\n').slice(0, maxLength * 2) }
  }
  if (maxLength <= 0) return { sensitive: false, text: '' }
  const shortForm = /^(?:www\.|m\.)?(?:tiktok|instagram)\.com$/u.test(url.hostname) && (url.hostname.endsWith('tiktok.com') || /^\/reels?\//u.test(url.pathname))
  const title = shortForm ? cleanTitle(document.title) || document.title : document.title
  const parts = [title]
  let length = title.length
  const seen = new Set<string>([title])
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
  const text = parts.join('\n')
  return shortForm ? { sensitive: false, title, text: clean(text).slice(0, maxLength * 2) } : { sensitive: false, text: text.slice(0, maxLength * 2) }
}
