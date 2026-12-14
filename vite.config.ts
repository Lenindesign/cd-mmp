import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { fetchLiveInventory } from './server/liveInventory'
import { createLiveInventoryTestFixture } from './server/liveInventoryTestFixture'
import { generateGroundedGeminiReply, type GeminiChatPayload } from './server/geminiChat'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  if (env.AUTOTRADER_LIVE_INVENTORY) process.env.AUTOTRADER_LIVE_INVENTORY = env.AUTOTRADER_LIVE_INVENTORY;
  if (env.AUTOTRADER_COOKIE) process.env.AUTOTRADER_COOKIE = env.AUTOTRADER_COOKIE;
  if (env.GEMINI_API_KEY) process.env.GEMINI_API_KEY = env.GEMINI_API_KEY;
  if (env.GEMINI_MODEL) process.env.GEMINI_MODEL = env.GEMINI_MODEL;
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
          if (req.url?.split('?')[0] === '/.netlify/functions/gemini-chat') {
            if (req.method !== 'POST') {
              res.statusCode = 405;
              res.setHeader('Allow', 'POST');
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Use POST.' }));
              return;
            }

            const apiKey = process.env.GEMINI_API_KEY;
            if (!apiKey) {
              res.statusCode = 503;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Gemini is not configured on this server.' }));
              return;
            }

            try {
              const chunks: Buffer[] = [];
              let size = 0;
              for await (const chunk of req) {
                const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                size += buffer.length;
                if (size > 80_000) {
                  res.statusCode = 413;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ error: 'The chat request is too large.' }));
                  return;
                }
                chunks.push(buffer);
              }
              const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as GeminiChatPayload;
              const reply = await generateGroundedGeminiReply(payload, apiKey, process.env.GEMINI_MODEL);
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ reply }));
            } catch (error) {
              const providerStatus = error instanceof Error
                ? error.message.match(/^Gemini request failed \((\d+)\)/)?.[1]
                : undefined;
              console.error(`[gemini-chat] request failed${providerStatus ? ` (provider HTTP ${providerStatus})` : ''}: ${error instanceof Error ? error.name : 'Unknown error'}`);
              res.statusCode = 502;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Gemini could not answer right now.' }));
            }
            return;
          }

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
