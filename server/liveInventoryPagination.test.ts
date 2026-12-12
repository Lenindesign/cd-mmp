import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchLiveInventory } from './liveInventory';

const listingFor = (index: number) => ({
  year: 2026,
  make: { name: 'Chevrolet' },
  model: { name: 'Trax' },
  trim: { name: 'LT' },
  displayPrice: 24000 + index,
  listingId: `listing-${index}`,
  vin: `VIN${String(index).padStart(14, '0')}`,
  listingType: 'NEW',
  owner: {
    id: 'dealer-1',
    name: 'Example Chevrolet',
    location: {
      address: { address1: '1 Main St', city: 'Miami', state: 'FL', zip: '33101' },
    },
  },
});

describe('live inventory page-only endpoint', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns only the requested page with an explicit continuation offset', async () => {
    const offsets: number[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/searchoptions')) {
        return new Response(JSON.stringify({ result: [
          { name: 'Chevrolet', code: 'CHEV' },
          { name: 'Trax', code: 'TRAX' },
        ] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      const firstRecord = Number(url.searchParams.get('firstRecord'));
      offsets.push(firstRecord);
      const listings = Array.from({ length: 100 }, (_, index) => listingFor(firstRecord + index));
      return new Response(JSON.stringify({ totalResultCount: 250, searchRadius: 25, listings }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }));

    const response = await fetchLiveInventory({
      make: 'Chevrolet', model: 'Trax', year: 2026, zip: '33101', radius: 25, pageOnly: true,
    });

    expect(offsets).toEqual([0]);
    expect(response.totalResultCount).toBe(100);
    expect(response.coverage).toMatchObject({
      pageOnly: true,
      pageSize: 100,
      hasMore: true,
      nextFirstRecord: 100,
      providerTotalResultCount: 250,
      pagesFetched: 1,
    });
  });

  it('marks a short final page complete and keeps year scope exact', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/searchoptions')) {
        return new Response(JSON.stringify({ result: [
          { name: 'Chevrolet', code: 'CHEV' },
          { name: 'Trax', code: 'TRAX' },
        ] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        totalResultCount: 250,
        listings: [listingFor(200), listingFor(201)].map((listing, index) => ({
          ...listing,
          year: index === 0 ? 2026 : 2025,
        })),
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }));

    const response = await fetchLiveInventory({
      make: 'Chevrolet', model: 'Trax', year: 2026, zip: '33101', radius: 25, firstRecord: 200, pageOnly: true,
    });

    expect(response.totalResultCount).toBe(1);
    expect(response.coverage).toMatchObject({ complete: true, hasMore: false });
    expect(response.coverage?.nextFirstRecord).toBeUndefined();
    expect(response.dealers.flatMap((dealer) => dealer.inventory).map((vehicle) => vehicle.year)).toEqual([2026]);
  });
});
