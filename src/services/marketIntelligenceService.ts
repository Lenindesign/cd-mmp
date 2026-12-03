import {
  getDealersForVehicle,
  type DealerWithScore,
  type VehicleInventoryItem,
} from './dealerService';
import { applyLiveInventoryToDealers, type LiveInventoryResponse } from './liveInventoryService';
import type { Vehicle } from './vehicleService';

export type DealerRadius = 10 | 25 | 50 | 75;
export type VehicleCondition = 'new' | 'used';

export interface MarketLocation {
  label: string;
  lat: number;
  lng: number;
  zipCode?: string;
}

export interface MarketInventoryMatch {
  dealer: DealerWithScore;
  unit: VehicleInventoryItem;
  valueScore: number;
}

export interface VehicleMarketInventory {
  condition: VehicleCondition;
  dataSource: 'live' | 'sample';
  fetchedAt?: string;
  dealers: DealerWithScore[];
  matches: MarketInventoryMatch[];
  inventoryCount: number;
  dealerCount: number;
  averagePrice: number;
  averageDaysOnLot: number;
  statistics: VehicleMarketStatistics;
  bestPriceMatch?: MarketInventoryMatch;
  bestValueMatch?: MarketInventoryMatch;
}

export interface VehicleMarketStatistics {
  currentYearCount: number;
  twoYearsAgoCount: number;
  previousYearCount: number;
  followingYearCount: number;
  twoYearsAheadCount: number;
  priceDropCount: number;
  newlyListedCount: number;
  goodGreatPriceCount: number;
  oneOwnerCount: number;
  noAccidentCount: number;
  lowPrice?: number;
  highPrice?: number;
  averageMileage?: number;
  lowMileage?: number;
  highMileage?: number;
}

export type MarketMetricKey =
  | 'matches'
  | 'averagePrice'
  | 'lowPrice'
  | 'highPrice'
  | 'averageDays'
  | 'newlyListed'
  | 'priceDrops'
  | 'previousYear'
  | 'followingYear'
  | 'goodGreatPrice'
  | 'oneOwner'
  | 'noAccidents'
  | 'averageMileage'
  | 'mileageRange';

export const MARKET_LOCATION_OPTIONS: MarketLocation[] = [
  { label: 'Miami, FL', lat: 25.7617, lng: -80.1917, zipCode: '33101' },
  { label: 'Irvine, CA', lat: 33.6846, lng: -117.8265, zipCode: '92618' },
  { label: 'New York, NY', lat: 40.7128, lng: -74.006, zipCode: '10001' },
  { label: 'Chicago, IL', lat: 41.8781, lng: -87.6298, zipCode: '60601' },
  { label: 'Nashville, TN', lat: 36.1627, lng: -86.7816, zipCode: '37201' },
  { label: 'Seattle, WA', lat: 47.6062, lng: -122.3321, zipCode: '98101' },
];

const MARKET_ZIP_PREFIXES: Array<{ prefixes: string[]; location: MarketLocation }> = [
  { prefixes: ['330', '331'], location: MARKET_LOCATION_OPTIONS[0] },
  { prefixes: ['900', '902', '926'], location: MARKET_LOCATION_OPTIONS[1] },
  { prefixes: ['100', '101', '102', '112'], location: MARKET_LOCATION_OPTIONS[2] },
  { prefixes: ['606'], location: MARKET_LOCATION_OPTIONS[3] },
  { prefixes: ['370', '371', '372'], location: MARKET_LOCATION_OPTIONS[4] },
  { prefixes: ['980', '981'], location: MARKET_LOCATION_OPTIONS[5] },
];

export const resolveMarketLocationFromZip = (zipCode: string): MarketLocation | null => {
  const cleanZip = zipCode.replace(/\D/g, '').slice(0, 5);
  if (cleanZip.length !== 5) return null;

  const match = MARKET_ZIP_PREFIXES.find(({ prefixes }) =>
    prefixes.some((prefix) => cleanZip.startsWith(prefix))
  );
  if (!match) return null;

  return { ...match.location, zipCode: cleanZip };
};

const CURRENT_MODEL_YEAR = 2026;
const NEWLY_LISTED_DAYS = 30;
const GOOD_PRICE_DISCOUNT = 0.015;

const average = (values: number[]) => {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
};

export const getVehicleMarketCondition = (vehicle: Vehicle): VehicleCondition =>
  vehicle.condition === 'used' || parseInt(vehicle.year, 10) < CURRENT_MODEL_YEAR ? 'used' : 'new';

