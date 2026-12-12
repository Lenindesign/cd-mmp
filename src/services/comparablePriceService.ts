import type { VehicleInventoryItem } from './dealerService';

export const MIN_COMPARABLE_LISTINGS = 5;

export interface LocalComparableListing {
  dealerId: string;
  distanceMiles?: number;
  unit: VehicleInventoryItem;
}

export interface ComparablePriceOptions {
  minimumSampleSize?: number;
  radiusMiles?: number;
  zipCode?: string;
}

export interface ComparablePriceResult {
  status: 'ready' | 'not-enough' | 'missing-trim' | 'missing-mileage';
  count: number;
  minimumSampleSize: number;
  median?: number;
  lowerQuartile?: number;
  upperQuartile?: number;
  typicalLow?: number;
  typicalHigh?: number;
  gapFromMedian?: number;
  priceLabel?: 'Below typical asking price' | 'Within typical asking range' | 'Above typical asking price';
  scopeLabel: string;
  equipmentUnknownCount: number;
  historyUnknownCount: number;
  ownershipRefined: boolean;
}

const normalize = (value: string | undefined) => (value ?? '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const canonicalTrim = (unit: VehicleInventoryItem) => {
  const rawTrim = normalize(unit.trim.replace(/^(new|used)\s+/i, ''));
  const modelPrefix = normalize(`${unit.year} ${unit.make} ${unit.model}`);
  return rawTrim.startsWith(`${modelPrefix} `) ? rawTrim.slice(modelPrefix.length).trim() : rawTrim;
};

const getEquipment = (unit: VehicleInventoryItem) => {
  const entries = (unit.vehicleFeatures ?? []).flatMap(({ category, items }) =>
    items.map((item) => `${normalize(category)}:${normalize(item)}`)
  ).filter((item) => !item.endsWith(':'));
  return entries.length ? [...new Set(entries)].sort() : null;
};

const sameValues = (left: string[], right: string[]) => left.length === right.length && left.every((value, index) => value === right[index]);

