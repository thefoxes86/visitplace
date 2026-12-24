import { useEffect, useState } from 'react'
import { Link, createFileRoute, createLink } from '@tanstack/react-router'

import { CategoryCards, useSectionCategories } from '#/components/CategoryPage'
import { Skyline } from '#/components/Skyline'
import { CategoryIcon } from '#/components/tourist-map/CategoryIcon'
import { Compass } from '#/components/tourist-map/TouristMap'
import { useCategories } from '#/data/categories'
import { useEventsLink, useUpcomingEvents } from '#/data/events'
import { itinerariesQuery, useItineraries } from '#/data/itineraries'
import { ItineraryCard } from '#/components/ItineraryCard'
import { inCategories, inCategory, poiNumber } from '#/data/pois'
import { formatOccurrence, formatRecurrence } from '#/lib/event-dates'
import { usePois } from '#/data/use-pois'
import { sectionLink, sections } from '#/data/sections'
import { DEFAULT_DESCRIPTION, LOGO_URL, SITE_NAME, absoluteUrl, seo } from '#/lib/seo'

import type { ComponentProps, ReactNode } from 'react'
import type { Poi } from '#/data/pois'

export const Route = createFileRoute('/')({
  loader: ({ context }) => context.queryClient.ensureQueryData(itinerariesQuery),
  head: () =>
    seo({
      title: 'Cosa vedere, fare e mangiare a Camaiore',
      description:
        'Cosa vedere a Camaiore, cosa fare e cosa mangiare: borghi e Badia, sentieri sulle Apuane, spiagge del Lido, eventi e tordelli. La guida in Versilia.',
      path: '/',
      jsonLd: {
        '@graph': [
          {
            '@type': 'WebSite',
            '@id': absoluteUrl('/#website'),
            name: SITE_NAME,
            url: absoluteUrl('/'),
            inLanguage: 'it-IT',
            publisher: { '@id': absoluteUrl('/#organization') },
          },
          {
            '@type': 'Organization',
            '@id': absoluteUrl('/#organization'),
            name: SITE_NAME,
            url: absoluteUrl('/'),
            logo: absoluteUrl(LOGO_URL),
            contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', url: absoluteUrl('/contatti'), availableLanguage: 'Italian' },
          },
          {
            '@type': 'TouristDestination',
            name: 'Camaiore',
            description: DEFAULT_DESCRIPTION,
            url: absoluteUrl('/'),
            geo: { '@type': 'GeoCoordinates', latitude: 43.94, longitude: 10.3 },
            containedInPlace: { '@type': 'AdministrativeArea', name: 'Versilia, Toscana, Italia' },
          },
        ],
      },
    }),
  component: Home,
})

const TITLE = 'Camaiore'

/** How many of each the home page shows. */
const EVENTS_SHOWN = 4
const ITINERARIES_SHOWN = 3
const SIGHTS_SHOWN = 6
const FOODS_SHOWN = 3
const PICKS_SHOWN = 6

