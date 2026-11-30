'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import type { PatternRange, PatternReport } from '../../electron/shared/report-patterns.cjs'
import { dashboardApi, type ApiResult } from '../../shared/api/dashboard-api'
import { LoadError } from '../../shared/ui/SettingsShell'
import './record-patterns.css'

const RANGES = [7, 30] as const
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']
// 파서가 서버 7개 시간대를 합친 4칸(report-patterns.cts `BAND_OF_SLOT`)
const SLOTS = [['새벽', '0–6시'], ['오전', '6–12시'], ['오후', '12–18시'], ['저녁', '18–24시']]
const tone = (rate: number) => rate < 60 ? 1 : rate < 75 ? 2 : rate < 85 ? 3 : 4
const minutes = (ms: number) => Math.round(ms / 60_000)

export function RecordPatterns({ range, onRange }: { range: PatternRange; onRange: (range: PatternRange) => void }) {
  return <div className="fo-patterns">
    <div className="fo-pattern-range" role="group" aria-label="패턴 기간">
      {RANGES.map((days) => <button type="button" key={days} aria-pressed={range === days} onClick={() => onRange(days)}>최근 {days}일</button>)}
    </div>
    <PatternContent key={range} range={range} onRange={onRange} />
  </div>
}

function PatternContent({ range, onRange }: { range: PatternRange; onRange: (range: PatternRange) => void }) {
  const [result, setResult] = useState<ApiResult<PatternReport> | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    void dashboardApi.getPatterns(range).then((next) => { if (!cancelled) setResult(next) })
    return () => { cancelled = true }
  }, [range, attempt])

  if (!result) return <div className="fo-pattern-message" role="status">패턴을 불러오는 중이에요.</div>
  if (!result.success) {
    if (result.error.code === 'NOT_FOUND') return <div className="fo-pattern-message" role="status">이 환경에서는 아직 패턴을 볼 수 없어요.</div>
    return <LoadError code={result.error.code} what="패턴을" onRetry={() => { setResult(null); setAttempt((value) => value + 1) }} />
  }
  const data = result.data
  if (data.sessionCount < 3) return <div className="fo-pattern-message">
    <Image src="/design/poki-floating-sleepy-v7.png" alt="" width={112} height={112} />
    <h2>{range === 7 && data.sessionCount === 0 ? '최근 7일 동안 집중한 기록이 없어요' : '몇 번 더 집중하면 알려 드릴게요'}</h2>
    <p>이 기간에 집중 {data.sessionCount}번 · 3번부터 패턴이 보여요</p>
    {range === 7
      ? <button className="fo-small-btn" type="button" onClick={() => onRange(30)}>최근 30일 보기</button>
      : <Link className="fo-button fo-button-primary" href="/todo/">집중 시작하기</Link>}
  </div>

  return <>
    <PatternHeatmap slots={data.slots} />
    <div className={data.goalTypes.length ? 'fo-pattern-columns' : 'fo-pattern-columns fo-pattern-columns-single'}>
      {data.goalTypes.length > 0 && <section aria-labelledby="pattern-goals-heading">
        <h2 id="pattern-goals-heading">할 일 종류별 집중률</h2>
        <ul className="fo-pattern-goals">
          {data.goalTypes.slice(0, 5).map(({ label, rate, judgedMs }) => <li key={label}>
            <div><strong>{label}</strong><small>분석 {minutes(judgedMs)}분</small><b>{rate}%</b></div>
            <span className="fo-topic-track" aria-hidden="true"><i style={{ width: `${rate}%` }} /></span>
          </li>)}
        </ul>
        {data.goalTypes.length > 5 && <p>그 밖 {data.goalTypes.length - 5}개</p>}
      </section>}
      <FirstOffTask data={data} />
    </div>
  </>
}

