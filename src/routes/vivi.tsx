import { createFileRoute } from '@tanstack/react-router'

import { CategoryPage } from '#/components/CategoryPage'
import { breadcrumbs, seo } from '#/lib/seo'

const INTRO =
  "Camaiore si vive tutto l'anno: dalle tradizioni secolari del centro storico alle serate d'estate sul Lido. Mercati, feste e appuntamenti all'aperto per scoprire il comune come lo vivono i camaioresi."

export const Route = createFileRoute('/vivi')({
  head: () =>
    seo({
      title: 'Cosa fare a Camaiore',
      description:
        'Cosa fare a Camaiore tutto l\'anno: esperienze, itinerari culturali, mercati, feste ed eventi, dal centro storico al Lido.',
      path: '/vivi',
      jsonLd: breadcrumbs([['Vivi', '/vivi']]),
    }),
  component: () => <CategoryPage sectionId="vivi" intro={INTRO} />,
})
