import { asc, eq } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '#/db'
import { categories, pois } from '#/db/schema'
import { CATEGORY_TYPES, categoryType, isListType } from '#/lib/category-types'
import { MONTH_WEEKS, RECURRENCE_IDS, startOfDay } from '#/lib/event-dates'
import { gallerySchema, linksSchema, photoCreditSchema } from '#/lib/media'
import { slugify } from '#/lib/poi-input'
import { absoluteUrl } from '#/lib/seo'
import { CENTRE, clearableText, issues, mergeDetails, wallTime } from '#/server/events-api'
import { freePoiId, insertPoi, updateStoredPoi } from '#/server/poi-store'

import type { CategoryType } from '#/lib/category-types'

/**
 * /api/pois, server only. Adds and changes places of any type from outside the backoffice.
 *
 * - GET: the categories that hold places, the fields of each type and every place, published or not.
 * - POST: a new place, as a draft unless `published` is true. Same checks as the admin form.
 * - PATCH: changes to a place, by `id`: only the fields sent change; null clears an optional one.
 *
 * The fields of the category's type go in `details`. Unknown fields, and those the type doesn't use,
 * are refused rather than dropped, so nothing sent gets lost unnoticed.
 * Same token as /api/events.
 */

const webUrl = z.url({ protocol: /^https?$/ })
const detailValue = z.union([z.string(), z.number(), z.boolean()])

/** Fields that can be left out, both in a new place and in a change; null is the same as empty. */
const optionalFields = {
  extraCategories: z.array(z.string().min(1)).max(20).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  /** Left out in a new place: on the map if it has coordinates, except recipes and products. */
  showOnMap: z.boolean().optional(),
  featured: z.boolean().optional(),
  published: z.boolean().optional(),
  address: clearableText,
  phone: clearableText,
  email: z.email().nullable().optional(),
  website: webUrl.nullable().optional(),
  imageUrl: z.url({ protocol: /^https$/ }).nullable().optional(),
  imageCredit: photoCreditSchema.nullable().optional(),
  gallery: gallerySchema.optional(),
  links: linksSchema.optional(),
  startsAt: wallTime.optional(),
  endsAt: wallTime.nullable().optional(),
  allDay: z.boolean().optional(),
  recurrence: z.enum(RECURRENCE_IDS).nullable().optional(),
  recurrenceUntil: wallTime.nullable().optional(),
  recurrenceWeeks: z.array(z.number().int().refine((week) => (MONTH_WEEKS as readonly number[]).includes(week))).optional(),
  recurrenceDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  details: z.record(z.string(), detailValue.nullable()).optional(),
}

const texts = {
  name: z.string().trim().min(1),
  summary: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1),
  area: z.string().trim().min(1),
}

const placeInput = z.strictObject({
  /** Address of the page, /luoghi/<id>: from the name if missing, made unique. */
  id: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Solo lettere minuscole, numeri e trattini')
    .optional(),
  category: z.string().min(1),
  ...texts,
  ...optionalFields,
})

const placePatch = z.strictObject({
  id: z.string().min(1),
  ...z.object(texts).partial().shape,
  ...optionalFields,
})

const DATE_FIELDS = ['startsAt', 'endsAt', 'allDay', 'recurrence', 'recurrenceUntil', 'recurrenceWeeks', 'recurrenceDays'] as const
const CONTACT_FIELDS = ['address', 'phone', 'email', 'website'] as const

type Changes = Omit<z.output<typeof placePatch>, 'id'>

/** What is wrong with the fields sent for a place of this type, or null. */
function misuse(type: CategoryType, sent: Changes) {
  if ((sent.lat === undefined) !== (sent.lon === undefined)) return 'lat e lon vanno mandate insieme'
  const unused = [
    ...(type.dates ? [] : DATE_FIELDS.filter((key) => sent[key] !== undefined)),
    ...CONTACT_FIELDS.filter((key) => sent[key] !== undefined && !type.contacts.includes(key)),
    ...Object.keys(sent.details ?? {})
      .filter((key) => !type.fields.some((field) => field.key === key))
      .map((key) => `details.${key}`),
  ]
  if (!unused.length) return null
  const known = type.fields.map((field) => field.key).join(', ')
  return `Campi non previsti per il tipo "${type.label}": ${unused.join(', ')}.${known ? ` In details usa: ${known}` : ''}`
}

/** Whether places of a type go on the map as soon as they have coordinates. */
const mapped = (typeId: string) => !['recipe', 'product'].includes(typeId)

const refuse = (error: string, status = 400) => Response.json({ error }, { status })
const failure = (error: unknown) => refuse(error instanceof Error ? error.message : 'Salvataggio non riuscito')

const saved = (id: string, slug: string, published: boolean, onMap: boolean, status: number) =>
  Response.json({ id, published, onMap, page: absoluteUrl(`/luoghi/${id}`), edit: absoluteUrl(`/admin/${slug}/${id}`) }, { status })

