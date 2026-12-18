'use client'

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import Image from 'next/image'
import { reportRendererWarning } from '../../shared/lib/renderer-warning'
import './service-guide.css'

const GUIDE_SEEN_KEY = (userId: string) => `focuson.serviceGuideSeen:${userId}`

/** 계정별 사용법 온보딩 확인 여부를 읽는다. 저장소에 접근하지 못하면 미확인(false)으로 본다. */
export function hasSeenServiceGuide(userId: string): boolean {
  if (typeof window === 'undefined' || !userId) return false
  try {
    return window.localStorage.getItem(GUIDE_SEEN_KEY(userId)) === '1'
  } catch {
    reportRendererWarning('SERVICE_GUIDE_ACCESS_FAILED')
    return false
  }
}

/** 해당 계정이 사용법 온보딩을 확인했음을 기록한다. */
export function markServiceGuideSeen(userId: string): void {
  if (typeof window === 'undefined' || !userId) return
  try {
    window.localStorage.setItem(GUIDE_SEEN_KEY(userId), '1')
  } catch {
    reportRendererWarning('SERVICE_GUIDE_ACCESS_FAILED')
  }
}

type TourStep = {
  id: string
  tag: string
  stepLabel: string
  title: string
  body: string
  renderStage: () => ReactNode
}

function CalloutBadge({ cx, cy, label }: { cx: number; cy: number; label: string }) {
  const digits = label.trim().length
  const radius = 13
  const width = digits >= 2 ? Math.max(radius * 2, digits * 9 + 14) : radius * 2
  return (
    <g className="fo-tour-callout">
      {digits >= 2 ? (
        <rect x={cx - width / 2} y={cy - radius} width={width} height={radius * 2} rx={radius} />
      ) : (
        <circle cx={cx} cy={cy} r={radius} />
      )}
      <text x={cx} y={cy} dy="-0.06em" textAnchor="middle" dominantBaseline="central">
        {label}
      </text>
    </g>
  )
}

function StepOneStage() {
  return (
    <div className="fo-tour-scene fo-tour-scene-1">
      <div className="fo-tour-card fo-tour-setup-card">
        <div className="fo-tour-card-head">
          <span className="fo-tour-card-title">할 일 고르기</span>
          <span className="fo-tour-pill-subtle">최대 3개</span>
        </div>
        <div className="fo-tour-goal-list">
          <div className="fo-tour-goal-row is-selected">
            <span className="fo-tour-dot is-gold" />
            <span className="fo-tour-goal-text">자료구조 정리</span>
            <span className="fo-tour-check">✓</span>
          </div>
          <div className="fo-tour-goal-row">
            <span className="fo-tour-dot" />
            <span className="fo-tour-goal-text">알고리즘 문제 풀기</span>
          </div>
        </div>
        <div className="fo-tour-chips">
          <span className="fo-tour-chip">30분</span>
          <span className="fo-tour-chip is-active">1시간</span>
          <span className="fo-tour-chip">2시간</span>
        </div>
      </div>

      <div className="fo-tour-start-col">
        <div className="fo-tour-poki-wrap">
          <Image
            src="/design/poki-main-planning.webp"
            alt=""
            width={112}
            height={112}
            className="fo-tour-poki"
            priority
          />
        </div>
        <span className="fo-tour-mini-cta">집중 시작하기 →</span>
      </div>

      <svg className="fo-tour-overlay" viewBox="0 0 600 240" aria-hidden="true">
        <defs>
          <marker
            id="fo-tour-arrowhead-1"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto-start-reverse"
          >
            <path d="M 1 1.5 L 8.5 5 L 1 8.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
        </defs>
        <ellipse className="fo-tour-ring-glow" cx="198" cy="120" rx="176" ry="90" transform="rotate(-1.2 198 120)" />
        <ellipse className="fo-tour-ring" cx="198" cy="120" rx="176" ry="90" transform="rotate(-1.2 198 120)" />
        <path
          className="fo-tour-arrow"
          d="M 362 152 C 386 168, 404 184, 428 190"
          markerEnd="url(#fo-tour-arrowhead-1)"
        />
        <CalloutBadge cx={38} cy={40} label="1" />
        <CalloutBadge cx={412} cy={160} label="2" />
      </svg>
    </div>
  )
}

