import type { DealerWithScore, VehicleInventoryItem } from './dealerService';

export interface LiveInventoryVehicle {
  year: number;
  make: string;
  model: string;
  trim: string;
  price: number;
  msrp?: number;
  vin?: string;
  stockNumber?: string;
  imageUrl?: string;
  imageUrls?: string[];
  exteriorColor?: string;
  interiorColor?: string;
  bodyStyle?: string;
  fuelType?: string;
  vehicleFeatures?: Array<{ category: string; items: string[] }>;
  mileage?: number;
  daysOnLot?: number;
  recentPriceDropAmount?: number;
  pricingHistory?: Array<{ date: string; price: number }>;
  dealIndicator?: string;
  isNewlyListed?: boolean;
  isReducedPrice?: boolean;
  owners?: number;
  accidents?: number;
  serviceRecords?: number;
  titleStatus?: VehicleInventoryItem['titleStatus'];
  isCertified?: boolean;
  isNew: boolean;
  dealerUrl?: string;
}

export interface LiveInventoryDealer {
  dealerId: string;
  name: string;
  sourceName: string;
  address: string;
  city: string;
  state: string;
  zipCode: string;
  phone: string;
  website: string;
  lat: number;
  lng: number;
  inventory: LiveInventoryVehicle[];
  inventoryCount: number;
  lowestPrice: number;
  highestPrice: number;
  lowestMsrp?: number;
  highestMsrp?: number;
  fetchedAt: string;
  distance?: number;
  locationQuery?: string;
  rating?: number;
  reviewCount?: number;
  dealerPhotoUrl?: string;
}

export interface LiveInventoryResponse {
  dealers: LiveInventoryDealer[];
  fetchedAt: string;
  source?: 'dealer-feeds' | 'autotrader';
  totalResultCount?: number;
  zip?: string;
  searchRadius?: number;
}

interface FetchLiveInventoryOptions {
  make: string;
  model: string;
  year: number;
  zip?: string;
  radius?: number;
}

export const fetchLiveInventoryForVehicle = async ({
  make,
  model,
  year,
  zip,
  radius,
}: FetchLiveInventoryOptions): Promise<LiveInventoryResponse> => {
  const params = new URLSearchParams({
    make,
    model,
    year: String(year),
    ...(zip ? { zip } : {}),
    ...(radius ? { radius: String(radius) } : {}),
  });

  const response = await fetch(`/.netlify/functions/live-inventory?${params}`);
  if (!response.ok) {
    throw new Error(`Live inventory request failed with ${response.status}`);
  }

  return response.json() as Promise<LiveInventoryResponse>;
};

const toVehicleInventoryItem = (
  vehicle: LiveInventoryVehicle
): VehicleInventoryItem => ({
  year: vehicle.year,
  make: vehicle.make,
  model: vehicle.model,
  trim: vehicle.trim,
  price: vehicle.price,
  msrp: vehicle.msrp,
  vin: vehicle.vin,
  stockNumber: vehicle.stockNumber,
  imageUrl: vehicle.imageUrl,
  imageUrls: vehicle.imageUrls,
  exteriorColor: vehicle.exteriorColor,
  interiorColor: vehicle.interiorColor,
  bodyStyle: vehicle.bodyStyle,
  fuelType: vehicle.fuelType,
  vehicleFeatures: vehicle.vehicleFeatures,
  mileage: vehicle.mileage,
  daysOnLot: vehicle.daysOnLot,
  recentPriceDropAmount: vehicle.recentPriceDropAmount,
  pricingHistory: vehicle.pricingHistory,
  dealIndicator: vehicle.dealIndicator,
  isNewlyListed: vehicle.isNewlyListed,
  isReducedPrice: vehicle.isReducedPrice,
  owners: vehicle.owners,
  accidents: vehicle.accidents,
  serviceRecords: vehicle.serviceRecords,
  titleStatus: vehicle.titleStatus,
  isCertified: vehicle.isCertified,
  isNew: vehicle.isNew,
  dealerUrl: vehicle.dealerUrl,
});

export const applyLiveInventoryToDealers = (
  dealers: DealerWithScore[],
  liveInventory: LiveInventoryResponse | null
): DealerWithScore[] => {
  if (!liveInventory || liveInventory.dealers.length === 0) {
    return dealers;
  }

  if (liveInventory.source === 'autotrader') {
    const bestDealDealerId = liveInventory.dealers
      .filter((dealer) => dealer.inventory.length > 0)
      .reduce<typeof liveInventory.dealers[number] | null>((best, dealer) => (
        !best || dealer.lowestPrice < best.lowestPrice ? dealer : best
      ), null)?.dealerId;

    return liveInventory.dealers.map((liveDealer): DealerWithScore => {
      const inventory = liveDealer.inventory.map(toVehicleInventoryItem);
      return {
        id: liveDealer.dealerId,
        name: liveDealer.name,
        address: liveDealer.address,
        city: liveDealer.city,
        state: liveDealer.state,
        zipCode: liveDealer.zipCode,
        phone: liveDealer.phone,
        website: liveDealer.website,
        dealerPhotoUrl: liveDealer.dealerPhotoUrl,
        lat: liveDealer.lat,
        lng: liveDealer.lng,
        locationQuery: liveDealer.locationQuery,
        rating: liveDealer.rating ?? 0,
        reviewCount: liveDealer.reviewCount ?? 0,
        distance: liveDealer.distance,
        inventory,
        lowestPrice: liveDealer.lowestPrice,
        highestPrice: liveDealer.highestPrice,
        lowestMsrp: liveDealer.lowestMsrp,
        highestMsrp: liveDealer.highestMsrp,
        inventoryCount: inventory.length,
        inventorySource: 'live',
        inventorySourceName: liveDealer.sourceName,
        inventoryUpdatedAt: liveDealer.fetchedAt,
        dealScore: {
          total: 0,
          priceScore: 0,
          distanceScore: 0,
          ratingScore: 0,
          inventoryBonus: 0,
          isBestDeal: liveDealer.dealerId === bestDealDealerId,
        },
      };
    });
  }

  const liveByDealerId = new Map(
    liveInventory.dealers.map(dealer => [dealer.dealerId, dealer])
  );

  return dealers.map(dealer => {
    const liveDealer = liveByDealerId.get(dealer.id);
    if (!liveDealer) return dealer;

    const inventory = liveDealer.inventory.map(toVehicleInventoryItem);

    return {
      ...dealer,
      name: liveDealer.name,
      address: liveDealer.address,
      city: liveDealer.city,
      state: liveDealer.state,
      zipCode: liveDealer.zipCode,
      phone: liveDealer.phone,
      website: liveDealer.website,
      dealerPhotoUrl: liveDealer.dealerPhotoUrl ?? dealer.dealerPhotoUrl,
      lat: liveDealer.lat,
      lng: liveDealer.lng,
      inventory,
      lowestPrice: liveDealer.lowestPrice,
      highestPrice: liveDealer.highestPrice,
      lowestMsrp: liveDealer.lowestMsrp,
      highestMsrp: liveDealer.highestMsrp,
      inventoryCount: liveDealer.inventoryCount,
      inventorySource: 'live' as const,
      inventorySourceName: liveDealer.sourceName,
      inventoryUpdatedAt: liveDealer.fetchedAt,
    };
  });
};
