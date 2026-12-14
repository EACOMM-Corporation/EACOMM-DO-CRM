// Live workspace data: one Firestore listener per collection, scoped to what the signed-in
// user may read (admins see everything; sales reps see records assigned to them).
import { Timestamp, collection, onSnapshot, query, where } from 'firebase/firestore'
import { db } from '../firebase/config.js'

const OPEN_STAGES = ['Lead', 'Qualified', 'Proposal Sent']
/** Closed deals older than this are left out of the live board, to keep daily reads low. */
export const CLOSED_DEAL_DAYS = 60

/**
 * Starts the live listeners and returns a function that stops them all.
 * @param {{ isAdmin: boolean, uid: string, includeDeals?: boolean,
 *           onRecords: (name: string, records: Array<Object>) => void,
 *           onError: (name: string, error: Error) => void }} options
 *        includeDeals false leaves deals to subscribeToDeals (so a period change re-reads deals only).
 * @returns {() => void}
 */
export function subscribeToWorkspace({ isAdmin, uid, includeDeals = true, onRecords, onError }) {
  const scoped = scopedQuery(isAdmin, uid)
  const unsubscribers = []

  // Clients: the shared directory.
  const clients = collection(db, 'clients')
  let unsubscribeOwnedClients
  unsubscribers.push(onSnapshot(clients, snapshot => onRecords('clients', fromSnapshot(snapshot)), error => {
    // Older published rules still limit reps to the clients they created.
    if (!isAdmin && error.code === 'permission-denied') {
      unsubscribeOwnedClients = onSnapshot(query(clients, where('owner_uid', '==', uid)),
        snapshot => onRecords('clients', fromSnapshot(snapshot)), failure => onError('clients', failure))
    } else {
      onError('clients', error)
    }
  }))

  if (includeDeals) unsubscribers.push(subscribeToDeals({ isAdmin, uid, onRecords, onError }))

  // Milestones and invoices: everything the user may read (billing history must stay complete).
  for (const name of ['milestones', 'invoices']) {
    unsubscribers.push(onSnapshot(scoped(name), snapshot => onRecords(name, fromSnapshot(snapshot)), error => onError(name, error)))
  }
  if (isAdmin) {
    unsubscribers.push(onSnapshot(collection(db, 'users'), snapshot => onRecords('users', fromSnapshot(snapshot)), error => onError('users', error)))
  }

  return () => {
    unsubscribers.forEach(unsubscribe => unsubscribe())
    unsubscribeOwnedClients?.()
  }
}

const fromSnapshot = snapshot => snapshot.docs.map(record => ({ ...record.data(), id: record.id }))
/** A query on a collection, limited to the user's own records unless they are an admin. */
const scopedQuery = (isAdmin, uid) => (name, ...filters) => query(collection(db, name), ...(isAdmin ? [] : [where('assigned_to', '==', uid)]), ...filters)

/**
 * Deals: every open deal, plus closed deals since `closedSince` (epoch ms; null loads every
 * closed deal). By default, the last 60 days (the blueprint's Kanban cap); the dashboards pass
 * an earlier date for Year-to-Date or All time. Two listeners, merged, so neither half waits on
 * the other. Returns a function that stops both.
 * @param {{ isAdmin: boolean, uid: string, closedSince?: number|null,
 *           onRecords: (name: string, records: Array<Object>) => void,
 *           onError: (name: string, error: Error) => void }} options
 * @returns {() => void}
 */
export function subscribeToDeals({ isAdmin, uid, closedSince = Date.now() - CLOSED_DEAL_DAYS * 24 * 60 * 60 * 1000, onRecords, onError }) {
  const scoped = scopedQuery(isAdmin, uid)
  const parts = { open: null, closed: null }
  const emit = () => {
    if (!parts.open || !parts.closed) return
    const merged = new Map([...parts.open, ...parts.closed].map(deal => [deal.id, deal]))
    onRecords('deals', [...merged.values()])
  }
  const closedFilter = closedSince === null
    ? where('stage', 'in', ['Closed Won', 'Closed Lost'])
    : where('closed_at', '>=', Timestamp.fromMillis(closedSince))
  const stops = [
    onSnapshot(scoped('deals', where('stage', 'in', OPEN_STAGES)), snapshot => { parts.open = fromSnapshot(snapshot); emit() }, error => onError('deals', error)),
    onSnapshot(scoped('deals', closedFilter), snapshot => { parts.closed = fromSnapshot(snapshot); emit() }, error => onError('deals', error)),
  ]
  return () => stops.forEach(stop => stop())
}