function StepTwoStage() {
  return (
    <div className="fo-tour-scene fo-tour-scene-2">
      <div className="fo-tour-focus-col">
        <div className="fo-tour-active-goal">
          <span className="fo-tour-dot is-gold" />
          <span>자료구조 정리</span>
        </div>
        <div className="fo-tour-timer-card">
          <span className="fo-tour-timer-ring" />
          <div className="fo-tour-timer-copy">
            <strong>42:18</strong>
            <small>집중 시간 기록 중</small>
          </div>
        </div>
        <div className="fo-tour-distract-bar">
          <span className="fo-tour-dot is-warn" />
          <span>영상 플랫폼 · 목표와 다른 화면</span>
        </div>
      </div>

      <div className="fo-tour-float-card">
        <span className="fo-tour-speech">잠깐, 목표로 돌아갈까요?</span>
        <Image
          src="/design/poki-sign-normal.webp"
          alt=""
          width={98}
          height={98}
          className="fo-tour-poki"
        />
        <span className="fo-tour-privacy-pill">화면 · 영상 저장 안 함</span>
      </div>

      <svg className="fo-tour-overlay" viewBox="0 0 600 240" aria-hidden="true">
        <defs>
          <marker
            id="fo-tour-arrowhead-2"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto-start-reverse"
          >
            <path d="M 1 1.5 L 8.5 5 L 1 8.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
        </defs>
        <ellipse className="fo-tour-ring-glow" cx="464" cy="122" rx="116" ry="94" transform="rotate(1.5 464 122)" />
        <ellipse className="fo-tour-ring" cx="464" cy="122" rx="116" ry="94" transform="rotate(1.5 464 122)" />
        <path
          className="fo-tour-arrow"
          d="M 380 56 C 330 22, 268 22, 214 42"
          markerEnd="url(#fo-tour-arrowhead-2)"
        />
        <CalloutBadge cx={560} cy={44} label="1" />
        <CalloutBadge cx={298} cy={28} label="2" />
      </svg>
    </div>
  )
}

function StepThreeStage() {
  return (
    <div className="fo-tour-scene fo-tour-scene-3">
      <div className="fo-tour-celebrate-col">
        <div className="fo-tour-poki-wrap">
          <Image
            src="/design/poki-celebrate.webp"
            alt=""
            width={108}
            height={108}
            className="fo-tour-poki"
          />
        </div>
        <span className="fo-tour-pill-warm">50분 집중 완료</span>
      </div>

      <div className="fo-tour-wrapup-col">
        <div className="fo-tour-card fo-tour-wrapup-card">
          <div className="fo-tour-wrapup-row">
            <span className="fo-tour-goal-text">자료구조 정리</span>
            <span className="fo-tour-done-pill">다 했어요 ✓</span>
          </div>
          <div className="fo-tour-ratings">
            <span className="fo-tour-rating is-selected">😊 좋았어</span>
            <span className="fo-tour-rating">😐 그럭저럭</span>
            <span className="fo-tour-rating">😞 별로였어</span>
          </div>
        </div>

        <div className="fo-tour-mini-timeline">
          <div className="fo-tour-mini-timeline-head">
            <span>오늘의 집중 흐름</span>
            <strong>집중률 88%</strong>
          </div>
          <div className="fo-tour-flow-bar">
            <span className="is-focus" style={{ width: '46%' }} />
            <span className="is-other" style={{ width: '12%' }} />
            <span className="is-focus" style={{ width: '42%' }} />
          </div>
        </div>
      </div>

      <svg className="fo-tour-overlay" viewBox="0 0 600 240" aria-hidden="true">
        <defs>
          <marker
            id="fo-tour-arrowhead-3"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto-start-reverse"
          >
            <path d="M 1 1.5 L 8.5 5 L 1 8.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
        </defs>
        <ellipse className="fo-tour-ring-glow" cx="372" cy="88" rx="198" ry="64" transform="rotate(-1 372 88)" />
        <ellipse className="fo-tour-ring" cx="372" cy="88" rx="198" ry="64" transform="rotate(-1 372 88)" />
        <path
          className="fo-tour-arrow"
          d="M 218 138 C 196 164, 206 188, 240 194"
          markerEnd="url(#fo-tour-arrowhead-3)"
        />
        <CalloutBadge cx={554} cy={38} label="1" />
        <CalloutBadge cx={194} cy={176} label="2" />
      </svg>
    </div>
  )
}

