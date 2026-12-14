// Shared record definitions for the EACOMM CRM Firestore collections.
//
// The project is JavaScript, so these are JSDoc type definitions rather than TypeScript
// interfaces. VS Code reads them: import a type with
//   /** @typedef {import('../types.js').Client} Client */
// to get autocomplete and warnings on misspelled fields. Field names match Firestore exactly.
// Timestamps are Firestore Timestamps written with serverTimestamp(); dates people pick
// (due dates, close dates) are 'YYYY-MM-DD' strings in the Manila calendar.

/** @typedef {'admin' | 'sales_rep'} Role */
/** @typedef {'Lead' | 'Qualified' | 'Proposal Sent' | 'Closed Won' | 'Closed Lost'} DealStage */
/** @typedef {'Pending' | 'Ready to Invoice' | 'Invoiced' | 'Paid'} MilestoneStatus */
/** @typedef {'PHP' | 'USD'} Currency  Records without a currency are PHP. */
/** @typedef {'Issued' | 'Paid' | 'Cancelled'} InvoiceStatus  Billing statement status. Delayed is shown, not stored: Issued and more than 30 days after issue. Older records may say Draft/Sent (read as Issued) or Void (read as Cancelled). */
/** @typedef {import('firebase/firestore').Timestamp} Timestamp */

/**
 * invites/{email}: someone an administrator added who has not signed in yet. The document ID is
 * the lowercase email; it is used up when they first sign in with Google.
 * @typedef {Object} Invite
 * @property {string} full_name
 * @property {string} email
 * @property {Role} role
 * @property {string} invited_by          The administrator's uid.
 * @property {Timestamp} [created_at]
 */

/**
 * users/{uid}: one per Firebase Authentication account, created by an administrator or from an invite.
 * @typedef {Object} UserProfile
 * @property {string} full_name
 * @property {string} email
 * @property {Role} role
 * @property {boolean} is_active      Inactive accounts are signed out.
 * @property {Timestamp} [created_at]
 * @property {Timestamp} [last_login_at]  Updated on each sign-in.
 */

/**
 * One person at a client company, stored inside the client document.
 * @typedef {Object} Contact
 * @property {string} id
 * @property {string} name
 * @property {string} email
 * @property {string} phone
 * @property {string} position
 * @property {boolean} is_primary     Exactly one contact per client is primary.
 */

/**
 * clients/{id}: the shared client directory.
 * @typedef {Object} Client
 * @property {string} company_name
 * @property {string} [industry]
 * @property {string} [tin]                Philippine TIN, printed on billing statements.
 * @property {string} [address]                One-line address (the four lines joined), for search and older screens.
 * @property {string} [address_street]
 * @property {string} [address_barangay]       Town / Barangay
 * @property {string} [address_city]           City / State
 * @property {string} [address_country]
 * @property {Contact[]} [contacts]        Older clients may not have this yet; see lib/contacts.js.
 * @property {string} [primary_contact]    Copy of the primary contact's name, kept for older screens.
 * @property {string} [email]              Copy of the primary contact's email.
 * @property {string} [phone]              Copy of the primary contact's phone.
 * @property {number} total_billed_php     Increased by the PHP amount when a billing statement is marked Paid.
 * @property {boolean} archived            Soft delete; only admins can change it.
 * @property {string} owner_uid            The user who created the client.
 * @property {Timestamp} [created_at]
 * @property {Timestamp} [updated_at]
 */

/**
 * deals/{id}: one opportunity on the sales pipeline.
 * @typedef {Object} Deal
 * @property {string} title
 * @property {string} client_id
 * @property {string} client_name          Cached so the board renders without reading clients.
 * @property {number} value                Total contract value in the deal's currency. Recalculated from the
 *                                         payment amounts when recurring or itemized payments are scheduled.
 * @property {Currency} [currency]
 * @property {DealStage} stage
 * @property {number} probability          0–100; 100 on Closed Won, 0 on Closed Lost.
 * @property {string} [expected_close]     'YYYY-MM-DD'
 * @property {string} assigned_to          Owner's uid; sales reps only see their own deals.
 * @property {string} [assignee_name]      Cached owner name for the card.
 * @property {Timestamp | null} [closed_at]  Set on Closed Won/Lost, cleared when reopened.
 * @property {boolean} [archived]          Soft delete; only admins can change it (services/archive.js).
 * @property {Timestamp} [created_at]
 * @property {Timestamp} [updated_at]
 */

