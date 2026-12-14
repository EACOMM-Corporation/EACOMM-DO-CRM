// Workspace analytics panel (UI component) on the Reports page: switch between Sales pipeline,
// Billing and Follow-ups figures (from workspaceAnalytics.js), with an optional short summary
// written by the browser's built-in on-device AI (Summarizer API) when the browser has one.
// Exports the WorkspaceAnalytics component.
import { useEffect, useId, useRef, useState } from 'react'
import { formatWinRate, recordsStatus } from './workspaceAnalytics.js'
import styles from './WorkspaceAnalytics.module.css'

const topics = {
  pipeline: { label: 'Sales pipeline', collections: ['deals'] },
  billing: { label: 'Billing', collections: ['deals', 'invoices'] },
  followUps: { label: 'Follow-ups', collections: ['deals', 'invoices', 'milestones'] },
}

const summaryOptions = {
  type: 'tldr',
  format: 'plain-text',
  length: 'short',
  expectedInputLanguages: ['en'],
  expectedContextLanguages: ['en'],
  outputLanguage: 'en',
  sharedContext: 'Summarize the supplied CRM figures in English. Keep counts and amounts accurate. Use only the supplied facts.',
}

/** The [label, value] rows shown for one topic ('pipeline', 'billing' or 'followUps'). */
function topicFacts(topic, analytics, money) {
  const { pipeline, billing, followUps } = analytics
  switch (topic) {
    case 'pipeline':
      return [
        ['Open deals', pipeline.openCount],
        ['Open pipeline value', money(pipeline.openValue)],
        ['Deals won', pipeline.wonCount],
        ['Deals lost', pipeline.lostCount],
        ['Closed-deal win rate', formatWinRate(pipeline.winRate)],
      ]
    case 'billing':
      return [
        ['Collected revenue', money(billing.paidValue)],
        ['Outstanding', money(billing.outstanding)],
        ['Delayed amount', money(billing.overdueValue)],
        ['Delayed billing statements', billing.overdueCount],
      ]
    case 'followUps':
      return [
        ['Deals closing in the next 7 days', followUps.closingSoon],
        ['Milestones ready to bill', followUps.readyMilestones],
        ['Delayed billing statements', billing.overdueCount],
      ]
    default:
      return []
  }
}

/**
 * "Generate AI summary" button that asks the browser's on-device Summarizer to restate the figures in
 * `source` (plain text). Nothing leaves the device; shows a message when the API is missing.
 */
function AiSummary({ source }) {
  const pending = useRef(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [summary, setSummary] = useState('')

  useEffect(() => () => pending.current?.abort(), [])

  async function generateSummary() {
    if (pending.current) return
    const controller = new AbortController()
    const { signal } = controller
    pending.current = controller
    setBusy(true)
    setSummary('')
    setMessage('Checking on-device AI…')

    let session
    try {
      const summarizer = globalThis.Summarizer
      const availability = await summarizer?.availability(summaryOptions)
      if (signal.aborted) return
      if (!availability || availability === 'unavailable') {
        setMessage('On-device AI is unavailable in this browser. The figures above are ready to use.')
        return
      }

      setMessage(availability === 'available' ? 'Preparing the summary…' : 'Downloading the browser’s AI model…')
      session = await summarizer.create({
        ...summaryOptions,
        signal,
        monitor(target) {
          target.addEventListener('downloadprogress', event => {
            if (!signal.aborted) {
              setMessage(`Downloading the browser’s AI model… ${Math.round(event.loaded * 100)}%`)
            }
          }, { signal })
        },
      })
      if (signal.aborted) return
      setMessage('Writing the summary…')
      const result = (await session.summarize(source, { signal })).trim()
      if (!signal.aborted) {
        setSummary(result)
        setMessage(result ? '' : 'No summary was returned. You can try again.')
      }
    } catch {
      if (!signal.aborted) setMessage('The AI summary could not be generated. You can try again.')
    } finally {
      if (pending.current === controller) {
        pending.current = null
        if (!signal.aborted) setBusy(false)
      }
      session?.destroy()
      controller.abort()
    }
  }

  function cancel() {
    pending.current?.abort()
    pending.current = null
    setBusy(false)
    setMessage('Summary canceled.')
  }

  return (
    <>
      <div className={styles.actions}>
        {busy ? (
          <button className="outline" type="button" onClick={cancel}>Cancel summary</button>
        ) : (
          <button className="outline" type="button" onClick={generateSummary}>
            {summary ? 'Regenerate AI summary' : 'Generate AI summary'}
          </button>
        )}
      </div>
      <div className={styles.feedback} role="status">
        {message && <p className={styles.message}>{message}</p>}
        {summary && (
          <div className={styles.summary}>
            <h3>AI summary</h3>
            <p>{summary}</p>
          </div>
        )}
      </div>
    </>
  )
}

/**
 * Topic tabs with the matching figures and an AI summary.
 * @param {object} props
 * @param {ReturnType<typeof import('./workspaceAnalytics.js').buildWorkspaceAnalytics>} props.analytics
 * @param {string} [props.periodName]  The period the figures cover, shown in the heading.
 * @param {Record<string, 'loading'|'ready'|'error'>} props.sourceStates  Listener state per collection.
 * @param {(value: number) => string} props.formatMoney
 * @param {'pipeline'|'billing'|'followUps'} [props.initialTopic]
 * @param {boolean} [props.wide]  Wider layout for the Reports page.
 */
export default function WorkspaceAnalytics({ analytics, periodName, sourceStates, formatMoney, initialTopic = 'pipeline', wide = false }) {
  const headingId = useId()
  const [topic, setTopic] = useState(initialTopic)
  const facts = topicFacts(topic, analytics, formatMoney)
  const { label, collections } = topics[topic]
  const sourceStatus = recordsStatus(collections, sourceStates)
  const source = [
    `Current workspace figures for ${label}${periodName ? `, ${periodName}` : ''}.`,
    ...facts.map(([label, value]) => `${label}: ${value}.`),
  ].join('\n')

  return (
    <section className={`panel ${styles.panel}`} aria-labelledby={headingId}>
      <header><h2 id={headingId}>Analytics{periodName ? ` · ${periodName}` : ''}</h2></header>
      <div className={wide ? `${styles.content} ${styles.wide}` : styles.content}>
        <label className={`field ${styles.topic}`}>
          <span>Analysis topic</span>
          <select value={topic} onChange={event => setTopic(event.target.value)}>
            {Object.entries(topics).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {sourceStatus === 'ready' ? (
          <>
            <dl className={styles.facts}>
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <AiSummary key={source} source={source} />
          </>
        ) : (
          <p role="status" className={styles.message}>
            {sourceStatus === 'error' ? 'Analytics could not load the records for this topic.' : 'Loading workspace records…'}
          </p>
        )}
      </div>
    </section>
  )
}