function StepFourStage() {
  return (
    <div className="fo-tour-scene fo-tour-scene-4">
      <div className="fo-tour-card fo-tour-report-card">
        <div className="fo-tour-tooltip">
          <strong>14:20 · 목표 활동</strong>
          <span>포키 알림 후 바로 복귀</span>
        </div>
        <div className="fo-tour-flow-band">
          <div className="fo-tour-flow-bar is-tall">
            <span className="is-focus" style={{ width: '38%' }} />
            <span className="is-other" style={{ width: '16%' }} />
            <span className="is-focus" style={{ width: '46%' }} />
          </div>
          <span className="fo-tour-poki-pin" />
        </div>
        <div className="fo-tour-legend">
          <span><i className="is-focus" />목표 활동</span>
          <span><i className="is-other" />다른 활동</span>
          <span><i className="is-pin" />포키 알림</span>
        </div>
      </div>

      <div className="fo-tour-card fo-tour-note-card">
        <div className="fo-tour-note-head">
          <div>
            <span className="fo-tour-pill-warm">학습 노트</span>
            <strong>핵심 개념 정리</strong>
          </div>
          <Image
            src="/design/poki-writing.webp"
            alt=""
            width={68}
            height={68}
            className="fo-tour-poki fo-tour-poki-sm"
          />
        </div>
        <div className="fo-tour-concept-chips">
          <span>이진 탐색</span>
          <span>시간복잡도 O(log n)</span>
          <span>경계 조건</span>
        </div>
        <p className="fo-tour-next-todo">다음 할 일 · 정렬 알고리즘 복습</p>
      </div>

      <svg className="fo-tour-overlay" viewBox="0 0 600 240" aria-hidden="true">
        <defs>
          <marker
            id="fo-tour-arrowhead-4"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto-start-reverse"
          >
            <path d="M 1 1.5 L 8.5 5 L 1 8.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
        </defs>
        <ellipse className="fo-tour-ring-glow" cx="174" cy="122" rx="154" ry="88" transform="rotate(-1.2 174 122)" />
        <ellipse className="fo-tour-ring" cx="174" cy="122" rx="154" ry="88" transform="rotate(-1.2 174 122)" />
        <path
          className="fo-tour-arrow"
          d="M 308 158 C 330 172, 346 168, 366 150"
          markerEnd="url(#fo-tour-arrowhead-4)"
        />
        <CalloutBadge cx={36} cy={42} label="1" />
        <CalloutBadge cx={338} cy={176} label="2" />
      </svg>
    </div>
  )
}

const STEPS: readonly TourStep[] = [
  {
    id: 'start',
    tag: '집중 시작',
    stepLabel: '1단계: 집중 시작',
    title: '목표와 시간을 정해 바로 시작해요',
    body: '할 일을 최대 3개까지 고르고 집중 시간을 정하면 타이머가 시작돼요. 방금 했던 목표는 홈에서 한 번에 다시 시작할 수 있어요.',
    renderStage: () => <StepOneStage />,
  },
  {
    id: 'monitor',
    tag: '실시간 분석 · 포키 알림',
    stepLabel: '2단계: 실시간 분석 · 포키 알림',
    title: '흐트러질 때 포키가 살며시 알려 드려요',
    body: '목표와 다른 화면이 이어지면 설정한 세기에 맞춰 포키가 팻말을 들고 알려 드려요. 화면 원본과 카메라 영상은 저장하지 않아요.',
    renderStage: () => <StepTwoStage />,
  },
  {
    id: 'wrapup',
    tag: '세션 종료 · 인라인 마무리',
    stepLabel: '3단계: 세션 종료 · 인라인 마무리',
    title: '끝나자마자 한 화면에서 마무리해요',
    body: '집중을 마치면 여러 화면을 거치지 않고 결과 화면에서 끝낸 할 일 체크와 한 줄 회고까지 한 번에 남길 수 있어요.',
    renderStage: () => <StepThreeStage />,
  },
  {
    id: 'report',
    tag: '집중 리포트 · 학습 노트',
    stepLabel: '4단계: 학습 리포트',
    title: '집중 흐름과 학습 노트로 돌아봐요',
    body: '시간대별 집중 흐름과 포키 알림 지점을 한눈에 보고, AI가 정리한 핵심 개념과 다음 할 일을 학습 노트에서 복습해요.',
    renderStage: () => <StepFourStage />,
  },
]

