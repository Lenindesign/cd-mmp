import { describe, expect, it } from 'vitest';
import type { VehicleInventoryItem } from './dealerService';
import { getComparableAskingPrice, MIN_COMPARABLE_LISTINGS, type LocalComparableListing } from './comparablePriceService';

const makeUnit = (overrides: Partial<VehicleInventoryItem> = {}): VehicleInventoryItem => ({
  year: 2026,
  make: 'Honda',
  model: 'Accord',
  trim: 'Sport Hybrid',
  price: 32_000,
  isNew: true,
  ...overrides,
});

const listings = (units: VehicleInventoryItem[]): LocalComparableListing[] => units.map((unit, index) => ({
  dealerId: `dealer-${index}`,
  distanceMiles: index + 1,
  unit,
}));

describe('getComparableAskingPrice', () => {
  it('uses the same year, model, and trim; deduplicates VINs and excludes the subject', () => {
    const subject = makeUnit({ vin: 'subject-vin', price: 30_000 });
    const local = [
      subject,
      makeUnit({ vin: 'same-trim', price: 31_000 }),
      makeUnit({ vin: 'same-trim', price: 31_000 }),
      makeUnit({ vin: 'wrong-trim', trim: 'Touring', price: 28_000 }),
      makeUnit({ vin: 'wrong-year', year: 2025, price: 28_000 }),
      makeUnit({ vin: 'wrong-model', model: 'Civic', price: 28_000 }),
    ];

    const result = getComparableAskingPrice(subject, listings(local), { minimumSampleSize: 1, radiusMiles: 25, zipCode: '92630' });

    expect(result.status).toBe('ready');
    expect(result.count).toBe(1);
    expect(result.median).toBe(31_000);
    expect(result.scopeLabel).toBe('local listings within 25 miles of ZIP 92630');
  });

  it('requires the documented minimum sample and excludes invalid prices', () => {
    const subject = makeUnit();
    const result = getComparableAskingPrice(subject, listings([
      makeUnit({ price: 0 }),
      makeUnit({ price: 29_000 }),
      makeUnit({ price: 31_000 }),
    ]));

    expect(MIN_COMPARABLE_LISTINGS).toBe(5);
    expect(result).toMatchObject({ status: 'not-enough', count: 2, minimumSampleSize: 5 });
  });

  it('does not treat missing used mileage or unknown history as a clean record', () => {
    const subject = makeUnit({ isNew: false, mileage: 20_000, owners: 1, accidents: 0, titleStatus: 'Clean' });
    const result = getComparableAskingPrice(subject, listings([
      makeUnit({ isNew: false, mileage: 20_000, accidents: 0, titleStatus: 'Clean', price: 30_000 }),
      makeUnit({ isNew: false, mileage: undefined, owners: 1, accidents: 0, titleStatus: 'Clean', price: 30_000 }),
      makeUnit({ isNew: false, mileage: 20_000, owners: 1, accidents: undefined, titleStatus: 'Clean', price: 30_000 }),
      makeUnit({ isNew: false, mileage: 20_000, owners: 1, accidents: 0, titleStatus: undefined, price: 30_000 }),
      makeUnit({ isNew: false, mileage: 20_000, owners: 1, accidents: 1, titleStatus: 'Clean', price: 30_000 }),
    ]));

    expect(result).toMatchObject({ status: 'not-enough', count: 1 });
  });

  it('only refines by owner count when the refined cohort still meets the minimum', () => {
    const subject = makeUnit({ isNew: false, mileage: 20_000, owners: 1, accidents: 0, titleStatus: 'Clean', price: 25_000 });
    const units = Array.from({ length: 6 }, (_, index) => makeUnit({
      isNew: false,
      mileage: 20_000 + index * 500,
      owners: index < 4 ? 1 : 2,
      accidents: 0,
      titleStatus: 'Clean',
      price: 24_000 + index * 1_000,
    }));

    const result = getComparableAskingPrice(subject, listings(units), { radiusMiles: 25 });

    expect(result.status).toBe('ready');
    expect(result.ownershipRefined).toBe(false);
    expect(result.count).toBe(6);
    expect(result.median).toBe(26_500);
  });

  it('refines by matching owner count when there are enough comparable listings', () => {
    const subject = makeUnit({ isNew: false, mileage: 20_000, owners: 1, accidents: 0, titleStatus: 'Clean', price: 20_000 });
    const units = Array.from({ length: 7 }, (_, index) => makeUnit({
      isNew: false,
      mileage: 20_000,
      owners: index < 5 ? 1 : 2,
      accidents: 0,
      titleStatus: 'Clean',
      price: index < 5 ? 25_000 + index * 1_000 : 40_000 + index * 1_000,
    }));

    const result = getComparableAskingPrice(subject, listings(units));

    expect(result).toMatchObject({ status: 'ready', ownershipRefined: true, count: 5, median: 27_000 });
  });

  it('excludes verified equipment mismatches and reports unverified equipment separately', () => {
    const features = [{ category: 'Safety', items: ['Blind spot monitor'] }];
    const subject = makeUnit({ vehicleFeatures: features });
    const result = getComparableAskingPrice(subject, listings([
      ...Array.from({ length: 5 }, (_, index) => makeUnit({ vin: `matched-${index}`, vehicleFeatures: features, price: 31_000 + index * 100 })),
      makeUnit({ vin: 'mismatch', vehicleFeatures: [{ category: 'Safety', items: ['No blind spot monitor'] }], price: 10_000 }),
      makeUnit({ vin: 'unknown', vehicleFeatures: undefined, price: 30_000 }),
    ]));

    expect(result).toMatchObject({ status: 'ready', count: 6, equipmentUnknownCount: 1 });
    expect(result.median).toBe(31_150);
  });

  it('returns an explicit missing-mileage state for used listings', () => {
    const result = getComparableAskingPrice(makeUnit({ isNew: false }), listings([]));
    expect(result.status).toBe('missing-mileage');
  });
});
