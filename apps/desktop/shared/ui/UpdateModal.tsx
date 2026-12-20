'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { updateApi, type UpdateErrorCode, type UpdateSnapshot } from '../api/update-api'

const VISIBLE_STATUSES = new Set(['AVAILABLE', 'DOWNLOADING', 'DOWNLOADED', 'ERROR'])
// 업데이트가 필요한 상태에서는 확인 중·새 버전 없음도 보여 주고 닫지 못하게 한다.
const isDownloadFailure = (code: UpdateErrorCode | null) => code === 'UPDATE_DOWNLOAD_FAILED' || code === 'UPDATE_INSTALL_FAILED'

function pokiImageFor(status: UpdateSnapshot['status'], required: boolean): string {
  if (required && status === 'CHECKING') return '/design/poki-thinking.webp'
  if (required && (status === 'AVAILABLE' || status === 'IDLE')) return '/design/poki-worried.webp'
  if (status === 'DOWNLOADING') return '/design/poki-thinking.webp'
  if (status === 'ERROR') return '/design/poki-worried.webp'
  return '/design/poki-celebrate.webp'
}

function titleFor(status: UpdateSnapshot['status'], required: boolean, errorCode: UpdateErrorCode | null): string {
  if (required && (status === 'AVAILABLE' || status === 'CHECKING' || status === 'IDLE'
    || (status === 'ERROR' && !isDownloadFailure(errorCode)))) return '업데이트가 필요해요'
  switch (status) {
    case 'DOWNLOADING':
      return '업데이트를 받고 있어요'
    case 'DOWNLOADED':
      return '업데이트 준비가 끝났어요'
    case 'ERROR':
      return '업데이트를 완료하지 못했어요'
    default:
      return '새 버전이 나왔어요'
  }
}

function bodyFor(status: UpdateSnapshot['status'], errorCode: UpdateErrorCode | null, required: boolean, deferrable: boolean): string {
  if (required) {
    if (status === 'AVAILABLE') return '이 버전은 더 이상 쓸 수 없어요. 업데이트하면 바로 이어서 쓸 수 있어요.'
    if (status === 'CHECKING') return '새 버전을 확인하고 있어요.'
    if (status === 'IDLE') return '새 버전을 아직 찾지 못했어요. 릴리스 페이지에서 직접 받아 주세요.'
    if (status === 'ERROR' && !isDownloadFailure(errorCode)) return '새 버전을 확인하지 못했어요. 인터넷 연결을 확인하거나 릴리스 페이지에서 직접 받아 주세요.'
  }
  if (status === 'DOWNLOADING') {
    return '다운로드가 끝나면 FocusOn을 자동으로 다시 시작해요.'
  }
  if (status === 'DOWNLOADED') {
    return deferrable
      ? '지금은 집중 중이라 자동으로 다시 시작하지 않아요. 집중이 끝난 뒤에 적용하거나 지금 바로 다시 시작할 수 있어요.'
      : '잠시 뒤 자동으로 다시 시작해요.'
  }
  if (status === 'ERROR') {
    if (errorCode === 'UPDATE_INSTALL_FAILED') {
      return '새 버전을 자동으로 적용하지 못했어요. 다시 시도하거나 릴리스 페이지에서 직접 받아 설치해 주세요.'
    }
    if (errorCode === 'UPDATE_CHECK_FAILED') {
      return '지금 새 버전을 확인하지 못했어요. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.'
    }
    return '업데이트 파일을 내려받지 못했어요. 잠시 뒤 다시 시도해 주세요.'
  }
  return '지금 업데이트하면 최신 FocusOn을 다운로드하고 자동으로 다시 시작해요.'
}

