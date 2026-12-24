import { useState } from 'react'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import { adminPoisQuery } from '#/components/admin/queries'
import { Alert, PageHeader, buttonClass, errorMessage, inputClass } from '#/components/admin/ui'
import { useCategories } from '#/data/categories'
import { approvePoi } from '#/server/pois'

import type { AdminPoi } from '#/components/admin/queries'

const FILTERS = {
  'da-approvare': { label: 'Da approvare', matches: (poi: AdminPoi) => !poi.published },
  pubblicati: { label: 'Pubblicati', matches: (poi: AdminPoi) => poi.published },
  tutti: { label: 'Tutti', matches: () => true },
}

type Filter = keyof typeof FILTERS

const FILTER_IDS = Object.keys(FILTERS) as Filter[]

// Every content of the site, whatever its category; opens on the drafts to approve.
export const Route = createFileRoute('/admin/_panel/articoli')({
  validateSearch: (search: Record<string, unknown>): { stato?: Filter } => {
    const stato = FILTER_IDS.find((id) => id === search.stato)
    return stato ? { stato } : {}
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(adminPoisQuery),
  head: () => ({ meta: [{ title: 'Articoli · Backoffice' }] }),
  component: ArticlesPage,
})

const chip = (on: boolean) =>
  `rounded-full px-3 py-1.5 text-sm font-semibold ring-1 transition ${on ? 'bg-teal text-white ring-teal' : 'ring-ink/20 hover:ring-teal'}`

function ArticlesPage() {
  const { stato = 'da-approvare' } = Route.useSearch()
  const { data: pois } = useSuspenseQuery(adminPoisQuery)
  const { categoryOf } = useCategories()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [approving, setApproving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const query = search.trim().toLowerCase()
  const list = pois
    .filter(FILTERS[stato].matches)
    .filter((poi) => `${poi.name} ${poi.area} ${categoryOf(poi.category).label}`.toLowerCase().includes(query))
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())

  async function approve(poi: AdminPoi) {
    if (!confirm(`Approvare "${poi.name}"? Sarà subito visibile sul sito.`)) return
    setApproving(poi.id)
    setError(null)
    try {
      await approvePoi({ data: { id: poi.id } })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'pois'] }),
        queryClient.invalidateQueries({ queryKey: ['pois'] }),
      ])
    } catch (e) {
      setError(`${poi.name}: ${errorMessage(e)}`)
    } finally {
      setApproving(null)
    }
  }

  return (
    <>
      <PageHeader title="Articoli" subtitle="Tutti i contenuti del sito, con le bozze da approvare" />

      <nav aria-label="Filtra per stato" className="mt-6 flex flex-wrap gap-1.5">
        {FILTER_IDS.map((id) => (
          <Link key={id} to="/admin/articoli" search={{ stato: id }} aria-current={stato === id ? 'page' : undefined} className={chip(stato === id)}>
            {FILTERS[id].label} ({pois.filter(FILTERS[id].matches).length})
          </Link>
        ))}
      </nav>

      <div className="mt-6 space-y-4">
        {error && <Alert>{error}</Alert>}
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cerca per nome, zona o categoria…"
          aria-label="Cerca"
          className={`${inputClass} max-w-sm`}
        />

        {list.length === 0 ? (
          <p className="rounded-lg border border-dashed border-ink/20 p-10 text-center font-serif italic text-teal">
            {query ? 'Nessun risultato.' : stato === 'da-approvare' ? 'Nessuna bozza da approvare.' : 'Nessun articolo.'}
          </p>
        ) : (
          <div className="relative overflow-x-auto rounded-lg border border-ink/10 bg-white shadow-sm">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="border-b border-ink/10 text-xs uppercase tracking-wider text-teal">
                <tr>
                  <th className="px-4 py-3 font-semibold">Nome</th>
                  <th className="px-4 py-3 font-semibold">Categoria</th>
                  <th className="px-4 py-3 font-semibold">Modificato</th>
                  <th className="px-4 py-3 font-semibold">Stato</th>
                  <th className="px-4 py-3">
                    <span className="sr-only">Azioni</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {list.map((poi) => {
                  const category = categoryOf(poi.category)
                  const params = { category: category.slug, id: poi.id }
                  return (
                    <tr key={poi.id} className="hover:bg-paper/60">
                      <td className="px-4 py-3">
                        <Link to="/admin/$category/$id" params={params} className="font-semibold text-teal hover:text-coral">
                          {poi.name}
                        </Link>
                        <span className="block max-w-md truncate text-xs font-light">{poi.summary}</span>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className="flex items-center gap-2">
                          <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />
                          {category.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs">{poi.updatedAt.toLocaleDateString('it-IT', { dateStyle: 'medium' })}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${
                            poi.published ? 'bg-mint-light text-teal' : 'bg-ink/10 text-ink/70'
                          }`}
                        >
                          {poi.published ? 'Pubblicato' : 'Bozza'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {poi.published && (
                          <Link
                            to="/luoghi/$poiId"
                            params={{ poiId: poi.id }}
                            target="_blank"
                            className="px-3 py-2 text-sm font-semibold text-teal hover:text-coral"
                          >
                            Vedi
                          </Link>
                        )}
                        <Link to="/admin/$category/$id" params={params} className="px-3 py-2 text-sm font-semibold text-teal hover:text-coral">
                          Modifica
                        </Link>
                        {!poi.published && (
                          <button type="button" onClick={() => approve(poi)} disabled={approving !== null} className={buttonClass.primary}>
                            {approving === poi.id ? 'Approvo…' : 'Approva'}
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
