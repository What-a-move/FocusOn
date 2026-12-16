'use client'

import { useEffect, useState, type CSSProperties } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import type { PatternRange, PatternReport } from '../../electron/shared/report-patterns.cjs'
import { dashboardApi, type ApiResult } from '../../shared/api/dashboard-api'
import { sessionApi } from '../../shared/api/session-api'
import { coreFocusSettings, settingsApi } from '../../shared/api/settings-api'
import { LoadError } from '../../shared/ui/SettingsShell'
import { SkelPack } from '../../shared/ui/Skeleton'
import { useSkeletonGate } from '../../shared/hooks/useSkeletonGate'
import './record-patterns.css'

const RANGES = [7, 30] as const
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']
const SLOTS = [['새벽', '0–6시'], ['아침', '6–9시'], ['오전', '9–12시'], ['점심', '12–15시'], ['오후', '15–18시'], ['저녁', '18–21시'], ['밤', '21–24시']]
const minutes = (ms: number) => Math.round(ms / 60_000)

export function RecordPatterns({ range, onRange }: { range: PatternRange; onRange: (range: PatternRange) => void }) {
  const [response, setResponse] = useState<{ range: PatternRange; result: ApiResult<PatternReport> } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const result = response?.range === range ? response.result : null
  const data = result?.success ? result.data : null
  // 범위를 바꾸면 이전 범위 결과는 response.range가 달라 쓰지 않는다(다른 범위 값을 새 범위 것처럼 보이지 않게). 새 값이 올 때까지 자리만 둔다.
  const showSkeleton = useSkeletonGate(!result)
  const skeleton = !result || (showSkeleton && result.success)
  const best = data?.slots.reduce<PatternReport['slots'][number] | undefined>(
    (top, slot) => !top || slot.rate > top.rate ? slot : top, undefined)

  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (!active) return
      void dashboardApi.getPatterns(range).then((next) => {
        if (active) setResponse({ range, result: next })
      })
    })
    return () => { active = false }
  }, [range, attempt])

  async function saveReminder(enabled: boolean) {
    if (!data?.reminder || saving) return
    setSaving(true)
    setSaveFailed(false)
    // 설정 읽기가 실패하면 기본값으로 저장하지 않는다.
    const current = await sessionApi.getFocusSettings()
    if (current.success) {
      const saved = await settingsApi.saveFocusSettings({ ...coreFocusSettings(current.data), preDistractionReminderEnabled: enabled })
      if (saved.success) {
        const confirmed = saved.data.preDistractionReminderEnabled ?? enabled
        const refreshed = await dashboardApi.getPatterns(range)
        const reminder = refreshed.success ? refreshed.data.reminder : null
        setResponse({ range, result: { success: true, data: {
          ...data,
          reminder: { enabled: confirmed, nextAtActiveMs: confirmed ? reminder?.nextAtActiveMs ?? null : null },
        } } })
        setSaving(false)
        return
      }
    }
    setSaving(false)
    setSaveFailed(true)
  }

  function select(days: PatternRange) {
    if (days === range) return
    setSaveFailed(false)
    onRange(days)
  }

  return <div className="fo-patterns">
    <div className="fo-pattern-top">
      {data && data.sessionCount >= 3 && <div className="fo-pattern-hero">
        <Image src="/design/poki-writing.webp" alt="" width={112} height={112} />
        <div>
          {best && <p className="fo-pattern-bubble">{WEEKDAYS[best.weekday - 1]}요일 {SLOTS[best.slot][0]}에 제일 잘 집중해!</p>}
          <p className="fo-pattern-meta">최근 {range}일 · {data.sessionCount}번 집중</p>
        </div>
      </div>}
      <div className="fo-pattern-range" role="group" aria-label="패턴 기간">
        {RANGES.map((days) => <button type="button" key={days} aria-pressed={range === days} disabled={saving}
          onClick={() => select(days)}>{days}일</button>)}
      </div>
    </div>
    {skeleton ? <SkelPack show={showSkeleton} text="패턴을 불러오고 있어요."><div className="fo-pattern-skeleton" aria-hidden="true"><i className="fo-skel" /><i className="fo-skel" /><i className="fo-skel" /></div></SkelPack>
      : !result.success ? result.error.code === 'NOT_FOUND'
        ? <div className="fo-pattern-message" role="status">이 환경에서는 아직 패턴을 볼 수 없어요.</div>
        : <LoadError code={result.error.code} what="패턴을" onRetry={() => { setResponse(null); setAttempt((value) => value + 1) }} />
      : result.data.sessionCount < 3 ? <div className="fo-pattern-message">
        <Image src="/design/poki-floating-sleepy-v7.webp" alt="" width={160} height={160} />
        <h2>{result.data.sessionCount === 0 ? `최근 ${range}일 동안 집중한 기록이 없어요` : '몇 번 더 집중하면 알려 드릴게요'}</h2>
        <p>이 기간에 집중 {result.data.sessionCount}번 · 3번부터 패턴이 보여요</p>
        {range === 7
          ? <button className="fo-text-button" type="button" onClick={() => select(30)}>최근 30일 보기</button>
          : <Link className="fo-button fo-button-primary" href="/todo/">집중 시작하기</Link>}
      </div> : <>
        <div className="fo-pattern-columns" data-single={!result.data.goalTypes.length}>
          <PatternHeatmap slots={result.data.slots} best={best} />
          {result.data.goalTypes.length > 0 && <section className="fo-pattern-card" aria-labelledby="pattern-goals">
            <h2 id="pattern-goals">무엇이 잘될까</h2>
            <ul className="fo-pattern-goals" aria-label="할 일 종류별 집중률">
              {result.data.goalTypes.slice(0, 5).map(({ label, rate }) => <li key={label}>
                <span title={label}>{label}</span><b>{rate}%</b>
                <span className="fo-pattern-track" aria-hidden="true"><i style={{ width: `${rate}%` }} /></span>
              </li>)}
            </ul>
          </section>}
        </div>
        <FirstOffTask data={result.data} saving={saving} saveFailed={saveFailed} onReminder={saveReminder} />
      </>}
  </div>
}

