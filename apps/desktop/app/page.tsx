'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import type { AuthSessionSnapshot, IpcError } from '../electron/shared/auth-contract.cjs'
import { selectAuthView } from '../shared/lib/auth-view'
import { homeMemory } from '../shared/lib/home-memory'
import { errorText } from '../shared/lib/error-text'
import { onboardingApi, STEP_ROUTES } from '../shared/api/onboarding-api'
import { HomeDashboard } from '../features/dashboard/HomeDashboard'
import { telemetryEvents } from '../shared/api/telemetry-api'
import { useSkeletonGate } from '../shared/hooks/useSkeletonGate'

const signedOut: AuthSessionSnapshot = {
  revision: 0, status: 'SIGNED_OUT', user: null, onboardingStatus: null, error: null,
}

function Logo({ className = '' }: { className?: string }) {
  return <span className={`fo-logo ${className}`}>
    <Image className="fo-logo-light" src="/design/focuson-logo.webp" alt="FocusOn" width={512} height={171} priority />
    <Image className="fo-logo-dark" src="/design/focuson-logo-dark.webp" alt="FocusOn" width={512} height={171} priority />
  </span>
}

type AuthAction = 'login' | 'retry' | 'logout'
// 오류 제목은 그 오류가 생길 때 진행 중이던 동작 기준이다. 로그아웃 정리가 실패해도 로그인 화면으로 오기 때문이다.
// 동작과 상관없이(만료 등) 생긴 오류는 로그인 기준으로 본다.
const FAILED_TITLE: Record<AuthAction, string> = {
  login: '로그인하지 못했어요.',
  retry: '로그인 상태를 확인하지 못했어요.',
  logout: '로그아웃하지 못했어요.',
}

function Alert({ message, action }: { message: string | null; action: AuthAction }) {
  if (!message) return null
  return <div className="fo-notice" role="alert"><strong>{FAILED_TITLE[action]}</strong><span>{message}</span></div>
}

// 로그인 확인은 보통 수십 ms다. 하지만 Keychain 승인처럼 Main이 오래 기다리면 창은 이미 보이는데 빈 화면이 이어진다.
// 그래서 250ms를 넘길 때만 점 세 개를 보이고, 빨리 끝나면 아무것도 그리지 않는다. 기다림이 끝나면 이 화면이 사라진다.
function StartupWait() {
  const show = useSkeletonGate(true)
  return <main className="fo-loading" aria-busy="true">
    {show && <span className="fo-wait-dots" role="status" aria-label="FocusOn 시작 중"><i /><i /><i /></span>}
  </main>
}

function LoginScreen({ onLogin, onRetry, busy, authenticating, message, action, available, offline }: {
  onLogin: () => void; onRetry: () => void; busy: boolean; authenticating: boolean; message: string | null; action: AuthAction; available: boolean; offline: boolean
}) {
  return <main className="fo-auth-window">
    <div className="fo-auth-brand"><Logo /></div>
    <div className="fo-auth-content">
      <section className="fo-auth-copy" aria-labelledby="login-title">
        <h1 id="login-title">오늘도 함께<br />집중해 볼까요?</h1>
        <p className="fo-auth-sub">목표 하나만 정하면 포키가 곁에서 도와드려요.</p>
        <div className="fo-auth-actions">
          <button className="fo-google-button" type="button" onClick={offline ? onRetry : onLogin} disabled={busy || !available}>
            <Image src="/design/google-mark.svg" alt="" width={22} height={22} />
            <span>{busy || authenticating ? '로그인 중…' : offline ? '연결 다시 확인하기' : 'Google로 계속하기'}</span>
          </button>
        </div>
        <div className="fo-login-state" aria-live="polite">
          {offline ? <div className="fo-notice" role="alert"><strong>로그인 상태를 확인하지 못했어요.</strong><span>{message ?? errorText({ code: 'LOCAL_NETWORK_UNAVAILABLE' })}</span></div> : <Alert message={message} action={action} />}
          {!available && <p className="fo-app-only">Google 로그인은 FocusOn 데스크톱 앱에서 사용할 수 있어요.</p>}
        </div>
        <p className="fo-legal"><span><a href="https://focuson-landing.vercel.app/terms" target="_blank" rel="noreferrer">이용약관</a> · <a href="https://focuson-landing.vercel.app/privacy" target="_blank" rel="noreferrer">개인정보 처리방침</a></span><span>화면 원본과 카메라 영상은 저장하지 않아요.</span></p>
      </section>
      <div className="fo-auth-poki"><Image src="/design/poki-login-wave.webp" alt="손을 흔들어 인사하는 포키" width={920} height={736} priority /></div>
    </div>
  </main>
}

