import { isVerifiedRav4HybridIdentity } from '../src/services/hybridInventoryIdentity';
import { fetchPagedRecords } from './autotraderPagination';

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
  titleStatus?: 'Clean' | 'Salvage' | 'Rebuilt' | 'Lemon';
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
}

export interface LiveInventoryResponse {
  dealers: LiveInventoryDealer[];
  fetchedAt: string;
  source?: 'dealer-feeds' | 'autotrader' | 'test-fixture';
  totalResultCount?: number;
  zip?: string;
  searchRadius?: number;
  coverage?: {
    complete: boolean;
    pagesFetched: number;
    pageLimit: number;
    stopReason: 'provider-page-ended' | 'no-new-records' | 'page-budget-reached' | 'page-request-failed';
    pageOnly?: boolean;
    pageSize?: number;
    hasMore?: boolean;
    nextFirstRecord?: number;
    providerTotalResultCount?: number;
  };
}

interface InventoryRequest {
  make: string;
  model: string;
  year?: number;
  zip?: string;
  radius?: number;
  startYear?: number;
  endYear?: number;
  listingTypes?: Array<'NEW' | 'USED' | 'CERTIFIED'>;
  numRecords?: number;
  firstRecord?: number;
  pageOnly?: boolean;
}

type JsonRecord = Record<string, unknown>;

const asRecord = (value: unknown): JsonRecord | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : null;

const textValue = (...values: unknown[]): string => {
  const value = values.find(item => typeof item === 'string' && item.trim());
  return typeof value === 'string' ? value.trim() : '';
};

const numericValue = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/[^\d.-]/g, ''));
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
};

const normalizeLabel = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

let searchOptionsCache: { expiresAt: number; result: unknown } | undefined;

const findCode = (node: unknown, expected: string): string | undefined => {
  const target = normalizeLabel(expected);
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findCode(item, expected);
      if (found) return found;
    }
    return undefined;
  }
  const record = asRecord(node);
  if (!record) return undefined;
  const label = textValue(record.name, record.label, record.displayName, record.description, record.value);
  const code = textValue(record.code, record.makeCode, record.modelCode, record.valueCode);
  if (label && code && normalizeLabel(label) === target) return code;
  for (const value of Object.values(record)) {
    const found = findCode(value, expected);
    if (found) return found;
  }
  return undefined;
};

const responseJson = async (response: Response): Promise<unknown> => {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('json')) {
    const body = await response.text();
    throw new Error(`Autotrader returned a non-JSON response (${response.status}): ${body.slice(0, 120)}`);
  }
  return response.json();
};