const getAdjacentYearCount = ({
  vehicle,
  location,
  radiusMiles,
  targetYear,
  condition,
}: {
  vehicle: Vehicle;
  location: MarketLocation;
  radiusMiles: DealerRadius;
  targetYear: number;
  condition: VehicleCondition;
}) => {
  const dealers = getDealersForVehicle(
    vehicle.make,
    vehicle.model,
    location.lat,
    location.lng,
    vehicle.priceMin,
    radiusMiles,
    vehicle.priceMin,
    vehicle.priceMax,
    targetYear
  );

  return dealers.reduce(
    (count, dealer) =>
      count +
      dealer.inventory.filter((unit) => condition === 'new' || !unit.isNew).length,
    0
  );
};

export const getVisibleMarketMetricKeys = (
  market: VehicleMarketInventory
): MarketMetricKey[] => {
  const { statistics } = market;
  const priority: MarketMetricKey[] = market.condition === 'used'
    ? [
        'matches',
        'averagePrice',
        'averageMileage',
        'mileageRange',
        'averageDays',
        'goodGreatPrice',
        'noAccidents',
        'oneOwner',
        'lowPrice',
        'highPrice',
        'priceDrops',
        'newlyListed',
        'previousYear',
        'followingYear',
      ]
    : [
        'matches',
        'averagePrice',
        'lowPrice',
        'highPrice',
        'averageDays',
        'newlyListed',
        'priceDrops',
        'previousYear',
      ];

  const isAvailable: Record<MarketMetricKey, boolean> = {
    matches: true,
    averagePrice: market.inventoryCount > 0,
    lowPrice: statistics.lowPrice !== undefined,
    highPrice: statistics.highPrice !== undefined,
    averageDays: market.averageDaysOnLot > 0,
    newlyListed: statistics.newlyListedCount > 0,
    priceDrops: statistics.priceDropCount > 0,
    previousYear: statistics.previousYearCount > 0,
    followingYear: statistics.followingYearCount > 0,
    goodGreatPrice: statistics.goodGreatPriceCount > 0,
    oneOwner: statistics.oneOwnerCount > 0,
    noAccidents: statistics.noAccidentCount > 0,
    averageMileage: statistics.averageMileage !== undefined,
    mileageRange:
      statistics.lowMileage !== undefined && statistics.highMileage !== undefined,
  };

  return priority.filter((key) => isAvailable[key]);
};

