import type { LiveInventoryResponse } from './liveInventory';

type FixtureScenario = 'standard' | 'load-more' | 'duplicate' | 'partial';

const wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const getScenario = (zip: string, radius: number): FixtureScenario => {
  if (zip === '33333') return 'duplicate';
  if (radius === 75) return 'partial';
  if (radius === 50) return 'load-more';
  return 'standard';
};

/** Deterministic local-only response used when AUTOTRADER_INVENTORY_TEST_FIXTURE=true. */
export const createLiveInventoryTestFixture = async (url: URL): Promise<{
  status: number;
  body: LiveInventoryResponse | { error: string; details: string };
}> => {
  const zip = (url.searchParams.get('zip') ?? '33101').replace(/\D/g, '').slice(0, 5);
  const radius = Number(url.searchParams.get('radius')) || 25;
  const firstRecord = Math.max(0, Number(url.searchParams.get('firstRecord')) || 0);
  const scenario = getScenario(zip, radius);

  if (firstRecord > 0) await wait(850);
  if (zip === '11111' && firstRecord === 0) await wait(1800);
  if (zip === '22222' && firstRecord === 0) await wait(100);
  if (scenario === 'partial' && firstRecord === 100) {
    return { status: 503, body: { error: 'Fixture page request failed', details: 'Controlled partial-coverage response.' } };
  }

  const providerTotalResultCount = scenario === 'load-more' ? 405 : 205;
  const repeatsFirstPage = scenario === 'duplicate' && firstRecord === 100;
  const pageStart = repeatsFirstPage ? 0 : firstRecord;
  const pageLength = Math.min(100, Math.max(0, providerTotalResultCount - firstRecord));
  const dealers = new Map<string, LiveInventoryResponse['dealers'][number]>();
  for (let pageIndex = 0; pageIndex < pageLength; pageIndex += 1) {
    const index = pageStart + pageIndex;
    const dealerIndex = index % 3;
    const dealerId = `fixture-dealer-${dealerIndex + 1}`;
    const zipPriceOffset = zip === '22222' ? 5000 : 0;
    const price = 22000 + zipPriceOffset + ((index * 137) % 9500);
    const dealer = dealers.get(dealerId) ?? {
      dealerId,
      name: ['Fixture Chevrolet North', 'Fixture Chevrolet Central', 'Fixture Chevrolet South'][dealerIndex],
      sourceName: 'Local pagination test fixture',
      address: `${100 + dealerIndex} Test Drive`,
      city: 'Miami',
      state: 'FL',
      zipCode: zip,
      phone: '',
      website: '',
      lat: 25.77 + dealerIndex * 0.015,
      lng: -80.2 - dealerIndex * 0.02,
      inventory: [],
      inventoryCount: 0,
      lowestPrice: price,
      highestPrice: price,
      fetchedAt: new Date().toISOString(),
      distance: 2 + dealerIndex * 2.5,
    };
    dealer.inventory.push({
      year: 2026,
      make: 'Chevrolet',
      model: 'Trax',
      trim: ['LS', 'LT', 'RS'][index % 3],
      price,
      msrp: price + 1500,
      vin: `FIXTURE${String(index).padStart(11, '0')}`,
      exteriorColor: ['Summit White', 'Cypress Gray', 'Mosaic Black Metallic'][index % 3],
      mileage: 5 + (index % 80),
      daysOnLot: 5 + (index % 120),
      fuelType: 'Gasoline',
      bodyStyle: 'Sport Utility',
      isNew: true,
      dealerUrl: `https://example.test/listing/${index}`,
    });
    dealer.inventoryCount = dealer.inventory.length;
    dealer.lowestPrice = Math.min(dealer.lowestPrice, price);
    dealer.highestPrice = Math.max(dealer.highestPrice, price);
    dealers.set(dealerId, dealer);
  }

  return {
    status: 200,
    body: {
      dealers: [...dealers.values()],
      fetchedAt: new Date().toISOString(),
      source: 'test-fixture',
      totalResultCount: pageLength,
      zip,
      searchRadius: radius,
      coverage: {
        complete: firstRecord + pageLength >= providerTotalResultCount,
        pagesFetched: 1,
        pageLimit: 3,
        stopReason: 'page-budget-reached',
        pageOnly: true,
        pageSize: 100,
        hasMore: firstRecord + pageLength < providerTotalResultCount,
        nextFirstRecord: firstRecord + pageLength < providerTotalResultCount ? firstRecord + 100 : undefined,
        providerTotalResultCount,
      },
    },
  };
};