/** Categories that hold places: lists only hold other categories. */
async function placeCategories() {
  const all = await db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.id))
  const labels = new Map(all.map((c) => [c.id, c.label]))
  return all
    .filter((c) => !isListType(c.type))
    .map((c) => ({ id: c.id, slug: c.slug, label: c.label, type: c.type, parent: c.parentId ? (labels.get(c.parentId) ?? null) : null }))
}

export async function listPlaces() {
  const [cats, places] = await Promise.all([
    placeCategories(),
    db
      .select({ id: pois.id, name: pois.name, category: pois.category, area: pois.area, published: pois.published })
      .from(pois)
      .orderBy(asc(pois.name)),
  ])
  const types = Object.entries<CategoryType>(CATEGORY_TYPES)
    .filter(([, type]) => !type.list)
    .map(([id, { label, dates = false, contacts, fields }]) => [id, { label, dates, contacts, details: fields }])
  return Response.json({ categories: cats.map(({ slug: _slug, ...c }) => c), types: Object.fromEntries(types), pois: places })
}

export async function createPlace(request: Request) {
  const parsed = placeInput.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return issues(parsed.error)
  const { id, category: categoryId, name, summary, description, area, ...sent } = parsed.data

  const cats = await placeCategories()
  const category = cats.find((c) => c.id === categoryId)
  if (!category) return refuse(`"${categoryId}" non è una categoria con contenuti. Usa una di: ${cats.map((c) => c.id).join(', ')}`)
  const type = categoryType(category.type)
  const wrong = misuse(type, sent)
  if (wrong) return refuse(wrong)

  const located = sent.lat !== undefined
  if (sent.showOnMap && !located) return refuse('showOnMap: per stare sulla mappa servono lat e lon')
  const showOnMap = sent.showOnMap ?? (located && mapped(category.type))
  const published = sent.published ?? false
  const allDay = sent.allDay ?? false
  const day = (date: Date | null | undefined) => (date && allDay ? startOfDay(date) : (date ?? null))
  try {
    const place = await insertPoi({
      id: id ?? (await freePoiId(slugify(name))),
      category: category.id,
      extraCategories: sent.extraCategories ?? [],
      name,
      summary,
      description,
      area,
      lat: sent.lat ?? CENTRE.lat,
      lon: sent.lon ?? CENTRE.lon,
      featured: sent.featured ?? false,
      showOnMap,
      published,
      imageUrl: sent.imageUrl ?? null,
      ownPhoto: false,
      imageCredit: sent.imageUrl ? (sent.imageCredit ?? null) : null,
      address: sent.address ?? null,
      phone: sent.phone ?? null,
      email: sent.email ?? null,
      website: sent.website ?? null,
      startsAt: day(sent.startsAt),
      endsAt: day(sent.endsAt),
      allDay,
      recurrence: sent.recurrence ?? null,
      recurrenceUntil: sent.recurrenceUntil ?? null,
      recurrenceWeeks: sent.recurrenceWeeks ?? [],
      recurrenceDays: sent.recurrenceDays ?? [],
      gallery: sent.gallery ?? [],
      links: sent.links ?? [],
      track: null,
      sortOrder: 0,
      details: mergeDetails({}, sent.details ?? {}),
    })
    return saved(place.id, category.slug, published, showOnMap, 201)
  } catch (error) {
    return failure(error)
  }
}

export async function updatePlace(request: Request) {
  const parsed = placePatch.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return issues(parsed.error)
  const { id, ...sent } = parsed.data

  const [current] = await db.select().from(pois).where(eq(pois.id, id))
  const category = (await placeCategories()).find((c) => c.id === current?.category)
  if (!current || !category) return refuse(`Nessun contenuto con id "${id}"`, 404)
  const wrong = misuse(categoryType(category.type), sent)
  if (wrong) return refuse(wrong)

  const { details, ...change } = sent
  const { createdAt: _created, updatedAt: _updated, ...stored } = current
  const next = { ...stored, ...Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)) }
  // Added without coordinates, so kept off the map: now it has them.
  const unplaced = !current.showOnMap && current.lat === CENTRE.lat && current.lon === CENTRE.lon
  if (unplaced && change.lat !== undefined && change.showOnMap === undefined) next.showOnMap = mapped(category.type)
  // Another photo doesn't keep the credit of the one it replaces.
  if (next.imageUrl !== current.imageUrl) {
    next.ownPhoto = false
    if (change.imageCredit === undefined) next.imageCredit = null
  }
  if (!next.imageUrl) next.imageCredit = null
  // Dates of all-day events start at midnight, as in the admin.
  const day = (date: Date | null) => (date && next.allDay ? startOfDay(date) : date)
  try {
    await updateStoredPoi({
      ...next,
      startsAt: day(next.startsAt),
      endsAt: day(next.endsAt),
      details: mergeDetails(current.details, details ?? {}),
    })
  } catch (error) {
    return failure(error)
  }
  return saved(id, category.slug, next.published, next.showOnMap, 200)
}
