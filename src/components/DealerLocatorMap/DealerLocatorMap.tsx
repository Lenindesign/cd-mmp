import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { MapPin, List, Map, Loader2, Navigation } from 'lucide-react';
import VehicleContextHeader, { type VehicleInfo } from './VehicleContextHeader';
import DealerCard from './DealerCard';
import DealerBottomSheet, { DealerDetailContent } from './DealerBottomSheet';
import GoogleMapView from './GoogleMapView';
import MakeOfferModal from './MakeOfferModal';
import type { OfferData } from './MakeOfferModal';
import PostLeadSubmissionOverlay from './PostLeadSubmissionOverlay';
import type { PostLeadSubmissionVariant } from './PostLeadSubmissionOverlay';
import { getDealersForVehicle, sortDealers, type DealerWithScore, type SortOption, type VehicleInventoryItem } from '../../services/dealerService';
import { applyLiveInventoryToDealers, fetchLiveInventoryForVehicle, type LiveInventoryResponse } from '../../services/liveInventoryService';
import type { DealerRadius, MarketLocation } from '../../services/marketIntelligenceService';
import { useGooglePlacesAutocomplete, type PlacePrediction } from '../../hooks/useGooglePlacesAutocomplete';
import './DealerLocatorMap.css';

// Get API key from environment variable
const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

export interface DealerLocatorMapProps {
  vehicle: VehicleInfo;
  initialLocation?: { lat: number; lng: number };
  initialZipCode?: string;
  initialSearchZipCode?: string;
  radiusMiles?: DealerRadius;
  liveInventory?: LiveInventoryResponse | null;
  liveInventoryStatus?: 'loading' | 'ready' | 'error';
  onLocationChange?: (location: MarketLocation) => void;
  onRadiusChange?: (radiusMiles: DealerRadius) => void;
  showVehiclePreview?: boolean;
  /** Hides map and view switch when the caller needs a dealer list only. */
  showMap?: boolean;
  defaultView?: 'map' | 'list';
  maxResults?: number;
  cardVariant?: 'full' | 'compact';
  onDealerSelect?: (dealer: DealerWithScore) => void;
  onClose?: () => void;
  /**
   * After a lead is submitted: `matched` shows the assigned dealer overlay (default).
   * `unmatched` shows the “no dealer found” overlay (e.g. API could not assign a dealer).
   */
  postSubmitOutcome?: 'matched' | 'unmatched';
}

const sortOptions: { value: SortOption; label: string }[] = [
  { value: 'bestDeal', label: 'Best Deal' },
  { value: 'distance', label: 'Distance' },
  { value: 'price', label: 'Lowest Price' },
  { value: 'rating', label: 'Highest Rated' },
];

type InventoryPriceFilter = 'any' | 'best-deals' | 'at-or-under-market' | 'below-target';
type InventoryAgeFilter = 'any' | 'under-30' | '30-60' | 'over-60' | 'not-reported';