function isOutsideDialog(event: PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement): boolean {
  const rect = dialog.getBoundingClientRect()
  return (
    event.clientX < rect.left
    || event.clientX > rect.right
    || event.clientY < rect.top
    || event.clientY > rect.bottom
  )
}

export function ServiceGuideModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const pressedOutsideRef = useRef(false)
  const [step, setStep] = useState(0)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      queueMicrotask(() => setStep(0))
      if (!dialog.open) dialog.showModal()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [open])

  const requestClose = useCallback(() => {
    dialogRef.current?.close()
  }, [])

  const handleClose = useCallback(() => {
    if (dialogRef.current) dialogRef.current.returnValue = ''
    pressedOutsideRef.current = false
    onClose()
  }, [onClose])

  const handlePointerDown = useCallback((event: PointerEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (!dialog || !dialog.open) {
      pressedOutsideRef.current = false
      return
    }
    pressedOutsideRef.current = isOutsideDialog(event, dialog)
  }, [])

  const handlePointerUp = useCallback((event: PointerEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    const wasOutside = pressedOutsideRef.current
    pressedOutsideRef.current = false
    if (!dialog || !dialog.open) return
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) return
    if (wasOutside && isOutsideDialog(event, dialog)) dialog.close()
  }, [])

  const handleKeyDown = useCallback((event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target as HTMLElement | null
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
      return
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      setStep((prev) => Math.min(STEPS.length - 1, prev + 1))
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setStep((prev) => Math.max(0, prev - 1))
    }
  }, [])

  const current = STEPS[step] ?? STEPS[0]
  const isFirst = step === 0
  const isLast = step === STEPS.length - 1

  return (
    <dialog
      className="fo-tour-dialog"
      ref={dialogRef}
      aria-labelledby="fo-tour-title"
      aria-describedby="fo-tour-body"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={handleClose}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onKeyDown={handleKeyDown}
    >
      <div className="fo-tour-header">
        <div className="fo-tour-meta">
          <span className="fo-tour-counter">{step + 1} / {STEPS.length}</span>
          <span className="fo-tour-tag">{current.tag}</span>
        </div>

        <nav className="fo-tour-dots" aria-label="사용법 단계">
          {STEPS.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className={index === step ? 'fo-tour-dot-btn is-active' : 'fo-tour-dot-btn'}
              aria-label={item.stepLabel}
              aria-current={index === step ? 'step' : undefined}
              onClick={() => setStep(index)}
            />
          ))}
        </nav>

        <button
          type="button"
          className="fo-tour-close"
          aria-label="사용법 안내 닫기"
          onClick={requestClose}
        >
          ✕
        </button>
      </div>

      <div className="fo-tour-stage" key={current.id} aria-hidden="true">
        {current.renderStage()}
      </div>

      <div className="fo-tour-copy">
        <h1 id="fo-tour-title">{current.title}</h1>
        <p id="fo-tour-body">{current.body}</p>
      </div>

      <div className="fo-tour-footer">
        <div className="fo-tour-footer-left">
          {!isLast && (
            <button type="button" className="fo-text-button fo-tour-skip" onClick={requestClose}>
              건너뛰기
            </button>
          )}
        </div>

        <div className="fo-tour-footer-right">
          {!isFirst && (
            <button
              type="button"
              className="fo-button fo-button-ghost fo-tour-nav-btn"
              onClick={() => setStep((prev) => Math.max(0, prev - 1))}
            >
              이전
            </button>
          )}
          {isLast ? (
            <button
              type="button"
              className="fo-button fo-button-primary fo-tour-nav-btn"
              autoFocus
              onClick={requestClose}
            >
              FocusOn 시작하기
            </button>
          ) : (
            <button
              type="button"
              className="fo-button fo-button-primary fo-tour-nav-btn"
              autoFocus
              onClick={() => setStep((prev) => Math.min(STEPS.length - 1, prev + 1))}
            >
              다음 <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      </div>
    </dialog>
  )
}
