import { z } from 'zod'

import { detailsSchema } from '#/lib/category-types'
import { MONTH_WEEKS, RECURRENCE_IDS, WEEK_DAYS, weekday } from '#/lib/event-dates'
import { gallerySchema, linksSchema, photoCreditSchema, trackSchema } from '#/lib/media'

import type { CategoryType } from '#/lib/category-types'

/** Fields shared by every place; empty optional fields are sent as null. */
const poiFields = z.object({
  id: z
    .string()
    .min(1, 'Obbligatorio')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Solo lettere minuscole, numeri e trattini'),
  /** Id in the `categories` table (checked by its foreign key). */
  category: z.string().min(1),
  /** Other categories it is listed in; the main one and repeats are dropped. */
  extraCategories: z.array(z.string().min(1)).max(20),
  name: z.string().trim().min(1, 'Obbligatorio'),
  summary: z.string().trim().min(1, 'Obbligatorio').max(160, 'Al massimo 160 caratteri'),
  description: z.string().trim().min(1, 'Obbligatorio'),
  area: z.string().trim().min(1, 'Obbligatorio'),
  lat: z.number({ error: 'Scegli la posizione' }).min(-90).max(90),
  lon: z.number({ error: 'Scegli la posizione' }).min(-180).max(180),
  featured: z.boolean(),
  showOnMap: z.boolean(),
  published: z.boolean(),
  imageUrl: z.url('Indirizzo non valido').nullable(),
  ownPhoto: z.boolean(),
  imageCredit: photoCreditSchema.nullable(),
  address: z.string().trim().nullable(),
  phone: z.string().trim().nullable(),
  email: z.email('Email non valida').nullable(),
  website: z.url('Indirizzo non valido').nullable(),
  startsAt: z.date().nullable(),
  endsAt: z.date().nullable(),
  allDay: z.boolean(),
  recurrence: z.enum(RECURRENCE_IDS).nullable(),
  recurrenceUntil: z.date().nullable(),
  recurrenceWeeks: z.array(z.number().int().refine((week) => (MONTH_WEEKS as readonly number[]).includes(week), 'Settimana non valida')),
  /** For weekly and monthly-by-week events: the days of the week, 0 Sunday. Missing from forms opened before it existed. */
  recurrenceDays: z.array(z.number().int().min(0, 'Giorno non valido').max(6, 'Giorno non valido')).max(7).default([]),
  gallery: gallerySchema,
  links: linksSchema,
  track: trackSchema.nullable(),
  sortOrder: z.number().int(),
})

/** What the admin sends: `details` is checked once the category's type is known. */
export const poiInput = poiFields.extend({
  details: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
})

export type PoiInput = z.infer<typeof poiInput>

/** A place of a category of the given type: its own fields, and dates for events. */
export const poiInputFor = (type: CategoryType) =>
  poiFields
    .extend({ details: detailsSchema(type) })
    .refine((poi) => !type.dates || poi.startsAt, { path: ['startsAt'], error: 'Obbligatorio per gli eventi' })
    .refine((poi) => !poi.startsAt || !poi.endsAt || poi.endsAt >= poi.startsAt, {
      path: ['endsAt'],
      error: "Deve essere dopo l'inizio",
    })
    .refine((poi) => !poi.recurrence || !poi.startsAt || !poi.recurrenceUntil || poi.recurrenceUntil >= poi.startsAt, {
      path: ['recurrenceUntil'],
      error: "Deve essere dopo l'inizio",
    })
    .refine((poi) => poi.recurrence !== 'monthlyWeekday' || poi.recurrenceWeeks.length > 0, {
      path: ['recurrenceWeeks'],
      error: 'Scegli almeno una settimana',
    })
    // Clear what the type doesn't use, so switching type leaves nothing stale behind.
    .transform((poi) => ({
      ...poi,
      startsAt: type.dates ? poi.startsAt : null,
      endsAt: type.dates ? poi.endsAt : null,
      allDay: type.dates ? poi.allDay : false,
      recurrence: type.dates ? poi.recurrence : null,
      recurrenceUntil: type.dates && poi.recurrence ? poi.recurrenceUntil : null,
      recurrenceWeeks: type.dates && poi.recurrence === 'monthlyWeekday' ? [...new Set(poi.recurrenceWeeks)] : [],
      // The day of the start is always one of them; alone, it needs no list.
      recurrenceDays: type.dates && poi.startsAt && (poi.recurrence === 'weekly' || poi.recurrence === 'monthlyWeekday') ? repeatDaysOf(poi.startsAt, poi.recurrenceDays) : [],
      address: type.contacts.includes('address') ? poi.address : null,
      phone: type.contacts.includes('phone') ? poi.phone : null,
      email: type.contacts.includes('email') ? poi.email : null,
      website: type.contacts.includes('website') ? poi.website : null,
    }))

/** The days to store: the start's and the others, in calendar order; just the start's is stored as none. */
function repeatDaysOf(startsAt: Date, days: number[]) {
  const all = WEEK_DAYS.filter((day) => day === weekday(startsAt) || days.includes(day))
  return all.length > 1 ? all : []
}

/** "Osteria del Borgo" → "osteria-del-borgo" */
export const slugify = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' e ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
