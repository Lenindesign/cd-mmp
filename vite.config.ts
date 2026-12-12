import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { fetchLiveInventory } from './server/liveInventory'
import { createLiveInventoryTestFixture } from './server/liveInventoryTestFixture'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  if (env.AUTOTRADER_LIVE_INVENTORY) process.env.AUTOTRADER_LIVE_INVENTORY = env.AUTOTRADER_LIVE_INVENTORY;
  if (env.AUTOTRADER_COOKIE) process.env.AUTOTRADER_COOKIE = env.AUTOTRADER_COOKIE;
  const inventoryProxyUrl = env.AUTOTRADER_USE_LOCAL_INVENTORY_ADAPTER === 'true'
    ? ''
    : env.AUTOTRADER_INVENTORY_PROXY_URL?.replace(/\/+$/, '');
  const useInventoryTestFixture = env.AUTOTRADER_INVENTORY_TEST_FIXTURE === 'true';

  return {
  plugins: [
    react(),
    {
      name: 'live-inventory-dev-api',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith('/.netlify/functions/live-inventory')) {
            next();
            return;
          }

          try {
            const url = new URL(req.url, 'http://localhost');
            if (useInventoryTestFixture) {
              const fixture = await createLiveInventoryTestFixture(url);
              res.statusCode = fixture.status;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(fixture.body));
              return;
            }
            if (inventoryProxyUrl) {
              const upstreamUrl = new URL('/.netlify/functions/live-inventory', inventoryProxyUrl);
              upstreamUrl.search = url.search;
              const upstreamResponse = await fetch(upstreamUrl, {
                headers: { Accept: 'application/json' },
              });
              res.statusCode = upstreamResponse.status;
              res.setHeader('Content-Type', upstreamResponse.headers.get('content-type') || 'application/json');
              res.end(await upstreamResponse.text());
              return;
            }

            const year = Number(url.searchParams.get('year') || '');
            const radiusParameter = url.searchParams.get('radius');
            const radius = radiusParameter !== null && radiusParameter !== ''
              ? Number(radiusParameter)
              : undefined;
            const allowedListingTypes = new Set(['NEW', 'USED', 'CERTIFIED']);
            const listingTypes = url.searchParams.getAll('listingType')
              .map(value => value.toUpperCase())
              .filter((value): value is 'NEW' | 'USED' | 'CERTIFIED' => allowedListingTypes.has(value));
            const inventory = await fetchLiveInventory({
              make: url.searchParams.get('make') || '',
              model: url.searchParams.get('model') || '',
              year: Number.isFinite(year) ? year : undefined,
              zip: url.searchParams.get('zip') || undefined,
              radius: radius !== undefined && Number.isFinite(radius) ? radius : undefined,
              startYear: Number(url.searchParams.get('startYear')) || undefined,
              endYear: Number(url.searchParams.get('endYear')) || undefined,
              listingTypes: listingTypes.length ? listingTypes : undefined,
              numRecords: Number(url.searchParams.get('numRecords')) || undefined,
              firstRecord: url.searchParams.has('firstRecord') ? Number(url.searchParams.get('firstRecord')) : undefined,
              pageOnly: url.searchParams.get('pageOnly') === 'true',
            });

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(inventory));
          } catch (error) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              error: 'Failed to fetch live inventory',
              details: error instanceof Error ? error.message : 'Unknown error',
            }));
          }
        });
      },
    },
  ],
  };
})