function PatternHeatmap({ slots }: { slots: PatternReport['slots'] }) {
  const cells = new Map(slots.map(({ weekday, slot, rate }) => [`${weekday}/${slot}`, rate]))
  const ranked = [...slots].sort((a, b) => b.rate - a.rate || a.weekday - b.weekday || a.slot - b.slot)
  const best = ranked[0]
  const lowest = ranked.at(-1)
  const insights = best ? [{ label: '가장 잘 집중하는 때', item: best }] : []
  if (lowest && best && lowest.rate < best.rate) insights.push({ label: '가장 많이 흐트러지는 때', item: lowest })

  return <section aria-labelledby="pattern-heat-heading">
    <h2 id="pattern-heat-heading">요일·시간대별 집중률</h2>
    {insights.length > 0 && <ul className="fo-pattern-insights">
      {insights.map(({ label, item }) => <li key={label}>
        <b className="fo-pattern-cell" data-tone={tone(item.rate)}>{item.rate}%</b>
        <div><span>{label}</span><strong>{WEEKDAYS[item.weekday - 1]}요일 {SLOTS[item.slot][0]}</strong></div>
      </li>)}
    </ul>}
    <div className="fo-pattern-heat-scroll" role="region" aria-labelledby="pattern-heat-heading" tabIndex={0}>
      <table className="fo-pattern-heat">
        <thead><tr><th scope="col">요일</th>{SLOTS.map(([name, time]) => <th key={name} scope="col">{name}<small>{time}</small></th>)}</tr></thead>
        <tbody>{WEEKDAYS.map((day, row) => <tr key={day}>
          <th scope="row" aria-label={`${day}요일`}>{day}</th>
          {SLOTS.map(([name], slot) => {
            const rate = cells.get(`${row + 1}/${slot}`)
            return <td key={name}><span className="fo-pattern-cell" data-tone={rate === undefined ? undefined : tone(rate)}>
              {rate === undefined ? <><span aria-hidden="true">–</span><span className="fo-pattern-sr">기록 부족</span></> : `${rate}%`}
            </span></td>
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <p className="fo-pattern-caption">– 분석 30분 미만</p>
  </section>
}

function FirstOffTask({ data }: { data: PatternReport }) {
  const { firstOffTaskMs: samples, firstOffTaskMedianMs: median, previousFirstOffTaskMedianMs: previous, reminder } = data
  const difference = median === null || previous === null ? null : minutes(median) - minutes(previous)
  const max = Math.max(35 * 60_000, ...samples.map((sample) => sample ?? 0))
  // 아주 짧은 값도 4%는 보이게 한다. 중간값 선은 막대 끝에 닿게 같은 식을 쓰고, 바닥에 가까우면(8% 이하) 바닥선에 붙여 막대 아래끝과 맞춘다.
  const height = (ms: number) => Math.max((ms / max) * 100, 4)
  const lineBottom = median !== null && (median / max) * 100 > 8 ? `calc(${height(median)}% - 1px)` : '0px'
  const chartLabel = samples.map((sample) => sample === null ? '이탈 없음' : `${minutes(sample)}분`).join(', ')

  return <section aria-labelledby="pattern-first-heading">
    <h2 id="pattern-first-heading">처음 흐트러지는 시점</h2>
    {median === null ? <p>아직 첫 이탈 시점을 계산할 기록이 없어요.</p> : <>
      <div className="fo-pattern-first">
        <strong>{minutes(median)}<small>분째</small></strong>
        {difference !== null && <span>{difference === 0 ? '이전 기간과 같아요'
          : `이전 기간보다 ${Math.abs(difference)}분 ${difference > 0 ? '늦어졌어요' : '빨라졌어요'}`}</span>}
      </div>
      <div className="fo-pattern-first-chart" role="img" aria-label={`오래된 순서부터 첫 이탈까지 ${chartLabel}, 중간값 ${minutes(median)}분`}>
        {samples.map((sample, index) => <span key={index} data-held={sample === null}
          style={{ height: `${height(sample ?? max)}%` }} />)}
        <i style={{ bottom: lineBottom }} />
      </div>
      <p className="fo-pattern-caption">최근 {samples.length}번 · 테두리만 있는 막대는 이탈 없음 · 점선은 중간값</p>
    </>}
    {reminder && <div className="fo-pattern-reminder">
      <span>{!reminder.enabled ? '미리 알림 꺼짐' : reminder.nextAtActiveMs === null ? '미리 알림 켜짐'
        : <>미리 알림 · 다음 집중 <b>{minutes(reminder.nextAtActiveMs)}분째</b></>}</span>
      <Link href="/settings/#focus">설정</Link>
    </div>}
  </section>
}
