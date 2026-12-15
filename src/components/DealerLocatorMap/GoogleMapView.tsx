import { useCallback, useState, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { APIProvider, Map, useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { List, X } from 'lucide-react';
import type { DealerWithScore } from '../../services/dealerService';
import DealerMarker from './DealerMarker';
import type { GoogleMapsGeocoder, GoogleMapsGeocoderResult } from '../../types/google';
import './DealerLocatorMap.css';

const MAP_STYLES: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{ color: '#f5f5f5' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#334155' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#ffffff' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#d5dce2' }] },
  { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: '#f5f5f5' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#dce2e7' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#cbd5dc' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#c6dfec' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#1b5f8a' }] },
];

interface GoogleMapViewProps {
  dealers: DealerWithScore[];
  center: { lat: number; lng: number };
  searchCenter?: { lat: number; lng: number };
  selectedDealerId?: string | null;
  hoveredDealerId?: string | null;
  onDealerSelect?: (dealer: DealerWithScore) => void;
  onDealerHover?: (dealer: DealerWithScore | null) => void;
  onActiveListingIndexChange?: (dealerId: string, listingIndex: number) => void;
  activeMapSelection?: { dealerId: string; listingIndex: number } | null;
  apiKey?: string;
  vehicleImage?: string;
  vehicleImages?: string[]; // Array of images for slideshow
  vehicleName?: string;
  searchRadiusMiles?: number;
  listingPhotosOnly?: boolean;
  sidebarContent?: ReactNode;
  sidebarTitle?: string;
  sidebarHeadingMetric?: ReactNode;
  sidebarSummary?: ReactNode;
  fullscreenControls?: ReactNode;
  sidebarDetailContent?: ReactNode;
  sidebarDetailTitle?: string;
  showInlineSidebar?: boolean;
  dealerDetailContent?: ReactNode;
  isDealerDetailOpen?: boolean;
  onCloseDealerDetail?: () => void;
}

// Inner component that uses the map context and handles center changes
const geocodeAddress = (
  geocoder: GoogleMapsGeocoder,
  address: string
): Promise<GoogleMapsGeocoderResult | null> => new Promise((resolve) => {
  geocoder.geocode({ address }, (results, status) => {
    resolve(status === 'OK' ? results?.[0] ?? null : null);
  });
});

const wait = (milliseconds: number) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));

const MapContent = ({
  dealers,
  center,
  searchCenter,
  selectedDealerId,
  hoveredDealerId,
  onDealerSelect,
  onDealerHover,
  onCloseDealerDetail,
  onActiveListingIndexChange,
  activeMapSelection,
  vehicleName,
  searchRadiusMiles,
  onMapReady,
}: Omit<GoogleMapViewProps, 'apiKey'> & { onMapReady: () => void }) => {
  const map = useMap();
  const mapsLibrary = useMapsLibrary('maps');
  const radiusCenter = searchCenter ?? center;
  const dealerLocationKey = dealers
    .map((dealer) => `${dealer.id}:${dealer.lat},${dealer.lng}:${dealer.locationQuery ?? ''}`)
    .join('|');
  const dealerLocations = useMemo(() => dealers.map((dealer) => ({
    id: dealer.id,
    lat: dealer.lat,
    lng: dealer.lng,
    locationQuery: dealer.locationQuery,
  })), [dealerLocationKey]);
  const [resolvedLocations, setResolvedLocations] = useState<Record<string, { lat: number; lng: number }>>(
    () => Object.fromEntries(dealers
      .filter((dealer) => !dealer.locationQuery && (dealer.lat !== 0 || dealer.lng !== 0))
      .map((dealer) => [dealer.id, { lat: dealer.lat, lng: dealer.lng }]))
  );
  const mapDealers = useMemo(() => dealers.flatMap((dealer) => {
    const location = resolvedLocations[dealer.id];
    return location ? [{ ...dealer, ...location }] : [];
  }), [dealers, resolvedLocations]);

  const selectedMapDealer = mapDealers.find((dealer) => dealer.id === selectedDealerId);

  useEffect(() => {
    if (!map) return undefined;
    const tilesListener = map.addListener('tilesloaded', onMapReady);
    const idleListener = map.addListener('idle', onMapReady);
    return () => {
      tilesListener.remove();
      idleListener.remove();
    };
  }, [map, onMapReady]);

  useEffect(() => {
    if (!map || !mapsLibrary || !searchRadiusMiles) return undefined;
    let radiusCircle: { setMap: (map: null) => void; getBounds: () => unknown } | null = null;
    const circle = new mapsLibrary.Circle({
      map,
      center: radiusCenter,
      radius: searchRadiusMiles * 1609.344,
      clickable: false,
      fillColor: '#1B5F8A',
      fillOpacity: 0.07,
      strokeColor: '#1B5F8A',
      strokeOpacity: 0.8,
      strokeWeight: 2,
      zIndex: 2,
    });
    radiusCircle = circle;
    const bounds = circle.getBounds();
    if (bounds) map.fitBounds(bounds as Parameters<typeof map.fitBounds>[0], 32);
    return () => {
      radiusCircle?.setMap(null);
    };
  }, [map, mapsLibrary, radiusCenter.lat, radiusCenter.lng, searchRadiusMiles]);

  useEffect(() => {
    if (map && selectedMapDealer) {
      map.panTo({ lat: selectedMapDealer.lat, lng: selectedMapDealer.lng });
    }
  }, [map, selectedMapDealer?.id, selectedMapDealer?.lat, selectedMapDealer?.lng]);

  useEffect(() => {
    let cancelled = false;
    const MapsGeocoder = window.google?.maps?.Geocoder;
    if (!MapsGeocoder) {
      return undefined;
    }
    const geocoder = new MapsGeocoder();
    const resolveDealerLocations = async () => {
      const nextLocations: Record<string, { lat: number; lng: number }> = {};
      for (let index = 0; index < dealerLocations.length; index += 1) {
        const dealer = dealerLocations[index];
        if (cancelled) return;
        if (!dealer.locationQuery) {
          if (dealer.lat !== 0 || dealer.lng !== 0) nextLocations[dealer.id] = { lat: dealer.lat, lng: dealer.lng };
          continue;
        }

        // Google may rate-limit a burst of geocoding requests. Resolve one at a
        // time and briefly retry transient failures so every dealer gets a pin.
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            const result = await geocodeAddress(geocoder, dealer.locationQuery);
            const position = result?.geometry.location;
            if (position) {
              nextLocations[dealer.id] = { lat: position.lat(), lng: position.lng() };
              break;
            }
          } catch {
            // Keep this dealer unplotted if the provider rejects the address.
          }
          if (attempt < 2) await wait(350 * (attempt + 1));
        }
        // Leave a small gap between address lookups to avoid triggering the
        // browser geocoder's per-second request limit.
        if (index < dealerLocations.length - 1) await wait(180);
      }
      if (!cancelled) setResolvedLocations(nextLocations);
    };
    void resolveDealerLocations();
    return () => { cancelled = true; };
  }, [dealerLocations]);

  // Update map center when center prop changes
  useEffect(() => {
    if (map) {
      map.panTo({ lat: center.lat, lng: center.lng });
    }
  }, [map, center.lat, center.lng]);

  const handleMarkerClick = useCallback((dealer: DealerWithScore) => {
    onDealerSelect?.(dealer);
    
    // Pan to the dealer location
    if (map) {
      map.panTo({ lat: dealer.lat, lng: dealer.lng });
    }
  }, [map, onDealerSelect]);

  const handleMarkerHover = useCallback((dealer: DealerWithScore | null) => {
    onDealerHover?.(dealer);
  }, [onDealerHover]);

  return (
    <>
      {mapDealers.map((dealer, idx) => (
        <DealerMarker
          key={dealer.id}
          dealer={dealer}
          index={idx + 1}
          isSelected={selectedDealerId === dealer.id}
          isHovered={hoveredDealerId === dealer.id}
          onClick={() => handleMarkerClick(dealer)}
          onHover={handleMarkerHover}
          onCloseDetails={onCloseDealerDetail}
          onActiveListingIndexChange={onActiveListingIndexChange}
          activeMapSelection={activeMapSelection}
          vehicleName={vehicleName}
        />
      ))}
    </>
  );
};