const getAutotraderCodes = async (make: string, model: string) => {
  let result = searchOptionsCache?.result;
  if (!searchOptionsCache || searchOptionsCache.expiresAt < Date.now()) {
    const response = await fetch('https://api-prod.autotrader.com/rest/v0/searchoptions', {
      headers: { 'X-CoxAuto-Caller-Id': 'car-and-driver', Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Autotrader search options failed with ${response.status}`);
    const payload = asRecord(await responseJson(response));
    result = payload?.result ?? payload;
    searchOptionsCache = { result, expiresAt: Date.now() + 6 * 60 * 60 * 1000 };
  }
  const makeCode = findCode(result, make);
  const modelCode = findCode(result, model);
  if (!makeCode || !modelCode) throw new Error(`Autotrader search options did not include ${make} ${model}`);
  return { makeCode, modelCode };
};

const readListingImages = (listing: JsonRecord): string[] => {
  const candidates: string[] = [];
  const imageKeys = /(image|photo|picture|thumbnail)/i;

  const visit = (value: unknown, insideImageField = false): void => {
    if (typeof value === 'string') {
      if (insideImageField && /^https?:\/\//i.test(value.trim())) candidates.push(value.trim());
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item) => visit(item, insideImageField));
      return;
    }
    const record = asRecord(value);
    if (!record) return;

    for (const [key, item] of Object.entries(record)) {
      const imageField = insideImageField || imageKeys.test(key);
      visit(item, imageField);
    }
  };

  visit(listing);
  return Array.from(new Set(candidates));
};

const getAutotraderInventory = async (request: InventoryRequest): Promise<LiveInventoryResponse> => {
  const zip = (request.zip || '33101').replace(/\D/g, '').slice(0, 5);
  if (zip.length !== 5) throw new Error('A five-digit ZIP code is required for Autotrader inventory');
  const radius = request.radius ?? 25;
  // Autotrader exposes RAV4 as one catalog model. Requesting the editorial
  // “RAV4 Hybrid” label directly can fail before inventory is returned.
  const isRav4HybridSearch = normalizeLabel(request.make) === 'toyota'
    && normalizeLabel(request.model) === 'rav4hybrid';
  const providerModel = isRav4HybridSearch ? 'RAV4' : request.model;
  const { makeCode, modelCode } = await getAutotraderCodes(request.make, providerModel);
  const pageSize = 100;
  const pageLimit = request.pageOnly ? 1 : 3;
  const params = new URLSearchParams({
    zip,
    searchRadius: String(radius),
    makeCode,
    modelCode,
    numRecords: String(pageSize),
    firstRecord: String(Math.max(0, Math.round(request.firstRecord ?? 0))),
    sortBy: 'distanceASC',
  });
  const selectedYear = request.year ?? new Date().getFullYear();
  // Local Hub results describe the selected model year. Callers may explicitly
  // widen this window, but we do not silently mix adjacent model years.
  params.set('startYear', String(request.startYear ?? selectedYear));
  params.set('endYear', String(request.endYear ?? selectedYear));
  const listingTypes = request.listingTypes?.length
    ? request.listingTypes
    : ['NEW', 'USED', 'CERTIFIED'] as const;
  listingTypes.forEach(listingType => params.append('listingType', listingType));

  const cookie = process.env.AUTOTRADER_COOKIE;
  let returnedSearchRadius: number | undefined;
  let providerTotalResultCount: number | undefined;
  let providerPageLength = 0;
  const pagedResults = await fetchPagedRecords<JsonRecord>({
    pageSize,
    pageLimit,
    firstRecord: Math.max(0, Math.round(request.firstRecord ?? 0)),
    fetchPage: async (firstRecord) => {
      const pageParams = new URLSearchParams(params);
      pageParams.set('firstRecord', String(firstRecord));
      const response = await fetch(`https://autotrader.com/rest/lsc/listing/car-and-driver?${pageParams}`, {
        headers: {
          'X-CoxAuto-Caller-Id': 'car-and-driver',
          Accept: 'application/json',
          ...(cookie ? { Cookie: cookie } : {}),
        },
      });
      if (!response.ok) throw new Error(`Autotrader inventory failed with ${response.status}`);
      const payload = asRecord(await responseJson(response));
      returnedSearchRadius = numericValue(payload?.searchRadius) ?? returnedSearchRadius;
      providerTotalResultCount = numericValue(payload?.totalResultCount) ?? providerTotalResultCount;
      const page = Array.isArray(payload?.listings)
        ? payload.listings.map(asRecord).filter((item): item is JsonRecord => Boolean(item))
        : [];
      providerPageLength = page.length;
      return page;
    },
    getIdentity: (record) => {
      const owner = asRecord(record.owner);
      const vin = textValue(record.vin).toLowerCase();
      const id = [record.listingId, record.id, record.vehicleId, record.stockNumber]
        .map(value => typeof value === 'string' || typeof value === 'number' ? String(value).trim().toLowerCase() : '')
        .find(Boolean);
      return vin ? `vin:${vin}` : id ? `${textValue(owner?.id).toLowerCase()}:${id}` : JSON.stringify(record);
    },
  });
  const listings = pagedResults.records.filter((record) => {
    const recordYear = numericValue(record.year);
    return recordYear === undefined || (
      recordYear >= (request.startYear ?? selectedYear)
      && recordYear <= (request.endYear ?? selectedYear)
    );
  });
  const requestedFirstRecord = Math.max(0, Math.round(request.firstRecord ?? 0));
  const hasMore = providerTotalResultCount !== undefined
    ? requestedFirstRecord + providerPageLength < providerTotalResultCount
    : providerPageLength === pageSize;
  const coverage = {
    complete: pagedResults.stopReason === 'provider-page-ended' || !hasMore,
    pagesFetched: pagedResults.pagesFetched,
    pageLimit: request.pageOnly ? 3 : pageLimit,
    stopReason: request.pageOnly && hasMore ? 'page-budget-reached' : pagedResults.stopReason,
    ...(request.pageOnly ? {
      pageOnly: true,
      pageSize,
      hasMore,
      nextFirstRecord: hasMore ? requestedFirstRecord + pageSize : undefined,
      providerTotalResultCount,
    } : {}),
  } as const;
  const fetchedAt = new Date().toISOString();
  const dealers = new Map<string, LiveInventoryDealer>();

  let matchingListingCount = 0;
  for (const value of listings) {
    const listing = asRecord(value);
    const owner = asRecord(listing?.owner);
    const location = asRecord(owner?.location);
    const address = asRecord(location?.address);
    const rating = asRecord(owner?.rating);
    if (!listing || !owner) continue;
    const ownerId = numericValue(owner.id);
    const dealerId = typeof owner.id === 'string' && owner.id.trim()
      ? owner.id.trim()
      : ownerId !== undefined
        ? String(ownerId)
        : textValue(owner.name) || 'autotrader-unknown-dealer';
    const dealerName = textValue(owner.name) || 'Local dealer';
    const city = textValue(address?.city);
    const state = textValue(address?.state);
    const zipCode = textValue(address?.zip);
    const distance = numericValue(owner.distanceFromSearch);
    const price = numericValue(listing.displayPrice);
    if (price === undefined) continue;
    const msrp = numericValue(listing.msrp);
    const mileageObject = asRecord(listing.mileage);
    const trim = asRecord(listing.trim);
    const fuelType = asRecord(listing.fuelType);
    const trimName = textValue(trim?.name, listing.classSeries, listing.style);
    if (isRav4HybridSearch) {
      // Do not assume a generic RAV4 result is a hybrid. Missing or
      // contradictory powertrain identity stays out of this cohort.
      if (!isVerifiedRav4HybridIdentity({
        model: textValue(asRecord(listing.model)?.name, listing.model),
        trim: trimName,
        fuelType: textValue(fuelType?.name),
      })) continue;
    }
    const bodyStyles = Array.isArray(listing.bodyStyles) ? listing.bodyStyles : [];
    const bodyStyle = bodyStyles.map(asRecord).map(item => textValue(item?.name)).find(Boolean);
    const rankedFeatures = asRecord(listing.rankedFeatures);
    const vehicleFeatures = rankedFeatures
      ? Object.entries(rankedFeatures).flatMap(([category, values]) => {
        if (!Array.isArray(values)) return [];
        const items = values.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()));
        return items.length ? [{ category: category.charAt(0).toUpperCase() + category.slice(1), items }] : [];
      })
      : [];
    const vhr = JSON.stringify(listing.vhrPreview ?? '').toUpperCase();
    const historyCandidates = [listing.pricingHistory, listing.priceHistory, listing.price_history, listing.priceChanges, listing.price_changes]
      .filter(Array.isArray);
    const history = historyCandidates.find(candidate => candidate.length > 0) ?? historyCandidates[0];
    const pricingHistory = (Array.isArray(history) ? history : []).flatMap(entry => {
      const record = asRecord(entry);
      const historyPrice = numericValue(record?.price ?? record?.amount ?? record?.value);
      const rawDate = record?.date ?? record?.timestamp ?? record?.priceDate ?? record?.effectiveDate ?? record?.changedAt;
      const timestamp = typeof rawDate === 'number' && Number.isFinite(rawDate)
        ? new Date(Math.abs(rawDate) < 1e12 ? rawDate * 1000 : rawDate)
        : undefined;
      const date = timestamp
        ? Number.isNaN(timestamp.getTime()) ? '' : timestamp.toISOString()
        : textValue(rawDate);
      return historyPrice !== undefined && historyPrice > 0 && date && Number.isFinite(Date.parse(date))
        ? [{ date, price: historyPrice }]
        : [];
    }).sort((left, right) => Date.parse(left.date) - Date.parse(right.date));
    const priorPrices = pricingHistory.map(entry => entry.price);
    const ownerName = textValue(asRecord(location)?.name);
    const detailUrl = textValue(
      listing.listingUrl,
      listing.listingDetailUrl,
      listing.vehicleUrl,
      listing.vehicleDetailUrl,
      listing.vehicleDetailsUrl,
      listing.vdpUrl,
      listing.detailUrl,
      listing.pageUrl,
      listing.permalink,
      listing.url
    );
    const listingId = [listing.listingId, listing.id, listing.vehicleId]
      .map(value => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '')
      .find(Boolean);
    const vehicleUrl = detailUrl
      ? new URL(detailUrl, 'https://www.autotrader.com').toString()
      : listingId
        ? `https://www.autotrader.com/cars-for-sale/vehicle/${encodeURIComponent(listingId)}`
        : undefined;
    const dealerWebsite = textValue(owner.website, location?.website);
    const imageUrls = readListingImages(listing);
    const vehicle: LiveInventoryVehicle = {
      year: numericValue(listing.year) ?? request.year ?? 0,
      make: textValue(asRecord(listing.make)?.name) || request.make,
      model: isRav4HybridSearch ? request.model : textValue(listing.model) || request.model,
      trim: trimName,
      price,
      msrp,
      vin: textValue(listing.vin) || undefined,
      imageUrls,
      imageUrl: imageUrls[0],
      exteriorColor: textValue(listing.exteriorColor) || undefined,
      interiorColor: textValue(listing.interiorColor) || undefined,
      bodyStyle: bodyStyle || undefined,
      fuelType: textValue(fuelType?.name) || undefined,
      vehicleFeatures,
      mileage: numericValue(mileageObject?.value),
      daysOnLot: numericValue(listing.daysOnSite),
      recentPriceDropAmount: priorPrices.length ? Math.max(0, Math.max(...priorPrices) - price) : undefined,
      pricingHistory,
      dealIndicator: textValue(listing.dealIndicator) || undefined,
      isNewlyListed: listing.isNewlyListed === true,
      isReducedPrice: listing.isReducedPrice === true,
      owners: vhr.includes('ONE_OWNER') ? 1 : undefined,
      accidents: vhr.includes('NO_ACCIDENTS_REPORTED') ? 0 : undefined,
      titleStatus: vhr.includes('NO_SALVAGE_TITLE') ? 'Clean' : undefined,
      isCertified: textValue(listing.listingType).toUpperCase() === 'CERTIFIED',
      isNew: textValue(listing.listingType).toUpperCase() === 'NEW',
      dealerUrl: vehicleUrl,
    };
    matchingListingCount += 1;
    const current = dealers.get(dealerId) ?? {
      dealerId,
      name: dealerName,
      sourceName: 'Autotrader',
      address: textValue(address?.address1),
      city,
      state,
      zipCode,
      phone: textValue(
        asRecord(owner.phone)?.value,
        Array.isArray(owner.phoneNumbers)
          ? asRecord(owner.phoneNumbers.find(phone => asRecord(phone)?.type === 'PRIMARY'))?.value
          : undefined,
        owner.phone
      ),
      website: dealerWebsite,
      lat: 0,
      lng: 0,
      locationQuery: [address?.address1, city, state, zipCode].filter(Boolean).join(', '),
      distance,
      rating: numericValue(rating?.averageRating),
      reviewCount: numericValue(rating?.count),
      inventory: [],
      inventoryCount: 0,
      lowestPrice: price,
      highestPrice: price,
      fetchedAt,
    };
    current.inventory.push(vehicle);
    current.inventoryCount = current.inventory.length;
    current.lowestPrice = Math.min(current.lowestPrice, price);
    current.highestPrice = Math.max(current.highestPrice, price);
    if (msrp !== undefined) {
      current.lowestMsrp = current.lowestMsrp === undefined ? msrp : Math.min(current.lowestMsrp, msrp);
      current.highestMsrp = current.highestMsrp === undefined ? msrp : Math.max(current.highestMsrp, msrp);
    }
    if (current.distance === undefined) current.distance = distance;
    if (ownerName && !current.address) current.address = ownerName;
    dealers.set(dealerId, current);
  }

  return {
    dealers: [...dealers.values()],
    fetchedAt,
    source: 'autotrader',
    // The provider total is for the broader base model (and can include
    // excluded powertrains). Report only records retained in this response.
    totalResultCount: matchingListingCount,
    zip,
    searchRadius: returnedSearchRadius ?? radius,
    coverage,
  };
};

