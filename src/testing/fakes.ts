/**
 * In-memory ports, for tests that exercise a flow rather than an adapter.
 *
 * Only the repositories the auth flows touch are implemented; the rest throw
 * on first use. That is deliberate — a fake that silently returns `undefined`
 * for an unimplemented method turns a real bug into a passing test.
 *
 * Plain data structures, no Cloudflare imports, so these run in the `core`
 * Vitest project alongside the domain they support.
 */

import type { Interval,
  ApiKey,
  Booking,
  CalendarConnection,
  MagicLinkToken,
  Schedule,
  Session,
  Team,
  User,
} from '../core/domain/types.js'
import { periodStart, type InsightEvent, type InsightKind } from '../core/domain/insights.js'
import type { NotificationChannel } from '../core/domain/chat-notify.js'
import type { InsightsPort,
  ApiKeyRepository,
  AvailabilityRepository,
  EventTypeHostRepository,
  TeamRepository,
  BlobStorage,
  BookingListOptions,
  BookingRepository,
  CalendarConnectionRepository,
  EmailMessage,
  EmailSender,
  EngineConfig,
  RateLimiter,
  RateLimitResult,
  Repositories,
  SessionRepository,
  SettingsRepository,
  UserRepository,
} from '../ports.js'

/**
 * A stand-in whose every method throws when called. `impl` supplies the ones a
 * test actually needs; anything else names itself loudly in the failure.
 */
function unimplemented<T extends object>(label: string, impl: Partial<T> = {}): T {
  return new Proxy(impl as T, {
    get(target, prop) {
      const existing = (target as Record<string | symbol, unknown>)[prop]
      if (existing !== undefined) return existing
      return () => {
        throw new Error(`fake: ${label}.${String(prop)} is not implemented`)
      }
    },
  })
}

export interface FakeRepositories extends Repositories {
  /** Direct access for arrange-steps; the flows never see these. */
  readonly state: {
    users: Map<string, User>
    sessions: Map<string, Session>
    magicLinks: Map<string, MagicLinkToken>
    apiKeys: Map<string, ApiKey>
    bookings: Map<string, Booking>
    connections: Map<string, CalendarConnection>
  }
  seedUser(user: Partial<User> & Pick<User, 'id' | 'email'>): User
  seedTeam(team: Partial<Team> & Pick<Team, 'id' | 'slug'>): Team
  seedBooking(booking: Booking): Booking
  /** How many times the session row was rewritten — the sliding-window budget. */
  touchCount(): number
}