const GoogleMapView = ({
  dealers,
  center,
  searchCenter,
  selectedDealerId,
  hoveredDealerId,
  onDealerSelect,
  onDealerHover,
  onActiveListingIndexChange,
  activeMapSelection,
  apiKey,
  vehicleName,
  searchRadiusMiles,
  sidebarContent,
  sidebarTitle = 'Dealers',
  sidebarHeadingMetric,
  sidebarSummary,
  fullscreenControls,
  sidebarDetailContent,
  sidebarDetailTitle = 'Selected dealer',
  dealerDetailContent,
  isDealerDetailOpen = false,
  onCloseDealerDetail,
  showInlineSidebar = false,
}: GoogleMapViewProps) => {
  const mapViewRef = useRef<HTMLDivElement>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [isMapReady, setIsMapReady] = useState(false);
  const [isMapLoadingSlow, setIsMapLoadingSlow] = useState(false);
  const [mapRetryKey, setMapRetryKey] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const markMapReady = useCallback(() => {
    setIsMapReady(true);
    setIsMapLoadingSlow(false);
  }, []);
  const retryMap = useCallback(() => {
    setMapError(null);
    setIsMapReady(false);
    setIsMapLoadingSlow(false);
    setMapRetryKey((current) => current + 1);
  }, []);

  useEffect(() => {
    if (!apiKey || isMapReady || mapError) return undefined;
    const timeout = window.setTimeout(() => setIsMapLoadingSlow(true), 8000);
    return () => window.clearTimeout(timeout);
  }, [apiKey, isMapReady, mapError, mapRetryKey]);
  const inlineSidebar = showInlineSidebar && sidebarContent ? (
    <aside className="google-map-view__sidebar" aria-label={sidebarTitle}>
      <div className="google-map-view__sidebar-header">
        <div className="google-map-view__sidebar-heading-row">
          <h2 className="google-map-view__sidebar-heading">{sidebarTitle}</h2>
          {sidebarHeadingMetric && <span className="google-map-view__sidebar-heading-metric">{sidebarHeadingMetric}</span>}
        </div>
        {sidebarSummary && <div className="google-map-view__sidebar-summary" role="status" aria-live="polite">{sidebarSummary}</div>}
      </div>
      <div className="google-map-view__sidebar-content">{sidebarContent}</div>
    </aside>
  ) : null;
  const inlineDetailSidebar = showInlineSidebar && sidebarDetailContent ? (
    <aside className="google-map-view__sidebar google-map-view__sidebar--detail" aria-label={sidebarDetailTitle}>
      <h2 className="google-map-view__sidebar-heading">{sidebarDetailTitle}</h2>
      <div className="google-map-view__sidebar-content">{sidebarDetailContent}</div>
    </aside>
  ) : null;
  const inlineClass = inlineSidebar ? ` google-map-view--with-sidebar${inlineDetailSidebar ? ' google-map-view--with-detail' : ''}` : '';

  // Track fullscreen state
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === mapViewRef.current);
      // Reset sidebar to open when entering fullscreen
      if (document.fullscreenElement === mapViewRef.current) {
        setIsSidebarOpen(true);
      }
    };
    
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, []);

  // Custom fullscreen handler - intercepts Google Maps fullscreen button
  // and properly requests fullscreen on the map container element
  useEffect(() => {
    const handleClick = async (e: Event) => {
      const target = e.target as HTMLElement;
      const fullscreenBtn = target.closest('.gm-fullscreen-control') as HTMLButtonElement;
      
      if (fullscreenBtn) {
        e.preventDefault();
        e.stopPropagation();
        
        const mapContainer = target.closest('.google-map-view') as HTMLElement | null;
        
        try {
          if (document.fullscreenElement) {
            await document.exitFullscreen();
          } else if (mapContainer) {
            await mapContainer.requestFullscreen();
          }
        } catch (err) {
          console.error('Fullscreen request failed:', err);
        }
      }
    };
    
    document.addEventListener('click', handleClick, true);
    
    return () => {
      document.removeEventListener('click', handleClick, true);
    };
  }, []);

  // If no API key, show a deterministic fallback instead of fake dealer pins.
  if (!apiKey) {
    return (
      <div
        className={`google-map-view google-map-view--static google-map-view--no-key${inlineClass}`}
        role="region"
        aria-label="Dealer map unavailable"
      >
        {inlineSidebar}
        {inlineDetailSidebar}
        <div className="google-map-view__map-area">
          <iframe
            className="google-map-view__osm-fallback"
            src={`https://www.openstreetmap.org/export/embed.html?bbox=${center.lng - 0.15},${center.lat - 0.1},${center.lng + 0.15},${center.lat + 0.1}&layer=mapnik&marker=${center.lat},${center.lng}`}
            style={{ border: 0, width: '100%', height: '100%' }}
            title="Map preview"
          />
          <div className="google-map-view__fallback-notice" role="status" aria-live="polite">
            <strong>Map unavailable right now</strong>
            <span>Dealer listings are available in the panel.</span>
          </div>
        </div>
      </div>
    );
  }

  if (mapError) {
    return (
      <div className={`google-map-view google-map-view--error${inlineClass}`}>
        {inlineSidebar}
        {inlineDetailSidebar}
        <div className="google-map-view__map-area">
          <div className="google-map-view__error-message" role="alert">
            <strong>Map unavailable right now</strong>
            <p>Google Maps did not respond. You can retry or browse nearby dealers in the list.</p>
            <button type="button" className="google-map-view__retry" onClick={retryMap}>Retry map</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={mapViewRef} className={`google-map-view${inlineClass}`}>
      {inlineSidebar}
      {inlineDetailSidebar}
      <div className="google-map-view__map-area">
      <APIProvider
        key={mapRetryKey}
        apiKey={apiKey}
        libraries={['places', 'marker']}
        onError={(error) => {
          console.error('Google Maps API failed to load:', error);
          setMapError('Google Maps could not be loaded.');
        }}
      >
        <Map
          key={mapRetryKey}
          defaultCenter={center}
          defaultZoom={11}
          styles={MAP_STYLES}
          reuseMaps={mapRetryKey === 0}
          gestureHandling="greedy"
          disableDefaultUI={false}
          zoomControl={true}
          mapTypeControl={false}
          streetViewControl={false}
          fullscreenControl={true}
          className="google-map-view__map"
          onTilesLoaded={markMapReady}
        >
          <MapContent
            dealers={dealers}
            center={center}
            searchCenter={searchCenter}
            selectedDealerId={selectedDealerId}
            hoveredDealerId={hoveredDealerId}
            onDealerSelect={onDealerSelect}
            onDealerHover={onDealerHover}
            onCloseDealerDetail={onCloseDealerDetail}
            onActiveListingIndexChange={onActiveListingIndexChange}
            activeMapSelection={activeMapSelection}
            vehicleName={vehicleName}
            searchRadiusMiles={searchRadiusMiles}
            onMapReady={markMapReady}
          />
        </Map>
      </APIProvider>
      {!isMapReady && (
        <div className={`google-map-view__loading${isMapLoadingSlow ? ' google-map-view__loading--slow' : ''}`} role={isMapLoadingSlow ? 'alert' : 'status'} aria-live="polite">
          {!isMapLoadingSlow && <span className="google-map-view__loading-spinner" aria-hidden="true" />}
          <strong>{isMapLoadingSlow ? 'Map is taking longer than expected' : 'Loading map…'}</strong>
          <span className="google-map-view__loading-note">
            {isMapLoadingSlow ? 'Google Maps may be delayed. Retry the map or browse dealers in the list.' : 'You can browse dealers in the list while it loads.'}
          </span>
          {isMapLoadingSlow && <button type="button" className="google-map-view__retry" onClick={retryMap}>Retry map</button>}
        </div>
      )}
      </div>

      {/* Floating Sidebar for Fullscreen Mode */}
      {isFullscreen && sidebarContent && !showInlineSidebar && (
        <>
          {/* Toggle Button (shown when sidebar is closed) */}
          <button
            className={`dealer-locator__fullscreen-toggle ${isSidebarOpen ? 'dealer-locator__fullscreen-toggle--hidden' : ''}`}
            onClick={() => setIsSidebarOpen(true)}
          >
            <List size={18} />
            <span>Show Dealers</span>
          </button>

          {/* Floating Sidebar */}
          <div className={`dealer-locator__fullscreen-sidebar ${!isSidebarOpen ? 'dealer-locator__fullscreen-sidebar--hidden' : ''}`}>
            <div className="dealer-locator__fullscreen-sidebar-header">
              <h3 className="dealer-locator__fullscreen-sidebar-title">{sidebarTitle}</h3>
              <button
                className="dealer-locator__fullscreen-sidebar-close"
                onClick={() => setIsSidebarOpen(false)}
                aria-label="Close sidebar"
              >
                <X size={18} />
              </button>
            </div>
            <div className="dealer-locator__fullscreen-sidebar-content">
              {sidebarContent}
            </div>
          </div>
        </>
      )}

      {isFullscreen && fullscreenControls && (
        <div className="dealer-locator__fullscreen-controls" role="group" aria-label="Map filters">
          {fullscreenControls}
        </div>
      )}

      {/* Dealer Detail Panel for Fullscreen Mode - overlays the dealers list */}
      {isFullscreen && isDealerDetailOpen && dealerDetailContent && (
        <div className="dealer-locator__fullscreen-detail">
          <button 
            className="dealer-locator__fullscreen-detail-close"
            onClick={onCloseDealerDetail}
            aria-label="Close dealer details"
          >
            <X size={20} />
          </button>
          <div className="dealer-locator__fullscreen-detail-content">
            {dealerDetailContent}
          </div>
        </div>
      )}
    </div>
  );
};

export default GoogleMapView;