/**
 * deals/{id}/activity/{id}: the deal's log of notes and stage changes. Never edited or deleted.
 * @typedef {Object} DealActivity
 * @property {'note' | 'stage'} type
 * @property {string} text
 * @property {string} [from]               Stage changes only.
 * @property {string} [to]
 * @property {string} author_uid
 * @property {string} author_name
 * @property {Timestamp} created_at
 */

/**
 * milestones/{id}: one payment in a closed-won deal's schedule. Percentage (fixed-scope)
 * milestones must total 100% of the deal value; recurring and itemized payments are entered as
 * amounts and the deal's `value` is recalculated from them (services/milestones.js createSchedule).
 * The share shown is always amount ÷ the deal's current value (lib/milestoneSchedule.js shareOf).
 * @typedef {Object} Milestone
 * @property {string} deal_id
 * @property {string} deal_title
 * @property {string} client_id
 * @property {string} client_name
 * @property {string} assigned_to          Same as the deal's owner.
 * @property {string} name                 e.g. 'Downpayment'
 * @property {string} [description]        Printed under the name on the billing statement.
 * @property {number} percentage           Share of the deal value when the milestone was created, above 0
 *                                         and up to 100. May be stale; display uses shareOf instead.
 * @property {number} amount               In the deal's currency, rounded to the cent.
 * @property {Array<{ name: string, amount: number }>} [line_items]  Itemized payments only; printed on the statement.
 * @property {Currency} [currency]
 * @property {string} due_date             'YYYY-MM-DD'
 * @property {MilestoneStatus} status      Invoiced and Paid are set only by the billing flow.
 * @property {string | null} invoice_id
 * @property {string} [invoice_number]
 * @property {boolean} [archived]          Soft delete; only admins can change it (services/archive.js).
 * @property {Timestamp} [created_at]
 * @property {Timestamp} [updated_at]
 */

/**
 * invoices/{id}: a billing statement for one or more milestones of one deal. Client, contact,
 * address and milestone details are frozen when it is issued; it is never edited afterwards.
 * @typedef {Object} Invoice
 * @property {string} invoice_number       'YYYY-MM-NNN' from counters/invoices_YYYY.
 * @property {number} amount               Total amount due in `currency`, VAT included; legacy records may use `total`.
 * @property {'inclusive'|'exclusive'} [vat_mode]  Milestone amounts already included 12% VAT, or VAT was added on top.
 * @property {number} [vat_rate]           0.12.
 * @property {number} [vat_net]            Amount net of VAT.
 * @property {number} [vat_amount]         The VAT.
 * @property {Currency} [currency]
 * @property {string[]} [milestone_ids]
 * @property {Array<{ milestone_id: string, name: string, description: string, percentage: number, amount: number }>} [items]
 * @property {number} [deal_value]         Total project cost, printed on each row.
 * @property {number} [payment_days]       Days from issue to due date, printed in the payment terms.
 * @property {string} [contact_name]       Primary contact at the time of issue.
 * @property {string} [contact_position]
 * @property {number} [amount_php]         Set when paid: the amount in PHP at that day's rate.
 * @property {number} [php_rate]
 * @property {string} issue_date           'YYYY-MM-DD'
 * @property {string} due_date             'YYYY-MM-DD'
 * @property {InvoiceStatus} status
 * @property {string} client_id
 * @property {string} client_name
 * @property {string} [client_tin]
 * @property {string} [client_address]
 * @property {string} deal_id
 * @property {string} deal_title
 * @property {string} milestone_id         The first milestone (kept for older screens).
 * @property {string} [milestone_title]
 * @property {string} assigned_to
 * @property {string} issued_by_uid
 * @property {string | null} [payment_reference]  OR, check, or transfer reference entered when Paid.
 * @property {Timestamp | null} [paid_at]
 * @property {boolean} [archived]          Soft delete; only admins can change it (services/archive.js).
 * @property {Timestamp} [created_at]
 * @property {Timestamp} [updated_at]
 */

/**
 * counters/invoices_YYYY: the invoice sequence. The rules only let it go up by exactly one.
 * @typedef {Object} InvoiceCounter
 * @property {string} prefix               e.g. '2026-11-'
 * @property {number} last_sequence
 * @property {Timestamp} [updated_at]
 */

export {}