export function createFakeRepositories(): FakeRepositories {
  const users = new Map<string, User>()
  const sessions = new Map<string, Session>()
  const magicLinks = new Map<string, MagicLinkToken>()
  const apiKeys = new Map<string, ApiKey>()
  const bookings = new Map<string, Booking>()
  /** Booking id → when its confirmation was claimed; see `claimConfirmation`. */
  const confirmationClaims = new Map<string, number>()
  const teams = new Map<string, Team>()
  const connections = new Map<string, CalendarConnection>()
  const channels = new Map<string, NotificationChannel>()
  /** Keyed by schedule id, not userId — a host can have more than one. */
  const schedules = new Map<string, Schedule>()
  let touches = 0
  let lastBookmark: string | null = null

  const availabilityRepo: AvailabilityRepository = {
    async forUser(userId) {
      for (const s of schedules.values()) if (s.userId === userId && s.isDefault) return s
      return null
    },
    async listForUser(userId) {
      return [...schedules.values()].filter((s) => s.userId === userId)
    },
    async byId(userId, scheduleId) {
      const s = schedules.get(scheduleId)
      return s && s.userId === userId ? s : null
    },
    async create(userId, schedule, actorId) {
      const stored = { ...schedule, userId, createdBy: actorId ?? userId }
      schedules.set(schedule.id, stored)
      return stored
    },
    async update(userId, scheduleId, patch) {
      const existing = schedules.get(scheduleId)
      if (!existing || existing.userId !== userId) return
      schedules.set(scheduleId, { ...existing, ...patch })
    },
    async delete(userId, scheduleId) {
      const existing = schedules.get(scheduleId)
      if (!existing || existing.userId !== userId || existing.isDefault) return false
      const ownedByUser = [...schedules.values()].filter((s) => s.userId === userId)
      // Unlike the real D1 repo, this fake never checks whether an event
      // type still references the schedule — `eventTypes` is unimplemented
      // here (auth-flow tests don't touch it). The real guard is covered
      // against the actual D1 adapter in the Workers test project.
      if (ownedByUser.length <= 1) return false
      schedules.delete(scheduleId)
      return true
    },
    async setDefault(userId, scheduleId) {
      const target = schedules.get(scheduleId)
      if (!target || target.userId !== userId) return false
      for (const s of schedules.values()) if (s.userId === userId) s.isDefault = false
      target.isDefault = true
      return true
    },
    async saveIfAbsent(userId, schedule) {
      const hasDefault = [...schedules.values()].some((s) => s.userId === userId && s.isDefault)
      if (!hasDefault) schedules.set(schedule.id, { ...schedule, userId, isDefault: true })
    },
  }

  const userRepo: UserRepository = {
    async byId(id) {
      return users.get(id) ?? null
    },
    async byEmail(email) {
      const wanted = email.toLowerCase()
      for (const u of users.values()) if (u.email.toLowerCase() === wanted) return u
      return null
    },
    async bySlug(slug) {
      for (const u of users.values()) if (u.slug === slug) return u
      return null
    },
    async create(user) {
      const created: User = { ...user, createdAt: Date.now() }
      users.set(created.id, created)
      lastBookmark = `bm-${users.size}`
      return created
    },
    async listAll() {
      return [...users.values()].sort((a, b) => a.createdAt - b.createdAt)
    },
    async listDigestRecipients() {
      return [...users.values()].filter((u) => u.digestHour !== null && u.digestHour !== undefined)
    },
    async claimDigest(id, localDate) {
      const u = users.get(id)
      if (!u || u.digestSentOn === localDate) return false
      users.set(id, { ...u, digestSentOn: localDate })
      return true
    },
    async count() {
      return users.size
    },
    async demoteAdmin(id) {
      const target = users.get(id)
      if (!target || target.role !== 'admin') return false
      const admins = [...users.values()].filter((u) => u.role === 'admin').length
      if (admins <= 1) return false
      users.set(id, { ...target, role: 'member' })
      return true
    },
    async update(id, patch) {
      const existing = users.get(id)
      if (!existing) return true
      if (patch.slug !== undefined) {
        for (const u of users.values()) {
          if (u.id !== id && u.slug === patch.slug) return false
        }
      }
      users.set(id, { ...existing, ...patch })
      return true
    },
  }

  const sessionRepo: SessionRepository = {
    async byIdHash(idHash) {
      return sessions.get(idHash) ?? null
    },
    async create(session) {
      sessions.set(session.idHash, session)
    },
    async touch(idHash, expiresAt, bookmark) {
      const existing = sessions.get(idHash)
      if (!existing) return
      touches++
      sessions.set(idHash, { ...existing, expiresAt, bookmark: bookmark ?? existing.bookmark })
    },
    async delete(idHash) {
      sessions.delete(idHash)
    },
    async deleteAllForUser(userId) {
      for (const [hash, s] of sessions) if (s.userId === userId) sessions.delete(hash)
    },
    async createMagicLink(token) {
      magicLinks.set(token.tokenHash, { ...token, email: token.email.toLowerCase() })
    },
    /** Delete-and-return in one step, mirroring `DELETE … RETURNING` in D1. */
    async consumeMagicLink(tokenHash, now) {
      const found = magicLinks.get(tokenHash)
      if (!found) return null
      magicLinks.delete(tokenHash)
      return found.expiresAt > now ? found : null
    },
  }

  const apiKeyRepo: ApiKeyRepository = {
    async byPrefix(prefix) {
      for (const k of apiKeys.values()) if (k.prefix === prefix) return k
      return null
    },
    async listForUser(userId) {
      return [...apiKeys.values()].filter((k) => k.userId === userId)
    },
    async create(key) {
      apiKeys.set(key.id, key)
    },
    async delete(id) {
      apiKeys.delete(id)
    },
    async touchLastUsed(id, at) {
      const existing = apiKeys.get(id)
      if (existing) apiKeys.set(id, { ...existing, lastUsedAt: at })
    },
  }

  const bookingRepo = unimplemented<BookingRepository>('bookings', {
    async byId(id: string) {
      return bookings.get(id) ?? null
    },
    async byManageToken(tokenHash: string) {
      for (const b of bookings.values()) if (b.manageTokenHash === tokenHash) return b
      return null
    },
    async listForHost(hostUserId: string, range: Interval) {
      // Overlap, as D1 does — a booking that merely crosses into the range is returned too.
      return [...bookings.values()]
        .filter((b) => (b.hostUserIds.includes(hostUserId) || b.hostUserId === hostUserId) && b.startUtc < range.end && b.endUtc > range.start)
        .sort((a, b) => a.startUtc - b.startUtc)
    },
    async statsForEventTypes(eventTypeIds: string[], range: Interval) {
      const out = new Map<string, { eventTypeId: string; day: string; booked: number; rescheduled: number; cancelled: number }>()
      const bump = (id: string, at: number, k: 'booked' | 'rescheduled' | 'cancelled') => {
        const day = new Date(at).toISOString().slice(0, 10)
        const key = `${id}|${day}`
        const row = out.get(key) ?? { eventTypeId: id, day, booked: 0, rescheduled: 0, cancelled: 0 }
        row[k] += 1
        out.set(key, row)
      }
      for (const b of bookings.values()) {
        if (!eventTypeIds.includes(b.eventTypeId)) continue
        if (b.createdAt >= range.start && b.createdAt < range.end) bump(b.eventTypeId, b.createdAt, b.rescheduleOf ? 'rescheduled' : 'booked')
        if (b.status === 'cancelled' && b.cancelledAt !== null && b.cancelledAt >= range.start && b.cancelledAt < range.end) bump(b.eventTypeId, b.cancelledAt, 'cancelled')
      }
      return [...out.values()]
    },
    async listForHostByStatus(hostUserId: string, opts: BookingListOptions) {
      const mine = [...bookings.values()].filter((b) => b.hostUserId === hostUserId || b.hostUserIds.includes(hostUserId))
      if (opts.view === 'upcoming') {
        return mine
          .filter((b) => b.status === 'confirmed' && b.endUtc > opts.now)
          .sort((a, b) => a.startUtc - b.startUtc)
          .slice(0, opts.limit)
      }
      if (opts.view === 'past') {
        return mine
          .filter((b) => b.status === 'confirmed' && b.endUtc <= opts.now)
          .sort((a, b) => b.startUtc - a.startUtc)
          .slice(0, opts.limit)
      }
      return mine
        .filter((b) => b.status === 'cancelled')
        .sort((a, b) => (b.cancelledAt ?? b.startUtc) - (a.cancelledAt ?? a.startUtc))
        .slice(0, opts.limit)
    },
    async setExternalEventIds(bookingId: string, ids: Record<string, string>) {
      const existing = bookings.get(bookingId)
      if (existing) bookings.set(bookingId, { ...existing, externalEventIds: ids })
    },
    async setSyncResult(bookingId: string, ids: Record<string, string>, conferenceUrl: string | null) {
      const existing = bookings.get(bookingId)
      if (existing) bookings.set(bookingId, { ...existing, externalEventIds: ids, conferenceUrl })
    },
    // Host columns only. The fake keeps no slot_locks, so the bucket
    // arguments are ignored and a conflict is never reported here — that
    // invariant is exercised against the real D1 adapter in the Workers
    // project, where a fake that faked the constraint would prove nothing.
    async replaceHosts(bookingId: string, _expected: string[], hostUserIds: string[], primaryHostId: string) {
      const existing = bookings.get(bookingId)
      if (!existing || existing.status !== 'confirmed') return null
      const updated: Booking = { ...existing, hostUserIds, hostUserId: primaryHostId }
      bookings.set(bookingId, updated)
      return updated
    },
    async claimConfirmation(bookingId: string, at: number) {
      // Mirrors the D1 guard's OUTCOME, which is what callers depend on: the
      // first caller wins, every later one is refused.
      const existing = bookings.get(bookingId)
      if (!existing || existing.status !== 'confirmed') return false
      if (confirmationClaims.has(bookingId)) return false
      confirmationClaims.set(bookingId, at)
      return true
    },
    async releaseConfirmationClaim(bookingId: string) {
      confirmationClaims.delete(bookingId)
    },
    async rotateManageToken(bookingId: string, tokenHash: string) {
      const existing = bookings.get(bookingId)
      if (existing) bookings.set(bookingId, { ...existing, manageTokenHash: tokenHash })
    },
  })

  const connectionRepo = unimplemented<CalendarConnectionRepository>('connections', {
    async byId(id: string) {
      return connections.get(id) ?? null
    },
    async listForUser(userId: string) {
      return [...connections.values()].filter((c) => c.userId === userId)
    },
    async create(conn: CalendarConnection) {
      connections.set(conn.id, conn)
      return conn
    },
    async updateCalendars(id: string, patch: { read: string[]; write: string | null }) {
      const existing = connections.get(id)
      if (existing) {
        connections.set(id, { ...existing, calendarIdsRead: patch.read, calendarIdWrite: patch.write })
      }
    },
    async delete(id: string) {
      connections.delete(id)
    },
  })

  return {
    users: userRepo,
    sessions: sessionRepo,
    apiKeys: apiKeyRepo,
    bookings: bookingRepo,
    async telemetryCounts() {
      return { users: users.size, eventTypes: 0, bookings: bookings.size }
    },
    eventTypes: unimplemented('eventTypes'),
    // No explicit host sets in the core fakes: every team event type is
    // "all members, required, default schedules", which is what an empty
    // result means everywhere this is read.
    eventTypeHosts: unimplemented<EventTypeHostRepository>('eventTypeHosts', {
      async forEventType() {
        return []
      },
      async ensure() {},
    }),
    availability: availabilityRepo,
    slotLocks: unimplemented('slotLocks'),
    // Enough of a real teams repo for the flows core tests exercise —
    // signup's slug allocation reads teams.bySlug on every candidate, so a
    // throwing stub would fail every login test.
    teams: unimplemented<TeamRepository>('teams', {
      async bySlug(slug: string) {
        for (const t of teams.values()) if (t.slug === slug) return t
        return null
      },
      async byId(id: string) {
        return teams.get(id) ?? null
      },
      async memberships() {
        return []
      },
    }),
    connections: connectionRepo,
    webhooks: unimplemented('webhooks'),
    channels: {
      async listForOwner(ownerKind, ownerId) {
        return [...channels.values()].filter((c) => c.ownerKind === ownerKind && c.ownerId === ownerId && c.active)
      },
      async byId(id) {
        return channels.get(id) ?? null
      },
      async create(ch) {
        channels.set(ch.id, ch)
      },
      async delete(id) {
        channels.delete(id)
      },
    },
    polls: unimplemented('polls'),
    idempotency: unimplemented('idempotency'),
    settings: createFakeSettings(),
    bookmark() {
      return lastBookmark
    },
    state: { users, sessions, magicLinks, apiKeys, bookings, connections },
    seedUser(user) {
      const full: User = {
        name: 'Seed User',
        tz: 'UTC',
        slug: user.id,
        avatarKey: null,
        company: null,
        jobTitle: null,
        companyUrl: null,
        role: 'member',
        createdAt: 0,
        ...user,
      }
      users.set(full.id, full)
      return full
    },
    seedTeam(team) {
      const full: Team = { name: 'Seed Team', logoKey: null, showName: true, createdAt: 0, ...team }
      teams.set(full.id, full)
      return full
    },
    seedBooking(booking) {
      bookings.set(booking.id, booking)
      return booking
    },
    touchCount() {
      return touches
    },
  }
}

