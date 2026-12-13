import { useEffect, useMemo, useState } from 'react';

export interface GoogleDealerRating {
  rating: number;
  reviewCount: number;
  mapsUrl?: string;
  todayHours?: string;
  isOpen?: boolean;
}

interface DealerAddress {
  name: string;
  address: string;
  city: string;
  state: string;
  zipCode: string;
}

interface PlaceSearchResult {
  // The Maps JavaScript Place class returns a string; REST payloads use a
  // localizedText object. Accept both so matching remains resilient.
  displayName?: string | { text?: string };
  formattedAddress?: string;
  rating?: number;
  userRatingCount?: number;
  googleMapsURI?: string;
  currentOpeningHours?: {
    openNow?: boolean;
    weekdayDescriptions?: string[];
  };
  timeZone?: { id?: string };
}

interface PlacesLibrary {
  Place: {
    searchByText: (request: {
      textQuery: string;
      fields: string[];
      maxResultCount: number;
      region: string;
    }) => Promise<{ places?: PlaceSearchResult[] }>;
  };
}

const genericDealerWords = new Set(['dealer', 'dealership', 'inc', 'llc', 'the', 'of', 'and', 'co', 'company']);

const words = (value: string): string[] => value.toLowerCase().match(/[a-z0-9]+/g) ?? [];

const distinctiveNameWords = (value: string): Set<string> => new Set(
  words(value).filter((word) => word.length > 2 && !genericDealerWords.has(word)),
);

const nameSimilarity = (dealerName: string, placeName: string): number => {
  const dealerWords = distinctiveNameWords(dealerName);
  const placeWords = distinctiveNameWords(placeName);
  if (dealerWords.size === 0 || placeWords.size === 0) return 0;
  const overlap = [...dealerWords].filter((word) => placeWords.has(word)).length;
  return overlap / Math.max(dealerWords.size, placeWords.size);
};

const normalized = (value: string): string => words(value).join(' ');

const isSameDealer = (dealer: DealerAddress, place: PlaceSearchResult): boolean => {
  const placeName = typeof place.displayName === 'string'
    ? place.displayName
    : place.displayName?.text ?? '';
  const placeAddress = normalized(place.formattedAddress ?? '');
  const cityMatches = !dealer.city || placeAddress.includes(normalized(dealer.city));
  const stateMatches = !dealer.state || placeAddress.includes(normalized(dealer.state));
  const zipMatches = !dealer.zipCode || placeAddress.includes(normalized(dealer.zipCode));
  const addressWords = words(dealer.address);
  const placeAddressWords = new Set(words(placeAddress));
  const streetNumber = addressWords.find((word) => /^\d/.test(word));
  const streetTokens = addressWords.filter((word) => word.length > 2 && !/^\d/.test(word));
  const streetMatches = streetNumber !== undefined
    && placeAddressWords.has(streetNumber)
    && streetTokens.some((word) => placeAddressWords.has(word));
  const strongNameMatch = nameSimilarity(dealer.name, placeName) >= 0.75;
  const verifiedLocationMatch = zipMatches || cityMatches;

  return (strongNameMatch || streetMatches && nameSimilarity(dealer.name, placeName) >= 0.5)
    && stateMatches
    && verifiedLocationMatch;
};

const getTodayHours = (place: PlaceSearchResult): string | undefined => {
  const weekdayDescriptions = place.currentOpeningHours?.weekdayDescriptions;
  if (!weekdayDescriptions?.length) return undefined;
  try {
    const weekday = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      timeZone: place.timeZone?.id,
    }).format(new Date());
    const todayDescription = weekdayDescriptions.find((description) =>
      description.toLowerCase().startsWith(`${weekday.toLowerCase()}:`),
    );
    return todayDescription?.replace(/^[^:]+:\s*/, '');
  } catch {
    return undefined;
  }
};

const lookupGoogleDealerRating = async (dealer: DealerAddress): Promise<GoogleDealerRating | null> => {
  const maps = window.google?.maps;
  if (!maps?.importLibrary) return null;

  const library = await maps.importLibrary('places') as PlacesLibrary;
  const query = [dealer.name, dealer.address, dealer.city, dealer.state, dealer.zipCode]
    .filter(Boolean)
    .join(', ');
  const { places = [] } = await library.Place.searchByText({
    textQuery: query,
    fields: ['displayName', 'formattedAddress', 'rating', 'userRatingCount', 'googleMapsURI', 'currentOpeningHours', 'timeZone'],
    maxResultCount: 5,
    region: 'us',
  });
  const matchingPlace = places.find((place) => isSameDealer(dealer, place));
  if (!matchingPlace) return null;
  const rating = Number.isFinite(matchingPlace.rating) && (matchingPlace.rating ?? 0) > 0
    ? matchingPlace.rating as number
    : 0;
  const todayHours = getTodayHours(matchingPlace);
  if (rating === 0 && !todayHours) return null;

  return {
    rating,
    reviewCount: Number.isFinite(matchingPlace.userRatingCount) ? matchingPlace.userRatingCount as number : 0,
    mapsUrl: matchingPlace.googleMapsURI,
    todayHours,
    isOpen: matchingPlace.currentOpeningHours?.openNow,
  };
};

const inFlightLookups = new Map<string, Promise<GoogleDealerRating | null>>();

const getGoogleDealerRating = (dealer: DealerAddress): Promise<GoogleDealerRating | null> => {
  const key = [dealer.name, dealer.address, dealer.city, dealer.state, dealer.zipCode].map(normalized).join('|');
  const existing = inFlightLookups.get(key);
  if (existing) return existing;

  const lookup = lookupGoogleDealerRating(dealer)
    .catch((error: unknown) => {
      console.info('[Google dealer rating] Lookup unavailable:', error);
      return null;
    })
    .finally(() => inFlightLookups.delete(key));
  inFlightLookups.set(key, lookup);
  return lookup;
};

export const useGoogleDealerRating = (dealer: DealerAddress, enabled: boolean): {
  rating: GoogleDealerRating | null;
  isLoading: boolean;
} => {
  const [rating, setRating] = useState<GoogleDealerRating | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const dealerAddress = useMemo(() => ({
    name: dealer.name,
    address: dealer.address,
    city: dealer.city,
    state: dealer.state,
    zipCode: dealer.zipCode,
  }), [dealer.name, dealer.address, dealer.city, dealer.state, dealer.zipCode]);

  useEffect(() => {
    let active = true;
    setRating(null);
    if (!enabled) {
      setIsLoading(false);
      return () => { active = false; };
    }

    setIsLoading(true);
    void getGoogleDealerRating(dealerAddress)
      .then((result) => {
        if (active) setRating(result);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => { active = false; };
  }, [dealerAddress, enabled]);

  return { rating, isLoading };
};