interface DealerFeedSource {
  dealerId: string;
  provider: 'dealerCom' | 'dealerOn';
  make: string;
  model: string;
  name: string;
  sourceName: string;
  baseUrl: string;
  inventoryPath: string;
  address: string;
  city: string;
  state: string;
  zipCode: string;
  phone: string;
  lat: number;
  lng: number;
  dealerOnId?: number;
  dealerOnPageId?: number;
}

interface DealerComVehicle {
  year?: number;
  make?: string;
  model?: string;
  trim?: string;
  condition?: string;
  vin?: string;
  stockNumber?: string;
  link?: string;
  trackingPricing?: {
    internetPrice?: string;
    askingPrice?: string;
    salePrice?: string;
    msrp?: string;
  };
  trackingAttributes?: Array<{
    name?: string;
    value?: string;
    normalizedValue?: string;
  }>;
}

interface DealerOnVehicleCard {
  TaggingPrice?: string | number;
  VehicleDetailUrl?: string;
  VehicleInternetPrice?: number;
  VehicleMsrp?: number;
  VehicleMake?: string;
  VehicleModel?: string;
  VehiclePriceLibrary?: string;
  VehicleStockNumber?: string;
  VehicleTrim?: string;
  VehicleVin?: string;
  VehicleYear?: number;
  ExteriorColorLabel?: string;
  InteriorColorLabel?: string;
  VehicleImageModel?: {
    VehicleImageCarouselModel?: {
      PhotoList?: string[];
    };
  };
}