export const getVehicleMarketInventory = ({
  vehicle,
  location,
  radiusMiles,
  liveInventory,
}: {
  vehicle: Vehicle;
  location: MarketLocation;
  radiusMiles: DealerRadius;
  liveInventory?: LiveInventoryResponse | null;
}): VehicleMarketInventory => {
  const condition = getVehicleMarketCondition(vehicle);
  const year = parseInt(vehicle.year, 10);
  const rawDealers = getDealersForVehicle(
    vehicle.make,
    vehicle.model,
    location.lat,
    location.lng,
    vehicle.priceMin,
    radiusMiles,
    vehicle.priceMin,
    vehicle.priceMax,
    year
  );

  const dealersWithLiveInventory = applyLiveInventoryToDealers(rawDealers, liveInventory ?? null);
  const localLiveDealers = dealersWithLiveInventory
    .filter((dealer) => dealer.inventorySource === 'live' && (dealer.distance === undefined || dealer.distance <= radiusMiles))
    .map((dealer) => ({
      ...dealer,
      inventory: dealer.inventory.filter((unit) =>
        unit.isNew === (condition === 'new') && unit.year === year
      ),
    }))
    .filter((dealer) => dealer.inventory.length > 0);
  const dataSource = localLiveDealers.length > 0 ? 'live' : 'sample';
  const sourceDealers = dataSource === 'live' ? localLiveDealers : rawDealers;
  const dealers = sourceDealers
    .map((dealer) => {
      const inventory = dealer.inventory.filter((unit) => unit.isNew === (condition === 'new'));
      const prices = inventory.map((unit) => unit.price);

      return {
        ...dealer,
        inventory,
        inventoryCount: inventory.length,
        lowestPrice: prices.length > 0 ? Math.min(...prices) : 0,
        highestPrice: prices.length > 0 ? Math.max(...prices) : 0,
      };
    })
    .filter((dealer) => dealer.inventoryCount > 0);

  const baseMatches = dealers.flatMap((dealer) =>
    dealer.inventory.map((unit) => ({ dealer, unit }))
  );
  const averagePrice = Math.round(average(baseMatches.map(({ unit }) => unit.price))) || vehicle.priceMin;
  const matches = baseMatches.map(({ dealer, unit }) => {
    const savings = averagePrice - unit.price;
    const distance = dealer.distance ?? radiusMiles;
    const daysOnLot = unit.daysOnLot ?? 0;
    const valueScore = Math.round(
      savings / Math.max(averagePrice, 1) * 55 +
      (1 - Math.min(distance, radiusMiles) / radiusMiles) * 20 +
      Math.min(daysOnLot, 90) / 90 * 15 +
      Math.max(0, dealer.rating - 3.5) / 1.5 * 10
    );

    return { dealer, unit, valueScore };
  });
  const daysOnLot = matches
    .map(({ unit }) => unit.daysOnLot ?? 0)
    .filter((value) => value > 0);
  const prices = matches.map(({ unit }) => unit.price);
  const mileages = matches
    .map(({ unit }) => unit.mileage)
    .filter((value): value is number => value !== undefined);
  const getLiveYearCount = (targetYear: number) => liveInventory?.dealers
    .filter((dealer) => dealer.distance === undefined || dealer.distance <= radiusMiles)
    .flatMap((dealer) => dealer.inventory)
    .filter((unit) => unit.year === targetYear && unit.isNew === (condition === 'new')).length ?? 0;
  const previousYearCount = dataSource === 'live' ? getLiveYearCount(year - 1) : getAdjacentYearCount({
    vehicle,
    location,
    radiusMiles,
    targetYear: year - 1,
    condition,
  });
  const twoYearsAgoCount = dataSource === 'live' ? getLiveYearCount(year - 2) : getAdjacentYearCount({
    vehicle,
    location,
    radiusMiles,
    targetYear: year - 2,
    condition,
  });
  const followingYearCount = dataSource === 'live' ? getLiveYearCount(year + 1) : condition === 'used'
    ? getAdjacentYearCount({
        vehicle,
        location,
        radiusMiles,
        targetYear: year + 1,
        condition,
      })
    : 0;
  const twoYearsAheadCount = dataSource === 'live' ? getLiveYearCount(year + 2) : condition === 'used'
    ? getAdjacentYearCount({
        vehicle,
        location,
        radiusMiles,
        targetYear: year + 2,
        condition,
      })
    : 0;

  return {
    condition,
    dataSource,
    fetchedAt: dataSource === 'live' ? liveInventory?.fetchedAt : undefined,
    dealers,
    matches,
    inventoryCount: matches.length,
    dealerCount: dealers.length,
    averagePrice,
    averageDaysOnLot: Math.round(average(daysOnLot)),
    statistics: {
      currentYearCount: matches.length,
      twoYearsAgoCount,
      previousYearCount,
      followingYearCount,
      twoYearsAheadCount,
      priceDropCount: matches.filter(({ unit }) => unit.isReducedPrice === true || (unit.recentPriceDropAmount ?? 0) > 0).length,
      newlyListedCount: matches.filter(
        ({ unit }) => unit.isNewlyListed === true || (unit.daysOnLot ?? Number.POSITIVE_INFINITY) <= NEWLY_LISTED_DAYS
      ).length,
      goodGreatPriceCount: matches.filter(
        ({ unit }) => unit.price <= averagePrice * (1 - GOOD_PRICE_DISCOUNT)
      ).length,
      oneOwnerCount: matches.filter(({ unit }) => unit.owners === 1).length,
      noAccidentCount: matches.filter(({ unit }) => unit.accidents === 0).length,
      lowPrice: prices.length > 0 ? Math.min(...prices) : undefined,
      highPrice: prices.length > 0 ? Math.max(...prices) : undefined,
      averageMileage: mileages.length > 0 ? Math.round(average(mileages)) : undefined,
      lowMileage: mileages.length > 0 ? Math.min(...mileages) : undefined,
      highMileage: mileages.length > 0 ? Math.max(...mileages) : undefined,
    },
    bestPriceMatch: [...matches].sort((a, b) => a.unit.price - b.unit.price)[0],
    bestValueMatch: [...matches].sort((a, b) => {
      const scoreDelta = b.valueScore - a.valueScore;
      if (scoreDelta !== 0) return scoreDelta;
      return a.unit.price - b.unit.price;
    })[0],
  };
};
