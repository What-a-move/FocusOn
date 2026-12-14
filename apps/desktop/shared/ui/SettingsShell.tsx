'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { AppSidebar, type SidebarPage } from './AppSidebar'
import { errorText } from '../lib/error-text'
import '../styles/settings-shell.css'

// 화면을 옮길 때마다 틀이 새로 만들어진다. 마지막으로 받은 닉네임으로 시작해야 임시 이름이 깜빡이지 않는다.
let lastNickname = ''
export const knownNickname = () => lastNickname

/** 사이드바가 있는 하위 화면(설정·집중 기록)의 틀. 로그인이 풀리면 첫 화면(로그인)으로 돌려보낸다. */
export function SettingsShell({ children, active = 'settings' }: { children: ReactNode; active?: SidebarPage }) {
  const router = useRouter()
  const [name, setName] = useState(knownNickname)
  const [busy, setBusy] = useState(false)
  const [logoutToast, showLogoutToast, hideLogoutToast] = useToast()

  useEffect(() => {
    const auth = window.focusOn?.auth
    if (!auth) return
    const apply = (status: string, nickname: string | null | undefined) => {
      // [주의] 오프라인·재연결 필요일 때는 설정을 계속 보여 준다. 로그아웃·만료일 때만 로그인 화면으로 보낸다.
      if (status === 'SIGNED_OUT' || status === 'EXPIRED') { lastNickname = ''; router.replace('/') }
      else if (nickname) { lastNickname = nickname; setName(nickname) }
    }
    void auth.getSession().then((result) => { if (result.success) apply(result.data.status, result.data.user?.nickname) })
    return auth.onSessionChanged((snapshot) => apply(snapshot.status, snapshot.user?.nickname))
  }, [router])

  async function logout() {
    const auth = window.focusOn?.auth
    if (!auth) return
    setBusy(true)
    const result = await auth.logout()
    setBusy(false)
    if (!result.success) {
      showLogoutToast({ error: true, text: failText(result.error.code, '로그아웃하지') })
      return
    }
    router.replace('/')
  }

  return <main className="fo-home-window">
    <AppSidebar active={active} name={name} onLogout={() => { void logout() }} busy={busy} />
    <div className="fo-settings">{children}</div>
    <ToastView toast={logoutToast} onHide={hideLogoutToast} />
  </main>
}

export type Toast = { text: string; undo?: () => void; error?: boolean }

/** 아래쪽 안내 한 줄. 되돌리기가 있으면 5초, 없으면 2초 보인다 (exclusions.html 토스트). */
export function useToast(): [Toast | null, (toast: Toast) => void, () => void] {
  const [toast, setToast] = useState<Toast | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const hide = useCallback(() => { clearTimeout(timer.current); setToast(null) }, [])
  const show = useCallback((next: Toast) => {
    clearTimeout(timer.current)
    setToast(next)
    timer.current = setTimeout(() => setToast(null), next.undo ? 5000 : 2000)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  return [toast, show, hide]
}

export function ToastView({ toast, onHide }: { toast: Toast | null; onHide: () => void }) {
  return <div className={`fo-toast${toast ? ' is-visible' : ''}${toast?.error ? ' is-error' : ''}`} role="status" aria-live="polite">
    <span>{toast?.text}</span>
    {toast?.undo && <button type="button" onClick={() => { toast.undo?.(); onHide() }}>되돌리기</button>}
  </div>
}

/** 처음 불러오기 실패. 제목·할 일·다시 시도를 한 상자에 둔다 (홈 달력 오류와 같은 모양). */
export { LoadError } from './LoadError'

/** 저장 실패 토스트. 무엇을 못 했는지 + 원인·할 일. */
export function failText(code: string, action = '저장하지'): string {
  return `${action} 못했어요. ${errorText({ code })}`
}
