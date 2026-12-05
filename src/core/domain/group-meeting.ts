/**
 * A booking with many guests.
 *
 * `guestEmail` stays what it always was, one address, so everything that
 * reads it keeps working; the full list lives in `booking.group`. Guests of
 * a group meeting are not shown each other's addresses, and none of them
 * gets the manage link: it would let one guest cancel everybody's meeting.
 */

import type { Booking, EventType, GroupGuest } from './types.js'

/** The event type as this booking presents it: a group meeting carries its own title and place. */
export function meetingFor(eventType: EventType, booking: Pick<Booking, 'group'>): EventType {
  const g = booking.group
  if (!g) return eventType
  return {
    ...eventType,
    title: g.title,
    description: g.description,
    ...(g.inPersonAt ? { locationType: 'in_person' as const, locationValue: g.inPersonAt } : {}),
  }
}

export function guestsOf(booking: Booking): GroupGuest[] {
  return booking.group?.guests ?? [{ email: booking.guestEmail, name: booking.guestName, tz: booking.guestTimezone }]
}

/** The booking as one guest sees it: their own name, address and time zone. */
export function seenBy(booking: Booking, guest: GroupGuest): Booking {
  return { ...booking, guestName: guest.name, guestEmail: guest.email, guestTimezone: guest.tz }
}