const percentile = (sortedValues: number[], fraction: number) => {
  if (!sortedValues.length) return undefined;
  const position = (sortedValues.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sortedValues[lower];
  return sortedValues[lower] + (sortedValues[upper] - sortedValues[lower]) * (position - lower);
};

const getMileageTolerance = (mileage: number) => Math.max(10_000, mileage * 0.2);

const getScopeLabel = ({ radiusMiles, zipCode }: ComparablePriceOptions) => {
  const radius = radiusMiles ? `within ${radiusMiles} miles` : 'within this search area';
  return zipCode ? `local listings ${radius} of ZIP ${zipCode}` : `local listings ${radius}`;
};

/**
 * Build a like-for-like asking-price reference from the current local listings.
 * MSRP is intentionally not used here; it remains a separate new-car signal.
 */
export const getComparableAskingPrice = (
  subject: VehicleInventoryItem,
  localListings: LocalComparableListing[],
  options: ComparablePriceOptions = {}
): ComparablePriceResult => {
  const minimumSampleSize = options.minimumSampleSize ?? MIN_COMPARABLE_LISTINGS;
  const scopeLabel = getScopeLabel(options);
  const emptyResult = (status: ComparablePriceResult['status']): ComparablePriceResult => ({
    status,
    count: 0,
    minimumSampleSize,
    scopeLabel,
    equipmentUnknownCount: 0,
    historyUnknownCount: 0,
    ownershipRefined: false,
  });

  if (!canonicalTrim(subject)) return emptyResult('missing-trim');
  if (!subject.isNew && (!Number.isFinite(subject.mileage) || subject.mileage === undefined || subject.mileage < 0)) {
    return emptyResult('missing-mileage');
  }

  const subjectEquipment = getEquipment(subject);
  const subjectModel = normalize(subject.model);
  const subjectMake = normalize(subject.make);
  const subjectTrim = canonicalTrim(subject);
  const seenVins = new Set<string>();
  const seenStockIds = new Set<string>();
  const seenUnits = new Set<VehicleInventoryItem>();
  const candidates: VehicleInventoryItem[] = [];

  for (const listing of localListings) {
    const { unit } = listing;
    const vin = normalize(unit.vin);
    const stockId = unit.stockNumber ? `${listing.dealerId}:${normalize(unit.stockNumber)}` : '';
    if ((subject.vin && vin === normalize(subject.vin)) || unit === subject) continue;
    if (!Number.isFinite(unit.price) || unit.price <= 0) continue;
    if (unit.year !== subject.year || normalize(unit.make) !== subjectMake || normalize(unit.model) !== subjectModel) continue;
    if (unit.isNew !== subject.isNew || canonicalTrim(unit) !== subjectTrim) continue;

    if (subjectEquipment) {
      const candidateEquipment = getEquipment(unit);
      if (candidateEquipment && !sameValues(subjectEquipment, candidateEquipment)) continue;
    }

    if (!subject.isNew) {
      if (unit.mileage === undefined || !Number.isFinite(unit.mileage) || unit.mileage < 0) continue;
      if (Math.abs(unit.mileage - subject.mileage!) > getMileageTolerance(subject.mileage!)) continue;
      // Compare known title and accident information only to the same known state.
      // Missing records may match other missing records, but are never treated as clean.
      const historyMatches = (subject.titleStatus === undefined) === (unit.titleStatus === undefined)
        && subject.titleStatus === unit.titleStatus
        && (subject.accidents === undefined) === (unit.accidents === undefined)
        && subject.accidents === unit.accidents;
      if (!historyMatches) continue;
    }

    if (vin && seenVins.has(vin)) continue;
    if (!vin && stockId && seenStockIds.has(stockId)) continue;
    if (!vin && !stockId && seenUnits.has(unit)) continue;
    if (vin) seenVins.add(vin);
    else if (stockId) seenStockIds.add(stockId);
    else seenUnits.add(unit);
    candidates.push(unit);
  }

  let selected = candidates;
  let ownershipRefined = false;
  if (!subject.isNew && subject.owners !== undefined) {
    const sameOwnerCount = candidates.filter(({ owners }) => owners === subject.owners).length;
    if (sameOwnerCount >= minimumSampleSize) {
      selected = candidates.filter(({ owners }) => owners === subject.owners);
      ownershipRefined = true;
    }
  }

  const prices = selected.map(({ price }) => price).sort((a, b) => a - b);
  const count = prices.length;
  if (count < minimumSampleSize) {
    return {
      status: 'not-enough',
      count,
      minimumSampleSize,
      scopeLabel,
      equipmentUnknownCount: selected.filter((unit) => !subjectEquipment || !getEquipment(unit)).length,
      historyUnknownCount: selected.filter((unit) => !unit.isNew && (unit.owners === undefined || unit.titleStatus === undefined || unit.accidents === undefined)).length,
      ownershipRefined,
    };
  }

  const lowerQuartile = percentile(prices, 0.25)!;
  const median = percentile(prices, 0.5)!;
  const upperQuartile = percentile(prices, 0.75)!;
  const gapFromMedian = Math.round(subject.price - median);
  const priceLabel = subject.price < lowerQuartile
    ? 'Below typical asking price'
    : subject.price > upperQuartile
      ? 'Above typical asking price'
      : 'Within typical asking range';

  return {
    status: 'ready',
    count,
    minimumSampleSize,
    median: Math.round(median),
    lowerQuartile: Math.round(lowerQuartile),
    upperQuartile: Math.round(upperQuartile),
    typicalLow: Math.round(lowerQuartile),
    typicalHigh: Math.round(upperQuartile),
    gapFromMedian,
    priceLabel,
    scopeLabel,
    equipmentUnknownCount: selected.filter((unit) => !subjectEquipment || !getEquipment(unit)).length,
    historyUnknownCount: selected.filter((unit) => !unit.isNew && (unit.owners === undefined || unit.titleStatus === undefined || unit.accidents === undefined)).length,
    ownershipRefined,
  };
};