function PatternHeatmap({ slots, best }: { slots: PatternReport['slots']; best: PatternReport['slots'][number] | undefined }) {
  const cells = new Map(slots.map((cell) => [`${cell.weekday}/${cell.slot}`, cell]))

  return <section className="fo-pattern-card" aria-labelledby="pattern-heat">
    <h2 id="pattern-heat">언제 잘될까</h2>
    <table className="fo-pattern-heat" aria-label="요일과 시간대별 집중률">
      <thead><tr><td />{SLOTS.map(([name, time]) => <th key={name} scope="col" title={time}>{name}</th>)}</tr></thead>
      <tbody>{WEEKDAYS.map((day, row) => <tr key={day}>
        <th scope="row" aria-label={`${day}요일`}>{day}</th>
        {SLOTS.map(([name], slot) => {
          const cell = cells.get(`${row + 1}/${slot}`)
          const label = `${day}요일 ${name} · ${cell ? `집중 ${cell.rate}%` : '기록 없음'}`
          const strength = cell ? 8 + 88 * Math.min(1, Math.max(0, (cell.rate - 40) / 55)) : 0
          return <td key={name}><span className="fo-pattern-cell" role="img" tabIndex={0} aria-label={label}
            data-best={Boolean(cell && cell === best)} data-empty={!cell} style={{ '--strength': `${strength}%` } as CSSProperties}>
            <span aria-hidden="true">{label}</span>
          </span></td>
        })}
      </tr>)}</tbody>
    </table>
    <div className="fo-pattern-scale"><span>흐트러짐</span><i /><i /><i /><i /><span>잘 집중함</span><i className="fo-pattern-none" /><span>기록 없음</span></div>
  </section>
}

function FirstOffTask({ data, saving, saveFailed, onReminder }: {
  data: PatternReport; saving: boolean; saveFailed: boolean; onReminder: (enabled: boolean) => Promise<void>
}) {
  const { firstOffTaskMs, firstOffTaskMedianMs: median, previousFirstOffTaskMedianMs: previous, reminder } = data
  const difference = median === null || previous === null ? null : minutes(median) - minutes(previous)
  let bins = data.firstOffTaskHistogram
  if (!bins) {
    const counts = new Map<number, number>()
    for (const sample of firstOffTaskMs) {
      if (sample === null) continue
      const minute = minutes(sample)
      counts.set(minute, (counts.get(minute) ?? 0) + 1)
    }
    bins = Array.from(counts, ([minute, count]) => ({ minute, count })).sort((a, b) => a.minute - b.minute)
  }
  const alertMinute = reminder?.enabled && reminder.nextAtActiveMs !== null ? minutes(reminder.nextAtActiveMs) : null
  const end = Math.max(40, Math.ceil(Math.max(alertMinute ?? 0, bins.at(-1)?.minute ?? 0) / 20) * 20)
  const peak = bins.reduce((max, { count }) => Math.max(max, count), 1)
  const chartLabel = `첫 이탈 시점. ${bins.map(({ minute, count }) => `${minute}분째 ${count}번`).join(', ')}`

  return <section className="fo-pattern-card fo-pattern-first" aria-labelledby="pattern-first">
    <div className="fo-pattern-first-top">
      <div>
        <h2 id="pattern-first">집중 시작 후 처음 딴짓한 때</h2>
        {median === null ? <p>아직 첫 이탈 시점을 계산할 기록이 없어요.</p> : <p>보통 <b>{minutes(median)}분째</b>
          {difference !== null && (difference === 0 ? ' · 이전 기간과 같아요'
            : ` · 이전 기간보다 ${Math.abs(difference)}분 ${difference > 0 ? '늦어졌어요' : '빨라졌어요'}`)}</p>}
      </div>
      {reminder && <div className="fo-pattern-reminder">
        <label><input type="checkbox" role="switch" checked={reminder.enabled} disabled={saving}
          onChange={(event) => { void onReminder(event.currentTarget.checked) }} />그 전에 미리 알림</label>
        {saveFailed && <small role="alert">설정을 저장하지 못했어요.</small>}
      </div>}
    </div>
    {bins.length > 0 && <>
      <div className="fo-pattern-chart" role="img" aria-label={chartLabel}>
        {bins.map(({ minute, count }) => <i key={minute} data-peak={count === peak} title={`${minute}분째 · ${count}번`}
          style={{ left: `${minute / end * 100}%`, height: `${count / peak * 100}%`, width: `${Math.min(2, 85 / end)}%` }} />)}
        {alertMinute !== null && <span className="fo-pattern-marker" style={{ left: `${alertMinute / end * 100}%` }} title={`${alertMinute}분째에 포키가 미리 알려줘`} />}
      </div>
      <div className="fo-pattern-axis" aria-hidden="true"><span>시작</span><span>{end / 4}분</span><span>{end / 2}분</span><span>{end * .75}분</span><span>{end}분째</span></div>
      {alertMinute !== null && <p className="fo-pattern-alert-time">다음 집중 {alertMinute}분째 알림</p>}
    </>}
  </section>
}
