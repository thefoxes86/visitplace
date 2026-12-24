import { createFileRoute } from '@tanstack/react-router'

import { unauthorized } from '#/server/events-api'
import { createPlace, listPlaces, updatePlace } from '#/server/pois-api'

/** Places of any type sent by `npm run poi:add`: see src/server/pois-api.ts. */
export const Route = createFileRoute('/api/pois')({
  server: {
    handlers: {
      GET: async ({ request }) => unauthorized(request) ?? listPlaces(),
      POST: async ({ request }) => unauthorized(request) ?? createPlace(request),
      PATCH: async ({ request }) => unauthorized(request) ?? updatePlace(request),
    },
  },
})
