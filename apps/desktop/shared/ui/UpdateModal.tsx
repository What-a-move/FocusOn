'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { updateApi, type UpdateErrorCode, type UpdateSnapshot } from '../api/update-api'

const VISIBLE_STATUSES = new Set(['AVAILABLE', 'DOWNLOADING', 'DOWNLOADED', 'ERROR'])

function pokiImageFor(status: UpdateSnapshot['status']): string {
  if (status === 'DOWNLOADING') return '/design/poki-thinking.webp'
  if (status === 'ERROR') return '/design/poki-worried.webp'
  return '/design/poki-celebrate.webp'
}

function titleFor(status: UpdateSnapshot['status']): string {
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

function bodyFor(status: UpdateSnapshot['status'], errorCode: UpdateErrorCode | null): string {
  if (status === 'DOWNLOADING') {
    return '다운로드가 끝나면 FocusOn을 자동으로 다시 시작해요.'
  }
  if (status === 'DOWNLOADED') {
    return '잠시 뒤 자동으로 다시 시작해 새 버전을 적용해요.'
  }
  if (status === 'ERROR') {
    if (errorCode === 'UPDATE_INSTALL_FAILED') {
      return '새 버전을 적용하지 못했어요. 다시 시도하거나 새 버전을 직접 열어 주세요.'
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

  const visible = !isFloatingRoute
    && snapshot !== null
    && !snapshot.dismissed
    && VISIBLE_STATUSES.has(snapshot.status)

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
  const showProgress = status === 'DOWNLOADING' || status === 'DOWNLOADED'
  const canDismiss = status === 'AVAILABLE' || status === 'ERROR'
  const isSingleAction = status === 'DOWNLOADING' || status === 'DOWNLOADED'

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
          <Image className="fo-update-poki" src={pokiImageFor(status)} alt="" width={116} height={116} />
          {versionLabel && <span className="fo-update-version">{versionLabel}</span>}
          <h2 id="fo-update-title">{titleFor(status)}</h2>
          <p id="fo-update-copy" className={status === 'ERROR' ? 'fo-update-copy is-error' : 'fo-update-copy'}>
            {bodyFor(status, snapshot.errorCode)}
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
            {status === 'AVAILABLE' && (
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
                다운로드 중...
              </button>
            )}

            {status === 'DOWNLOADED' && (
              <button className="fo-button fo-button-primary" type="button" onClick={() => { void updateApi.installUpdate() }}>
                지금 다시 시작
              </button>
            )}

            {status === 'ERROR' && (
              <>
                <button className="fo-button fo-button-ghost" type="button" onClick={() => { void updateApi.dismiss() }}>
                  나중에
                </button>
                <button className="fo-button fo-button-primary" type="button" onClick={handleRetry}>
                  다시 시도
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </dialog>
  )
}