interface DealerOnSearchResponse {
  DisplayCards?: Array<{
    VehicleCard?: DealerOnVehicleCard;
  }>;
  Paging?: {
    PaginationDataModel?: {
      PageNumber?: number;
      PageSize?: number;
      TotalPages?: number;
      TotalCount?: number;
    };
  };
}

const DEALER_FEED_SOURCES: DealerFeedSource[] = [
  {
    dealerId: 'dealer-ca-1',
    provider: 'dealerCom',
    make: 'Chevrolet',
    model: 'Trax',
    name: 'Irvine Chevrolet',
    sourceName: 'Simpson Chevrolet of Irvine',
    baseUrl: 'https://www.simpsonchevroletirvine.com',
    inventoryPath: '/new-inventory/index.htm',
    address: '21 Auto Center Drive',
    city: 'Irvine',
    state: 'CA',
    zipCode: '92618',
    phone: '(949) 525-9954',
    lat: 33.6313,
    lng: -117.7198,
  },
  {
    dealerId: 'dealer-ca-5',
    provider: 'dealerOn',
    make: 'Chevrolet',
    model: 'Trax',
    name: 'Cerritos Chevrolet',
    sourceName: 'Penske Chevrolet of Cerritos',
    baseUrl: 'https://www.penskechevroletofcerritos.com',
    inventoryPath: '/searchnew.aspx',
    address: '18605 Studebaker Rd',
    city: 'Cerritos',
    state: 'CA',
    zipCode: '90703',
    phone: '(877) 772-3022',
    lat: 33.8650,
    lng: -118.0526,
    dealerOnId: 28208,
    dealerOnPageId: 2950454,
  },
  {
    dealerId: 'dealer-ca-6',
    provider: 'dealerOn',
    make: 'Chevrolet',
    model: 'Trax',
    name: 'Puente Hills Chevrolet',
    sourceName: 'Chevrolet of Puente Hills',
    baseUrl: 'https://www.chevroletofpuentehills.com',
    inventoryPath: '/searchnew.aspx',
    address: '17300 Gale Ave',
    city: 'City of Industry',
    state: 'CA',
    zipCode: '91748',
    phone: '(626) 715-2495',
    lat: 33.9961,
    lng: -117.9173,
    dealerOnId: 28299,
    dealerOnPageId: 2957011,
  },
];