export interface FakeRateLimiter extends RateLimiter {
  /** Every call, in order, so a test can assert BOTH scopes were checked. */
  readonly calls: Array<{ scope: string; identifier: string; limit: number; windowSeconds: number }>
  /** Force the next and all later checks on a scope to deny. */
  deny(scope: string): void
}

/** A counter, not a token bucket — the DO owns the real algorithm. */
export function createFakeRateLimiter(): FakeRateLimiter {
  const calls: FakeRateLimiter['calls'] = []
  const counts = new Map<string, number>()
  const denied = new Set<string>()

  return {
    calls,
    deny(scope) {
      denied.add(scope)
    },
    async check(scope, identifier, limit, windowSeconds): Promise<RateLimitResult> {
      calls.push({ scope, identifier, limit, windowSeconds })
      const key = `${scope}:${identifier}`
      const used = (counts.get(key) ?? 0) + 1
      counts.set(key, used)
      const allowed = !denied.has(scope) && used <= limit
      return {
        allowed,
        remaining: Math.max(0, limit - used),
        resetAt: windowSeconds * 1000,
      }
    },
  }
}

export interface FakeEmailSender extends EmailSender {
  readonly sent: EmailMessage[]
}

export function createFakeEmailSender(): FakeEmailSender {
  const sent: EmailMessage[] = []
  return {
    sent,
    async send(message) {
      sent.push(message)
    },
  }
}