const DealerLocatorMap = ({
  vehicle,
  initialLocation = { lat: 33.6846, lng: -117.8265 }, // Irvine/OC default
  initialZipCode = 'Los Angeles, CA',
  initialSearchZipCode,
  radiusMiles = 25,
  liveInventory: providedLiveInventory,
  liveInventoryStatus: providedLiveInventoryStatus,
  onLocationChange,
  onRadiusChange,
  showVehiclePreview = true,
  showMap = true,
  defaultView = 'list',
  maxResults = 20,
  cardVariant = 'full',
  onDealerSelect,
  onClose,
  postSubmitOutcome = 'matched',
}: DealerLocatorMapProps) => {
  const [currentView, setCurrentView] = useState<'map' | 'list'>(defaultView);
  const [sortBy, setSortBy] = useState<SortOption>('bestDeal');
  const [trimFilter, setTrimFilter] = useState('all');
  const [priceFilter, setPriceFilter] = useState<InventoryPriceFilter>('any');
  const [ageFilter, setAgeFilter] = useState<InventoryAgeFilter>('any');
  const [selectedDealer, setSelectedDealer] = useState<DealerWithScore | null>(null);
  const [hoveredDealerId, setHoveredDealerId] = useState<string | null>(null);
  const [isBottomSheetOpen, setIsBottomSheetOpen] = useState(false);
  const [location, setLocation] = useState(initialZipCode);
  const [searchZipCode, setSearchZipCode] = useState(initialSearchZipCode ?? initialZipCode.match(/\b\d{5}\b/)?.[0] ?? '');
  const [currentRadiusMiles, setCurrentRadiusMiles] = useState<DealerRadius>(radiusMiles);
  // searchLocation is used for dealer filtering/distance calculations (only changes when user changes location)
  const [searchLocation, setSearchLocation] = useState(initialLocation);
  // mapViewCenter is used for map panning (changes on hover, doesn't affect dealer list)
  const [mapViewCenter, setMapViewCenter] = useState(initialLocation);
  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);
  const [locationInput, setLocationInput] = useState('');
  const [isOfferModalOpen, setIsOfferModalOpen] = useState(false);
  const [offerVehicle, setOfferVehicle] = useState<VehicleInventoryItem | null>(null);
  const [offerDealer, setOfferDealer] = useState<DealerWithScore | null>(null);
  const [showAutocomplete, setShowAutocomplete] = useState(false);
  const [isGettingLocation, setIsGettingLocation] = useState(false);
  const [selectedPredictionIndex, setSelectedPredictionIndex] = useState(-1);
  const autocompleteRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [postLeadOverlay, setPostLeadOverlay] = useState<{
    variant: PostLeadSubmissionVariant;
    dealer: DealerWithScore | null;
  } | null>(null);
  const [fetchedLiveInventory, setFetchedLiveInventory] = useState<LiveInventoryResponse | null>(null);
  const [fetchedInventoryStatus, setFetchedInventoryStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const isInventoryExternallyProvided = providedLiveInventory !== undefined;
  const liveInventory = isInventoryExternallyProvided ? providedLiveInventory : fetchedLiveInventory;
  const liveInventoryStatus = isInventoryExternallyProvided
    ? providedLiveInventoryStatus ?? (providedLiveInventory ? 'ready' : 'loading')
    : fetchedInventoryStatus;

  // Google Places Autocomplete hook
  const {
    predictions,
    isLoading: isLoadingPredictions,
    isReady: isPlacesReady,
    searchPlaces,
    getPlaceDetails,
    reverseGeocode,
    clearPredictions,
  } = useGooglePlacesAutocomplete({
    apiKey: GOOGLE_MAPS_API_KEY,
    debounceMs: 300,
  });

  useEffect(() => {
    if (isInventoryExternallyProvided) return undefined;
    let cancelled = false;
    const controller = new AbortController();

    setFetchedLiveInventory(null);
    setFetchedInventoryStatus('loading');
    fetchLiveInventoryForVehicle({
      make: vehicle.make,
      model: vehicle.model,
      year: vehicle.year,
      zip: searchZipCode || undefined,
      radius: currentRadiusMiles,
      signal: controller.signal,
    })
      .then((inventory) => {
        if (!cancelled) {
          setFetchedLiveInventory(inventory);
          setFetchedInventoryStatus('ready');
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setFetchedLiveInventory(null);
          setFetchedInventoryStatus('error');
        }
        console.warn('Live inventory unavailable:', error);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [currentRadiusMiles, isInventoryExternallyProvided, searchZipCode, vehicle.make, vehicle.model, vehicle.year]);

  useEffect(() => {
    setLocation(initialZipCode);
    setSearchZipCode(initialSearchZipCode ?? initialZipCode.match(/\b\d{5}\b/)?.[0] ?? '');
    setCurrentRadiusMiles(radiusMiles);
    setSearchLocation(initialLocation);
    setMapViewCenter(initialLocation);
    setHasInitializedCenter(false);
  }, [initialLocation.lat, initialLocation.lng, initialSearchZipCode, initialZipCode, radiusMiles]);

  useEffect(() => {
    setCurrentRadiusMiles(radiusMiles);
  }, [radiusMiles]);

  // Get dealers data based on search location (NOT map view center)
  const baseDealers = useMemo(() => {
    return getDealersForVehicle(
      vehicle.make,
      vehicle.model,
      searchLocation.lat,
      searchLocation.lng,
      vehicle.msrp,
      100, // max distance
      vehicle.priceMin,
      vehicle.priceMax
    );
  }, [vehicle.make, vehicle.model, vehicle.msrp, vehicle.priceMin, vehicle.priceMax, searchLocation.lat, searchLocation.lng]);

  const inventoryDealers = useMemo(() => {
    if (liveInventoryStatus !== 'ready') return [];
    return liveInventory?.source === 'autotrader' || liveInventory?.source === 'test-fixture'
      ? (liveInventory.dealers.length > 0 ? applyLiveInventoryToDealers([], liveInventory) : [])
      : applyLiveInventoryToDealers(baseDealers, liveInventory);
  }, [baseDealers, liveInventory, liveInventoryStatus]);

  const availableTrims = useMemo(() => Array.from(new Set(
    inventoryDealers.flatMap((dealer) => dealer.inventory.map((item) => item.trim.trim()).filter(Boolean))
  )).sort((a, b) => a.localeCompare(b)), [inventoryDealers]);

  const dealers = useMemo(() => {
    const trimMatchedInventory = inventoryDealers.map((dealer) => ({
      dealer,
      inventory: dealer.inventory.filter((item) => trimFilter === 'all' || item.trim === trimFilter),
    }));
    const marketPrices = trimMatchedInventory.flatMap(({ inventory }) => inventory.map((item) => item.price))
      .filter((price) => Number.isFinite(price))
      .sort((a, b) => a - b);
    const medianPrice = marketPrices.length
      ? marketPrices[Math.floor((marketPrices.length - 1) / 2)]
      : undefined;

    const filteredDealers = trimMatchedInventory.flatMap(({ dealer, inventory }): DealerWithScore[] => {
      const matchingInventory = inventory.filter((item) => {
        const matchesPrice = priceFilter === 'any'
          || (priceFilter === 'best-deals' && medianPrice !== undefined && item.price <= medianPrice * 0.94)
          || (priceFilter === 'at-or-under-market' && medianPrice !== undefined && item.price <= medianPrice)
          || (priceFilter === 'below-target' && item.price <= (vehicle.priceMax ?? Number.POSITIVE_INFINITY));
        const days = item.daysOnLot;
        const matchesAge = ageFilter === 'any'
          || (ageFilter === 'under-30' && days !== undefined && days < 30)
          || (ageFilter === '30-60' && days !== undefined && days >= 30 && days <= 60)
          || (ageFilter === 'over-60' && days !== undefined && days > 60)
          || (ageFilter === 'not-reported' && days === undefined);
        return matchesPrice && matchesAge;
      });

      if (matchingInventory.length === 0) return [];
      const prices = matchingInventory.map((item) => item.price);
      const msrpValues = matchingInventory.map((item) => item.msrp).filter((msrp): msrp is number => msrp !== undefined);
      return [{
        ...dealer,
        inventory: matchingInventory,
        inventoryCount: matchingInventory.length,
        lowestPrice: Math.min(...prices),
        highestPrice: Math.max(...prices),
        lowestMsrp: msrpValues.length ? Math.min(...msrpValues) : undefined,
        highestMsrp: msrpValues.length ? Math.max(...msrpValues) : undefined,
      }];
    });

    return sortDealers(filteredDealers, sortBy).slice(0, maxResults);
  }, [inventoryDealers, trimFilter, priceFilter, ageFilter, vehicle.priceMax, sortBy, maxResults]);

  useEffect(() => {
    if (!selectedDealer) return;
    const updatedDealer = dealers.find((dealer) => dealer.id === selectedDealer.id);
    if (!updatedDealer) {
      setSelectedDealer(null);
      setIsBottomSheetOpen(false);
    } else if (updatedDealer !== selectedDealer) {
      setSelectedDealer(updatedDealer);
    }
  }, [dealers, selectedDealer]);

  // Center map on the #1 Best Deal dealer on initial load
  const [hasInitializedCenter, setHasInitializedCenter] = useState(false);
  
  useEffect(() => {
    if (!hasInitializedCenter && dealers.length > 0) {
      // Find the best deal dealer (first one when sorted by bestDeal)
      const bestDealDealer = dealers.find(d => d.dealScore.isBestDeal) || dealers[0];
      // Autotrader records may omit coordinates; GoogleMapView geocodes their
      // address for markers, so keep the map at the searched ZIP meanwhile.
      if (bestDealDealer && (bestDealDealer.lat !== 0 || bestDealDealer.lng !== 0)) {
        setMapViewCenter({ lat: bestDealDealer.lat, lng: bestDealDealer.lng });
        setHasInitializedCenter(true);
      }
    }
  }, [dealers, hasInitializedCenter]);

  const handleDealerSelect = useCallback((dealer: DealerWithScore) => {
    setSelectedDealer(dealer);
    setIsBottomSheetOpen(true);
    onDealerSelect?.(dealer);
  }, [onDealerSelect]);

  // Handle hover from sidebar cards - pans map to dealer location
  const handleSidebarHover = useCallback((dealer: DealerWithScore | null) => {
    setHoveredDealerId(dealer?.id || null);
    if (dealer && (dealer.lat !== 0 || dealer.lng !== 0)) {
      setMapViewCenter({ lat: dealer.lat, lng: dealer.lng });
    }
  }, []);

  // Handle hover from map markers - only highlights sidebar card, no map panning
  const handleMapMarkerHover = useCallback((dealer: DealerWithScore | null) => {
    setHoveredDealerId(dealer?.id || null);
  }, []);

  const handleSortChange = (option: SortOption) => setSortBy(option);

  const handleRadiusChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const nextRadius = Number(event.target.value) as DealerRadius;
    setCurrentRadiusMiles(nextRadius);
    onRadiusChange?.(nextRadius);
  };

  const handleLocationChange = () => {
    setLocationInput('');
    clearPredictions();
    setShowAutocomplete(false);
    setSelectedPredictionIndex(-1);
    setIsLocationModalOpen(true);
    // Focus input after modal opens
    setTimeout(() => inputRef.current?.focus(), 100);
  };

  // Handle input change with autocomplete
  const handleLocationInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setLocationInput(value);
    setSelectedPredictionIndex(-1);
    
    if (value.trim().length >= 2) {
      searchPlaces(value);
      setShowAutocomplete(true);
    } else {
      clearPredictions();
      setShowAutocomplete(false);
    }
  };

  // Handle selecting an autocomplete prediction
  const handleSelectPrediction = async (prediction: PlacePrediction) => {
    try {
      const details = await getPlaceDetails(prediction.placeId);
      
      // Update both search location (for dealer filtering) and map view center
      setSearchLocation({ lat: details.lat, lng: details.lng });
      setMapViewCenter({ lat: details.lat, lng: details.lng });
      setLocation(details.formattedAddress);
      setSearchZipCode(details.zipCode || '');
      onLocationChange?.({
        label: details.formattedAddress,
        lat: details.lat,
        lng: details.lng,
        zipCode: details.zipCode || undefined,
      });
      setLocationInput('');
      clearPredictions();
      setShowAutocomplete(false);
      setIsLocationModalOpen(false);
      setHasInitializedCenter(false); // Allow re-centering on best deal
      console.log('Location updated to:', details.formattedAddress, 'Coords:', { lat: details.lat, lng: details.lng });
    } catch (error) {
      console.error('Error getting place details:', error);
      alert('Unable to get location details. Please try again.');
    }
  };

  // Handle keyboard navigation in autocomplete
  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showAutocomplete || predictions.length === 0) return;

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setSelectedPredictionIndex(prev => 
          prev < predictions.length - 1 ? prev + 1 : prev
        );
        break;
      case 'ArrowUp':
        e.preventDefault();
        setSelectedPredictionIndex(prev => prev > 0 ? prev - 1 : -1);
        break;
      case 'Enter':
        e.preventDefault();
        if (selectedPredictionIndex >= 0 && predictions[selectedPredictionIndex]) {
          handleSelectPrediction(predictions[selectedPredictionIndex]);
        }
        break;
      case 'Escape':
        setShowAutocomplete(false);
        clearPredictions();
        break;
    }
  };

  const handleLocationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // If there are predictions and one is selected, use that
    if (selectedPredictionIndex >= 0 && predictions[selectedPredictionIndex]) {
      await handleSelectPrediction(predictions[selectedPredictionIndex]);
      return;
    }
    
    // If there are predictions, use the first one
    if (predictions.length > 0) {
      await handleSelectPrediction(predictions[0]);
      return;
    }
    
    // Otherwise show a message
    if (locationInput.trim()) {
      alert('Please select a location from the suggestions.');
    }
  };

  const handleUseCurrentLocation = async () => {
    if (!('geolocation' in navigator)) {
      alert('Geolocation is not supported by your browser.');
      return;
    }

    setIsGettingLocation(true);

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        const coords = { lat: latitude, lng: longitude };
        
        try {
          // Try to reverse geocode to get a nice address
          if (isPlacesReady) {
            const details = await reverseGeocode(latitude, longitude);
            setLocation(details.formattedAddress);
            setSearchZipCode(details.zipCode || '');
            onLocationChange?.({
              label: details.formattedAddress,
              lat: latitude,
              lng: longitude,
              zipCode: details.zipCode || undefined,
            });
          } else {
            setLocation('Current Location');
            setSearchZipCode('');
            onLocationChange?.({
              label: 'Current Location',
              lat: latitude,
              lng: longitude,
              zipCode: undefined,
            });
          }
        } catch (error) {
          console.error('Reverse geocode failed:', error);
          setLocation('Current Location');
          setSearchZipCode('');
          onLocationChange?.({
            label: 'Current Location',
            lat: latitude,
            lng: longitude,
            zipCode: undefined,
          });
        }
        
        // Update both search location (for dealer filtering) and map view center
        setSearchLocation(coords);
        setMapViewCenter(coords);
        setIsLocationModalOpen(false);
        setHasInitializedCenter(false); // Allow re-centering on best deal
        setIsGettingLocation(false);
        console.log('Using current location:', latitude, longitude);
      },
      (error) => {
        setIsGettingLocation(false);
        let message = 'Unable to get your location.';
        switch (error.code) {
          case error.PERMISSION_DENIED:
            message = 'Location access was denied. Please enable location permissions in your browser settings.';
            break;
          case error.POSITION_UNAVAILABLE:
            message = 'Location information is unavailable.';
            break;
          case error.TIMEOUT:
            message = 'Location request timed out. Please try again.';
            break;
        }
        alert(message);
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 300000, // 5 minutes
      }
    );
  };

  // Close autocomplete when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (autocompleteRef.current && !autocompleteRef.current.contains(e.target as Node)) {
        setShowAutocomplete(false);
      }
    };

    if (showAutocomplete) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showAutocomplete]);

  const handleMakeOffer = useCallback((dealer: DealerWithScore, vehicleItem: VehicleInventoryItem) => {
    setOfferDealer(dealer);
    setOfferVehicle(vehicleItem);
    setIsOfferModalOpen(true);
  }, []);

  const handleSubmitOffer = useCallback(
    (offer: OfferData) => {
      console.log('Offer submitted:', offer);
      const assigned = offerDealer;
      setIsOfferModalOpen(false);
      setOfferVehicle(null);
      setOfferDealer(null);
      if (postSubmitOutcome === 'unmatched' || !assigned) {
        setPostLeadOverlay({ variant: 'no-dealer', dealer: null });
      } else {
        setPostLeadOverlay({ variant: 'your-dealer', dealer: assigned });
      }
    },
    [offerDealer, postSubmitOutcome]
  );

  const totalInventory = dealers.reduce((sum, d) => sum + d.inventoryCount, 0);
  const inventoryUpdatedTime = liveInventory?.fetchedAt
    ? new Date(liveInventory.fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null;
  const inventorySourceLabel = liveInventory?.source === 'autotrader' ? 'Autotrader' : 'Live dealer inventory';

  return (
    <div className="dealer-locator">
      {postLeadOverlay && (
        <PostLeadSubmissionOverlay
          variant={postLeadOverlay.variant}
          dealer={postLeadOverlay.dealer ?? undefined}
          onDismiss={() => setPostLeadOverlay(null)}
        />
      )}
      {/* Vehicle Context Header */}
      {showVehiclePreview && (
        <VehicleContextHeader vehicle={vehicle} onClose={onClose} />
      )}

      {/* Location Bar */}
      <div className="dealer-locator__toolbar">
        <div className="dealer-locator__location">
          <MapPin size={16} />
          <span>{location}</span>
          <button 
            className="dealer-locator__change-location"
            onClick={handleLocationChange}
          >
            Change
          </button>
          <span className="dealer-locator__location-divider">·</span>
          <span className="dealer-locator__location-stats" aria-live="polite">
            {liveInventoryStatus === 'loading' && 'Loading Autotrader listings…'}
            {liveInventoryStatus === 'error' && 'Autotrader listings unavailable'}
            {liveInventoryStatus === 'ready' && `${dealers.length} dealers · ${totalInventory} ${vehicle.model} in stock · ${inventorySourceLabel}${inventoryUpdatedTime ? ` · Updated ${inventoryUpdatedTime}` : ''}`}
          </span>
        </div>

        <div className="dealer-locator__toolbar-controls">
          <label className="dealer-locator__radius-filter">
            <span>Within</span>
            <select value={currentRadiusMiles} onChange={handleRadiusChange} aria-label="Search radius">
              {[10, 25, 50, 75].map((radius) => (
                <option key={radius} value={radius}>{radius} miles</option>
              ))}
            </select>
          </label>
          <label className="dealer-locator__inventory-filter">
            <span>Sort by</span>
            <select value={sortBy} onChange={(event) => handleSortChange(event.target.value as SortOption)} aria-label="Sort listings">
              {sortOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="dealer-locator__inventory-filter">
            <span>Trim</span>
            <select value={trimFilter} onChange={(event) => setTrimFilter(event.target.value)} aria-label="Filter by trim">
              <option value="all">All trims</option>
              {availableTrims.map((trim) => <option key={trim} value={trim}>{trim}</option>)}
            </select>
          </label>
          <label className="dealer-locator__inventory-filter">
            <span>Price</span>
            <select value={priceFilter} onChange={(event) => setPriceFilter(event.target.value as InventoryPriceFilter)} aria-label="Filter by price">
              <option value="any">Any price</option>
              <option value="best-deals">Best deals</option>
              <option value="at-or-under-market">At or under market</option>
              <option value="below-target">Below target range</option>
            </select>
          </label>
          <label className="dealer-locator__inventory-filter">
            <span>Days on lot</span>
            <select value={ageFilter} onChange={(event) => setAgeFilter(event.target.value as InventoryAgeFilter)} aria-label="Filter by days on lot">
              <option value="any">Any listing age</option>
              <option value="under-30">Under 30 days</option>
              <option value="30-60">30–60 days</option>
              <option value="over-60">Over 60 days</option>
              <option value="not-reported">Not reported</option>
            </select>
          </label>
        </div>
      </div>

      {/* View Toggle (Mobile) */}
      {showMap && <div className="dealer-locator__view-toggle">
        <div className="dealer-locator__view-toggle-group ui-segmented-control" role="group" aria-label="Dealer results view">
          <button
            className={`dealer-locator__view-btn ${currentView === 'list' ? 'active' : ''}`}
            onClick={() => setCurrentView('list')}
            aria-pressed={currentView === 'list'}
          >
            <List size={18} />
            <span>List</span>
          </button>
          <button
            className={`dealer-locator__view-btn ${currentView === 'map' ? 'active' : ''}`}
            onClick={() => setCurrentView('map')}
            aria-pressed={currentView === 'map'}
          >
            <Map size={18} />
            <span>Map</span>
          </button>
        </div>
      </div>}

      {/* Main Content Area */}
      <div className={`dealer-locator__content ${showMap ? '' : 'dealer-locator__content--list-only'} ${isBottomSheetOpen ? 'dealer-locator__content--panel-open' : ''}`}>
        {/* Dealer List */}
        <div className={`dealer-locator__list ${currentView === 'map' ? 'dealer-locator__list--hidden-mobile' : ''} ${isBottomSheetOpen ? 'dealer-locator__list--panel-open' : ''}`}>
          {dealers.length === 0 ? (
            <div className="dealer-locator__empty">
              {liveInventoryStatus === 'loading' ? <p>Loading live dealer listings…</p> : null}
              {liveInventoryStatus === 'error' ? <p>Live Autotrader listings could not be loaded. Try again shortly.</p> : null}
              {liveInventoryStatus === 'ready' ? <><p>No live dealers found in this area.</p><p>Try expanding your search radius or changing your location.</p></> : null}
            </div>
          ) : (
            <ul className={`dealer-locator__dealers ${cardVariant === 'compact' ? 'dealer-locator__dealers--compact dealer-locator__dealers--polished' : ''}`} role="list">
              {dealers.map((dealer, idx) => (
                <li key={dealer.id}>
                  <DealerCard
                    dealer={dealer}
                    vehicleModel={vehicle.model}
                    index={idx + 1}
                    isSelected={selectedDealer?.id === dealer.id}
                    isHovered={hoveredDealerId === dealer.id}
                    variant={cardVariant}
                    onSelect={handleDealerSelect}
                    onHover={handleSidebarHover}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Map View */}
        {showMap && <div className={`dealer-locator__map ${currentView === 'list' ? 'dealer-locator__map--hidden-mobile' : ''} ${isBottomSheetOpen ? 'dealer-locator__map--panel-open' : ''}`}>
          <GoogleMapView
            dealers={dealers}
            center={mapViewCenter}
            searchCenter={initialLocation}
            selectedDealerId={selectedDealer?.id}
            hoveredDealerId={hoveredDealerId}
            onDealerSelect={handleDealerSelect}
            onDealerHover={handleMapMarkerHover}
            apiKey={GOOGLE_MAPS_API_KEY}
            vehicleImage={vehicle.image}
            vehicleImages={vehicle.galleryImages}
            vehicleName={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
            searchRadiusMiles={currentRadiusMiles}
            sidebarTitle={`${dealers.length} Dealers Near You`}
            fullscreenControls={(
              <div className="dealer-locator__toolbar-controls dealer-locator__toolbar-controls--fullscreen" role="group" aria-label="Dealer map filters">
                <label className="dealer-locator__radius-filter">
                  <span>Within</span>
                  <select value={currentRadiusMiles} onChange={handleRadiusChange} aria-label="Search radius">
                    {[10, 25, 50, 75].map((radius) => <option key={radius} value={radius}>{radius} miles</option>)}
                  </select>
                </label>
                <label className="dealer-locator__inventory-filter">
                  <span>Sort by</span>
                  <select value={sortBy} onChange={(event) => handleSortChange(event.target.value as SortOption)} aria-label="Sort listings">
                    {sortOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
                <label className="dealer-locator__inventory-filter">
                  <span>Trim</span>
                  <select value={trimFilter} onChange={(event) => setTrimFilter(event.target.value)} aria-label="Filter by trim">
                    <option value="all">All trims</option>
                    {availableTrims.map((trim) => <option key={trim} value={trim}>{trim}</option>)}
                  </select>
                </label>
                <label className="dealer-locator__inventory-filter">
                  <span>Price</span>
                  <select value={priceFilter} onChange={(event) => setPriceFilter(event.target.value as InventoryPriceFilter)} aria-label="Filter by price">
                    <option value="any">Any price</option>
                    <option value="best-deals">Best deals</option>
                    <option value="at-or-under-market">At or under market</option>
                    <option value="below-target">Below target range</option>
                  </select>
                </label>
                <label className="dealer-locator__inventory-filter">
                  <span>Days on lot</span>
                  <select value={ageFilter} onChange={(event) => setAgeFilter(event.target.value as InventoryAgeFilter)} aria-label="Filter by days on lot">
                    <option value="any">Any listing age</option>
                    <option value="under-30">Under 30 days</option>
                    <option value="30-60">30–60 days</option>
                    <option value="over-60">Over 60 days</option>
                    <option value="not-reported">Not reported</option>
                  </select>
                </label>
              </div>
            )}
            sidebarContent={
              dealers.length === 0 ? (
                <div className="dealer-locator__empty">
                  {liveInventoryStatus === 'loading' ? <p>Loading live dealer listings…</p> : null}
                  {liveInventoryStatus === 'error' ? <p>Live Autotrader listings could not be loaded.</p> : null}
                  {liveInventoryStatus === 'ready' ? <p>No live dealers found in this area.</p> : null}
                </div>
              ) : (
                <>
                  <p className="dealer-locator__sidebar-hint">Select a dealer to browse its available vehicles.</p>
                  <ul className={`dealer-locator__dealers ${cardVariant === 'compact' ? 'dealer-locator__dealers--compact dealer-locator__dealers--polished' : ''}`} role="list">
                    {dealers.map((dealer, idx) => (
                      <li key={dealer.id}>
                        <DealerCard
                          dealer={dealer}
                          vehicleModel={vehicle.model}
                          index={idx + 1}
                          isSelected={selectedDealer?.id === dealer.id}
                          isHovered={hoveredDealerId === dealer.id}
                          variant={cardVariant}
                          onSelect={handleDealerSelect}
                          onHover={handleSidebarHover}
                        />
                      </li>
                    ))}
                  </ul>
                </>
              )
            }
            isDealerDetailOpen={isBottomSheetOpen}
            onCloseDealerDetail={() => {
              setIsBottomSheetOpen(false);
              setSelectedDealer(null);
            }}
            dealerDetailContent={
              selectedDealer ? (
                <DealerDetailContent
                  dealer={selectedDealer}
                  vehicleModel={vehicle.model}
                  vehicleImage={vehicle.image ?? undefined}
                  onMakeOffer={handleMakeOffer}
                />
              ) : null
            }
          />
        </div>}

        {/* Dealer Detail Panel (inside content area so it matches map height) */}
        {selectedDealer && (
          <DealerBottomSheet
            dealer={selectedDealer}
            vehicleModel={vehicle.model}
            vehicleImage={vehicle.image ?? undefined}
            isOpen={isBottomSheetOpen}
            onClose={() => {
              setIsBottomSheetOpen(false);
              setSelectedDealer(null);
            }}
            onMakeOffer={handleMakeOffer}
          />
        )}
      </div>

      {/* Make Offer Modal */}
      {offerDealer && offerVehicle && (
        <MakeOfferModal
          isOpen={isOfferModalOpen}
          onClose={() => {
            setIsOfferModalOpen(false);
            setOfferDealer(null);
            setOfferVehicle(null);
          }}
          dealer={offerDealer}
          vehicle={{
            year: offerVehicle.year,
            make: offerVehicle.make,
            model: offerVehicle.model,
            trim: offerVehicle.trim,
            msrp: offerVehicle.price,
          }}
          onSubmitOffer={handleSubmitOffer}
        />
      )}

      {/* Mobile Sticky Header (Compact Vehicle Context) */}
      <div className="dealer-locator__sticky-header">
        <VehicleContextHeader vehicle={vehicle} variant="compact" />
      </div>

      {/* Location Change Modal */}
      {isLocationModalOpen && (
        <>
          <div 
            className="location-modal__backdrop"
            onClick={() => setIsLocationModalOpen(false)}
          />
          <div className="location-modal" role="dialog" aria-modal="true" aria-labelledby="location-modal-title">
            <h3 id="location-modal-title" className="location-modal__title">Change Location</h3>
            
            <form onSubmit={handleLocationSubmit} className="location-modal__form">
              <label htmlFor="location-input" className="location-modal__label">
                Enter city, state or ZIP code
              </label>
              <div className="location-modal__input-wrapper" ref={autocompleteRef}>
                <input
                  ref={inputRef}
                  id="location-input"
                  type="text"
                  className="location-modal__input"
                  value={locationInput}
                  onChange={handleLocationInputChange}
                  onKeyDown={handleInputKeyDown}
                  onFocus={() => {
                    if (predictions.length > 0) setShowAutocomplete(true);
                  }}
                  placeholder="e.g., Miami, FL or 33101"
                  autoComplete="off"
                  aria-autocomplete="list"
                  aria-controls="location-autocomplete-list"
                  aria-expanded={showAutocomplete && predictions.length > 0}
                />
                {isLoadingPredictions && (
                  <div className="location-modal__input-loader">
                    <Loader2 size={18} className="spinning" />
                  </div>
                )}
                
                {/* Autocomplete Dropdown */}
                {showAutocomplete && predictions.length > 0 && (
                  <ul 
                    id="location-autocomplete-list"
                    className="location-modal__autocomplete"
                    role="listbox"
                  >
                    {predictions.map((prediction, index) => (
                      <li
                        key={prediction.placeId}
                        role="option"
                        aria-selected={index === selectedPredictionIndex}
                        className={`location-modal__autocomplete-item ${
                          index === selectedPredictionIndex ? 'location-modal__autocomplete-item--selected' : ''
                        }`}
                        onClick={() => handleSelectPrediction(prediction)}
                        onMouseEnter={() => setSelectedPredictionIndex(index)}
                      >
                        <MapPin size={16} className="location-modal__autocomplete-icon" />
                        <div className="location-modal__autocomplete-text">
                          <span className="location-modal__autocomplete-main">
                            {prediction.mainText}
                          </span>
                          {prediction.secondaryText && (
                            <span className="location-modal__autocomplete-secondary">
                              {prediction.secondaryText}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              
              <button type="submit" className="location-modal__submit" disabled={predictions.length === 0 && locationInput.trim().length > 0}>
                Update Location
              </button>
            </form>

            <div className="location-modal__divider">
              <span>or</span>
            </div>

            <button 
              type="button"
              className="location-modal__current"
              onClick={handleUseCurrentLocation}
              disabled={isGettingLocation}
            >
              {isGettingLocation ? (
                <>
                  <Loader2 size={18} className="spinning" />
                  Getting location...
                </>
              ) : (
                <>
                  <Navigation size={18} />
                  Use my current location
                </>
              )}
            </button>

            <button 
              type="button"
              className="location-modal__close"
              onClick={() => setIsLocationModalOpen(false)}
              aria-label="Close"
            >
              ✕
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default DealerLocatorMap;
