import { boolean, doublePrecision, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'

import type { DetailValues } from '../lib/category-types.ts'
import type { RecurrenceId } from '../lib/event-dates.ts'
import type { GalleryPhoto, PhotoCredit, PoiLink, Track } from '../lib/media.ts'
import type { ItineraryModeId, ItineraryStop } from '../lib/itineraries.ts'
import type { ContactTopic } from '../lib/contact.ts'

// ── Auth (Better Auth + its admin plugin) ────────────────────────────────────

export const user = pgTable('user', {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text(),
  /** `admin` or `editor`, see src/lib/permissions.ts. */
  role: text(),
  banned: boolean().default(false),
  banReason: text('ban_reason'),
  banExpires: timestamp('ban_expires'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
})

export const session = pgTable(
  'session',
  {
    id: text().primaryKey(),
    expiresAt: timestamp('expires_at').notNull(),
    token: text().notNull().unique(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    impersonatedBy: text('impersonated_by'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('session_user_id_idx').on(t.userId)],
)

export const account = pgTable(
  'account',
  {
    id: text().primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text(),
    password: text(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('account_user_id_idx').on(t.userId)],
)

export const verification = pgTable(
  'verification',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)],
)

// ── Content ──────────────────────────────────────────────────────────────────

/** Kinds of places: restaurants, B&Bs, cultural places, events… */
export const categories = pgTable('categories', {
  /** Stable key used in code (e.g. the Gusta page lists `restaurant`). */
  id: text().primaryKey(),
  /** URL segment in the admin: /admin/<slug>. */
  slug: text().notNull().unique(),
  /** Name on the site: legends, filters, labels. */
  label: text().notNull(),
  /** Name of the list in the admin. */
  adminLabel: text('admin_label').notNull(),
  /** "Nuovo …" in the admin. */
  singular: text().notNull(),
  /** Marker and label colour, as #rrggbb. */
  color: text().notNull(),
  /** Decides the fields of its places: id in src/lib/category-types.ts. Subcategories share their parent's, except under a list. */
  type: text().notNull().default('place'),
  /** Section of the site it belongs to (src/data/sections.ts): required for top-level categories, subcategories follow their parent. */
  section: text(),
  /** Parent category, for subcategories: nests to any depth. */
  parentId: text('parent_id').references((): AnyPgColumn => categories.id, { onUpdate: 'cascade', onDelete: 'restrict' }),
  /** Shown among the featured categories on the home page. */
  featured: boolean().notNull().default(false),
  /** Off hides the category, its subcategories and their places from the site; the admin still shows them. */
  visible: boolean().notNull().default(true),
  /** Order of legends, filters and the admin menu, among siblings. */
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})

/** Every point of the tourist map: restaurants, B&Bs, cultural places and events. */
export const pois = pgTable(
  'pois',
  {
    /** Also the URL: /luoghi/<id>. */
    id: text().primaryKey(),
    category: text()
      .notNull()
      // A category can't be deleted while places use it.
      .references(() => categories.id, { onUpdate: 'cascade', onDelete: 'restrict' }),
    /**
     * Other categories the place is listed in too. The main `category` still gives its type,
     * colour and admin address; deleting a category takes it out of here (src/server/categories.ts).
     */
    extraCategories: text('extra_categories').array().notNull().default([]),
    name: text().notNull(),
    summary: text().notNull(),
    description: text().notNull(),
    /** Part of the comune the place is in. */
    area: text().notNull(),
    lat: doublePrecision().notNull(),
    lon: doublePrecision().notNull(),
    /** Shown among the main attractions on the home page. */
    featured: boolean().notNull().default(false),
    /** Shown and numbered on the tourist map: off for recipes, typical products and events. */
    showOnMap: boolean('show_on_map').notNull().default(true),
    /** Unpublished entries are only visible in the admin. */
    published: boolean().notNull().default(true),
    imageUrl: text('image_url'),
    /** The main photo was taken by us: shown in the admin only, never on the site. */
    ownPhoto: boolean('own_photo').notNull().default(false),
    /** Author, licence and source of the main photo, when it is not the site's own. */
    imageCredit: jsonb('image_credit').$type<PhotoCredit>(),
    address: text(),
    phone: text(),
    email: text(),
    website: text(),
    /** Fields of the category's type (src/lib/category-types.ts), e.g. difficulty of a trek. */
    details: jsonb().$type<DetailValues>().notNull().default({}),
    /** Photos shown on the place's page, in order (src/lib/media.ts). */
    gallery: jsonb().$type<GalleryPhoto[]>().notNull().default([]),
    /** Pages about the place elsewhere, each with its name: reports, guides, official sites. */
    links: jsonb().$type<PoiLink[]>().notNull().default([]),
    /** GPS track from a .gpx file, drawn on the place's page; null without one. */
    track: jsonb().$type<Track>(),
    /** Events only. For repeating events, the first occurrence; for all-day events, midnight of the first and last day. */
    startsAt: timestamp('starts_at'),
    endsAt: timestamp('ends_at'),
    /** Events only: dates without a time, each day taken whole. */
    allDay: boolean('all_day').notNull().default(false),
    /** Events only: how often the event repeats (src/lib/event-dates.ts); null takes place once. */
    recurrence: text().$type<RecurrenceId>(),
    /** Events only: last day a repetition can start on; null repeats forever. */
    recurrenceUntil: timestamp('recurrence_until'),
    /** Events repeating `monthlyWeekday`: the weeks of the month, 1–4 and -1 for the last. */
    recurrenceWeeks: integer('recurrence_weeks').array().notNull().default([]),
    /** Events repeating `weekly` or `monthlyWeekday`: the days of the week, 0 Sunday to 6 Saturday; empty is the day of `startsAt`. */
    recurrenceDays: integer('recurrence_days').array().notNull().default([]),
    /** Order on the map, which gives each place its number. */
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index('pois_category_idx').on(t.category)],
)

/** Themed routes through the places: their stops point to `pois` (src/lib/itineraries.ts). */
export const itineraries = pgTable('itineraries', {
  /** Also the URL: /itinerari/<id>. */
  id: text().primaryKey(),
  title: text().notNull(),
  summary: text().notNull(),
  description: text().notNull(),
  /** Free text: "Mezza giornata". */
  duration: text().notNull().default(''),
  /** Every way to travel it: walk, car, bike, transit. */
  modes: jsonb().$type<ItineraryModeId[]>().notNull().default([]),
  /** Free text: "Da maggio a ottobre". */
  season: text().notNull().default(''),
  kidFriendly: boolean('kid_friendly').notNull().default(false),
  petFriendly: boolean('pet_friendly').notNull().default(false),
  /** Places in order, each with a note; a stop whose place is gone or hidden is skipped on the site. */
  stops: jsonb().$type<ItineraryStop[]>().notNull().default([]),
  published: boolean().notNull().default(true),
  /** Order of the list of itineraries. */
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})

// ── Contact messages ─────────────────────────────────────────────────────────

/** Messages sent from the contact page (src/lib/contact.ts), read in the admin. */
export const contactMessages = pgTable(
  'contact_messages',
  {
    id: uuid().primaryKey().defaultRandom(),
    topic: text().$type<ContactTopic>().notNull(),
    name: text().notNull(),
    email: text().notNull(),
    phone: text(),
    /** Name of the business or of the event; null for other messages. */
    subject: text(),
    /** Events: when it takes place, as written by the sender. */
    eventDate: text('event_date'),
    website: text(),
    message: text().notNull(),
    read: boolean().notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('contact_messages_created_at_idx').on(table.createdAt)],
)

// ── Settings ─────────────────────────────────────────────────────────────────

/** Site settings changed in the admin, one row per key (src/lib/settings.ts). */
export const settings = pgTable('settings', {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedAt: timestamp('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})
