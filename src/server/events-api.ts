import { createHash, timingSafeEqual } from 'node:crypto'

import { and, asc, eq, gte, inArray, isNotNull, or } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '#/db'
import { categories, pois } from '#/db/schema'
import { categoryType } from '#/lib/category-types'
import { MONTH_WEEKS, RECURRENCE_IDS, nextOccurrence, parseWallTime, startOfDay } from '#/lib/event-dates'
import { photoCreditSchema } from '#/lib/media'
import { slugify } from '#/lib/poi-input'
import { absoluteUrl } from '#/lib/seo'
import { freePoiId, insertPoi, updateStoredPoi } from '#/server/poi-store'

/**
 * /api/events, server only. Adds events from outside the backoffice, e.g. `npm run event:add` driven by Claude.
 *
 * - GET: the event categories and the upcoming events, to choose a category and avoid doubles.
 * - POST: a new event, as a draft unless `published` is true. Same checks as the admin form.
 * - PATCH: changes to an event, by `id`: only the fields sent change; null clears an optional one.
 *
 * Every other kind of place, and its category's own fields, go through /api/pois (src/server/pois-api.ts).
 *
 * All need `Authorization: Bearer <EVENTS_API_TOKEN>`; without that variable the API is off.
 */

/** Centre of Camaiore: where a place without coordinates goes, kept off the map. */
export const CENTRE = { lat: 43.9418, lon: 10.3022 }

/** "2026-12-08T21:00" or "2026-12-08", on the clock of Camaiore. */
export const wallTime = z.string().transform((value, ctx) => {
  const date = parseWallTime(value.trim())
  if (!date) ctx.addIssue({ code: 'custom', message: 'Usa AAAA-MM-GG o AAAA-MM-GGTHH:MM (ora di Camaiore)' })
  return date ?? new Date(NaN)
})

const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || null)

const eventInput = z.object({
  /** Address of the page, /luoghi/<id>: from the name if missing, made unique. */
  id: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Solo lettere minuscole, numeri e trattini')
    .optional(),
  category: z.string().min(1),
  extraCategories: z.array(z.string().min(1)).max(20).default([]),
  name: z.string().trim().min(1),
  summary: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1),
  area: z.string().trim().min(1),
  startsAt: wallTime,
  endsAt: wallTime.optional(),
  allDay: z.boolean().default(false),
  recurrence: z.enum(RECURRENCE_IDS).optional(),
  recurrenceUntil: wallTime.optional(),
  recurrenceWeeks: z.array(z.number().int().refine((week) => (MONTH_WEEKS as readonly number[]).includes(week))).default([]),
  recurrenceDays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  address: optionalText,
  website: z.url({ protocol: /^https?$/ }).optional(),
  imageUrl: z.url({ protocol: /^https$/ }).optional(),
  imageCredit: photoCreditSchema.optional(),
  organizer: optionalText,
  price: optionalText,
  booking: z.boolean().default(false),
  featured: z.boolean().default(false),
  published: z.boolean().default(false),
})

export type EventApiInput = z.input<typeof eventInput>

/** Optional text in a change: null or "" clears it, left out keeps it. */
export const clearableText = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((value) => (value === undefined ? undefined : value || null))

const eventPatch = z.object({
  id: z.string().min(1),
  extraCategories: z.array(z.string().min(1)).max(20).optional(),
  name: z.string().trim().min(1).optional(),
  summary: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().min(1).optional(),
  area: z.string().trim().min(1).optional(),
  startsAt: wallTime.optional(),
  endsAt: wallTime.nullable().optional(),
  allDay: z.boolean().optional(),
  recurrence: z.enum(RECURRENCE_IDS).nullable().optional(),
  recurrenceUntil: wallTime.nullable().optional(),
  recurrenceWeeks: z.array(z.number().int().refine((week) => (MONTH_WEEKS as readonly number[]).includes(week))).optional(),
  recurrenceDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  address: clearableText,
  website: z.url({ protocol: /^https?$/ }).nullable().optional(),
  organizer: clearableText,
  price: clearableText,
  booking: z.boolean().optional(),
  featured: z.boolean().optional(),
  published: z.boolean().optional(),
})

export type EventApiPatch = z.input<typeof eventPatch>

