// Sales pipeline writes, plus each deal's activity log (notes and stage changes).
import { addDoc, collection, doc, onSnapshot, orderBy, query, serverTimestamp, writeBatch } from 'firebase/firestore'
import { db } from '../firebase/config.js'

/** @typedef {import('../types.js').Deal} Deal */
/** @typedef {import('../types.js').DealStage} DealStage */

/**
 * Listens to one deal, for opening a contract older than the deals the dashboard loads.
 * onDeal gets the deal, or null if it no longer exists. Returns the function that stops listening.
 * @param {string} id
 * @param {(deal: (Deal & { id: string }) | null) => void} onDeal
 * @param {(error: Error) => void} onError
 */
export function watchDeal(id, onDeal, onError) {
  return onSnapshot(doc(db, 'deals', id), snapshot => onDeal(snapshot.exists() ? { ...snapshot.data(), id: snapshot.id } : null), onError)
}

/** Pipeline stages in board order. */
export const STAGES = ['Lead', 'Qualified', 'Proposal Sent', 'Closed Won', 'Closed Lost']
const CLOSED = ['Closed Won', 'Closed Lost']
/** Longest activity note allowed (the security rules enforce the same limit). */
export const MAX_NOTE_LENGTH = 2000

/**
 * closed_at for a deal entering `stage`: stamped the first time it closes, kept while it
 * stays in that closed stage, and cleared when it is reopened.
 * @param {DealStage} stage
 * @param {Deal} [existing]
 */
export function stageClosedAt(stage, existing) {
  if (!CLOSED.includes(stage)) return null
  return existing?.stage === stage && existing?.closed_at ? existing.closed_at : serverTimestamp()
}

/**
 * Stage transition rules. Returns why a move is not allowed, or '' when it is.
 * - A won deal that already has milestones stays Closed Won (its billing depends on it).
 * - A deal needs a value above zero to be marked Closed Won.
 * @param {Deal} deal
 * @param {DealStage} stage
 * @param {{ milestoneCount?: number }} [context]
 */
export function stageMoveProblem(deal, stage, { milestoneCount = 0 } = {}) {
  if (!STAGES.includes(stage)) return 'Choose a valid stage.'
  if (deal.stage === 'Closed Won' && stage !== 'Closed Won' && milestoneCount > 0) {
    return `${deal.title || 'This deal'} has milestone payments, so it stays Closed Won.`
  }
  if (stage === 'Closed Won' && !(Number(deal.value) > 0)) return 'Enter the deal value before marking it Closed Won.'
  return ''
}

const activityRef = dealId => collection(db, 'deals', dealId, 'activity')
const stageEntry = (from, to, author) => ({
  type: 'stage', text: `Moved from ${from || 'no stage'} to ${to}`, from: from || '', to,
  author_uid: author.uid, author_name: author.name || '', created_at: serverTimestamp(),
})

/**
 * Creates or updates a deal from form values (validation happens in the form).
 * A stage change on edit is written to the activity log in the same batch.
 * @param {{ id?: string, existing?: Deal, data: Omit<Deal, 'closed_at' | 'created_at' | 'updated_at'>, author: { uid: string, name?: string } }} input
 */
export async function saveDeal({ id, existing, data, author }) {
  const record = { ...data, closed_at: stageClosedAt(data.stage, existing), updated_at: serverTimestamp() }
  if (id) {
    const batch = writeBatch(db)
    batch.update(doc(db, 'deals', id), record)
    if (author && existing && existing.stage !== data.stage) batch.set(doc(activityRef(id)), stageEntry(existing.stage, data.stage, author))
    await batch.commit()
    return id
  }
  const ref = await addDoc(collection(db, 'deals'), { ...record, created_at: serverTimestamp() })
  return ref.id
}

/**
 * Puts a deal back to the stage, probability, and closed date it had before a move (Undo).
 * @param {Deal & { id: string }} previous  the deal as it was before the move
 * @param {DealStage} [movedTo]
 * @param {{ uid: string, name?: string }} [author]
 */
export async function restoreStage(previous, movedTo, author) {
  const batch = writeBatch(db)
  batch.update(doc(db, 'deals', previous.id), {
    stage: previous.stage,
    probability: previous.probability ?? 20,
    closed_at: previous.closed_at ?? null,
    updated_at: serverTimestamp(),
  })
  if (author && movedTo) batch.set(doc(activityRef(previous.id)), stageEntry(movedTo, previous.stage, author))
  await batch.commit()
}

/**
 * Moves a deal to another stage, as when it is dragged on the board. Closing sets the
 * probability to 100% (won) or 0% (lost); other stages keep the deal's probability.
 * The move and its activity entry are written together.
 * @param {Deal & { id: string }} deal
 * @param {DealStage} stage
 * @param {{ uid: string, name?: string }} [author]
 */
export async function moveDeal(deal, stage, author) {
  const probability = stage === 'Closed Won' ? 100 : stage === 'Closed Lost' ? 0 : (deal.probability ?? 20)
  const batch = writeBatch(db)
  batch.update(doc(db, 'deals', deal.id), {
    stage,
    probability,
    closed_at: stageClosedAt(stage, deal),
    updated_at: serverTimestamp(),
  })
  if (author) batch.set(doc(activityRef(deal.id)), stageEntry(deal.stage, stage, author))
  await batch.commit()
}

/**
 * Adds a note to a deal's activity log. Notes cannot be edited or deleted afterwards.
 * @param {string} dealId
 * @param {string} text
 * @param {{ uid: string, name?: string }} author
 */
export async function addNote(dealId, text, author) {
  const note = String(text ?? '').trim()
  if (!note) throw new Error('Write a note first.')
  if (note.length > MAX_NOTE_LENGTH) throw new Error(`Notes can be up to ${MAX_NOTE_LENGTH} characters.`)
  await addDoc(activityRef(dealId), { type: 'note', text: note, author_uid: author.uid, author_name: author.name || '', created_at: serverTimestamp() })
}

/**
 * Listens to one deal's activity, newest first. Only runs while the deal is open.
 * @returns {() => void} stops listening
 */
export function watchActivity(dealId, onEntries, onError) {
  return onSnapshot(query(activityRef(dealId), orderBy('created_at', 'desc')),
    snapshot => onEntries(snapshot.docs.map(entry => ({ ...entry.data({ serverTimestamps: 'estimate' }), id: entry.id }))),
    onError)
}