// [유지보수] 온보딩 화면은 /onboarding/ 경로에 있다. 서버 onboarding-readiness의 currentStep으로 이어갈 단계를 정한다.
// 조회에 실패하면 첫 단계(재연결이면 Extension 단계)로 보낸다. 각 단계 저장은 서버가 다시 검증한다.
function OnboardingRedirect({ reconnect }: { reconnect: boolean }) {
  const router = useRouter()
  useEffect(() => {
    void onboardingApi.getReadiness().then((result) => {
      router.replace(result.success ? STEP_ROUTES[result.data.currentStep] : reconnect ? '/onboarding/extension/' : '/onboarding/')
    })
  }, [reconnect, router])
  // 준비 상태 확인은 짧다. 로고 화면을 다시 띄웠다가 곧 바꾸지 않고, 오래 걸릴 때만 점을 보인다.
  return <StartupWait />
}

export default function Page() {
  const [snapshot, setSnapshot] = useState<AuthSessionSnapshot | null>(() => homeMemory.auth())
  const [requestError, setRequestError] = useState<IpcError | null>(null)
  const [busy, setBusy] = useState(false)
  // 진행 중인 동작. 그동안 도착한 Snapshot 오류와 요청 오류에 이 동작을 붙인다.
  const running = useRef<AuthAction | null>(null)
  const [action, setAction] = useState<AuthAction>('login')
  const [available, setAvailable] = useState(true)
  const lastStatus = useRef<AuthSessionSnapshot['status'] | null>(null)
  useEffect(() => {
    let active = true
    const auth = window.focusOn?.auth
    if (!auth) {
      queueMicrotask(() => { if (active) { setAvailable(false); setSnapshot(signedOut) } })
      return () => { active = false }
    }
    // [주의] Event를 먼저 구독하고 Snapshot을 조회한다. 늦게 온 이전 revision은 버린다.
    const applySnapshot = (next: AuthSessionSnapshot) => {
      if (!active) return
      // 로그인 진행 중(AUTHENTICATING)이던 창이 로그인된 상태로 바뀔 때만 센다. 앱을 다시 열 때 복구되는 로그인은 세지 않는다.
      if (lastStatus.current === 'AUTHENTICATING' && (next.status === 'SIGNED_IN' || next.status === 'LINK_REQUIRED')) telemetryEvents.loginDone()
      lastStatus.current = next.status
      homeMemory.observe(next)
      setSnapshot((current) => !current || next.revision > current.revision ? next : current)
      setRequestError(null)
      setAction(running.current ?? 'login')
    }
    const unsubscribe = auth.onSessionChanged(applySnapshot)
    void auth.getSession().then((result) => {
      if (!active) return
      if (result.success) applySnapshot(result.data)
      else { homeMemory.clear(); setSnapshot({ ...signedOut, error: result.error }) }
    }).catch(() => { if (active) { homeMemory.clear(); setSnapshot({ ...signedOut, error: { code: 'LOCAL_APP_ERROR', retryable: false } }) } })
    return () => { active = false; unsubscribe() }
  }, [])

  const login = async () => {
    const auth = window.focusOn?.auth
    if (!auth || busy) return
    setBusy(true); setRequestError(null); setAction('login'); running.current = 'login'
    try { const result = await auth.startGoogleLogin(); if (!result.success) setRequestError(result.error) }
    catch { setRequestError({ code: 'LOCAL_APP_ERROR', retryable: false }) }
    finally { setBusy(false); running.current = null }
  }
  const retry = async () => {
    const auth = window.focusOn?.auth
    if (!auth || busy) return
    setBusy(true); setRequestError(null); setAction('retry'); running.current = 'retry'
    try {
      const result = await auth.retrySession()
      if (result.success) homeMemory.observe(result.data)
      if (result.success) setSnapshot((current) => !current || result.data.revision > current.revision ? result.data : current)
      else setRequestError(result.error)
    } catch { setRequestError({ code: 'LOCAL_APP_ERROR', retryable: false }) }
    finally { setBusy(false); running.current = null }
  }
  const logout = async () => {
    const auth = window.focusOn?.auth
    if (!auth || busy) return
    setBusy(true); setRequestError(null); setAction('logout'); running.current = 'logout'
    try { const result = await auth.logout(); if (!result.success) setRequestError(result.error) }
    catch { setRequestError({ code: 'LOCAL_APP_ERROR', retryable: false }) }
    finally { setBusy(false); running.current = null }
  }

  const view = selectAuthView(snapshot)
  const shownError = requestError ?? snapshot?.error ?? null
  const message = shownError ? errorText(shownError) : null
  // 시작 화면 없이 로그인 확인(보통 수십 ms)이 끝나면 바로 홈을 보인다. 250ms를 넘길 때만 점이 보인다.
  if (view === 'loading') return <StartupWait />
  if (view === 'onboarding' && snapshot?.user) return <OnboardingRedirect reconnect={snapshot.status === 'LINK_REQUIRED'} />
  if (view === 'home' && snapshot?.user) return <HomeDashboard key={snapshot.user.userId} userId={snapshot.user.userId} name={snapshot.user.nickname || 'FocusOn 사용자'} onLogout={() => { void logout() }} busy={busy} message={message} />
  return <LoginScreen onLogin={() => { void login() }} onRetry={() => { void retry() }} busy={busy} authenticating={snapshot?.status === 'AUTHENTICATING'} message={message} action={action} available={available} offline={view === 'offline'} />
}