export const issues = (error: z.ZodError) =>
  Response.json({ error: error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; ') }, { status: 400 })

const SHA = (value: string) => createHash('sha256').update(value).digest()

/** Null when the request carries the token, otherwise the response refusing it. */
export function unauthorized(request: Request) {
  const token = process.env.EVENTS_API_TOKEN
  if (!token || token.length < 32) return Response.json({ error: 'API non attiva: manca EVENTS_API_TOKEN (almeno 32 caratteri).' }, { status: 503 })
  const sent = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1] ?? ''
  // Hashed first, so the comparison takes the same time whatever the length.
  if (!timingSafeEqual(SHA(sent), SHA(token))) return Response.json({ error: 'Token non valido' }, { status: 401 })
  return null
}

/** Categories whose places are events. */
async function eventCategories() {
  const all = await db
    .select({ id: categories.id, slug: categories.slug, label: categories.label, type: categories.type, parentId: categories.parentId })
    .from(categories)
  const labels = new Map(all.map((c) => [c.id, c.label]))
  return all
    .filter((c) => categoryType(c.type).dates)
    .map((c) => ({ id: c.id, slug: c.slug, label: c.label, parent: c.parentId ? (labels.get(c.parentId) ?? null) : null }))
}

export async function listEvents() {
  const cats = await eventCategories()
  const today = startOfDay(new Date())
  const upcoming = cats.length
    ? await db
        .select({
          id: pois.id,
          name: pois.name,
          category: pois.category,
          published: pois.published,
          startsAt: pois.startsAt,
          endsAt: pois.endsAt,
          allDay: pois.allDay,
          recurrence: pois.recurrence,
          recurrenceUntil: pois.recurrenceUntil,
          recurrenceWeeks: pois.recurrenceWeeks,
          recurrenceDays: pois.recurrenceDays,
        })
        .from(pois)
        .where(
          and(
            inArray(
              pois.category,
              cats.map((c) => c.id),
            ),
            or(gte(pois.startsAt, today), gte(pois.endsAt, today), isNotNull(pois.recurrence)),
          ),
        )
        .orderBy(asc(pois.startsAt))
    : []
  // Repeating events whose last time is past are over too.
  const next = upcoming.flatMap(({ id, name, category, published, ...dates }) => {
    const occurrence = nextOccurrence(dates)
    return occurrence ? [{ id, name, category, published, next: occurrence.start }] : []
  })
  return Response.json({ categories: cats.map(({ slug: _slug, ...c }) => c), upcoming: next })
}

export async function createEvent(request: Request) {
  const parsed = eventInput.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return issues(parsed.error)
  const event = parsed.data
  const cats = await eventCategories()
  const category = cats.find((c) => c.id === event.category)
  if (!category) {
    return Response.json({ error: `"${event.category}" non è una categoria di eventi. Usa una di: ${cats.map((c) => c.id).join(', ')}` }, { status: 400 })
  }

  const located = event.lat !== undefined && event.lon !== undefined
  const allDay = event.allDay
  try {
    const { id } = await insertPoi({
      id: event.id ?? (await freePoiId(slugify(event.name))),
      category: event.category,
      extraCategories: event.extraCategories,
      name: event.name,
      summary: event.summary,
      description: event.description,
      area: event.area,
      lat: located ? event.lat! : CENTRE.lat,
      lon: located ? event.lon! : CENTRE.lon,
      featured: event.featured,
      showOnMap: located,
      published: event.published,
      imageUrl: event.imageUrl ?? null,
      ownPhoto: false,
      imageCredit: event.imageUrl ? (event.imageCredit ?? null) : null,
      address: event.address,
      phone: null,
      email: null,
      website: event.website ?? null,
      startsAt: allDay ? startOfDay(event.startsAt) : event.startsAt,
      endsAt: event.endsAt ? (allDay ? startOfDay(event.endsAt) : event.endsAt) : null,
      allDay,
      recurrence: event.recurrence ?? null,
      recurrenceUntil: event.recurrenceUntil ?? null,
      recurrenceWeeks: event.recurrenceWeeks,
      recurrenceDays: event.recurrenceDays,
      gallery: [],
      links: [],
      track: null,
      sortOrder: 0,
      details: {
        ...(event.organizer && { organizer: event.organizer }),
        ...(event.price && { price: event.price }),
        booking: event.booking,
      },
    })
    return Response.json(
      {
        id,
        published: event.published,
        onMap: located,
        page: absoluteUrl(`/luoghi/${id}`),
        edit: absoluteUrl(`/admin/${category.slug}/${id}`),
      },
      { status: 201 },
    )
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Salvataggio non riuscito' }, { status: 400 })
  }
}

/** The stored details with the changes: left out keeps a value, null removes it. */
export function mergeDetails(stored: Record<string, string | number | boolean>, changes: Record<string, string | number | boolean | null | undefined>) {
  const details = { ...stored }
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) delete details[key]
    else if (value !== undefined) details[key] = value
  }
  return details
}

export async function updateEvent(request: Request) {
  const parsed = eventPatch.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return issues(parsed.error)
  const { id, organizer, price, booking, lat, lon, ...change } = parsed.data
  if ((lat === undefined) !== (lon === undefined)) return Response.json({ error: 'lat e lon vanno mandate insieme' }, { status: 400 })

  const [current] = await db.select().from(pois).where(eq(pois.id, id))
  const category = (await eventCategories()).find((c) => c.id === current?.category)
  if (!current || !category) return Response.json({ error: `Nessun evento con id "${id}"` }, { status: 404 })

  // Left out: unchanged. Dates of all-day events start at midnight, as in the admin.
  const allDay = change.allDay ?? current.allDay
  const day = (date: Date | null | undefined) => (date && allDay ? startOfDay(date) : date)
  const { createdAt: _created, updatedAt: _updated, ...stored } = current
  try {
    await updateStoredPoi({
      ...stored,
      ...Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)),
      startsAt: day(change.startsAt ?? current.startsAt) ?? null,
      endsAt: change.endsAt === undefined ? day(current.endsAt) ?? null : (day(change.endsAt) ?? null),
      allDay,
      ...(lat !== undefined && lon !== undefined && { lat, lon, showOnMap: true }),
      details: mergeDetails(current.details, { organizer, price, booking }),
    })
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Salvataggio non riuscito' }, { status: 400 })
  }
  return Response.json({
    id,
    published: change.published ?? current.published,
    onMap: lat !== undefined || current.showOnMap,
    page: absoluteUrl(`/luoghi/${id}`),
    edit: absoluteUrl(`/admin/${category.slug}/${id}`),
  })
}