export interface FakeBlobStorage extends BlobStorage {
  /** Direct access for assertions — what got stored, and under which key. */
  readonly stored: Map<string, { bytes: Uint8Array; contentType: string }>
}

export function createFakeBlobStorage(): FakeBlobStorage {
  const stored = new Map<string, { bytes: Uint8Array; contentType: string }>()
  return {
    stored,
    async get(key) {
      return stored.get(key) ?? null
    },
    async put(key, bytes, contentType) {
      stored.set(key, { bytes, contentType })
    },
  }
}

export function fakeConfig(overrides: Partial<EngineConfig> = {}): EngineConfig {
  return {
    baseUrl: 'https://punctual.test',
    brandName: 'Punctual',
    supportEmail: 'help@punctual.test',
    fromEmail: 'no-reply@punctual.test',
    fromName: 'Punctual',
    // A configured deployment by default: the fake stands in for a healthy
    // instance, and defaulting to 'console' would make every dashboard test
    // render the not-configured banner. Tests that want it override this.
    emailDelivery: 'brevo',
    telemetryEnabled: false,
    ...overrides,
  }
}

export function createFakeSettings(): SettingsRepository {
  const store = new Map<string, string>()
  return {
    async get(key) {
      return store.get(key) ?? null
    },
    async getMany(keys) {
      return Object.fromEntries(keys.filter((k) => store.has(k)).map((k) => [k, store.get(k)!]))
    },
    async set(key, value) {
      store.set(key, value)
    },
  }
}

