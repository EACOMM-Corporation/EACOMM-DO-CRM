// The signed-in application shell (UI component, rendered by App.jsx once a valid profile is
// loaded). Holds the sidebar and top bar, keeps live Firestore listeners for the workspace
// (services/workspace.js), and renders every page: Overview, Clients & Contacts, Sales
// Pipeline, Milestones, Billing Statements, Reports, Team (admins) and Account settings, plus
// the drawers and modals. All writes go through the services/ modules. Exports Dashboard.
import { Fragment,useEffect,useId,useLayoutEffect,useMemo,useRef,useState } from 'react'
import { DndContext, DragOverlay, PointerSensor, closestCenter, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { LayoutDashboard,Users,Kanban,Clock3,Receipt,ChartNoAxesCombined,Search, Pencil, Archive, ArchiveRestore, Ban, Contact, X,FileDown,ChevronDown,Check,Wallet,BriefcaseBusiness,CheckCircle2,CircleAlert,ListFilter,Settings,LogOut,UserCog,GripVertical,LayoutGrid,Rows3,Menu as MenuIcon } from 'lucide-react'
import DashboardOverview, { BillingChart } from './DashboardOverview.jsx'
import AccountSettings from './AccountSettings.jsx'
import NotificationBell from './NotificationBell.jsx'
import { attentionItems } from './attention.js'
import { calendarEvents } from './calendarEvents.js'
import CalendarButton from './CalendarButton.jsx'
import HelpMenu from './HelpMenu.jsx'
import ClientForm from './ClientForm.jsx'
import ClientRow from './ClientRow.jsx'
import ClientDrawer from './ClientDrawer.jsx'
import MilestoneScheduleForm from './MilestoneScheduleForm.jsx'
import StatementForm from './StatementForm.jsx'
import DealDrawer from './DealDrawer.jsx'
import StatementDrawer from './StatementDrawer.jsx'
import TeamPage from './TeamPage.jsx'
import WorkspaceAnalytics from './WorkspaceAnalytics.jsx'
import { buildWorkspaceAnalytics, formatWinRate, recordsStatus } from './workspaceAnalytics.js'
import { useWorkspaceDay } from './workspaceDates.js'
import { RateContext, useRate, useUsdRate } from './exchangeRate.js'
import { formatDate as date, invoiceAmount, manilaToday, money } from '../lib/format.js'
import { CURRENCIES, currencyOf, formatAmount, toPhp } from '../lib/currency.js'
import { STATEMENT_STATUSES, isOpenStatement, milestoneLabel, statementStatus } from '../lib/statements.js'
import * as billing from '../services/billing.js'
import * as clientService from '../services/clients.js'
import * as dealService from '../services/deals.js'
import { STAGES, stageMoveProblem } from '../services/deals.js'
import { EDITABLE_STATUSES, changeMilestoneStatus, createSchedule } from '../services/milestones.js'
import { CLOSED_DEAL_DAYS, subscribeToDeals, subscribeToWorkspace } from '../services/workspace.js'
import { closedDealsSince, dealInPeriod, periodLabel, periodStart, PERIODS, PIPELINE_PERIODS, statementInPeriod } from '../lib/period.js'
import { dealsReport, invoicesReport, reportCsv } from '../lib/reports.js'
import { buildReport } from '../lib/xlsx.js'
import { LOGO_FILE } from '../lib/company.js'
import { contactSearchText, contactsOf } from '../lib/contacts.js'
import { setArchived } from '../services/archive.js'
import { PageHeader, EmptyState, SkeletonRows, SkeletonBlock, DueChip, InitialsBadge, ConfirmDialog, Pager, Money, StatusPill, SortTh } from './ui.jsx'
import usePagination from './usePagination.js'
import useSort from './useSort.js'
import { scheduleProblems, shareOf, shareOfList } from '../lib/milestoneSchedule.js'

/* ---------- Navigation, constants and small helpers ---------- */

const nav=[['Overview',LayoutDashboard],['Clients & Contacts',Users],['Sales Pipeline',Kanban],['Milestones',Clock3],['Billing Statements',Receipt],['Reports',ChartNoAxesCombined],['Team',UserCog],['Account settings',Settings]]
const navGroups=[['Main menu',['Overview','Clients & Contacts','Sales Pipeline']],['Billing',['Milestones','Billing Statements','Reports']]]
const adminNavGroup=['Administration',['Team']]
const stages=STAGES
const reportTotalsCollections = ['deals', 'invoices']
const overviewCollections = ['clients', 'milestones', ...reportTotalsCollections]
// Trims every string value of a form's fields before saving.
const clean=(o)=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,typeof v==='string'?v.trim():v]))
const editableMilestoneStatuses = EDITABLE_STATUSES
const statementFilters = ['All', ...STATEMENT_STATUSES]
// The PHP view of each record, for totals and charts: USD amounts at the current rate, and a
// paid USD statement at the rate recorded when it was paid.
const phpDeal = (deal, rate) => (currencyOf(deal) === 'USD' ? { ...deal, value: toPhp(deal.value, 'USD', rate) } : deal)
const phpMilestone = (milestone, rate) => (currencyOf(milestone) === 'USD' ? { ...milestone, amount: toPhp(milestone.amount, 'USD', rate) } : milestone)
const phpStatement = (statement, rate) => {
 if (currencyOf(statement) !== 'USD') return statement
 const amount = Number.isFinite(statement.amount_php) ? statement.amount_php : toPhp(invoiceAmount(statement), 'USD', rate)
 return { ...statement, amount, total: amount }
}

const initialsOf = name => name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase()
/** The name to show for an account: the trimmed name, or "Admin" for unnamed/legacy admin accounts. */
function accountLabel(name, role) {
 const trimmed = String(name ?? '').trim()
 // The old shared administrator account was named after its office; show it as Admin.
 if (/^(?:BU\s+Polangui\s+)?CSD$/i.test(trimmed)) return 'Admin'
 return trimmed || (role === 'admin' ? 'Admin' : '')
}

/** A labelled form field wrapper. */
function Field({label,children}){return <label className="field"><span>{label}</span>{children}</label>}
/** A modal dialog with a title and close button; clicking the backdrop closes it. */
function Modal({title,onClose,children}){return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><section className="modal"><header><h3>{title}</h3><button className="icon-btn" onClick={onClose}><X size={18}/></button></header>{children}</section></div>}
const OPEN_STAGES = ['Lead', 'Qualified', 'Proposal Sent']

/* ---------- Sales Pipeline: board view (drag-and-drop columns) and sheet view (table) ---------- */

/** A deal card on the pipeline board; drag it to another stage column, or click it to open the deal. */
function DraggableDeal({ deal, today, onOpen, onMove }) {
 const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: deal.id })
 const owner = accountLabel(deal.assignee_name) || 'Unassigned'
 const probability = Math.min(100, Math.max(0, Number(deal.probability) || 0))
 return (
  <article ref={setNodeRef} {...listeners} {...attributes} className={'deal-card ' + (isDragging ? 'dragging' : '')}
   aria-label={`${deal.title}: open details`}
   onClick={() => onOpen(deal)} onKeyDown={event => { if (event.key === 'Enter') onOpen(deal) }}
   style={transform ? { transform: `translate3d(${transform.x}px,${transform.y}px,0)` } : undefined}>
   <b>{deal.title}</b>
   <small>{deal.client_name || 'No client linked'}</small>
   <strong><Money value={deal.value} record={deal} /></strong>
   <div className="deal-probability" title={`${probability}% probability`}>
    <span className="deal-probability-track"><span style={{ width: `${probability}%` }} /></span>
    <small>{probability}%</small>
   </div>
   <div className="deal-meta">
    <span className="deal-owner"><InitialsBadge name={owner} size={22} round />{owner}</span>
    {OPEN_STAGES.includes(deal.stage) && deal.expected_close
     ? <DueChip value={deal.expected_close} today={today} label="Closes" lateLabel="past close date" />
     : <small>{deal.expected_close ? `Close ${date(deal.expected_close)}` : 'No close date'}</small>}
   </div>
   {/* Touch screens: move without dragging. Editing is in the deal's details. */}
   <div className="deal-card-actions" onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
    <select className="deal-move" aria-label={`Move ${deal.title} to another stage`} value="" onChange={e => e.target.value && onMove(deal.id, e.target.value)}>
     <option value="">Move to…</option>
     {stages.filter(s => s !== deal.stage).map(s => <option key={s} value={s}>{s}</option>)}
    </select>
   </div>
  </article>
 )
}

/** One stage column on the board: a drop target listing its deals and their PHP total. */
function StageColumn({ stage, deals, today, onOpen, onMove, active }) {
 const { setNodeRef, isOver } = useDroppable({ id: stage })
 const { rate } = useRate()
 // Column totals in PHP, with USD deals at the current rate.
 const total = deals.reduce((sum, deal) => sum + toPhp(deal.value, currencyOf(deal), rate), 0)
 return (
  <section ref={setNodeRef} className={isOver ? 'stage-column drop-over' : 'stage-column'} data-stage={stage} data-active={active || undefined}>
   <header className="stage-heading">
    <div className="stage-heading-top"><b>{stage}</b><span aria-label={`${deals.length} ${deals.length === 1 ? 'deal' : 'deals'}`}>{deals.length}</span></div>
    <small className="stage-total"><span>Total value</span>{money(total)}</small>
   </header>
   <div className="stage-body">
    {deals.map(deal => <DraggableDeal key={deal.id} deal={deal} today={today} onOpen={onOpen} onMove={onMove} />)}
    {!deals.length && <div className="drop-hint">Drop deal here</div>}
   </div>
  </section>
 )
}

/** One deal as a draggable table row in the sheet view. */
function SheetDealRow({ deal, today, onEdit, onOpen, onMove }) {
 const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: deal.id })
 const owner = accountLabel(deal.assignee_name) || 'Unassigned'
 const probability = Math.min(100, Math.max(0, Number(deal.probability) || 0))
 return (
  <tr ref={setNodeRef} className="sheet-deal" data-dragging={isDragging || undefined} onClick={() => onOpen(deal)}>
   <td data-label="Deal" className="sheet-deal-name">
    <button type="button" className="sheet-grip" aria-label={`Drag ${deal.title} to another stage`} {...listeners} {...attributes} onClick={e => e.stopPropagation()}><GripVertical size={15} aria-hidden="true" /></button>
    <span><b>{deal.title}</b><small>{deal.client_name || 'No client linked'}</small></span>
   </td>
   <td data-label="Value" className="num"><Money value={deal.value} record={deal} /></td>
   <td data-label="Probability"><span className="sheet-probability"><span className="deal-probability-track"><span style={{ width: `${probability}%` }} /></span>{probability}%</span></td>
   <td data-label="Owner"><span className="deal-owner"><InitialsBadge name={owner} size={20} round />{owner}</span></td>
   <td data-label="Close date">
    {OPEN_STAGES.includes(deal.stage) && deal.expected_close
     ? <DueChip value={deal.expected_close} today={today} label="Closes" lateLabel="past close date" />
     : <small>{deal.expected_close ? date(deal.expected_close) : 'No close date'}</small>}
   </td>
   <td data-label="Actions" className="row-actions" onClick={e => e.stopPropagation()}>
    <button type="button" className="icon-btn" aria-label={`Edit ${deal.title}`} title="Edit" onClick={() => onEdit(deal)}><Pencil size={14} /></button>
    <select className="deal-move" aria-label={`Move ${deal.title} to another stage`} value="" onChange={e => e.target.value && onMove(deal.id, e.target.value)}>
     <option value="">Move to…</option>
     {stages.filter(s => s !== deal.stage).map(s => <option key={s} value={s}>{s}</option>)}
    </select>
   </td>
  </tr>
 )
}