const normalizeKey = (value: string) => value.trim().toLowerCase();

const parseMoney = (value?: string): number | undefined => {
  if (!value) return undefined;
  const parsed = Number(value.replace(/[^0-9.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : undefined;
};

const coerceNumber = (value?: string | number): number | undefined => {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : undefined;
  }
  return parseMoney(value);
};

const buildInventoryUrl = (
  source: DealerFeedSource,
  request: InventoryRequest
): string => {
  const url = new URL(source.inventoryPath, source.baseUrl);

  if (source.provider === 'dealerCom') {
    url.searchParams.set('model', request.model);
  } else {
    url.searchParams.set('Make', request.make);
    url.searchParams.set('Model', request.model);
  }

  return url.toString();
};

const getTrackingAttribute = (
  vehicle: DealerComVehicle,
  name: string
): string | undefined => {
  return vehicle.trackingAttributes?.find(attr => attr.name === name)?.value;
};

const extractInventoryRequestBody = (html: string): string | null => {
  const match = html.match(/body:decodeURI\("([^"]+)"\)/);
  return match ? decodeURI(match[1]) : null;
};

const buildHeaders = (source: DealerFeedSource) => ({
  accept: 'application/json',
  'content-type': 'application/json',
  origin: source.baseUrl,
  referer: `${source.baseUrl}${source.inventoryPath}?model=${encodeURIComponent(source.model)}`,
  'user-agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
});

const parseDealerOnPriceLibrary = (
  value?: string
): Record<string, number> => {
  if (!value) return {};

  try {
    const decoded = Buffer.from(value, 'base64').toString('utf8');
    return decoded.split(';').reduce<Record<string, number>>((prices, entry) => {
      const [key, rawValue] = entry.split(':');
      const parsed = coerceNumber(rawValue);
      if (key && parsed) {
        prices[key.trim().toLowerCase()] = parsed;
      }
      return prices;
    }, {});
  } catch {
    return {};
  }
};

const resolveDealerOnImageUrl = (
  source: DealerFeedSource,
  vehicle: DealerOnVehicleCard
): string | undefined => {
  const firstPhoto = vehicle.VehicleImageModel?.VehicleImageCarouselModel?.PhotoList?.find(Boolean);
  if (!firstPhoto) return undefined;

  return new URL(firstPhoto, source.baseUrl).toString();
};

const mapDealerComVehicle = (
  source: DealerFeedSource,
  vehicle: DealerComVehicle
): LiveInventoryVehicle | null => {
  if (!vehicle.year || !vehicle.make || !vehicle.model) return null;

  const msrp = parseMoney(vehicle.trackingPricing?.msrp);
  const price =
    parseMoney(vehicle.trackingPricing?.askingPrice) ??
    parseMoney(vehicle.trackingPricing?.internetPrice) ??
    parseMoney(vehicle.trackingPricing?.salePrice) ??
    msrp;

  if (!price) return null;

  return {
    year: vehicle.year,
    make: vehicle.make,
    model: vehicle.model,
    trim: vehicle.trim || 'Base',
    price,
    msrp,
    vin: vehicle.vin,
    stockNumber: vehicle.stockNumber,
    exteriorColor: getTrackingAttribute(vehicle, 'exteriorColor'),
    interiorColor: getTrackingAttribute(vehicle, 'interiorColor'),
    isNew: vehicle.condition?.toLowerCase() !== 'used',
    dealerUrl: vehicle.link ? `${source.baseUrl}${vehicle.link}` : undefined,
  };
};

const fetchDealerComInventory = async (
  source: DealerFeedSource,
  request: InventoryRequest
): Promise<LiveInventoryDealer | null> => {
  const inventoryUrl = buildInventoryUrl(source, request);
  const pageResponse = await fetch(inventoryUrl, {
    headers: { 'user-agent': buildHeaders(source)['user-agent'] },
  });

  if (!pageResponse.ok) {
    throw new Error(`Dealer inventory page returned ${pageResponse.status}`);
  }

  const requestBody = extractInventoryRequestBody(await pageResponse.text());
  if (!requestBody) {
    throw new Error('Dealer inventory request body was not found');
  }

  const feedResponse = await fetch(`${source.baseUrl}/api/widget/ws-inv-data/getInventory`, {
    method: 'POST',
    headers: buildHeaders(source),
    body: requestBody,
  });

  if (!feedResponse.ok) {
    throw new Error(`Dealer inventory feed returned ${feedResponse.status}`);
  }

  const data = (await feedResponse.json()) as { inventory?: DealerComVehicle[] };
  const inventory = (data.inventory || [])
    .map(vehicle => mapDealerComVehicle(source, vehicle))
    .filter((vehicle): vehicle is LiveInventoryVehicle => {
      return Boolean(
        vehicle &&
          normalizeKey(vehicle.make) === normalizeKey(request.make) &&
          normalizeKey(vehicle.model) === normalizeKey(request.model) &&
          (!request.year || vehicle.year === request.year) &&
          vehicle.isNew
      );
    });

  if (inventory.length === 0) return null;

  const prices = inventory.map(vehicle => vehicle.price);
  const msrps = inventory
    .map(vehicle => vehicle.msrp)
    .filter((value): value is number => typeof value === 'number');
  const fetchedAt = new Date().toISOString();

  return {
    dealerId: source.dealerId,
    name: source.name,
    sourceName: source.sourceName,
    address: source.address,
    city: source.city,
    state: source.state,
    zipCode: source.zipCode,
    phone: source.phone,
    website: inventoryUrl,
    lat: source.lat,
    lng: source.lng,
    inventory,
    inventoryCount: inventory.length,
    lowestPrice: Math.min(...prices),
    highestPrice: Math.max(...prices),
    lowestMsrp: msrps.length > 0 ? Math.min(...msrps) : undefined,
    highestMsrp: msrps.length > 0 ? Math.max(...msrps) : undefined,
    fetchedAt,
  };
};

const mapDealerOnVehicle = (
  source: DealerFeedSource,
  vehicle: DealerOnVehicleCard
): LiveInventoryVehicle | null => {
  const year = coerceNumber(vehicle.VehicleYear);
  const msrp = coerceNumber(vehicle.VehicleMsrp);
  const priceLibrary = parseDealerOnPriceLibrary(vehicle.VehiclePriceLibrary);
  const price =
    priceLibrary['internet price'] ??
    priceLibrary['selling price'] ??
    priceLibrary['calc_internet price'] ??
    priceLibrary['calc_final price'] ??
    coerceNumber(vehicle.VehicleInternetPrice) ??
    coerceNumber(vehicle.TaggingPrice) ??
    msrp;

  if (!year || !vehicle.VehicleMake || !vehicle.VehicleModel || !price) {
    return null;
  }

  const dealerUrl = vehicle.VehicleDetailUrl
    ? new URL(vehicle.VehicleDetailUrl, source.baseUrl).toString()
    : undefined;

  return {
    year,
    make: vehicle.VehicleMake,
    model: vehicle.VehicleModel,
    trim: vehicle.VehicleTrim || 'Base',
    price,
    msrp,
    vin: vehicle.VehicleVin,
    stockNumber: vehicle.VehicleStockNumber,
    imageUrl: resolveDealerOnImageUrl(source, vehicle),
    exteriorColor: vehicle.ExteriorColorLabel,
    interiorColor: vehicle.InteriorColorLabel,
    isNew: true,
    dealerUrl,
  };
};

const fetchDealerOnPage = async (
  source: DealerFeedSource,
  request: InventoryRequest,
  pageNumber: number
): Promise<DealerOnSearchResponse> => {
  if (!source.dealerOnId || !source.dealerOnPageId) {
    throw new Error('DealerOn source is missing dealer/page identifiers');
  }

  const query = new URLSearchParams({
    Make: request.make,
    Model: request.model,
    host: new URL(source.baseUrl).host,
    displayCardsShown: String((pageNumber - 1) * 12),
  });

  if (pageNumber > 1) {
    query.set('pt', String(pageNumber));
  }

  const apiUrl = `${source.baseUrl}/api/vhcliaa/vehicle-pages/cosmos/srp/vehicles/${source.dealerOnId}/${source.dealerOnPageId}?${query}`;
  const response = await fetch(apiUrl, {
    headers: {
      accept: 'application/json',
      referer: buildInventoryUrl(source, request),
      'user-agent': buildHeaders(source)['user-agent'],
    },
  });

  if (!response.ok) {
    throw new Error(`DealerOn inventory feed returned ${response.status}`);
  }

  return response.json() as Promise<DealerOnSearchResponse>;
};

const fetchDealerOnInventory = async (
  source: DealerFeedSource,
  request: InventoryRequest
): Promise<LiveInventoryDealer | null> => {
  const firstPage = await fetchDealerOnPage(source, request, 1);
  const totalPages = firstPage.Paging?.PaginationDataModel?.TotalPages || 1;
  const remainingPages = await Promise.all(
    Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) =>
      fetchDealerOnPage(source, request, index + 2)
    )
  );

  const inventory = [firstPage, ...remainingPages]
    .flatMap(page => page.DisplayCards || [])
    .map(displayCard => {
      return displayCard.VehicleCard
        ? mapDealerOnVehicle(source, displayCard.VehicleCard)
        : null;
    })
    .filter((vehicle): vehicle is LiveInventoryVehicle => {
      return Boolean(
        vehicle &&
          normalizeKey(vehicle.make) === normalizeKey(request.make) &&
          normalizeKey(vehicle.model) === normalizeKey(request.model) &&
          (!request.year || vehicle.year === request.year) &&
          vehicle.isNew
      );
    });

  if (inventory.length === 0) return null;

  const prices = inventory.map(vehicle => vehicle.price);
  const msrps = inventory
    .map(vehicle => vehicle.msrp)
    .filter((value): value is number => typeof value === 'number');
  const fetchedAt = new Date().toISOString();

  return {
    dealerId: source.dealerId,
    name: source.name,
    sourceName: source.sourceName,
    address: source.address,
    city: source.city,
    state: source.state,
    zipCode: source.zipCode,
    phone: source.phone,
    website: buildInventoryUrl(source, request),
    lat: source.lat,
    lng: source.lng,
    inventory,
    inventoryCount: inventory.length,
    lowestPrice: Math.min(...prices),
    highestPrice: Math.max(...prices),
    lowestMsrp: msrps.length > 0 ? Math.min(...msrps) : undefined,
    highestMsrp: msrps.length > 0 ? Math.max(...msrps) : undefined,
    fetchedAt,
  };
};

const fetchSourceInventory = (
  source: DealerFeedSource,
  request: InventoryRequest
): Promise<LiveInventoryDealer | null> => {
  if (source.provider === 'dealerOn') {
    return fetchDealerOnInventory(source, request);
  }

  return fetchDealerComInventory(source, request);
};

export const fetchLiveInventory = async (
  request: InventoryRequest
): Promise<LiveInventoryResponse> => {
  if (process.env.AUTOTRADER_LIVE_INVENTORY !== 'false') {
    return getAutotraderInventory(request);
  }

  const matchingSources = DEALER_FEED_SOURCES.filter(source => {
    return (
      normalizeKey(source.make) === normalizeKey(request.make) &&
      normalizeKey(source.model) === normalizeKey(request.model)
    );
  });

  const dealers = (
    await Promise.all(
      matchingSources.map(source => fetchSourceInventory(source, request))
    )
  ).filter((dealer): dealer is LiveInventoryDealer => Boolean(dealer));

  return {
    dealers,
    fetchedAt: new Date().toISOString(),
    source: 'dealer-feeds',
  };
};
