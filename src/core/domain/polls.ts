/**
 * Meeting polls: ranking, parsing and the participant's signed identity.
 *
 * A participant is an address proven by an emailed code, never a user of
 * this instance: nothing here creates an account or a session. Tiers are the
 * host's private view of who matters most; no public page reads them.
 */

import type { Crypto } from '../../ports.js'
import { isValidEmail } from './booking-service.js'

export type PollTier = 'required' | 'normal' | 'optional'
export type PollAnswer = 'yes' | 'maybe'
export type PollStatus = 'open' | 'booking' | 'booked' | 'closed'

export const MAX_POLL_OPTIONS = 40
export const MAX_POLL_PARTICIPANTS = 100
export const MAX_POLL_PLACES = 6
export const POLL_CODE_TTL_MS = 15 * 60_000
export const POLL_CODE_ATTEMPTS = 5

export interface Poll {
  id: string
  hostUserId: string
  eventTypeId: string
  title: string
  message: string
  options: number[]
  places: string[]
  status: PollStatus
  bookingId: string | null
  createdAt: number
  /** The opening scene's lines; empty means no scene. */
  story: string
  /** Whether the scene shows every guest to every guest. Off unless the host turns it on. */
  showGuests: boolean
}

export interface PollParticipant {
  email: string
  name: string
  tz: string
  tier: PollTier
  listed: boolean
  answers: Record<string, PollAnswer>
  places: string[]
  note: string
  answeredAt: number | null
  avatarKey: string | null
}

export interface PollResponse {
  name: string
  tz: string
  answers: Record<string, PollAnswer>
  places: string[]
  note: string
}

export interface RankedOption {
  start: number
  yes: number
  maybe: number
  /** Required people who said no to this time, or have not answered. */
  missingRequired: PollParticipant[]
}

export const pollHoldId = (pollId: string): string => `poll:${pollId}`

/**
 * Best time first: the fewest required people missing, then the fewest of
 * them compromising, then how many others can come, then the earliest.
 */
export function rankOptions(options: number[], participants: PollParticipant[]): RankedOption[] {
  const scored = options.map((start) => {
    const answer = (p: PollParticipant) => p.answers[String(start)]
    const required = participants.filter((p) => p.tier === 'required')
    const points = (tier: PollTier) =>
      participants.filter((p) => p.tier === tier).reduce((sum, p) => sum + (answer(p) === 'yes' ? 2 : answer(p) === 'maybe' ? 1 : 0), 0)
    return {
      start,
      yes: participants.filter((p) => answer(p) === 'yes').length,
      maybe: participants.filter((p) => answer(p) === 'maybe').length,
      missingRequired: required.filter((p) => !answer(p)),
      compromises: required.filter((p) => answer(p) === 'maybe').length,
      normal: points('normal'),
      optional: points('optional'),
    }
  })
  scored.sort(
    (a, b) =>
      a.missingRequired.length - b.missingRequired.length ||
      a.compromises - b.compromises ||
      b.normal - a.normal ||
      b.optional - a.optional ||
      a.start - b.start,
  )
  return scored.map(({ start, yes, maybe, missingRequired }) => ({ start, yes, maybe, missingRequired }))
}

/**
 * The invitee box: one person per line, "Name <address>", "Name, address" or
 * a bare address; a leading `*` marks someone the meeting cannot do without.
 */
export function parseInvitees(text: string): { people: Array<{ email: string; name: string; tier: PollTier }>; bad: string[] } {
  const people = new Map<string, { email: string; name: string; tier: PollTier }>()
  const bad: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (line === '') continue
    const required = line.startsWith('*')
    const email = line.match(/[^\s<>,;*]+@[^\s<>,;]+/)?.[0]?.toLowerCase() ?? ''
    if (!isValidEmail(email)) {
      bad.push(line)
      continue
    }
    const name = line.replace(/^\*/, '').replace(/[^\s<>,;*]+@[^\s<>,;]+/, '').replace(/[<>,;]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)
    people.set(email, { email, name, tier: required ? 'required' : 'normal' })
  }
  return { people: [...people.values()], bad }
}

/** Only answers to times and places this poll actually offers survive. */
export function readResponse(poll: Poll, form: FormData, tz: string): PollResponse {
  const answers: Record<string, PollAnswer> = {}
  for (const start of poll.options) {
    const v = form.get(`t_${start}`)
    if (v === 'yes' || v === 'maybe') answers[String(start)] = v
  }
  const places = form.getAll('place').map(String)
  return {
    name: String(form.get('name') ?? '').replace(/\s+/g, ' ').trim().slice(0, 100),
    tz,
    answers,
    places: poll.places.filter((p) => places.includes(p)),
    note: String(form.get('note') ?? '').trim().slice(0, 500),
  }
}

/** Photos arrive as a pile of files: each finds its person by the name or the address in the file name. */
export function matchPhoto(fileName: string, people: PollParticipant[]): PollParticipant | null {
  const plain = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const file = plain(fileName.replace(/\.[^.]+$/, ''))
  if (file === '') return null
  const by = (test: (p: PollParticipant) => boolean) => {
    const hits = people.filter(test)
    return hits.length === 1 ? hits[0]! : null
  }
  return (
    by((p) => plain(p.email) === file || plain(p.name) === file) ??
    by((p) => plain(p.email.split('@')[0]!) === file || p.name.split(/\s+/).some((w) => plain(w) === file))
  )
}

const identityPayload = (pollId: string, email: string) => `poll-identity|${pollId}|${email}`

/** Proof that this browser (or this personal link) speaks for `email` in this one poll. */
export async function pollIdentityToken(crypto: Crypto, pollId: string, email: string): Promise<string> {
  return `${encodeURIComponent(email)}.${await crypto.sign(identityPayload(pollId, email))}`
}

export async function pollIdentity(crypto: Crypto, pollId: string, token: string | null | undefined): Promise<string | null> {
  if (!token) return null
  const dot = token.lastIndexOf('.')
  if (dot <= 0) return null
  try {
    const email = decodeURIComponent(token.slice(0, dot))
    return (await crypto.verify(identityPayload(pollId, email), token.slice(dot + 1))) ? email : null
  } catch {
    return null
  }
}

export function newPollCode(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0]!
  return String(n % 1_000_000).padStart(6, '0')
}

/** Signed, not just hashed: six digits behind a bare hash fall to a database dump in a second. */
export async function pollCodeHash(crypto: Crypto, pollId: string, email: string, code: string): Promise<string> {
  return crypto.hash(await crypto.sign(`poll-code|${pollId}|${email}|${code}`))
}