/** A stage's group of rows in the sheet view (also a drop target), headed by its PHP total. */
function SheetStage({ stage, deals, today, onEdit, onOpen, onMove }) {
 const { setNodeRef, isOver } = useDroppable({ id: stage })
 const { rate } = useRate()
 const total = deals.reduce((sum, deal) => sum + toPhp(deal.value, currencyOf(deal), rate), 0)
 return (
  <tbody ref={setNodeRef} className="sheet-stage" data-stage={stage} data-over={isOver || undefined}>
   <tr className="sheet-stage-row"><th colSpan={6} scope="rowgroup"><span className="sheet-stage-name"><i aria-hidden="true" />{stage}<span className="sheet-count">{deals.length}</span></span><small>{money(total)}</small></th></tr>
   {deals.map(deal => <SheetDealRow key={deal.id} deal={deal} today={today} onEdit={onEdit} onOpen={onOpen} onMove={onMove} />)}
   {!deals.length && <tr className="sheet-empty"><td colSpan={6}>Drop a deal here</td></tr>}
  </tbody>
 )
}

/** The pipeline as one table, grouped by stage. */
function PipelineSheet({ deals, today, onEdit, onOpen, onMove }) {
 return (
  <div className="table-wrap pipeline-sheet">
   <table>
    <thead><tr><th>Deal</th><th className="num">Value</th><th>Probability</th><th>Owner</th><th>Close date</th><th><span className="sr-only">Actions</span></th></tr></thead>
    {stages.map(stage => <SheetStage key={stage} stage={stage} deals={deals.filter(d => d.stage === stage)} today={today} onEdit={onEdit} onOpen={onOpen} onMove={onMove} />)}
   </table>
  </div>
 )
}

/* ---------- Dropdown menus and file downloads ---------- */

/**
 * An accessible dropdown menu (filters, export). Closes on outside click or Escape; arrow keys
 * move between items.
 * @param {{ label: string, accessibleLabel?: string, icon?: Function, alignEnd?: boolean,
 *           options: Array<{ label: string, count?: number, checked?: boolean, select: () => void }> }} props
 */
function DashboardDropdown({ label, accessibleLabel, icon: Icon, options, alignEnd = false }) {
 const menuId = useId()
 const menuRef = useRef(null)
 const triggerRef = useRef(null)
 const panelRef = useRef(null)
 const [firstItem, setFirstItem] = useState(null)
 const open = firstItem !== null

 useLayoutEffect(() => {
  if (firstItem !== null) panelRef.current.children[firstItem].focus()
 }, [firstItem])

 useEffect(() => {
  if (!open) return

  function dismissOutside(event) {
   if (!menuRef.current.contains(event.target)) setFirstItem(null)
  }
  document.addEventListener('pointerdown', dismissOutside)
  return () => document.removeEventListener('pointerdown', dismissOutside)
 }, [open])

 function closeMenu() {
  setFirstItem(null)
  triggerRef.current.focus()
 }

 function handleMenuKeys(event) {
  if (event.key === 'Escape') {
   event.stopPropagation()
   closeMenu()
   return
  }
  if (event.key === 'Tab') {
   // Continue tabbing from the trigger, since menu items are outside the tab order.
   closeMenu()
   return
  }

  const items = Array.from(event.currentTarget.children)
  const current = items.indexOf(event.target)
  const last = items.length - 1
  let next
  switch (event.key) {
   case 'ArrowDown': next = current === last ? 0 : current + 1; break
   case 'ArrowUp': next = current <= 0 ? last : current - 1; break
   case 'Home': next = 0; break
   case 'End': next = last; break
   default: return
  }
  event.preventDefault()
  items[next].focus()
 }

 return (
  <div className={alignEnd ? 'dashboard-dropdown dashboard-dropdown-end' : 'dashboard-dropdown'} ref={menuRef}
   onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setFirstItem(null)
   }}>
   <button type="button" className="outline dashboard-dropdown-trigger" ref={triggerRef}
    id={`${menuId}-trigger`} aria-label={accessibleLabel}
    aria-haspopup="menu" aria-expanded={open} aria-controls={menuId}
    onClick={() => setFirstItem(open ? null : Math.max(0, options.findIndex(option => option.checked)))}
    onKeyDown={event => {
     if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setFirstItem(event.key === 'ArrowDown' ? 0 : options.length - 1)
     }
    }}>
    <span>{Icon && <Icon size={16} aria-hidden="true" />}{label}</span>
    <ChevronDown size={16} aria-hidden="true" />
   </button>
   <div className="dashboard-dropdown-options" ref={panelRef} id={menuId}
    role="menu" aria-labelledby={`${menuId}-trigger`} hidden={!open} onKeyDown={handleMenuKeys}>
    {options.map(({ label: optionLabel, count, checked, select }) => (
     <button type="button" key={optionLabel} tabIndex={-1}
      role={checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={checked}
      onClick={() => {
       closeMenu()
       select()
      }}>
      <span className="dropdown-option-label">{optionLabel}</span>
      {count !== undefined && <span className="dropdown-option-count">{count}</span>}
      <Check size={15} aria-hidden="true" className="dropdown-option-check" />
     </button>
    ))}
   </div>
  </div>
 )
}

/** "Export" menu offering Excel, CSV and PDF downloads. */
function ExportMenu({ label = 'Export', onExcel, onCsv, onPdf, alignEnd }) {
 return <DashboardDropdown label={label} icon={FileDown} alignEnd={alignEnd} options={[
  { label: 'Excel workbook (.xlsx)', select: onExcel },
  { label: 'CSV (plain data)', select: onCsv },
  { label: 'PDF', select: onPdf },
 ]} />
}