/**
 * An in-memory `InsightsPort`: every recorded view is kept and `query`
 * aggregates it, so a test can exercise the Insights page end to end.
 */
export interface FakeInsights extends InsightsPort {
  recorded: InsightEvent[]
  /** Forget every recorded view. */
  reset(): void
  /** Flip to simulate a deployment without a token: `query` returns null. */
  readable: boolean
  /** Timestamp the next recorded events with (epoch ms); defaults to now. */
  at: number | null
}

export function createFakeInsights(): FakeInsights {
  const stamped: Array<{ event: InsightEvent; at: number }> = []
  const self: FakeInsights = {
    enabled: true,
    canRead: true,
    readable: true,
    at: null,
    recorded: [],
    reset() {
      self.recorded.length = 0
      stamped.length = 0
    },
    record(event) {
      self.recorded.push(event)
      stamped.push({ event, at: self.at ?? Date.now() })
    },
    async query(eventTypeIds, period) {
      if (!self.readable) return null
      const start = periodStart(period)
      const daily = new Map<string, { eventTypeId: string; day: string; kind: InsightKind; count: number }>()
      const sources = new Map<string, number>()
      for (const { event, at } of stamped) {
        if (!eventTypeIds.includes(event.eventTypeId) || at < start || at >= period.until) continue
        const day = new Date(at).toISOString().slice(0, 10)
        const key = `${event.eventTypeId}|${day}|${event.kind}`
        const row = daily.get(key) ?? { eventTypeId: event.eventTypeId, day, kind: event.kind, count: 0 }
        row.count += 1
        daily.set(key, row)
        if (event.kind === 'page_view') {
          const source = event.utmSource ? `utm:${event.utmSource}` : event.referer
          if (source) sources.set(source, (sources.get(source) ?? 0) + 1)
        }
      }
      return { daily: [...daily.values()], sources: [...sources].map(([source, count]) => ({ source, count })) }
    },
  }
  return self
}