export function UpdateModal() {
  const pathname = usePathname()
  const isFloatingRoute = pathname?.startsWith('/floating') ?? false
  const [snapshot, setSnapshot] = useState<UpdateSnapshot | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (isFloatingRoute) return
    let active = true
    const unsubscribe = updateApi.onStateChanged((next) => {
      if (active) setSnapshot(next)
    })
    void updateApi.getState().then((result) => {
      if (active && result.success) setSnapshot(result.data)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [isFloatingRoute])

  const required = snapshot?.required === true
  const visible = !isFloatingRoute
    && snapshot !== null
    && (required || (!snapshot.dismissed && VISIBLE_STATUSES.has(snapshot.status)))

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (visible && !dialog.open) {
      dialog.showModal()
    } else if (!visible && dialog.open) {
      dialog.close()
    }
  }, [visible])

  if (isFloatingRoute) return null

  const status = snapshot?.status ?? 'IDLE'
  const percent = Math.max(0, Math.min(100, snapshot?.status === 'DOWNLOADED' ? 100 : Math.round(snapshot?.progressPercent ?? 0)))
  const versionLabel = snapshot
    ? (snapshot.latestVersion ? `v${snapshot.currentVersion} → v${snapshot.latestVersion}` : `v${snapshot.currentVersion}`)
    : ''
  const deferrable = status === 'DOWNLOADED' && !required && snapshot?.deferrable === true
  const showProgress = status === 'DOWNLOADING' || status === 'DOWNLOADED'
  const canDismiss = !required && (status === 'AVAILABLE' || status === 'ERROR' || deferrable)
  const isSingleAction = status === 'DOWNLOADING' || (status === 'DOWNLOADED' && !deferrable) || status === 'CHECKING' || (required && status === 'AVAILABLE')

  const handleRetry = () => {
    if (snapshot?.errorCode === 'UPDATE_INSTALL_FAILED') {
      void updateApi.installUpdate()
      return
    }
    if (snapshot?.errorCode === 'UPDATE_CHECK_FAILED') {
      void updateApi.checkForUpdates()
      return
    }
    void updateApi.downloadUpdate()
  }

  return (
    <dialog
      ref={dialogRef}
      className="fo-update-dialog"
      aria-labelledby="fo-update-title"
      aria-describedby="fo-update-copy"
      onCancel={(event) => {
        event.preventDefault()
        if (canDismiss) void updateApi.dismiss()
      }}
    >
      {snapshot && visible && (
        <div className="fo-update-body">
          <Image className="fo-update-poki" src={pokiImageFor(status, required)} alt="" width={116} height={116} />
          {versionLabel && <span className="fo-update-version">{versionLabel}</span>}
          <h2 id="fo-update-title">{titleFor(status, required, snapshot.errorCode)}</h2>
          <p id="fo-update-copy" className={status === 'ERROR' && !(required && !isDownloadFailure(snapshot.errorCode)) ? 'fo-update-copy is-error' : 'fo-update-copy'}>
            {bodyFor(status, snapshot.errorCode, required, deferrable)}
          </p>

          {showProgress && (
            <div className="fo-update-progress-wrap">
              <div
                className="fo-update-progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                aria-label="업데이트 다운로드 진행률"
              >
                <div className="fo-update-progress-fill" style={{ width: `${percent}%` }} />
              </div>
              <span className="fo-update-progress-percent">{percent}%</span>
            </div>
          )}

          <div className={isSingleAction ? 'fo-update-actions single' : 'fo-update-actions'}>
            {required && status === 'CHECKING' && (
              <button className="fo-button fo-button-primary" type="button" disabled>
                확인 중…
              </button>
            )}

            {required && (status === 'IDLE' || (status === 'ERROR' && !isDownloadFailure(snapshot.errorCode))) && (
              <>
                <button className="fo-button fo-button-ghost" type="button" onClick={() => { void updateApi.checkForUpdates() }}>
                  다시 확인
                </button>
                <button className="fo-button fo-button-primary" type="button" onClick={() => { void updateApi.openReleasePage() }}>
                  릴리스 페이지 열기
                </button>
              </>
            )}

            {required && status === 'AVAILABLE' && (
              <button className="fo-button fo-button-primary" type="button" onClick={() => { void updateApi.downloadUpdate() }}>
                지금 업데이트
              </button>
            )}

            {!required && status === 'AVAILABLE' && (
              <>
                <button className="fo-button fo-button-ghost" type="button" onClick={() => { void updateApi.dismiss() }}>
                  나중에
                </button>
                <button className="fo-button fo-button-primary" type="button" onClick={() => { void updateApi.downloadUpdate() }}>
                  지금 업데이트
                </button>
              </>
            )}

            {status === 'DOWNLOADING' && (
              <button className="fo-button fo-button-primary" type="button" disabled>
                다운로드 중…
              </button>
            )}

            {status === 'DOWNLOADED' && (
              <>
                {deferrable && (
                  <button className="fo-button fo-button-ghost" type="button" onClick={() => { void updateApi.dismiss() }}>
                    집중 끝난 뒤 적용
                  </button>
                )}
                <button className="fo-button fo-button-primary" type="button" onClick={() => { void updateApi.installUpdate() }}>
                  지금 다시 시작
                </button>
              </>
            )}

            {status === 'ERROR' && (!required || isDownloadFailure(snapshot.errorCode)) && (
              <>
                {required || snapshot.errorCode === 'UPDATE_INSTALL_FAILED' ? (
                  <button className="fo-button fo-button-ghost" type="button" onClick={() => { void updateApi.openReleasePage() }}>
                    릴리스 페이지 열기
                  </button>
                ) : (
                  <button className="fo-button fo-button-ghost" type="button" onClick={() => { void updateApi.dismiss() }}>
                    나중에
                  </button>
                )}
                <button className="fo-button fo-button-primary" type="button" onClick={handleRetry}>
                  다시 시도
                </button>
              </>
            )}
          </div>

          {required && (() => {
            // 상단 버튼에 이미 릴리스 페이지 열기가 있는 상태에서는 중복 링크를 숨긴다.
            const showDirectLink = status !== 'IDLE' && status !== 'ERROR'
            return (
              <div className={showDirectLink ? 'fo-update-actions' : 'fo-update-actions single'} style={{ marginTop: 10 }}>
                <button className="fo-button fo-button-ghost" type="button" onClick={() => { void window.focusOn?.auth.logout() }}>
                  로그아웃
                </button>
                {showDirectLink && (
                  <button className="fo-button fo-button-ghost" type="button" onClick={() => { void updateApi.openReleasePage() }}>
                    웹에서 직접 받기
                  </button>
                )}
              </div>
            )
          })()}
        </div>
      )}
    </dialog>
  )
}