/** Saves a Blob to the user's computer under `filename` (via a temporary link). */
function downloadBlob(blob, filename) {
 const url = URL.createObjectURL(blob)
 const link = document.createElement('a')
 link.href = url
 link.download = filename
 document.body.append(link)
 link.click()
 link.remove()
 window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/* ---------- Dashboard ---------- */

/**
 * The whole signed-in workspace.
 * @param {object} props
 * @param {object & { uid: string }} props.profile  The users/{uid} profile of the signed-in person
 *        (role decides what is shown: admins see everything and the Team page).
 * @param {() => Promise<void>} props.onLogout  Signs out (firebase/auth.js logoutUser).
 */
export default function Dashboard({profile,onLogout}){
 // --- UI state: current page, live records, filters, modals, drawers, messages ---
 const profilePhotoKey = `eacomm-crm:profile-photo:${profile.uid}`
 const [profilePhoto, setProfilePhoto] = useState(() => {
  try {
   const saved = window.localStorage.getItem(profilePhotoKey)
   return saved?.startsWith('data:image/jpeg;base64,') ? saved : ''
  } catch {
   return ''
  }
 })
 const [page,setPage]=useState('Overview'),[clients,setClients]=useState([]),[deals,setDeals]=useState([]),[milestones,setMilestones]=useState([]),[invoices,setInvoices]=useState([]),[users,setUsers]=useState([])
 const [industryFilter,setIndustryFilter]=useState('All')
 const [showArchived,setShowArchived]=useState({clients:false,deals:false,milestones:false,invoices:false})
 const toggleArchived=key=>setShowArchived(current=>({...current,[key]:!current[key]}))
 // Administrators only: an Archived button that switches a list to its archived records only.
 // It stays visible while pressed, so the way back is there even after the last one is restored.
 const archivedToggle=(key,count,onChange)=>admin&&(count>0||showArchived[key])&&<button type="button" className="archived-button" aria-pressed={showArchived[key]} aria-label={`Archived, ${count}`} title={showArchived[key]?'Back to the active list':'Show archived records'} onClick={()=>{toggleArchived(key);onChange?.()}}><Archive size={15} aria-hidden="true"/>Archived<span className="archived-count">{count}</span></button>
 const archivedNote=(key,noun,onChange)=>showArchived[key]&&<div className="archived-note" role="status"><Archive size={15} aria-hidden="true"/><span>Showing archived {noun} only. Restore one to bring it back.</span><button type="button" className="small-action" onClick={()=>{toggleArchived(key);onChange?.()}}>Back to active {noun}</button></div>
 const [search,setSearch]=useState(''),[modal,setModal]=useState(''),[editing,setEditing]=useState(null),[notice,setNotice]=useState(''),[noticeTone,setNoticeTone]=useState('ok'),[mobileNav,setMobileNav]=useState(false)
 const [collapsed, setCollapsed] = useState(() => { try { return window.localStorage.getItem('eacomm-crm:sidebar') === 'collapsed' } catch { return false } })
 const [signingOut, setSigningOut] = useState(false)
 const [noticeAction, setNoticeAction] = useState(null)
 const [drawerDealId, setDrawerDealId] = useState(null)
 const [drawerStatementId, setDrawerStatementId] = useState(null)
 // A contract opened from Milestones whose deal is older than the deals loaded here.
 const [fetchedDeal, setFetchedDeal] = useState(null)
 const [clientDrawerId, setClientDrawerId] = useState(null)
 const [schedulePreset, setSchedulePreset] = useState('')
 const [statementPreset, setStatementPreset] = useState({ dealId: '', milestoneId: '' })
 const rateInfo = useUsdRate()
 const rate = rateInfo.rate
 const [boardStage, setBoardStage] = useState('Lead')
 const [pipelineView, setPipelineView] = useState(() => { try { return window.localStorage.getItem('eacomm-crm:pipeline-view') || 'board' } catch { return 'board' } })
 const [draggingDealId, setDraggingDealId] = useState(null)
 function choosePipelineView(view) {
  setPipelineView(view)
  try { window.localStorage.setItem('eacomm-crm:pipeline-view', view) } catch { /* storage unavailable */ }
 }
 // A short drag distance lets a plain click open the deal instead of starting a drag.
 const dragSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
 const [confirmAsk, setConfirmAsk] = useState(null)
 const [sourceStates, setSourceStates] = useState({})
 const [billingBusy, setBillingBusy] = useState(false)
 const [billingError, setBillingError] = useState('')
 const [paymentInvoice, setPaymentInvoice] = useState(null)
 const [invoiceFilter, setInvoiceFilter] = useState('All')
 // Period of the dashboards' totals (Overview, Billing Statements, Reports), and of the Sales Pipeline.
 const [period, setPeriod] = useState('ytd')
 const [pipelinePeriod, setPipelinePeriod] = useState('ytd')
 // Closed deals are loaded far enough back for both periods (at least the last 60 days).
 const dealWindow = period === 'all' || pipelinePeriod === 'all' ? 'all' : 'ytd'
 const [milestoneTab, setMilestoneTab] = useState('All')
 const [milestoneQuery, setMilestoneQuery] = useState('')
 const [dealClientPreset, setDealClientPreset] = useState('')
 const billingPending = useRef(false)
 const today = useWorkspaceDay()
 const admin=profile.role==='admin'
 const displayName = accountLabel(profile.full_name, profile.role)
 const roleLabel = admin ? 'Administrator' : 'Sales representative'
 // Who wrote a note or moved a deal, for the activity log.
 const author = useMemo(() => ({ uid: profile.uid, name: displayName }), [profile.uid, displayName])
 // --- Live data: one Firestore listener per collection while the dashboard is open ---
 useEffect(() => {
  const setters = { clients: setClients, deals: setDeals, milestones: setMilestones, invoices: setInvoices, users: setUsers }
  const recordSourceState = (name, state) => {
   if (!overviewCollections.includes(name)) return
   setSourceStates(previous => previous[name] === state ? previous : { ...previous, [name]: state })
  }
  return subscribeToWorkspace({
   isAdmin: admin,
   uid: profile.uid,
   includeDeals: false,
   onRecords: (name, records) => { setters[name](records); recordSourceState(name, 'ready') },
   onError: (name, error) => { recordSourceState(name, 'error'); setNoticeTone('error'); setNotice(name + ': ' + error.message) },
  })
 }, [admin, profile.uid])
 // Deals on their own listeners, so changing the period re-reads deals only.
 useEffect(() => subscribeToDeals({
  isAdmin: admin,
  uid: profile.uid,
  closedSince: closedDealsSince([dealWindow], CLOSED_DEAL_DAYS),
  onRecords: (_, records) => { setDeals(records); setSourceStates(previous => previous.deals === 'ready' ? previous : { ...previous, deals: 'ready' }) },
  onError: (_, error) => { setSourceStates(previous => ({ ...previous, deals: 'error' })); setNoticeTone('error'); setNotice('deals: ' + error.message) },
 }), [admin, profile.uid, dealWindow])
 // --- Derived data: what this user sees, PHP views for totals, attention items, analytics ---
 // Archived records stay in the database but are left out of the app, unless an
 // administrator presses Archived on that page. A deal's milestones go with it.
 const ownDeals=admin?deals:deals.filter(d=>d.assigned_to===profile.uid)
 const visibleDeals=ownDeals.filter(d=>!d.archived)
 const archivedDeals=ownDeals.filter(d=>d.archived)
 const archivedDealIds=new Set(archivedDeals.map(d=>d.id))
 const visibleClients=clients
 const ownMilestones=(admin?milestones:milestones.filter(m=>m.assigned_to===profile.uid)).filter(m=>!archivedDealIds.has(m.deal_id))
 const visibleMilestones=ownMilestones.filter(m=>!m.archived)
 const archivedMilestones=ownMilestones.filter(m=>m.archived)
 const ownInvoices=admin?invoices:invoices.filter(i=>i.assigned_to===profile.uid)
 const visibleInvoices=ownInvoices.filter(i=>!i.archived)
 const archivedInvoices=ownInvoices.filter(i=>i.archived)
 // Totals, charts and reports use these PHP views; tables and cards show each record's own currency.
 const phpDeals = visibleDeals.map(d => phpDeal(d, rate))
 const phpMilestones = visibleMilestones.map(m => phpMilestone(m, rate))
 // Money totals keep archived statements (only paid or cancelled ones can be archived).
 const phpStatements = ownInvoices.map(s => phpStatement(s, rate))
 // The bell lists the same items as Needs attention on the Overview.
 const notifications = attentionItems({ deals: phpDeals, invoices: phpStatements, milestones: phpMilestones, today, formatMoney: money })
 // The calendar in the top bar: close dates, payment target dates and statement due dates.
 const scheduled = calendarEvents({ deals: phpDeals, milestones: phpMilestones, invoices: phpStatements.filter(s => !s.archived), today, formatMoney: money })
 const usdInUse = visibleDeals.some(d => currencyOf(d) === 'USD')
 const rateNote = `USD amounts are shown in PHP at ₱${rate.toFixed(2)} per US$1${rateInfo.asOf ? ` (rate of ${date(rateInfo.asOf)})` : ''}${rateInfo.source === 'fallback' ? ' — an estimate, the live rate could not be loaded' : ''}.`
 // Totals for the chosen period: deals created or closed in it, statements issued in it.
 // Needs attention, the bell and the calendar always use every record.
 const periodFrom = periodStart(period)
 const periodName = periodLabel(period)
 const periodDeals = phpDeals.filter(deal => dealInPeriod(deal, periodFrom))
 const periodStatements = phpStatements.filter(statement => statementInPeriod(statement, periodFrom))
 const periodAnalytics = buildWorkspaceAnalytics({ deals: periodDeals, invoices: periodStatements, milestones: phpMilestones, today })
 const periodSwitch = <PeriodSwitch value={period} options={PERIODS} onChange={setPeriod} label="Period for totals" />
 // Sales Pipeline: deals created or closed this year, or all of them.
 const pipelineFrom = periodStart(pipelinePeriod)
 const pipelineDeals = visibleDeals.filter(deal => dealInPeriod(deal, pipelineFrom))
 const pipelineAnalytics = buildWorkspaceAnalytics({ deals: phpDeals.filter(deal => dealInPeriod(deal, pipelineFrom)), invoices: [], milestones: [], today })
 const activeClients = visibleClients.filter(c => !c.archived)
 const clientFigures = [
  { label: 'Active clients', icon: Users, value: activeClients.length },
  { label: 'Archived', icon: Archive, value: visibleClients.length - activeClients.length },
  { label: 'Contacts', icon: Contact, value: activeClients.reduce((sum, c) => sum + contactsOf(c).length, 0) },
  { label: 'Total billed', icon: Wallet, value: money(activeClients.reduce((sum, c) => sum + (Number(c.total_billed_php) || 0), 0)) },
 ]
 const pipelineFigures = [
  { label: 'Open pipeline', icon: Wallet, value: money(pipelineAnalytics.pipeline.openValue) },
  { label: 'Open deals', icon: BriefcaseBusiness, value: pipelineAnalytics.pipeline.openCount },
  { label: 'Weighted forecast', icon: ChartNoAxesCombined, value: money(pipelineAnalytics.pipeline.weightedValue) },
  { label: 'Win rate', icon: CheckCircle2, value: pipelineAnalytics.pipeline.winRate === null ? '—' : formatWinRate(pipelineAnalytics.pipeline.winRate), tone: 'good' },
 ]
 const filtered=useMemo(()=>visibleClients.filter(c=>`${c.company_name} ${c.industry} ${c.address} ${contactSearchText(c)}`.toLowerCase().includes(search.toLowerCase())),[visibleClients,search])
 // --- Messages (toasts with an optional Undo) and the confirmation dialog ---
 const noticeTimer=useRef(null)
 useEffect(()=>()=>clearTimeout(noticeTimer.current),[])
 // A message may carry one action (for example Undo); messages with an action stay a little longer.
 const notify=(t,tone='ok',action=null)=>{setNoticeTone(tone);setNoticeAction(action);setNotice(t);clearTimeout(noticeTimer.current);noticeTimer.current=setTimeout(()=>setNotice(''),tone==='error'||action?8000:5000)}
 // Styled replacement for window.confirm: resolves true when confirmed.
 const askConfirm = options => new Promise(resolve => setConfirmAsk({ ...options, resolve }))
 function answerConfirm(value) { confirmAsk?.resolve(value); setConfirmAsk(null) }
 const warn=t=>notify(t,'error')
 // --- Actions: clients and deals (writes go through services/clients.js and services/deals.js) ---
 async function saveClient(fields, contacts) {
  try {
   await clientService.saveClient({ id: editing?.id, fields, contacts, ownerUid: profile.uid })
   setModal('')
   setEditing(null)
   notify('Client saved successfully.')
  } catch (error) {
   warn(error.message)
  }
 }
 async function saveDeal(event) {
  event.preventDefault()
  const form = new FormData(event.currentTarget)
  const clientId = form.get('client_id')
  const client = clients.find(record => record.id === clientId)
  const assignedTo = admin ? form.get('assigned_to') || profile.uid : profile.uid
  const assignee = assignedTo === profile.uid ? profile : users.find(user => user.id === assignedTo)
  const data = clean({
   title: form.get('title'),
   client_id: clientId,
   client_name: client?.company_name || '',
   value: Number(form.get('value')),
   currency: form.get('currency') === 'USD' ? 'USD' : 'PHP',
   stage: form.get('stage'),
   probability: Number(form.get('probability')),
   expected_close: form.get('expected_close'),
   assigned_to: assignedTo,
   assignee_name: accountLabel(assignee?.full_name, assignee?.role) || displayName || '',
  })
  if (!Number.isFinite(data.value) || data.value < 0) { warn('Enter a valid deal value.'); return }
  if (!(data.probability >= 0 && data.probability <= 100)) { warn('Probability must be between 0 and 100.'); return }
  if (editing) {
   const scheduledCount = milestonesForDeal(editing.id).length
   const problem = editing.stage !== data.stage ? stageMoveProblem({ ...editing, value: data.value }, data.stage, { milestoneCount: scheduledCount }) : ''
   if (problem) { warn(problem); return }
   if (scheduledCount && (data.value !== Number(editing.value) || data.currency !== currencyOf(editing))) {
    warn('This deal already has milestone payments, so its value and currency are locked.'); return
   }
  } else {
   const problem = data.stage === 'Closed Won' ? stageMoveProblem({ ...data, stage: 'Lead' }, 'Closed Won') : ''
   if (problem) { warn(problem); return }
  }
  try {
   await dealService.saveDeal({ id: editing?.id, existing: editing, data, author })
   setModal('')
   setEditing(null)
   notify('Deal saved successfully.')
  } catch (error) {
   warn(error.message)
  }
 }
 async function moveDeal(id, stage) {
  const deal = visibleDeals.find(d => d.id === id)
  if (!deal || deal.stage === stage) return
  const problem = stageMoveProblem(deal, stage, { milestoneCount: milestonesForDeal(deal.id).length })
  if (problem) { warn(problem); return }
  try {
   await dealService.moveDeal(deal, stage, author)
   // Undo puts the deal back exactly as it was: stage, probability, and closed date.
   notify(`${deal.title} moved to ${stage}.`, 'ok', {
    label: 'Undo',
    run: async () => {
     await dealService.restoreStage(deal, stage, author)
     notify(`${deal.title} moved back to ${deal.stage}.`)
    },
   })
  } catch (error) {
   warn(error.message)
  }
 }
 function openDeal(deal) { setDrawerDealId(deal.id) }
 // Contract details (the deal drawer) from Milestones or a billing statement.
 function openContract(dealId) { setDrawerStatementId(null); setDrawerDealId(dealId) }
 function openStatement(statement) { setDrawerDealId(null); setDrawerStatementId(statement.id) }
 // A table row opens its details, unless the click was on one of the row's own controls.
 const rowOpen = open => event => { if (!event.target.closest('button:not(.row-open), select, a, input, textarea, label')) open() }
 /** A teammate's name from their uid. */
 function personName(uid) {
  if (!uid) return ''
  if (uid === profile.uid) return displayName
  const person = users.find(user => user.id === uid)
  return person ? accountLabel(person.full_name, person.role) : ''
 }
 // Money figures for a client's details, in PHP (USD at the current rate).
 function clientFigures360(clientId) {
  const won = visibleDeals.filter(d => d.client_id === clientId && d.stage === 'Closed Won')
  const statements = ownInvoices.filter(s => s.client_id === clientId).map(s => phpStatement(s, rate))
  const sum = list => list.reduce((total, s) => total + (Number(invoiceAmount(s)) || 0), 0)
  const paid = statements.filter(s => invoiceStatus(s) === 'Paid')
  const open = statements.filter(isOpenStatement)
  return {
   contract: won.reduce((total, d) => total + toPhp(d.value, currencyOf(d), rate), 0), wonCount: won.length,
   collected: sum(paid), paidCount: paid.length, outstanding: sum(open), openCount: open.length,
  }
 }
 // Deals outside the loaded window (closed before this year) are fetched and kept live while open.
 const drawerDealLoaded = !drawerDealId || deals.some(d => d.id === drawerDealId)
 useEffect(() => {
  if (drawerDealLoaded) return
  return dealService.watchDeal(drawerDealId, setFetchedDeal, error => { setNoticeTone('error'); setNotice('Could not open the contract: ' + error.message) })
 }, [drawerDealId, drawerDealLoaded])
 const drawerDeal = !drawerDealId ? null
  : visibleDeals.find(d => d.id === drawerDealId) ?? (fetchedDeal?.id === drawerDealId && !fetchedDeal.archived ? fetchedDeal : null)
 const drawerStatement = drawerStatementId ? ownInvoices.find(s => s.id === drawerStatementId) : null
 const clientDrawer = clientDrawerId ? visibleClients.find(c => c.id === clientDrawerId) : null

 // --- Actions: milestone schedules and billing statements (services/milestones.js, services/billing.js) ---
 function openBillingModal(name) {
  setBillingError('')
  setModal(name)
 }

 function closeBillingModal() {
  if (billingPending.current) return
  setSchedulePreset('')
  setStatementPreset({ dealId: '', milestoneId: '' })
  setModal('')
  setPaymentInvoice(null)
 }

 async function runBillingAction(action, reportError = notify) {
  if (billingPending.current) return
  billingPending.current = true
  setBillingBusy(true)
  setBillingError('')
  try {
   await action()
  } catch (error) {
   reportError(error.message)
  } finally {
   billingPending.current = false
   setBillingBusy(false)
  }
 }

 const milestonesForDeal = dealId => visibleMilestones.filter(record => record.deal_id === dealId)

 // Saves a deal's whole schedule in one batch, so either every milestone is created or none are.
 // contractValue is set for recurring and variable itemized payments: the deal's new value,
 // worked out from the payment amounts. Fixed-scope schedules leave the value as it is.
 async function saveSchedule(deal, rows, contractValue = null) {
  if (!deal?.assigned_to || deal.stage !== 'Closed Won') {
   setBillingError('Select a closed-won deal with an assignee.')
   return
  }
  if (sourceStates.milestones !== 'ready') {
   setBillingError('Wait for existing milestones to load before scheduling.')
   return
  }
  const problems = contractValue == null
   ? scheduleProblems(milestonesForDeal(deal.id), rows.map(row => ({ ...row, percentage: String(row.percentage) })), deal.value)
   : !rows.length || rows.some(row => !row.name || !(row.amount > 0) || !row.due_date) ? ['Every payment needs a name, an amount above 0, and a target date.']
    : !(contractValue > 0) ? ['The payments must add up to more than 0.'] : []
  if (problems.length) {
   setBillingError(problems[0])
   return
  }
  await runBillingAction(async () => {
   await createSchedule(deal, rows, contractValue)
   setModal('')
   const created = rows.length === 1 ? 'Payment created.' : `${rows.length} payments created for ${deal.title}.`
   const changed = contractValue != null && Math.abs(contractValue - (Number(deal.value) || 0)) >= 0.005
   notify(changed ? `${created} Contract value is now ${formatAmount(contractValue, currencyOf(deal))}.` : created)
  }, setBillingError)
 }

 async function changeMilestone(milestone, status) {
  if (milestone.invoice_id || !editableMilestoneStatuses.includes(milestone.status) || !editableMilestoneStatuses.includes(status)) return
  await runBillingAction(async () => {
   await changeMilestoneStatus(milestone.id, status)
   notify('Milestone updated.')
  })
 }

 async function createStatement({ dealId, milestoneIds, dueDate, vatMode }) {
  await runBillingAction(async () => {
   const result = await billing.createStatement({ dealId, milestoneIds, dueDate, vatMode, user: profile })
   // closeBillingModal waits for the action to finish, so close directly here.
   setModal('')
   setStatementPreset({ dealId: '', milestoneId: '' })
   notify(`Billing statement ${result.number} issued.`)
  }, setBillingError)
 }

 function openStatementForm(dealId = '', milestoneId = '') {
  setStatementPreset({ dealId, milestoneId })
  openBillingModal('statement')
 }

 async function submitPayment(event) {
  event.preventDefault()
  if (!admin || !paymentInvoice) return
  const form = new FormData(event.currentTarget)
  await runBillingAction(async () => {
   await billing.markPaid({ statement: paymentInvoice, paymentReference: form.get('payment_reference'), usdRate: rateInfo.source === 'fallback' ? undefined : rate, user: profile })
   setModal('')
   setPaymentInvoice(null)
   notify(`Billing statement ${paymentInvoice.invoice_number} marked as paid.`)
  }, setBillingError)
 }

 // Statements are never edited: a mistake is cancelled (milestones become billable again) and reissued.
 async function cancelStatement(statement) {
  if (billingPending.current || (!admin && statement.assigned_to !== profile.uid)) return
  const confirmed = await askConfirm({
   title: `Cancel billing statement ${statement.invoice_number}?`,
   body: 'It stays on record as Cancelled and can no longer be paid. Its milestones go back to Ready to bill, so you can issue a corrected statement. This cannot be undone.',
   confirmLabel: 'Cancel statement',
   cancelLabel: 'Keep it',
   danger: true,
  })
  if (!confirmed) return
  await runBillingAction(async () => {
   await billing.cancelStatement({ statement, user: profile })
   notify(`Billing statement ${statement.invoice_number} cancelled.`)
  })
 }

 // --- Actions: archive and restore (administrators; each offers Undo) ---
 async function archiveClient(client) {
  if (!admin) return
  const confirmed = await askConfirm({
   title: `Archive ${client.company_name}?`,
   body: 'The client is hidden from the directory and the deal form. Its deals, milestones, and invoices stay, and you can undo this right after.',
   confirmLabel: 'Archive client',
  })
  if (!confirmed) return
  try {
   await clientService.archiveClient(client.id)
   notify(`${client.company_name} archived.`, 'ok', {
    label: 'Undo',
    run: async () => {
     await clientService.restoreClient(client.id)
     notify(`${client.company_name} restored.`)
    },
   })
  } catch (error) {
   warn(error.message)
  }
 }

 async function restoreClient(client) {
  try { await clientService.restoreClient(client.id); notify(`${client.company_name} restored.`) } catch (error) { warn(error.message) }
 }

 /** Hides a deal, milestone, or billing statement without deleting it; Undo brings it back. */
 async function archiveRecord(collectionName, record, { name, body }) {
  if (!admin) return
  const confirmed = await askConfirm({ title: `Archive ${name}?`, body: `${body} Nothing is deleted: press Archived on that page to see or restore it.`, confirmLabel: 'Archive' })
  if (!confirmed) return
  try {
   await setArchived(collectionName, record.id, true)
   notify(`${name} archived.`, 'ok', { label: 'Undo', run: () => restoreRecord(collectionName, record, name) })
  } catch (error) { warn(error.message) }
 }
 async function restoreRecord(collectionName, record, name) {
  try { await setArchived(collectionName, record.id, false); notify(`${name} restored.`) } catch (error) { warn(error.message) }
 }
 const archiveDeal = deal => archiveRecord('deals', deal, { name: deal.title || 'this deal', body: 'The deal and its milestones are hidden from the pipeline, milestones, and reports. Its billing statements stay.' })
 const archiveMilestone = milestone => archiveRecord('milestones', milestone, { name: milestone.name || 'this milestone', body: 'The milestone is hidden from the Milestones page and the deal.' })
 const archiveStatement = statement => archiveRecord('invoices', statement, { name: `Billing statement ${statement.invoice_number}`, body: 'It is hidden from the Billing Statements list. Collected revenue still counts it.' })

 function invoiceStatus(invoice) {
  return statementStatus(invoice, today)
 }

 async function downloadInvoice(inv){
  try{
   const { downloadStatementPdf } = await import('../lib/invoicePdf.js')
   await downloadStatementPdf(inv, invoiceStatus(inv))
  }catch(error){warn('Could not create the billing statement PDF: '+error.message)}
 }
 // --- Page data: report figures, filters, sorting and paging for each table ---
 // Reports: top clients by billed total, and each rep's pipeline (administrators).
 // Top clients by what they paid on statements issued in the period (amounts in PHP).
 const topClients = Object.values(periodStatements.filter(s => s.status === 'Paid').reduce((groups, s) => {
  const key = s.client_id || s.client_name || 'no-client'
  const client = visibleClients.find(c => c.id === s.client_id)
  const row = groups[key] ??= { id: key, company_name: client?.company_name || s.client_name || 'No client', industry: client?.industry, total_billed_php: 0 }
  row.total_billed_php += invoiceAmount(s)
  return groups
 }, {})).sort((a, b) => b.total_billed_php - a.total_billed_php).slice(0, 5)
 const teamStats = Object.values(periodDeals.reduce((groups, deal) => {
  const key = deal.assigned_to || 'unassigned'
  const row = groups[key] ??= { key, name: accountLabel(deal.assignee_name) || 'Unassigned', open: 0, openValue: 0, won: 0, wonValue: 0, lost: 0 }
  const value = Number(deal.value) || 0
  if (deal.stage === 'Closed Won') { row.won += 1; row.wonValue += value }
  else if (deal.stage === 'Closed Lost') row.lost += 1
  else { row.open += 1; row.openValue += value }
  return groups
 }, {})).sort((a, b) => (b.wonValue + b.openValue) - (a.wonValue + a.openValue))
 // Industries come from the clients themselves, so the filter only lists ones in use.
 const industries = [...new Set(visibleClients.filter(c => Boolean(c.archived) === showArchived.clients).map(c => String(c.industry ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b))
 const activeFilteredClients = filtered.filter(c => (showArchived.clients ? c.archived : !c.archived) && (industryFilter === 'All' || String(c.industry ?? '').trim() === industryFilter))
 // Clicking a column header sorts that table; the page goes back to the first page.
 const clientSort = useSort(activeFilteredClients, {
  company: c => c.company_name, industry: c => c.industry, contact: c => contactsOf(c).find(p => p.is_primary)?.name ?? contactsOf(c)[0]?.name,
  contacts: c => contactsOf(c).length, billed: c => Number(c.total_billed_php) || 0,
 }, { onChange: () => clientPager.setPage(0) })
 const clientPager = usePagination(clientSort.items, 15)
 // Milestones are listed per project (deal): projects A–Z by client, then each project's
 // milestones by target date unless a column header is clicked.
 const pct = value => `${Math.round(value * 100) / 100}%`
 const milestoneProject = m => m.deal_id || `${m.client_name}|${m.deal_title}`
 // A milestone's share is its amount over its deal's current value (see shareOf).
 const dealValues = new Map(deals.map(d => [d.id, d.value]))
 const dealValueOf = id => dealValues.get(id)
 const allTableMilestones = showArchived.milestones ? archivedMilestones : visibleMilestones
 // The Status filter and the search box narrow the list; the status counts ignore the search.
 // The Status filter beside the search narrows the list to one status.
 const milestoneTabs = [['All', 'All statuses'], ['Pending', 'Pending'], ['Ready to Invoice', 'Ready to bill'], ['Invoiced', 'Billed'], ['Paid', 'Paid']]
 const milestoneTabCount = status => allTableMilestones.filter(m => status === 'All' || m.status === status).length
 const milestoneNeedle = milestoneQuery.trim().toLowerCase()
 const milestoneMatches = m => !milestoneNeedle || [m.name, m.description, m.client_name, m.deal_title, ...(m.line_items || []).map(item => item.name)]
  .some(text => String(text ?? '').toLowerCase().includes(milestoneNeedle))
 const tableMilestones = allTableMilestones.filter(m => (milestoneTab === 'All' || m.status === milestoneTab) && milestoneMatches(m))
 const milestoneFiltering = milestoneTab !== 'All' || Boolean(milestoneNeedle) || showArchived.milestones
 const byProject = [...tableMilestones].sort((a, b) => String(a.client_name ?? '').localeCompare(String(b.client_name ?? ''))
  || String(a.deal_title ?? '').localeCompare(String(b.deal_title ?? '')) || String(a.due_date ?? '').localeCompare(String(b.due_date ?? '')))
 const milestoneSort = useSort(byProject, {
  name: m => m.name, share: m => shareOf(m, dealValueOf(m.deal_id)),
  amount: m => toPhp(m.amount, currencyOf(m), rate), due: m => m.due_date, status: m => milestoneLabel(m.status),
 }, { onChange: () => milestonePager.setPage(0) })
 const projectOrder = [...new Set(byProject.map(milestoneProject))]
 const groupedMilestones = [...milestoneSort.items].sort((a, b) => projectOrder.indexOf(milestoneProject(a)) - projectOrder.indexOf(milestoneProject(b)))
 const projectSummary = Object.fromEntries(projectOrder.map(key => {
  // Progress counts every milestone of the deal, even ones a tab or filter hides.
  const all = ownMilestones.filter(m => milestoneProject(m) === key)
  const list = all.filter(m => !m.archived)
  const share = status => Math.min(100, shareOfList(list.filter(m => status(m.status)), dealValueOf(list[0]?.deal_id)))
  const paid = share(status => status === 'Paid')
  const billed = Math.min(100 - paid, share(status => status === 'Invoiced'))
  const open = Math.min(100 - paid - billed, share(status => status !== 'Paid' && status !== 'Invoiced'))
  return [key, { paid, billed, open, unscheduled: Math.max(0, 100 - paid - billed - open), first: all[0] }]
 }))
 // Companies A–Z, each folded by default; opening one shows its deals and their milestones.
 const milestoneCompany = m => m.client_id || m.client_name || 'no-client'
 const companyGroups = [...new Set(groupedMilestones.map(milestoneCompany))].map(key => {
  const rows = groupedMilestones.filter(m => milestoneCompany(m) === key)
  const live = visibleMilestones.filter(m => milestoneCompany(m) === key)
  const deals = [...new Set(rows.map(milestoneProject))].map(dealKey => ({ key: dealKey, info: projectSummary[dealKey], milestones: rows.filter(m => milestoneProject(m) === dealKey) }))
  return { key, name: rows[0].client_name || 'No client', deals, count: live.length, paid: live.filter(m => m.status === 'Paid').length, ready: live.filter(m => m.status === 'Ready to Invoice' && !m.invoice_id).length }
 })
 const [openCompanies, setOpenCompanies] = useState(() => new Set())
 const toggleCompany = key => setOpenCompanies(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next })
 // While a tab or the filter box narrows the list, every matching company opens.
 const companyKeys = companyGroups.map(group => group.key).join('|')
 useEffect(() => { if (milestoneFiltering) setOpenCompanies(new Set(companyKeys.split('|'))) }, [milestoneFiltering, companyKeys])
 const milestonePager = usePagination(companyGroups, 15)
 const statementClientKey = s => s.client_id || s.client_name || 'no-client'
 // The cards and the Collections panel cover statements issued in the chosen period.
 const pageBilling = buildWorkspaceAnalytics({ deals: [], milestones: [], invoices: periodStatements, today }).billing
 const tableInvoices = showArchived.invoices ? archivedInvoices : visibleInvoices
 const shownInvoices = invoiceFilter === 'All' ? tableInvoices : tableInvoices.filter(inv => invoiceStatus(inv) === invoiceFilter)
 const invoiceSort = useSort(shownInvoices, {
  number: inv => inv.invoice_number, project: inv => inv.deal_title ?? inv.project, issued: inv => inv.issue_date, due: inv => inv.due_date,
  amount: inv => toPhp(invoiceAmount(inv), currencyOf(inv), rate), status: inv => invoiceStatus(inv),
 }, { onChange: () => invoicePager.setPage(0) })
 // The table groups statements by client (A–Z), like the Milestones page; each client folds.
 const invoiceGroups = [...new Set(invoiceSort.items.map(statementClientKey))].map(key => {
  const rows = invoiceSort.items.filter(s => statementClientKey(s) === key)
  const open = rows.filter(isOpenStatement)
  return {
   key, name: rows[0].client_name || 'No client', rows,
   openCount: open.length,
   delayed: rows.filter(s => invoiceStatus(s) === 'Delayed').length,
   owed: open.reduce((sum, s) => sum + toPhp(invoiceAmount(s), currencyOf(s), rate), 0),
  }
 }).sort((a, b) => a.name.localeCompare(b.name))
 // Folded by default; open by default while the status filter narrows the list, or when
 // only one client is listed. A click flips a client from its default (reset when filters change).
 const [flippedInvoiceClients, setFlippedInvoiceClients] = useState(() => new Set())
 const invoiceGroupsOpen = invoiceFilter !== 'All' || invoiceGroups.length === 1
 const invoiceClientOpen = key => invoiceGroupsOpen !== flippedInvoiceClients.has(key)
 const toggleInvoiceClient = key => setFlippedInvoiceClients(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next })
 const invoicePager = usePagination(invoiceGroups, 15)
 const overviewSourceStatus = recordsStatus(overviewCollections, sourceStates)
 const reportTotalsReady = recordsStatus(reportTotalsCollections, sourceStates) === 'ready'

 const invoicesDefinition = () => invoicesReport(shownInvoices, { statusFor: invoiceStatus, filter: invoiceFilter, rate, archived: showArchived.invoices })
 // The deals export follows the period chosen on Reports.
 const exportedDeals = () => visibleDeals.filter(deal => dealInPeriod(deal, periodFrom))
 const dealsDefinition = () => dealsReport(exportedDeals(), deal => accountLabel(deal.assignee_name), rate, periodName)

 // --- Exports: Excel (lib/xlsx.js), CSV (lib/reports.js) and PDF (lib/invoicePdf.js, loaded on demand) ---
 async function exportExcel(definition) {
  try {
   // The letterhead logo; the file still exports without it if it cannot be loaded.
   const logo = await fetch(`${import.meta.env.BASE_URL}${LOGO_FILE}`).then(r => r.ok ? r.arrayBuffer() : null).then(b => b && new Uint8Array(b)).catch(() => null)
   downloadBlob(buildReport({ ...definition, logo }), definition.filename + '.xlsx')
  } catch (error) {
   warn('Could not create the Excel file: ' + error.message)
  }
 }
 const exportCsv = definition => downloadBlob(reportCsv(definition), definition.filename + '.csv')
 const exportInvoicesCsv = () => exportCsv(invoicesDefinition())
 const exportInvoicesExcel = () => exportExcel(invoicesDefinition())

 async function exportInvoicesPdf() {
  try {
   const { downloadInvoicesPdf } = await import('../lib/invoicePdf.js')
   await downloadInvoicesPdf(shownInvoices, { filter: invoiceFilter, statusFor: invoiceStatus, rate, archived: showArchived.invoices })
  } catch (error) {
   warn('Could not export the PDF: ' + error.message)
  }
 }

 const exportDealsCsv = () => exportCsv(dealsDefinition())
 const exportDealsExcel = () => exportExcel(dealsDefinition())

 async function exportDealsPdf() {
  try {
   const { downloadDealsPdf } = await import('../lib/invoicePdf.js')
   await downloadDealsPdf(exportedDeals(), rate, periodName)
  } catch (error) {
   warn('Could not export the PDF: ' + error.message)
  }
 }

 // --- Navigation, sidebar, sign-out and profile photo ---
 function openNewDeal() {
  setEditing(null)
  setDealClientPreset('')
  setModal('deal')
 }
 // A new deal with the client already picked (from the client's details).
 function openNewDealFor(clientId) {
  setEditing(null)
  setDealClientPreset(clientId)
  setModal('deal')
 }
 // Wide screens collapse the sidebar to icons and remember the choice; phones use the drawer instead.
 function toggleSidebar() {
  const next = !collapsed
  setCollapsed(next)
  try { window.localStorage.setItem('eacomm-crm:sidebar', next ? 'collapsed' : 'expanded') } catch { /* storage unavailable */ }
 }
 async function signOut() {
  const confirmed = await askConfirm({ title: 'Are you sure you want to sign out?', body: 'You will need to sign in again to use the CRM.', confirmLabel: 'Sign out', cancelLabel: 'Stay signed in' })
  if (!confirmed) return
  setSigningOut(true)
  try {
   await onLogout()
  } catch {
   setSigningOut(false)
   warn('Could not sign out. Try again.')
  }
 }
 function navigateTo(pageName) {
  setPage(pageName)
  setMobileNav(false)
  window.scrollTo(0, 0)
 }

 function changeProfilePhoto(photo) {
  if (photo) window.localStorage.setItem(profilePhotoKey, photo)
  else window.localStorage.removeItem(profilePhotoKey)
  setProfilePhoto(photo)
 }

 const navLink = ([name, Icon]) => (
  <button key={name} type="button" onClick={() => navigateTo(name)} aria-current={page === name ? 'page' : undefined} data-label={name}>
   <Icon size={19} aria-hidden="true" />
   <span className="nav-text">{name}</span>
  </button>
 )

 // --- Layout: sidebar, top bar, the current page, then drawers, dialogs and modals ---
 // RateContext shares the USD → PHP rate with every Money component below.
 return <RateContext.Provider value={rateInfo}><div className="app-shell" data-sidebar={collapsed ? 'collapsed' : 'expanded'}>
  <aside className={'sidebar ' + (mobileNav ? 'open' : '')}>
   <div className="brand-area">
    <img className="brand-mark" src={`${import.meta.env.BASE_URL}eacomm-mark.png`} alt="" width="36" height="36" />
    <div className="brand-label">
     <span className="brand">EACOMM</span>
     <span className="brand-product">CRM</span>
    </div>
    {/* One toggle: collapses the sidebar on wide screens, closes the drawer on phones. */}
    <button className="icon-btn sidebar-toggle" type="button"
     onClick={() => (window.matchMedia('(max-width: 900px)').matches ? setMobileNav(false) : toggleSidebar())}
     aria-controls="workspace-navigation" aria-expanded={!collapsed}
     aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
     <MenuIcon size={20} aria-hidden="true" />
    </button>
   </div>
   <nav id="workspace-navigation" aria-label="Workspace">
    {(admin ? [...navGroups, adminNavGroup] : navGroups).map(([group, names]) => (
     <div className="nav-group" key={group}>
      <span className="nav-heading">{group}</span>
      {nav.filter(([name]) => names.includes(name)).map(navLink)}
     </div>
    ))}
    <div className="nav-group nav-bottom">
     {nav.filter(([name]) => name === 'Account settings').map(navLink)}
     <button type="button" className="nav-signout" onClick={signOut} disabled={signingOut} data-label="Sign out">
      <LogOut size={19} aria-hidden="true" />
      <span className="nav-text">{signingOut ? 'Signing out…' : 'Sign out'}</span>
     </button>
    </div>
   </nav>
  </aside>
  {mobileNav && <button type="button" className="sidebar-scrim" aria-label="Close menu" onClick={() => setMobileNav(false)} />}
 <main className="main-area">
  <header className="topbar">
   <button className="icon-btn mobile-menu" type="button" aria-label="Open menu" aria-controls="workspace-navigation" aria-expanded={mobileNav} onClick={() => setMobileNav(true)}><MenuIcon size={20} /></button>
   <div className="topbar-tools">
    <HelpMenu admin={admin} />
    <CalendarButton events={scheduled} today={today} onOpen={item => openDeal(item.deal)} />
    <NotificationBell items={notifications} storageKey={`eacomm-crm:notifications-read:${profile.uid}`}
     onOpen={item => { if (item.deal) openDeal(item.deal); else { setInvoiceFilter('All'); navigateTo('Billing Statements') } }} />
   </div>
   <button type="button" className="topbar-user" onClick={() => navigateTo('Account settings')} aria-label={`Account settings for ${displayName}`}>
    <span className="topbar-avatar" aria-hidden="true">{profilePhoto ? <img src={profilePhoto} alt="" /> : initialsOf(displayName)}</span>
    <span className="topbar-who"><b>{displayName}</b><small>{roleLabel}</small></span>
    <ChevronDown size={16} aria-hidden="true" />
   </button>
  </header>
 {/* Floats above the page, so the content never shifts when a message appears. */}
 <div className="toast-region" role="status" aria-live="polite">
  {notice && <div className="toast" key={notice} data-tone={noticeTone}>
   {noticeTone === "error" ? <CircleAlert size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
   <span>{notice}</span>
   {noticeAction && <button type="button" className="toast-action" onClick={() => { const { run } = noticeAction; clearTimeout(noticeTimer.current); setNotice(''); run().catch(error => warn(error.message)) }}>{noticeAction.label}</button>}
   <button type="button" className="icon-btn" aria-label="Dismiss message" onClick={() => { clearTimeout(noticeTimer.current); setNotice('') }}><X size={16} /></button>
  </div>}
 </div>
 {/* Keyed by page so each page plays a short entrance when you switch. */}
 <div className="content page-enter" key={page}>
 {page === 'Overview' && (
  <DashboardOverview
   displayName={displayName}
   photo={profilePhoto}
   roleLabel={roleLabel}
   stages={stages}
   data={{
    clientCount: visibleClients.filter(client => !client.archived).length,
    invoices: phpStatements,
    deals: periodDeals,
    allDeals: phpDeals,
    milestones: phpMilestones,
   }}
   analytics={periodAnalytics}
   period={period}
   periodControl={periodSwitch}
   periodName={periodName}
   sourceStatus={overviewSourceStatus}
   sourceStates={sourceStates}
   formatMoney={money}
   formatDate={date}
   todayLabel={new Date(today * 86400000).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}
   onNavigate={navigateTo}
   onAddDeal={openNewDeal}
   onOpenDeal={openDeal}
  />
 )}
 {/* ---------- Clients & Contacts page: directory table with search, industry filter, archive toggle ---------- */}
 {page==='Clients & Contacts'&&<><PageHeader title="Clients & Contacts" sub="Company records and the people you work with." figures={clientFigures} action={()=>{setEditing(null);setModal('client')}} actionLabel="Add client"/><div className="toolbar"><div className="search"><Search size={16}/><input aria-label="Search clients" placeholder="Search clients, contacts, email, address…" value={search} onChange={e=>{setSearch(e.target.value);clientPager.setPage(0)}}/></div>{archivedToggle('clients',visibleClients.length-activeClients.length,()=>{clientPager.setPage(0);setIndustryFilter('All')})}{industries.length>0&&<div className="invoice-status-filter"><span>Industry</span><DashboardDropdown label={industryFilter==='All'?'All industries':industryFilter} accessibleLabel={`Filter clients by industry, ${industryFilter==='All'?'all industries':industryFilter}`} alignEnd options={['All',...industries].map(value=>({label:value==='All'?'All industries':value,checked:value===industryFilter,select:()=>{setIndustryFilter(value);clientPager.setPage(0)}}))}/></div>}</div>{archivedNote('clients','clients',()=>{clientPager.setPage(0);setIndustryFilter('All')})}<div className="table-wrap"><table className="clients-table"><thead><tr><SortTh sort={clientSort} column="company">Company</SortTh><SortTh sort={clientSort} column="industry">Industry</SortTh><SortTh sort={clientSort} column="contact">Primary contact</SortTh><th>Email / Phone</th><SortTh sort={clientSort} column="contacts">Contacts</SortTh><SortTh sort={clientSort} column="billed">Total billed</SortTh><th>Status</th></tr></thead><tbody>{sourceStates.clients!=='ready'?<SkeletonRows rows={4} columns={7}/>:clientPager.items.map(c=><ClientRow key={c.id} client={c} columns={7} formatMoney={money} status={<StatusPill value={c.archived?'Archived':'Active'}/>} onOpen={()=>setClientDrawerId(c.id)}/>)}</tbody></table><Pager pager={clientPager} label="clients"/>{sourceStates.clients==='ready'&&!activeFilteredClients.length&&(showArchived.clients?<EmptyState icon={Archive} title="No archived clients" text={search||industryFilter!=='All'?'No archived client matches this search or filter.':'Clients you archive show here.'}/>:search||industryFilter!=='All'
 ?<EmptyState icon={Search} title="No clients match" text={search?`Nothing matches “${search}”${industryFilter!=='All'?` in ${industryFilter}`:''}. Try a company name, contact, or email.`:`No active clients in ${industryFilter}.`}/>
 :<EmptyState icon={Users} title="No clients yet" text="Add your first client to start tracking contacts, deals, and billing." actionLabel="Add client" onAction={()=>{setEditing(null);setModal('client')}}/>)}</div></>}
 {/* ---------- Sales Pipeline page: board or sheet view; dropping a deal on a stage moves it ---------- */}
 {page==='Sales Pipeline'&&<><PageHeader title="Sales Pipeline" sub="Drag deals between stages; changes sync live for everyone." figures={pipelineFigures} action={openNewDeal} actionLabel="Add deal"/><div className="pipeline-controls"><div className="pipeline-view-switch" role="group" aria-label="Pipeline layout"><button type="button" aria-pressed={!showArchived.deals&&pipelineView==='board'} onClick={()=>{choosePipelineView('board');setShowArchived(c=>({...c,deals:false}))}}><LayoutGrid size={15} aria-hidden="true"/> Board</button><button type="button" aria-pressed={!showArchived.deals&&pipelineView==='sheet'} onClick={()=>{choosePipelineView('sheet');setShowArchived(c=>({...c,deals:false}))}}><Rows3 size={15} aria-hidden="true"/> Sheet</button></div>{!showArchived.deals&&<PeriodSwitch value={pipelinePeriod} options={PIPELINE_PERIODS} onChange={setPipelinePeriod} label="Deals shown"/>}{archivedToggle('deals',archivedDeals.length)}</div>{!showArchived.deals&&pipelineView==='board'&&<div className="stage-tabs" role="tablist" aria-label="Pipeline stage">{stages.map(s=><button key={s} type="button" role="tab" aria-selected={boardStage===s} onClick={()=>setBoardStage(s)}>{s}<span>{pipelineDeals.filter(d=>d.stage===s).length}</span></button>)}</div>}{!showArchived.deals&&<><DndContext sensors={dragSensors} collisionDetection={closestCenter} onDragStart={({active})=>setDraggingDealId(active.id)} onDragCancel={()=>setDraggingDealId(null)} onDragEnd={({active,over})=>{setDraggingDealId(null);if(over&&stages.includes(String(over.id))){const d=visibleDeals.find(x=>x.id===active.id);if(d&&d.stage!==over.id)moveDeal(d.id,String(over.id))}}}>{pipelineView==='board'?<div className="kanban">{stages.map(s=><StageColumn key={s} stage={s} today={today} active={boardStage===s} deals={pipelineDeals.filter(d=>d.stage===s)} onOpen={openDeal} onMove={moveDeal}/>)}</div>:<PipelineSheet deals={pipelineDeals} today={today} onEdit={d=>{setEditing(d);setModal('deal')}} onOpen={openDeal} onMove={moveDeal}/>}{pipelineView==='sheet'&&<DragOverlay dropAnimation={null}>{draggingDealId&&(()=>{const d=visibleDeals.find(x=>x.id===draggingDealId);return d&&<div className="sheet-drag-chip"><GripVertical size={14} aria-hidden="true"/><b>{d.title}</b><Money value={d.value} record={d}/></div>})()}</DragOverlay>}</DndContext><p className="hint">{pipelinePeriod==='ytd'?'Year-to-Date shows deals created or closed this year. ':''}{pipelineView==='sheet'?'Click a deal to see its billing, notes, and next step. Drag a deal by its handle onto another stage to move it. Stage totals are in PHP.':'Click a deal to see its billing, notes, and next step. Drag a card to another column to change its stage. Column totals are in PHP.'}</p></>}{showArchived.deals&&<section className="panel"><header><div><b>Archived deals</b><small>Hidden from the pipeline, milestones, and reports. Restore one to bring it back.</small></div></header>{archivedDeals.length===0?<EmptyState icon={Archive} title="No archived deals" text="Deals you archive show here."/>:<div className="table-scroll archived-deals"><table><thead><tr><th>Deal</th><th>Client</th><th>Stage</th><th>Value</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{archivedDeals.map(d=><tr key={d.id} data-inactive><td data-label="Deal"><b>{d.title}</b></td><td data-label="Client">{d.client_name}</td><td data-label="Stage">{d.stage}</td><td data-label="Value"><Money value={d.value} record={d}/></td><td data-label="Actions" className="row-actions"><button type="button" className="small-action" onClick={()=>restoreRecord('deals',d,d.title||'Deal')}><ArchiveRestore size={14} aria-hidden="true"/> Restore</button></td></tr>)}</tbody></table></div>}</section>}{usdInUse&&<p className="hint">{rateNote}</p>}</>}
 {/* ---------- Milestones page: companies, then projects (deals), then their milestone payments ---------- */}
 {page==='Milestones'&&<><PageHeader title="Milestones" sub="Milestone payments for closed-won deals, from pending to paid. Target dates are tentative; each billing statement sets its own due date." action={()=>openBillingModal('milestone')} actionLabel="Create milestone payments"/><div className="stats compact"><Stat label="Scheduled" value={visibleMilestones.length} icon={<Clock3/>}/><Stat label="Ready to bill" value={visibleMilestones.filter(m=>m.status==='Ready to Invoice').length} icon={<Receipt/>}/><Stat label="Billed" value={visibleMilestones.filter(m=>m.status==='Invoiced').length} icon={<FileDown/>}/><Stat label="Paid" value={visibleMilestones.filter(m=>m.status==='Paid').length} icon={<CheckCircle2/>}/></div><div className="toolbar"><div className="search"><Search size={16}/><input aria-label="Search milestones" placeholder="Search milestones, clients, deals…" value={milestoneQuery} onChange={e=>{setMilestoneQuery(e.target.value);milestonePager.setPage(0)}}/></div>{archivedToggle('milestones',archivedMilestones.length,()=>milestonePager.setPage(0))}<div className="invoice-status-filter"><span>Status</span><DashboardDropdown label={milestoneTabs.find(([status])=>status===milestoneTab)[1]} accessibleLabel={`Filter milestones by status, ${milestoneTabs.find(([status])=>status===milestoneTab)[1].toLowerCase()}`} alignEnd options={milestoneTabs.map(([status,label])=>({label,count:milestoneTabCount(status),checked:status===milestoneTab,select:()=>{setMilestoneTab(status);milestonePager.setPage(0)}}))}/></div></div>{archivedNote('milestones','milestones',()=>milestonePager.setPage(0))}<div className="table-wrap"><table className="milestone-table"><thead><tr><SortTh sort={milestoneSort} column="name">Milestone</SortTh><SortTh sort={milestoneSort} column="share" className="num">Share</SortTh><SortTh sort={milestoneSort} column="amount" className="num">Amount</SortTh><SortTh sort={milestoneSort} column="due">Target date</SortTh><SortTh sort={milestoneSort} column="status">Status</SortTh>{admin&&<th><span className="sr-only">Actions</span></th>}</tr></thead><tbody>{milestonePager.items.map(group=>{const open=openCompanies.has(group.key);return <Fragment key={group.key}><tr className="company-row" data-open={open||undefined} onClick={()=>toggleCompany(group.key)}><th colSpan={admin?6:5} scope="rowgroup"><button type="button" className="company-toggle" aria-expanded={open}><ChevronDown size={16} aria-hidden="true"/><InitialsBadge name={group.name} size={26}/><b>{group.name}</b></button><span className="company-meta">{group.ready>0&&<span className="company-ready">{group.ready} ready to bill</span>}<span>{group.deals.length} {group.deals.length===1?'deal':'deals'}</span><span>{group.count} {group.count===1?'milestone':'milestones'}</span><span>{group.paid} paid</span></span></th></tr>{open&&group.deals.map(deal=>{const m=deal.milestones[0];const info=deal.info;return <Fragment key={deal.key}><tr className="project-row" onClick={()=>openContract(m.deal_id)}><th colSpan={admin?6:5} scope="colgroup"><button type="button" className="project-name row-open" title="Show contract details"><BriefcaseBusiness size={14} aria-hidden="true"/><b>{m.deal_title||'Untitled project'}</b></button><span className="project-progress" title={`${pct(info.paid)} paid · ${pct(info.billed)} billed · ${pct(info.open)} scheduled · ${pct(info.unscheduled)} not scheduled yet`}><span className="mini-bar" role="img" aria-label={`${pct(info.paid)} of the deal paid, ${pct(info.billed)} billed, ${pct(info.open)} scheduled, ${pct(info.unscheduled)} not scheduled yet`}>{[['paid',info.paid],['billed',info.billed],['open',info.open]].map(([part,value])=>value>0&&<i key={part} data-part={part} style={{width:`${value}%`}}/>)}</span><b>{pct(info.paid)} paid</b>{info.billed>0&&<small>{pct(info.billed)} billed</small>}</span></th></tr>{deal.milestones.map(m=><Fragment key={m.id}><tr className="milestone-row" onClick={rowOpen(()=>openContract(m.deal_id))}><td data-label="Milestone" data-inactive={m.archived||undefined}><b>{m.name}</b>{m.description&&<small>{m.description}</small>}{m.line_items?.length>0&&<small className="milestone-items" title={m.line_items.map(item=>item.name).join(', ')}>{m.line_items.length} {m.line_items.length===1?'item':'items'}: {m.line_items.map(item=>item.name).join(', ')}</small>}</td><td data-label="Share" className="num">{shareOf(m,dealValueOf(m.deal_id))}%</td><td data-label="Amount" className="num"><Money value={m.amount} record={m}/></td><td data-label="Target date">{date(m.due_date)}<small>Tentative</small></td><td data-label="Status">{/* Editable rows change status in place; the rest just show it. */}{m.archived?<StatusPill value="Archived"/>:editableMilestoneStatuses.includes(m.status)&&!m.invoice_id
   ? <select className="status-select" data-tone={m.status==='Ready to Invoice'?'positive':'neutral'} aria-label={`Status for ${m.name}`} value={m.status} disabled={billingBusy} onChange={event=>changeMilestone(m,event.target.value)}>
      {editableMilestoneStatuses.map(status => <option key={status} value={status}>{milestoneLabel(status)}</option>)}
     </select>
   : <StatusPill value={m.status}/>}</td>{admin&&<td data-label="Actions" className="row-actions">{m.archived
   ? <button type="button" className="icon-btn" title="Restore" aria-label={`Restore ${m.name}`} onClick={()=>restoreRecord('milestones',m,m.name)}><ArchiveRestore size={15}/></button>
   : !['Invoiced','Paid'].includes(m.status)&&<button type="button" className="icon-btn" title="Archive" aria-label={`Archive ${m.name}`} onClick={()=>archiveMilestone(m)}><Archive size={15}/></button>}</td>}</tr></Fragment>)}</Fragment>})}</Fragment>})}</tbody></table><Pager pager={milestonePager} label="companies"/>{showArchived.milestones&&!companyGroups.length&&<EmptyState icon={Archive} title="No archived milestones" text={milestoneFiltering&&(milestoneTab!=='All'||milestoneNeedle)?'No archived milestone matches this status or search.':'Milestones you archive show here.'}/>}{!showArchived.milestones&&visibleMilestones.length>0&&!companyGroups.length&&<EmptyState icon={ListFilter} title="No milestones match" text="Try another status or clear the search." actionLabel="Reset filters" onAction={()=>{setMilestoneTab('All');setMilestoneQuery('')}}/>}{!showArchived.milestones&&!visibleMilestones.length&&<EmptyState icon={Clock3} title="No milestone payments yet" text="When a deal is closed won, create its milestone payments here (for example 30 / 40 / 30)." actionLabel="Create milestone payments" onAction={()=>openBillingModal('milestone')}/>}</div></>}
 {/* ---------- Billing Statements page: collections summary, status filter, statements table ---------- */}
 {page === 'Billing Statements' && (
  <>
   <PageHeader title="Billing Statements" sub="Issued billing statements, collections, and what is still owed (totals in PHP)." action={() => openStatementForm()} actionLabel="Create billing statement" />
   <div className="period-bar period-bar-start"><span className="period-label">Period</span>{periodSwitch}</div>
   <div className="stats compact">
    <Stat label="Collected revenue" value={money(pageBilling.paidValue)} icon={<Wallet />} />
    <Stat label="Outstanding" value={money(pageBilling.outstanding)} icon={<Receipt />} />
    <Stat label="Delayed (over 30 days)" value={pageBilling.overdueCount} icon={<Clock3 />} />
    <Stat label="Billing statements" value={visibleInvoices.filter(s => statementInPeriod(s, periodFrom) && invoiceStatus(s) !== 'Cancelled').length} icon={<FileDown />} />
   </div>
   {ownInvoices.length > 0 && (
    <section className="panel receivables-panel">
     <CollectionsSummary format={money} title={`Collections · ${periodName}`}
      period={period === 'ytd' ? ` this year (${manilaToday().slice(0, 4)})` : period === 'month' ? ' this month' : ''}
      parts={[
       { key: 'paid', label: 'Collected', value: pageBilling.paidValue },
       { key: 'issued', label: 'Awaiting payment', note: 'within 30 days', value: Math.max(0, pageBilling.outstanding - pageBilling.overdueValue) },
       { key: 'delayed', label: 'Delayed', note: 'over 30 days', value: pageBilling.overdueValue },
      ]} />
    </section>
   )}
   <div className="toolbar invoice-toolbar">
    <div className="invoice-status-filter">
     <span>Status</span>
     <DashboardDropdown label={invoiceFilter} accessibleLabel={`Filter billing statements by status, ${invoiceFilter}`}
      options={statementFilters.map(status => ({
       label: status,
       checked: status === invoiceFilter,
       select: () => { setInvoiceFilter(status); setFlippedInvoiceClients(new Set()); invoicePager.setPage(0) },
      }))} />
    </div>
    {archivedToggle('invoices',archivedInvoices.length,()=>invoicePager.setPage(0))}
    <ExportMenu alignEnd onExcel={exportInvoicesExcel} onCsv={exportInvoicesCsv} onPdf={exportInvoicesPdf} />
   </div>
   {archivedNote('invoices','billing statements',()=>invoicePager.setPage(0))}
   <div className="table-wrap">
    <table className="statement-table">
     <thead><tr><SortTh sort={invoiceSort} column="number">Statement no.</SortTh><SortTh sort={invoiceSort} column="project">Project</SortTh><SortTh sort={invoiceSort} column="issued">Date issued</SortTh><SortTh sort={invoiceSort} column="due">Due date</SortTh><SortTh sort={invoiceSort} column="amount">Amount</SortTh><SortTh sort={invoiceSort} column="status">Status</SortTh><th>Actions</th></tr></thead>
     <tbody>
      {invoicePager.items.map(group => {
       const groupOpen = invoiceClientOpen(group.key)
       return <Fragment key={group.key}>
        {/* The whole row opens and closes the client; the button keeps it reachable by keyboard (its click bubbles to the row). */}
        <tr className="company-row" data-open={groupOpen || undefined} onClick={() => toggleInvoiceClient(group.key)}>
         <th colSpan={7} scope="rowgroup">
          <button type="button" className="company-toggle" aria-expanded={groupOpen}><ChevronDown size={16} aria-hidden="true" /><InitialsBadge name={group.name} size={26} /><b>{group.name}</b></button>
          <span className="company-meta">
           {group.delayed > 0 && <span className="company-delayed">{group.delayed} delayed</span>}
           {group.openCount > 0 && <span className="company-ready">{money(group.owed)} awaiting payment</span>}
           <span>{group.rows.length} {group.rows.length === 1 ? 'statement' : 'statements'}</span>
          </span>
         </th>
        </tr>
        {groupOpen && group.rows.map(invoice => {
       const status = invoiceStatus(invoice)
       const open = isOpenStatement(invoice)
       return (
        <tr key={invoice.id} className="statement-row" data-inactive={invoice.archived || undefined} onClick={rowOpen(() => openStatement(invoice))}>
         <td data-label="Statement no."><button type="button" className="row-open" title="Show billing statement details"><b>{invoice.invoice_number}</b></button></td>
         <td data-label="Project">{invoice.deal_title ?? invoice.project}<small>{invoice.milestone_title}</small></td>
         <td data-label="Date issued">{date(invoice.issue_date)}</td>
         <td data-label="Due date">{date(invoice.due_date)}{open && <small><DueChip value={invoice.due_date} today={today} /></small>}</td>
         <td data-label="Amount"><Money value={invoiceAmount(invoice)} record={invoice} /></td>
         <td data-label="Status"><StatusPill value={status} />{invoice.archived && <small>Archived</small>}</td>
         <td data-label="Actions" className="row-actions statement-row-actions">
          {/* One row: the main next step as text (Mark as Paid), everything else as icons with tooltips. */}
          {admin && open && <button className="small-action" type="button" disabled={billingBusy} onClick={() => { setPaymentInvoice(invoice); openBillingModal('payment') }}>Mark as Paid</button>}
          <button className="icon-btn" type="button" title="Download PDF" onClick={() => downloadInvoice(invoice)} aria-label={`Download billing statement ${invoice.invoice_number}`}><FileDown size={15} aria-hidden="true" /></button>
          {open && (admin || invoice.assigned_to === profile.uid) && <button className="icon-btn danger" type="button" title="Cancel statement" disabled={billingBusy} onClick={() => cancelStatement(invoice)} aria-label={`Cancel billing statement ${invoice.invoice_number}`}><Ban size={15} aria-hidden="true" /></button>}
          {admin && !open && (invoice.archived
           ? <button className="icon-btn" type="button" title="Restore" aria-label={`Restore billing statement ${invoice.invoice_number}`} onClick={() => restoreRecord('invoices', invoice, `Billing statement ${invoice.invoice_number}`)}><ArchiveRestore size={15} /></button>
           : <button className="icon-btn" type="button" title="Archive" aria-label={`Archive billing statement ${invoice.invoice_number}`} onClick={() => archiveStatement(invoice)}><Archive size={15} /></button>)}
         </td>
        </tr>
       )
        })}
       </Fragment>
      })}
     </tbody>
    </table>
    <Pager pager={invoicePager} label="clients" />
    {!shownInvoices.length && (showArchived.invoices
     ? <EmptyState icon={Archive} title="No archived billing statements" text={invoiceFilter === 'All' ? 'Billing statements you archive show here.' : `No archived ${invoiceFilter.toLowerCase()} billing statements.`} />
     : visibleInvoices.length
     ? <EmptyState icon={Receipt} title={`No ${invoiceFilter.toLowerCase()} billing statements`} text="Try another status filter." />
     : <EmptyState icon={Receipt} title="No billing statements yet" text="Issue a billing statement for one or more milestones that are ready to bill." actionLabel="Create billing statement" onAction={() => openStatementForm()} />)}
   </div>
   <p className="hint">Issued statements cannot be edited. If one is wrong, cancel it and issue a new one. A statement shows Delayed when it is still unpaid more than 30 days after it was issued.{usdInUse ? ` ${rateNote}` : ''}</p>
  </>
 )}
 {/* ---------- Reports page: charts, rankings, analytics and report exports ---------- */}
 {page === 'Reports' && (
  <>
   <PageHeader title="Reports & Analytics" sub="Pipeline and revenue performance at a glance." />
   {/* Period on the left; the deals export, compact, on the same row at the right. */}
   <div className="period-bar">
    <div className="period-group"><span className="period-label">Period</span>{periodSwitch}</div>
    {sourceStates.deals === 'ready' && <div className="compact-export"><ExportMenu alignEnd label="Export deals" onExcel={exportDealsExcel} onCsv={exportDealsCsv} onPdf={exportDealsPdf} /></div>}
   </div>
   {reportTotalsReady && (
    <div className="stats">
     <Stat label="Revenue collected" value={money(periodAnalytics.billing.paidValue)} icon={<Wallet />} />
     <Stat label="Closed-deal win rate" value={periodAnalytics.pipeline.winRate === null ? '—' : formatWinRate(periodAnalytics.pipeline.winRate)} icon={<ChartNoAxesCombined />} />
     <Stat label="Pipeline value" value={money(periodAnalytics.pipeline.openValue)} icon={<BriefcaseBusiness />} />
     <Stat label="Weighted forecast" value={money(periodAnalytics.pipeline.weightedValue)} icon={<BriefcaseBusiness />} />
    </div>
   )}
   <div className="report-grid report-grid-even">
    <BillingChart invoices={phpStatements} formatMoney={money} period={period} />
    <div className="report-stack">
     <Panel title="Sales by stage" sub={`Deal value in each stage, with its share of the total · ${periodName}`}>
      {sourceStates.deals === 'ready' ? (
       <div className="report-bars">
        {stages.map((stage, index) => {
         const records = periodDeals.filter(deal => deal.stage === stage)
         const value = records.reduce((sum, deal) => sum + (Number(deal.value) || 0), 0)
         const totalValue = periodDeals.reduce((sum, deal) => sum + (Number(deal.value) || 0), 0)
         const share = totalValue ? 100 * value / totalValue : 0
         return (
          <div key={stage}>
           <span>{stage}<small>{records.length} {records.length === 1 ? 'deal' : 'deals'}</small></span>
           <div><i style={{ width: `${share}%` }} className={`bar-${index}`} /></div>
           <b>{money(value)}<small>{Math.round(share)}%</small></b>
          </div>
         )
        })}
       </div>
      ) : (
       sourceStates.deals === 'error'
        ? <p className="report-state" role="status">Could not load deals.</p>
        : <div className="report-bars"><SkeletonBlock height={180} /></div>
      )}
     </Panel>
    </div>
   </div>
   <div className="report-grid report-grid-even">
    <Panel title="Top clients" sub={`By amount paid on statements issued, ${periodName.toLowerCase()}`}>
     {topClients.length === 0 ? <p className="report-state">{period === 'all' ? 'No payments recorded yet. Clients appear here once a billing statement is paid.' : `No paid billing statements issued in this period (${periodName.toLowerCase()}).`}</p> : (
      <ol className="rank-list">
       {topClients.map((client, index) => {
        const top = Number(topClients[0].total_billed_php) || 1
        return (
         <li key={client.id}>
          <span className="rank-no">{index + 1}</span>
          <InitialsBadge name={client.company_name} size={30} />
          <span className="rank-name"><b>{client.company_name}</b><small>{client.industry || 'No industry set'}</small></span>
          <span className="rank-value"><b>{money(client.total_billed_php)}</b><i style={{ width: `${100 * Number(client.total_billed_php) / top}%` }} aria-hidden="true" /></span>
         </li>
        )
       })}
      </ol>
     )}
    </Panel>
    {admin ? (
     <Panel title="Team performance" sub={`Open pipeline and closed deals per owner, deals created or closed ${period === 'all' ? 'at any time' : period === 'month' ? 'this month' : 'this year'}`}>
      {teamStats.length === 0 ? <p className="report-state">No deals yet.</p> : (
       <div className="table-scroll">
        <table className="team-table">
         <thead><tr><th>Owner</th><th>Open</th><th>Pipeline</th><th>Won</th><th>Win rate</th></tr></thead>
         <tbody>
          {teamStats.map(row => (
           <tr key={row.key}>
            <td><span className="company-cell"><InitialsBadge name={row.name} size={26} round /><b>{row.name}</b></span></td>
            <td>{row.open}</td>
            <td>{money(row.openValue)}</td>
            <td>{row.won}<small>{money(row.wonValue)}</small></td>
            <td>{row.won + row.lost ? formatWinRate(row.won / (row.won + row.lost)) : '—'}</td>
           </tr>
          ))}
         </tbody>
        </table>
       </div>
      )}
     </Panel>
    ) : (
     <Panel title="Your pipeline" sub="Your open and recently closed deals">
      <div className="report-mini">
       <div><span>Open deals</span><b>{periodAnalytics.pipeline.openCount}</b></div>
       <div><span>Won</span><b>{periodAnalytics.pipeline.wonCount}</b></div>
       <div><span>Lost</span><b>{periodAnalytics.pipeline.lostCount}</b></div>
       <div><span>Win rate</span><b>{periodAnalytics.pipeline.winRate === null ? '—' : formatWinRate(periodAnalytics.pipeline.winRate)}</b></div>
      </div>
     </Panel>
    )}
   </div>
   <WorkspaceAnalytics analytics={periodAnalytics} periodName={periodName} sourceStates={sourceStates} formatMoney={money} wide />
  </>
 )}
 {/* ---------- Team (administrators) and Account settings pages ---------- */}
 {page === 'Team' && admin && (
  <TeamPage users={users} profile={profile} formatDate={date} notify={notify} askConfirm={askConfirm} />
 )}
 {page === 'Account settings' && (
  <AccountSettings displayName={displayName} email={profile.email} roleLabel={roleLabel}
   photo={profilePhoto} onPhotoChange={changeProfilePhoto} />
 )}
 </div></main>
 {/* ---------- Drawers, confirmation dialog and modal forms, shown above the page ---------- */}
 {clientDrawer && (
  <ClientDrawer
   client={clientDrawer}
   deals={visibleDeals.filter(d => d.client_id === clientDrawer.id)}
   milestones={visibleMilestones.filter(m => m.client_id === clientDrawer.id)}
   statements={visibleInvoices.filter(s => s.client_id === clientDrawer.id)}
   formatMoney={money}
   formatDate={date}
   statusFor={invoiceStatus}
   figures={clientFigures360(clientDrawer.id)}
   canArchive={admin}
   onArchive={() => { archiveClient(clientDrawer) }}
   onRestore={() => restoreClient(clientDrawer)}
   onNewDeal={clientDrawer.archived ? undefined : () => { setClientDrawerId(null); openNewDealFor(clientDrawer.id) }}
   onClose={() => setClientDrawerId(null)}
   onEdit={() => { setEditing(clientDrawer); setModal('client') }}
   onOpenDeal={deal => { setClientDrawerId(null); openDeal(deal) }}
   onDownload={downloadInvoice}
  />
 )}
 {drawerDeal && (
  <DealDrawer
   deal={drawerDeal}
   milestones={milestonesForDeal(drawerDeal.id)}
   statements={visibleInvoices.filter(invoice => invoice.deal_id === drawerDeal.id)}
   ownerName={accountLabel(drawerDeal.assignee_name) || 'Unassigned'}
   today={today}
   isAdmin={admin}
   busy={billingBusy}
   formatDate={date}
   statusFor={invoiceStatus}
   author={author}
   onClose={() => setDrawerDealId(null)}
   onEdit={() => { setEditing(drawerDeal); setModal('deal') }}
   onArchive={() => { const deal = drawerDeal; setDrawerDealId(null); archiveDeal(deal) }}
   onMoveStage={stage => moveDeal(drawerDeal.id, stage)}
   onSchedule={() => { setSchedulePreset(drawerDeal.id); openBillingModal('milestone') }}
   onMilestoneStatus={changeMilestone}
   onCreateStatement={milestone => openStatementForm(drawerDeal.id, milestone?.id ?? '')}
   onMarkPaid={statement => { setPaymentInvoice(statement); openBillingModal('payment') }}
   onCancelStatement={cancelStatement}
   onDownload={downloadInvoice}
   onOpenStatement={openStatement}
  />
 )}
 {drawerStatement && (
  <StatementDrawer
   statement={drawerStatement}
   status={invoiceStatus(drawerStatement)}
   today={today}
   isAdmin={admin}
   canCancel={isOpenStatement(drawerStatement) && (admin || drawerStatement.assigned_to === profile.uid)}
   busy={billingBusy}
   ownerName={personName(drawerStatement.assigned_to)}
   issuedByName={personName(drawerStatement.issued_by_uid)}
   formatDate={date}
   onClose={() => setDrawerStatementId(null)}
   onDownload={() => downloadInvoice(drawerStatement)}
   onMarkPaid={() => { setPaymentInvoice(drawerStatement); openBillingModal('payment') }}
   onCancel={() => cancelStatement(drawerStatement)}
   onOpenContract={drawerStatement.deal_id ? () => openContract(drawerStatement.deal_id) : undefined}
  />
 )}
 {confirmAsk && <ConfirmDialog {...confirmAsk} onAnswer={answerConfirm} />}
 {modal==='client'&&<Modal title={editing?'Edit client':'Add client'} onClose={()=>setModal('')}><ClientForm key={editing?.id||'new'} client={editing} onSave={saveClient} onCancel={()=>setModal('')}/></Modal>}
 {modal==='deal'&&<Modal title={editing?'Edit deal':'Add deal'} onClose={()=>setModal('')}>
  <form onSubmit={saveDeal} className="form-grid">
   <Field label="Deal title"><input name="title" required defaultValue={editing?.title}/></Field>
   <Field label="Client"><select name="client_id" required defaultValue={editing?.client_id||dealClientPreset||''}><option value="">Select client</option>{visibleClients.filter(c=>!c.archived).map(c=><option key={c.id} value={c.id}>{c.company_name}</option>)}</select></Field>
   <div className="value-currency">
    <Field label="Value"><input name="value" type="number" min="0" step="0.01" required defaultValue={editing?.value}/></Field>
    <Field label="Currency"><select name="currency" defaultValue={currencyOf(editing)}>{CURRENCIES.map(code=><option key={code} value={code}>{code}</option>)}</select></Field>
   </div>
   <p className="form-note">USD deals are billed in USD. Dashboards show them in PHP at today's rate (₱{rate.toFixed(2)} per US$1).</p>
   <Field label="Stage"><select name="stage" defaultValue={editing?.stage||'Lead'}>{stages.map(s=><option key={s}>{s}</option>)}</select></Field>
   <Field label="Probability (%)"><input name="probability" type="number" min="0" max="100" defaultValue={editing?.probability??20}/></Field>
   <Field label="Expected close"><input name="expected_close" type="date" defaultValue={editing?.expected_close}/></Field>
   {admin&&<Field label="Assign to"><select name="assigned_to" defaultValue={editing?.assigned_to||profile.uid}><option value={profile.uid}>{displayName} (me)</option>{users.filter(u=>u.role==='sales_rep'&&u.is_active).map(u=><option key={u.id} value={u.id}>{accountLabel(u.full_name, u.role)}</option>)}</select></Field>}
   <div className="form-actions"><button type="button" className="outline" onClick={()=>setModal('')}>Cancel</button><button className="primary">Save deal</button></div>
  </form>
 </Modal>}
 {modal==='milestone'&&<Modal title="Create milestone payments" onClose={closeBillingModal}><MilestoneScheduleForm initialDealId={schedulePreset} deals={visibleDeals.filter(d=>d.stage==='Closed Won')} milestonesFor={milestonesForDeal} formatDate={date} busy={billingBusy} error={billingError} onSave={saveSchedule} onCancel={closeBillingModal}/></Modal>}
 {modal==='statement'&&<Modal title="Create billing statement" onClose={closeBillingModal}><StatementForm deals={visibleDeals.filter(d=>d.stage==='Closed Won')} readyMilestonesFor={dealId=>milestonesForDeal(dealId).filter(m=>m.status==='Ready to Invoice'&&!m.invoice_id).sort((a,b)=>String(a.due_date).localeCompare(String(b.due_date)))} today={manilaToday()} formatDate={date} busy={billingBusy} error={billingError} initialDealId={statementPreset.dealId} initialMilestoneId={statementPreset.milestoneId} onSave={createStatement} onCancel={closeBillingModal}/></Modal>}
 {modal === 'payment' && admin && paymentInvoice && (
  <Modal title="Mark billing statement as paid" onClose={closeBillingModal}>
   <form onSubmit={submitPayment} className="form-grid">
    <div className="payment-summary">
     <span>{paymentInvoice.invoice_number} · {paymentInvoice.client_name}</span>
     <b><Money value={invoiceAmount(paymentInvoice)} record={paymentInvoice} /></b>
    </div>
    {currencyOf(paymentInvoice) === 'USD' && <p className="form-note">The client's billed total grows by {formatAmount(toPhp(invoiceAmount(paymentInvoice), 'USD', rate), 'PHP')}, at today's rate of ₱{rate.toFixed(2)} per US$1.</p>}
    <Field label="Payment reference (optional)">
     <input name="payment_reference" placeholder="OR number, check number, or bank reference" />
    </Field>
    <p className="form-note">The statement and its milestones become Paid. This cannot be undone.</p>
    {billingError && <p className="form-note" role="alert">{billingError}</p>}
    <div className="form-actions">
     <button type="button" className="outline" onClick={closeBillingModal}>Cancel</button>
     <button className="primary" disabled={billingBusy}>Mark as Paid</button>
    </div>
   </form>
  </Modal>
 )}
 </div>
 </RateContext.Provider>
}
/* Billing Statements: how much of what was billed has been collected, with the rest split by age. */
function CollectionsSummary({ parts, format, title = 'Collections', period = '', control }) {
 const total = parts.reduce((sum, part) => sum + Math.max(0, part.value), 0)
 const share = value => (total > 0 ? (Math.max(0, value) / total) * 100 : 0)
 const percent = value => `${(Math.round(share(value) * 10) / 10).toFixed(1)}%`
 const collected = parts.find(part => part.key === 'paid')?.value ?? 0
 return <div className="collections">
  <div className="collections-head">
   <div><b>{title}</b><small>{format(collected)} collected of {format(total)} billed{period}</small></div>
   <div className="collections-side">
    {control}
    <div className="collections-rate"><strong>{percent(collected)}</strong><small>collection rate</small></div>
   </div>
  </div>
  <div className="collections-bar" role="img" aria-label={parts.map(part => `${part.label} ${percent(part.value)}`).join(', ')}>
   {parts.map(part => part.value > 0 && <span key={part.key} data-part={part.key} style={{ width: `${share(part.value)}%` }} />)}
  </div>
  <dl className="collections-parts">
   {parts.map(part => <div key={part.key} data-part={part.key}>
    <dt><i aria-hidden="true" />{part.label}{part.note && <small>{part.note}</small>}</dt>
    <dd><b>{format(part.value)}</b><span>{percent(part.value)}</span></dd>
   </div>)}
  </dl>
 </div>
}

/** Segmented buttons choosing a reporting period (e.g. Year-to-Date, This month, All time). */
function PeriodSwitch({ value, options, onChange, label }) {
 return <div className="pipeline-view-switch period-switch" role="group" aria-label={label}>
  {options.map(([key, text]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>)}
 </div>
}

/** A summary figure card (label, value, icon). */
function Stat({label,value,icon}){return <section className="stat"><div className="stat-top"><span>{label}</span><i aria-hidden="true">{icon}</i></div><b>{value}</b></section>}
/** A titled section card with a subtitle, used on the Reports page. */
function Panel({title,sub,children}){return <section className="panel"><header><div><b>{title}</b><small>{sub}</small></div></header>{children}</section>}