function shuffle<T>(list: T[]) {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function Home() {
  const pois = usePois()
  const { categories, categoryOf, subtree } = useCategories()
  const eventsLink = useEventsLink()
  const itineraries = useItineraries()
  const featured = pois.filter((poi) => poi.featured)
  const isEvent = (poi: Poi) => categoryOf(poi.category).type === 'event'

  // The first place of each category, from categories in random order; the main attractions are listed beside them.
  const firstOfEach = [...new Set(categories.flatMap((c) => pois.find((poi) => inCategory(poi, c.id) && !poi.featured) ?? []))]
  // Shuffled after hydration, so the server and the first client render agree.
  const [picks, setPicks] = useState(() => firstOfEach.slice(0, PICKS_SHOWN))
  useEffect(() => setPicks(shuffle(firstOfEach).slice(0, PICKS_SHOWN)), [pois, categories])

  const upcoming = useUpcomingEvents(EVENTS_SHOWN)

  const scopriIds = new Set(useSectionCategories('scopri').flatMap((c) => [...subtree(c.id)]))
  // The main attractions are already at the top of the page.
  const sights = pois.filter((poi) => inCategories(poi, scopriIds) && !isEvent(poi) && !poi.featured).slice(0, SIGHTS_SHOWN)

  // Dishes and typical products, those with a photo first.
  const gustaIds = new Set(useSectionCategories('gusta').flatMap((c) => [...subtree(c.id)]))
  const foods = pois
    .filter((poi) => inCategories(poi, gustaIds) && ['recipe', 'product'].includes(categoryOf(poi.category).type))
    .sort((a, b) => Number(Boolean(b.imageUrl)) - Number(Boolean(a.imageUrl)))
    .slice(0, FOODS_SHOWN)

  const featuredCategories = categories.filter((c) => c.featured)

  return (
    <main className="min-h-dvh bg-paper font-sans text-ink">
      <div className="mx-auto max-w-7xl px-6 pb-12 pt-24 sm:px-12">
        {/* Skyline + title, standing on one baseline */}
        <header className="flex flex-col-reverse items-start gap-4 border-b-[3px] border-teal md:flex-row md:items-end md:gap-8">
          <Skyline className="w-36 shrink-0 text-teal md:w-40 lg:w-60" />
          <div className="min-w-0 md:pb-3">
            <h1
              aria-label={`Visit ${TITLE}`}
              className="font-display text-[min(13vw,4.5rem)] md:text-[7vw] xl:text-[6.5rem] font-extrabold uppercase leading-none tracking-wide text-coral"
            >
              <span aria-hidden className="block">
                {[...TITLE].map((letter, i) => (
                  // Each letter rises out of its own mask.
                  <span key={i} className="inline-block overflow-hidden align-bottom">
                    <span className="hero-letter inline-block" style={{ animationDelay: `${600 + i * 60}ms` }}>
                      {letter}
                    </span>
                  </span>
                ))}
              </span>
            </h1>
            <p
              className="hero-fade mt-1 font-serif text-lg italic text-coral sm:text-2xl"
              style={{ animationDelay: '1200ms' }}
            >
              Dalle Apuane al mare della Versilia
            </p>
          </div>
        </header>

        <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1fr)_27rem] lg:gap-14">
          {/* Intro and the map */}
          <div className="hero-fade" style={{ animationDelay: '1300ms' }}>
            <p className="max-w-xl text-lg font-normal leading-relaxed">
              Camaiore è una delle perle della Versilia. Il centro storico medievale, raccolto attorno alla
              Collegiata e a Piazza San Bernardino, si apre su colline di ulivi e borghi di pietra che salgono
              verso le Alpi Apuane. A pochi chilometri, il Lido di Camaiore offre spiagge di sabbia fine, il
              pontile e la passeggiata sul mare. Un solo comune, dal mare ai monti.
            </p>
            <p className="mt-4 max-w-xl text-lg font-normal leading-relaxed">
              Parti da qui: <TextLink to="/" hash="cosa-vedere">cosa vedere</TextLink>,{' '}
              <TextLink to="/" hash="cosa-fare">cosa fare</TextLink> e <TextLink to="/" hash="cosa-mangiare">cosa mangiare</TextLink> a
              Camaiore.
            </p>

            <div className="mt-10 flex items-center gap-6 pl-2 sm:gap-10">
              <Link
                to="/mappa"
                className="group grid size-52 shrink-0 place-items-center rounded-full bg-mint-light p-8 text-center ring-1 ring-mint ring-offset-8 ring-offset-paper transition hover:bg-mint"
              >
                <span>
                  <span className="block text-sm font-normal leading-snug">Ristoranti, B&B, cultura ed eventi, dal centro al Lido</span>
                  <span className="mt-2 inline-flex items-center gap-1 font-semibold text-teal">
                    La mappa turistica
                    <span className="transition-transform group-hover:translate-x-1">→</span>
                  </span>
                </span>
              </Link>
              <Compass className="size-24 shrink-0 sm:size-36" />
            </div>

          </div>

          {/* Sections, framed like the legend of the map */}
          <section className="hero-fade relative mt-4 self-start border-2 border-coral px-6 pb-6 pt-10" style={{ animationDelay: '1450ms' }}>
            <h2 className="absolute -top-5 left-4 bg-paper px-2 font-display text-3xl font-semibold uppercase tracking-[0.15em] text-coral">
              Sezioni
            </h2>
            <ul className="space-y-4">
              {sections.map((section, i) => (
                <li key={section.id}>
                  <Link
                    {...sectionLink(section.id)}
                    className="group flex items-center gap-4 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-coral"
                  >
                    <span
                      className={`grid size-14 shrink-0 place-items-center text-lg font-semibold transition-colors group-hover:bg-coral group-hover:text-white ${
                        i % 2 ? 'bg-teal text-white' : 'bg-mint-light text-teal'
                      }`}
                    >
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span>
                      <span className="block font-display text-2xl font-semibold leading-tight text-teal transition-colors group-hover:text-coral">
                        {section.title}
                      </span>
                      <span className="block text-base font-normal">{section.tagline}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>

        {/* A signpost with two arms: the main attractions, and places from random categories */}
        <div className="hero-fade mt-12 grid gap-10 lg:grid-cols-2 lg:gap-0" style={{ animationDelay: '1600ms' }}>
          <section className="lg:pr-8">
            <h2 className="signpost-left bg-mint py-2 pl-10 pr-6 font-display text-lg font-semibold uppercase tracking-[0.12em] text-teal lg:-mr-8 lg:ml-auto lg:w-fit">
              Principali attrazioni
            </h2>
            <PlaceRows list={featured} />
          </section>
          <section className="lg:border-l-[6px] lg:border-mint lg:pl-8">
            <h2 className="signpost-right bg-mint py-2 pl-6 pr-10 font-display text-lg font-semibold uppercase tracking-[0.12em] text-teal lg:-ml-8 lg:w-fit">
              Da scoprire
            </h2>
            <PlaceRows list={picks} />
          </section>
        </div>
      </div>

      {/* Upcoming events, on a band of their own */}
      {upcoming.length > 0 && (
        <section className="bg-teal text-paper">
          <div className="mx-auto max-w-7xl px-6 py-16 sm:px-12">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-mint/40 pb-4">
              <h2 className="font-display text-3xl font-semibold uppercase tracking-[0.15em] sm:text-4xl">
                <Link {...eventsLink} className="transition-colors hover:text-mint">
                  Prossimi eventi
                </Link>
              </h2>
              <Link {...eventsLink} className="group font-serif italic text-mint hover:underline">
                Tutti gli eventi <span className="inline-block transition-transform group-hover:translate-x-1">→</span>
              </Link>
            </div>
            <ul className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {upcoming.map((event) => (
                <li key={event.id}>
                  <Link to="/luoghi/$poiId" params={{ poiId: event.id }} className="group block">
                    {event.imageUrl && (
                      <img
                        src={event.imageUrl}
                        alt=""
                        loading="lazy"
                        className="mb-4 aspect-[4/3] w-full object-cover grayscale transition duration-500 group-hover:grayscale-0"
                      />
                    )}
                    <span className="block font-serif text-sm italic text-mint">{formatOccurrence(event.next, event.allDay)}</span>
                    {event.recurrence && (
                      <span className="block text-xs font-semibold uppercase tracking-wider text-mint/80">{formatRecurrence(event)}</span>
                    )}
                    <span className="mt-1 block font-display text-xl font-semibold leading-tight transition-colors group-hover:text-coral">
                      {event.name}
                    </span>
                    <span className="mt-1 block text-sm font-normal text-paper/80">{event.area}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <div className="mx-auto max-w-7xl px-6 pb-12 sm:px-12">
        {/* What people search for: the texts say it in full, each leading to its section */}
        <Guide id="cosa-vedere" title="Cosa vedere a Camaiore" more={<MoreLink {...sectionLink('scopri')}>Scopri Camaiore</MoreLink>}>
          <p>
            Nel centro storico, attorno a Piazza San Bernardino, si visitano la Collegiata, la Badia di San Pietro e il Museo
            d&apos;Arte Sacra. Fuori dalle mura ci sono i borghi di collina come Pedona e Monteggiori, i castelli di Montemagno e
            Montecastrese e le Cascate di Candalla. Trovi tutto in{' '}
            <TextLink {...sectionLink('scopri')}>luoghi, borghi e musei di Camaiore</TextLink> e sulla{' '}
            <TextLink to="/mappa">mappa turistica</TextLink>.
          </p>
          {sights.length > 0 && <PlaceCards list={sights} />}
        </Guide>

        {/* Things to do, with the first themed itineraries */}
        <Guide id="cosa-fare" title="Cosa fare a Camaiore" more={<MoreLink to="/itinerari">Tutti gli itinerari</MoreLink>}>
          <p>
            Camminare fino al Monte Prana o al Matanna, arrampicare sulle falesie di Candalla, seguire la Via Francigena o
            passeggiare sul pontile del Lido: a Camaiore si passa dalla montagna al mare in pochi chilometri. Scegli tra gli{' '}
            <TextLink to="/itinerari">itinerari a tappe</TextLink>, i{' '}
            <TextLink to="/outdoor">sentieri e le falesie della mappa outdoor</TextLink> e le{' '}
            <TextLink {...sectionLink('vivi')}>esperienze, gli eventi e i mercati</TextLink>.
          </p>
          {itineraries.length > 0 && (
            <ul className={cardGrid}>
              {itineraries.slice(0, ITINERARIES_SHOWN).map((itinerary, i) => (
                <ItineraryCard key={itinerary.id} itinerary={itinerary} index={i} />
              ))}
            </ul>
          )}
        </Guide>

        <Guide id="cosa-mangiare" title="Cosa mangiare a Camaiore" more={<MoreLink {...sectionLink('gusta')}>Gusta Camaiore</MoreLink>}>
          <p>
            Il piatto simbolo sono i tordelli camaioresi, pasta ripiena di carne condita con il ragù. Da provare anche la
            scarpaccia di zucchine, la torta di pepe con riso, bietola e pecorino, e la mortadella di Camaiore, con l&apos;olio e il
            miele delle colline. Scopri <TextLink {...sectionLink('gusta')}>ricette, prodotti tipici e produttori di Camaiore</TextLink>.
          </p>
          {foods.length > 0 && <PlaceCards list={foods} />}
        </Guide>

        {/* Categories featured in the admin */}
        {featuredCategories.length > 0 && (
          <section className="pt-20">
            <h2 className="border-b-[3px] border-teal pb-4 font-display text-3xl font-semibold uppercase tracking-[0.15em] text-coral sm:text-4xl">
              In evidenza
            </h2>
            <CategoryCards list={featuredCategories} className="mt-10 sm:grid-cols-2 lg:grid-cols-3" />
          </section>
        )}
      </div>
    </main>
  )
}

const cardGrid = 'mt-10 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3'

/** A link inside a paragraph. */
const TextLink = createLink(({ className: _className, ...props }: ComponentProps<'a'>) => (
  <a {...props} className="font-semibold text-teal underline decoration-mint decoration-2 underline-offset-4 transition-colors hover:text-coral" />
))

/** The link at the end of a heading. */
const MoreLink = createLink(({ className: _className, children, ...props }: ComponentProps<'a'>) => (
  <a {...props} className="group font-serif italic text-coral hover:underline">
    {children} <span className="inline-block transition-transform group-hover:translate-x-1">→</span>
  </a>
))

/** A part of the page answering one question: heading, a text and its cards. */
function Guide({ id, title, more, children }: { id: string; title: string; more: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-4 pt-20">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b-[3px] border-teal pb-4">
        <h2 className="font-display text-2xl font-semibold uppercase tracking-[0.1em] text-coral sm:text-4xl">{title}</h2>
        {more}
      </div>
      <div className="mt-6 [&>p]:max-w-3xl [&>p]:text-lg [&>p]:leading-relaxed">{children}</div>
    </section>
  )
}

/** Places in short rows: a small photo, the category and the name. */
function PlaceRows({ list }: { list: Poi[] }) {
  const { categoryOf } = useCategories()
  return (
    <ul className="grid gap-x-6 gap-y-4 pt-6 sm:grid-cols-2">
      {list.map((place) => {
        const category = categoryOf(place.category)
        return (
          <li key={place.id}>
            <Link to="/luoghi/$poiId" params={{ poiId: place.id }} className="group flex items-center gap-4">
              {place.imageUrl ? (
                <img
                  src={place.imageUrl}
                  alt=""
                  loading="lazy"
                  className="size-16 shrink-0 object-cover grayscale transition duration-500 group-hover:grayscale-0"
                />
              ) : (
                <span aria-hidden className="grid size-16 shrink-0 place-items-center bg-mint-light text-teal">
                  <CategoryIcon id={category.id} className="size-6" />
                </span>
              )}
              <span className="min-w-0">
                <span className="block text-[11px] font-semibold uppercase leading-tight tracking-wider" style={{ color: category.color }}>
                  {category.label}
                </span>
                <span className="mt-0.5 block font-display font-semibold leading-tight text-teal transition-colors group-hover:text-coral">
                  {place.name}
                </span>
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

/** Places with a large photo, their number on the map and the summary. */
function PlaceCards({ list }: { list: Poi[] }) {
  return (
    <ul className={cardGrid}>
      {list.map((place) => (
        <li key={place.id}>
          <Link to="/luoghi/$poiId" params={{ poiId: place.id }} className="group block">
            <span className="relative block">
              {place.imageUrl ? (
                <img
                  src={place.imageUrl}
                  alt=""
                  loading="lazy"
                  className="aspect-[3/2] w-full object-cover grayscale transition duration-500 group-hover:grayscale-0"
                />
              ) : (
                <span aria-hidden className="block h-12 border-b-[3px] border-mint" />
              )}
              {place.number !== null && (
                <span className="absolute -bottom-4 left-4 bg-paper px-2 font-display text-5xl font-light leading-none text-coral">
                  {poiNumber(place)}
                </span>
              )}
            </span>
            <span className="mt-6 block font-display text-xl font-semibold text-teal transition-colors group-hover:text-coral">{place.name}</span>
            <span className="mt-1 block font-serif italic text-coral">{place.summary}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
