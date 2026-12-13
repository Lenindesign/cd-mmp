import { useParams, Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { ArrowLeft } from 'lucide-react';
import { getVehicleBySlug, type Vehicle } from '../../services/vehicleService';
import { addRecentlyViewed } from '../../services/recentlyViewedService';
import { useSupabaseRating, getCategory } from '../../hooks/useSupabaseRating';
import { getVehicleTrims, getRecommendedTrimName } from '../../services/trimService';
import Hero from '../../components/Hero';
import QuickSpecs from '../../components/QuickSpecs';
import FuelEconomy from '../../components/FuelEconomy';
import BuyingPotential from '../../components/BuyingPotential';
import AdSidebar from '../../components/AdSidebar';
import TrimSelector from '../../components/TrimSelector';
import Comparison from '../../components/Comparison';
import VehicleRanking from '../../components/VehicleRanking';
import MarketSpeed from '../../components/MarketSpeed';
import VehicleOverview from '../../components/VehicleOverview';
import OfficialELotCarousel from '../../components/OfficialELotCarousel';
import MarketIntelligenceSnapshot, { type MarketSnapshotVariant } from '../../components/MarketIntelligenceSnapshot';
import VehicleMarketIntelligenceModal from '../../components/VehicleMarketIntelligenceModal/VehicleMarketIntelligenceModal';
import ExitIntentModal from '../../components/ExitIntentModal';
import AdBanner from '../../components/AdBanner';
import { SEO, createVehicleStructuredData } from '../../components/SEO';
import PaymentCalculator from '../../components/PaymentCalculator';
import TradeInEstimateModal, {
  type TradeInEstimateCondition,
  type TradeInSelectedOption,
} from '../../components/TradeInEstimateModal';
import { GoogleOneTap } from '../../components/GoogleOneTap';
import { useGoogleOneTap } from '../../hooks/useGoogleOneTap';
import {
  MARKET_LOCATION_OPTIONS,
  geocodeMarketLocationFromZip,
  resolveMarketLocationFromZip,
  getVehicleMarketCondition,
  type DealerRadius,
} from '../../services/marketIntelligenceService';
import { fetchLiveInventoryForVehicle, mergeLiveInventoryPages, type LiveInventoryResponse } from '../../services/liveInventoryService';
import './VehiclePage.css';

interface VehiclePageProps {
  defaultYear?: string;
  defaultMake?: string;
  defaultModel?: string;
  /** Presentation of the local market snapshot. 'compact' drops the market factor cards. */
  marketSnapshotVariant?: MarketSnapshotVariant;
  /** Render the local market hub as a dedicated, shareable route. */
  marketHubOnly?: boolean;
}

interface CalculatorTradeInEstimate {
  vehicle: string;
  image?: string;
  mileage: number;
  zipCode: string;
  condition: TradeInEstimateCondition;
  options: TradeInSelectedOption[];
  value: number;
  appliedAt: number;
}

const joinEditorialList = (items: string[]) => {
  const filteredItems = items.filter(Boolean);

  if (filteredItems.length <= 1) {
    return filteredItems[0] || '';
  }

  if (filteredItems.length === 2) {
    return `${filteredItems[0]} and ${filteredItems[1]}`;
  }

  return `${filteredItems.slice(0, -1).join(', ')}, and ${filteredItems[filteredItems.length - 1]}`;
};

const buildHeroReviewSummary = (vehicle: Vehicle, rating: number) => {
  if (vehicle.make === 'Chevrolet' && vehicle.model === 'Trax') {
    return {
      highs: 'Attractively low starting price, spacious interior for its class, user-friendly infotainment, and composed ride quality.',
      lows: 'Modest engine power, no all-wheel-drive option, basic interior materials, and limited towing capacity.',
      verdict: 'As a smartly priced and space-efficient subcompact SUV, the Chevrolet Trax is one of the clearest value plays in its class.',
    };
  }

  const features = vehicle.features?.slice(0, 3) || [];
  const highs = features.length > 0
    ? joinEditorialList(features)
    : `Competitive value, useful ${vehicle.bodyStyle.toLowerCase()} packaging, and approachable day-to-day manners`;

  const lows: string[] = [];
  if (vehicle.horsepower && vehicle.horsepower < 170) {
    lows.push('modest engine output');
  }
  if (vehicle.drivetrain === 'FWD') {
    lows.push('front-wheel-drive focus');
  }
  if (vehicle.transmission === 'CVT') {
    lows.push('CVT tuning may not satisfy every driver');
  }

  return {
    highs: `${highs}.`,
    lows: `${joinEditorialList(lows.length > 0 ? lows : ['some rivals offer more excitement'])}.`,
    verdict: `With a ${rating}/10 C/D rating, the ${vehicle.make} ${vehicle.model} is a compelling ${vehicle.bodyStyle.toLowerCase()} choice for shoppers who want a clear balance of value, features, and everyday usability.`,
  };
};

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

const VehiclePage = ({ defaultYear, defaultMake, defaultModel, marketSnapshotVariant = 'full', marketHubOnly = false }: VehiclePageProps) => {
  const params = useParams<{ year: string; make: string; model: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const routeZipCandidate = searchParams.get('zip')?.replace(/\D/g, '').slice(0, 5) ?? '';
  const routeZip = /^\d{5}$/.test(routeZipCandidate) ? routeZipCandidate : '';
  const requestedRadius = Number(searchParams.get('radius'));
  const initialRadius: DealerRadius = requestedRadius === 10 || requestedRadius === 25 || requestedRadius === 50 || requestedRadius === 75
    ? requestedRadius
    : 25;
  const [marketHubConditionOverride, setMarketHubConditionOverride] = useState<'new' | 'used' | null>(() => {
    const condition = searchParams.get('condition');
    return condition === 'new' || condition === 'used' ? condition : null;
  });
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isTradeInModalOpen, setIsTradeInModalOpen] = useState(false);
  const [isMarketIntelligenceOpen, setIsMarketIntelligenceOpen] = useState(() => marketHubOnly || searchParams.get('marketExperience') === 'classic');
  const [marketLocation, setMarketLocation] = useState(() => {
    if (!routeZip) return MARKET_LOCATION_OPTIONS[0];
    return resolveMarketLocationFromZip(routeZip) ?? { ...MARKET_LOCATION_OPTIONS[0], label: `ZIP ${routeZip}`, zipCode: routeZip };
  });
  const [marketIntelligenceRadius, setMarketIntelligenceRadius] = useState<DealerRadius>(initialRadius);
  const [liveInventory, setLiveInventory] = useState<LiveInventoryResponse | null>(null);
  const [liveInventoryStatus, setLiveInventoryStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [nextInventoryFirstRecord, setNextInventoryFirstRecord] = useState<number | null>(null);
  const [isLoadingMoreInventory, setIsLoadingMoreInventory] = useState(false);
  const inventoryRequestController = useRef<AbortController | null>(null);
  const marketHubOpenerSelectorRef = useRef<string | null>(null);
  const navigationState = location.state as {
    localMarketHubOpenerSelector?: string;
    restoreMarketHubFocusSelector?: string;
  } | null;
  const [calculatorTradeInEstimate, setCalculatorTradeInEstimate] = useState<CalculatorTradeInEstimate | null>(null);

  // Use props if provided (for home page), otherwise use URL params
  const year = defaultYear || params.year;
  const make = defaultMake || params.make;
  const model = defaultModel || params.model;
  const showLocalComparison = searchParams.get('marketSnapshot') !== 'focused';
  const marketExperience = searchParams.get('marketExperience') === 'classic' ? 'current' : 'unified';

  useEffect(() => {
    if (marketHubOnly) return;
    setIsMarketIntelligenceOpen(searchParams.get('marketExperience') === 'classic');
  }, [marketHubOnly, searchParams]);

  useEffect(() => {
    const condition = searchParams.get('condition');
    const routeCondition = condition === 'new' || condition === 'used' ? condition : null;
    setMarketHubConditionOverride((current) => current === routeCondition ? current : routeCondition);
  }, [searchParams]);

  useEffect(() => {
    const selector = navigationState?.restoreMarketHubFocusSelector;
    if (!selector) return undefined;

    let frame = 0;
    let attempts = 0;
    const focusOpener = () => {
      const opener = document.querySelector<HTMLElement>(selector);
      if (opener?.isConnected && opener.getClientRects().length > 0) {
        opener.focus({ preventScroll: true });
        navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
        return;
      }
      attempts += 1;
      if (attempts < 90) frame = window.requestAnimationFrame(focusOpener);
      else navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
    };
    frame = window.requestAnimationFrame(focusOpener);
    return () => window.cancelAnimationFrame(frame);
  }, [location.hash, location.pathname, location.search, navigate, navigationState?.restoreMarketHubFocusSelector]);

  useEffect(() => {
    if (!marketHubOnly || !routeZip || routeZip.length !== 5) return undefined;
    let cancelled = false;
    geocodeMarketLocationFromZip(routeZip, GOOGLE_MAPS_API_KEY)
      .then((location) => {
        if (!cancelled && location) setMarketLocation(location);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [marketHubOnly, routeZip]);

  const slug = `${year}/${make}/${model}`;

  const vehicle = useMemo(() => getVehicleBySlug(slug), [slug]);

  const marketHubCondition = vehicle
    ? marketHubConditionOverride
      ?? (searchParams.get('condition') === 'used' || searchParams.get('condition') === 'new'
        ? searchParams.get('condition') as 'new' | 'used'
      : getVehicleMarketCondition(vehicle)
      )
    : 'new';
  const marketHubVehicle = useMemo(
    () => vehicle && marketHubOnly ? { ...vehicle, condition: marketHubCondition } : vehicle,
    [marketHubCondition, marketHubOnly, vehicle]
  );

  useEffect(() => {
    if (!marketHubOnly || !vehicle) return;
    const nextParams = new URLSearchParams(searchParams);
    if (marketLocation.zipCode) nextParams.set('zip', marketLocation.zipCode);
    nextParams.set('radius', String(marketIntelligenceRadius));
    nextParams.set('condition', marketHubCondition);
    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [marketHubOnly, marketHubCondition, marketLocation.zipCode, marketIntelligenceRadius, searchParams, setSearchParams, vehicle]);

  useEffect(() => {
    if (!vehicle) return undefined;
    let cancelled = false;
    const controller = new AbortController();
    inventoryRequestController.current = controller;
    setLiveInventory(null);
    setLiveInventoryStatus('loading');
    setNextInventoryFirstRecord(null);
    fetchLiveInventoryForVehicle({
      make: vehicle.make,
      model: vehicle.model,
      year: Number(vehicle.year),
      zip: marketLocation.zipCode,
      radius: marketIntelligenceRadius,
      signal: controller.signal,
      firstRecord: 0,
      pageOnly: true,
    })
      .then(async (response) => {
        if (cancelled) return;
        let aggregate = response;
        setLiveInventory(aggregate);
        setLiveInventoryStatus('ready');

        // Older upstream functions may ignore pageOnly. In that case their
        // existing response remains usable, but we do not issue duplicate pages.
        if (response.coverage?.pageOnly !== true) return;
        let nextFirstRecord = response.coverage.nextFirstRecord ?? null;
        setNextInventoryFirstRecord(nextFirstRecord);
        for (let pageIndex = 0; pageIndex < 2 && nextFirstRecord !== null; pageIndex += 1) {
          try {
            const page = await fetchLiveInventoryForVehicle({
              make: vehicle.make,
              model: vehicle.model,
              year: Number(vehicle.year),
              zip: marketLocation.zipCode,
              radius: marketIntelligenceRadius,
              signal: controller.signal,
              firstRecord: nextFirstRecord,
              pageOnly: true,
            });
            if (cancelled) return;
            if (page.coverage?.pageOnly !== true) {
              nextFirstRecord = null;
              break;
            }
            const beforeCount = aggregate.totalResultCount ?? 0;
            aggregate = mergeLiveInventoryPages(aggregate, page);
            if ((aggregate.totalResultCount ?? 0) <= beforeCount && page.coverage.hasMore) {
              aggregate = {
                ...aggregate,
                coverage: { ...aggregate.coverage!, complete: false, hasMore: false, stopReason: 'no-new-records' },
              };
              nextFirstRecord = null;
            } else {
              nextFirstRecord = page.coverage.nextFirstRecord ?? null;
            }
            setLiveInventory(aggregate);
            setNextInventoryFirstRecord(nextFirstRecord);
            if (page.coverage.stopReason === 'page-request-failed') break;
          } catch {
            if (cancelled || controller.signal.aborted) return;
            aggregate = {
              ...aggregate,
              coverage: aggregate.coverage ? {
                ...aggregate.coverage,
                complete: false,
                hasMore: true,
                nextFirstRecord: nextFirstRecord ?? undefined,
                stopReason: 'page-request-failed',
              } : undefined,
            };
            setLiveInventory(aggregate);
            setNextInventoryFirstRecord(nextFirstRecord);
            break;
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLiveInventory(null);
          setLiveInventoryStatus('error');
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (inventoryRequestController.current === controller) inventoryRequestController.current = null;
    };
  }, [vehicle, marketLocation.zipCode, marketIntelligenceRadius]);

  const loadMoreInventory = useCallback(async () => {
    const firstRecord = nextInventoryFirstRecord;
    const controller = inventoryRequestController.current;
    if (firstRecord === null || !vehicle || !liveInventory || !controller || isLoadingMoreInventory) return;
    setIsLoadingMoreInventory(true);
    try {
      const page = await fetchLiveInventoryForVehicle({
        make: vehicle.make,
        model: vehicle.model,
        year: Number(vehicle.year),
        zip: marketLocation.zipCode,
        radius: marketIntelligenceRadius,
        signal: controller.signal,
        firstRecord,
        pageOnly: true,
      });
      if (page.coverage?.pageOnly !== true) {
        setNextInventoryFirstRecord(null);
        return;
      }
      const merged = mergeLiveInventoryPages(liveInventory, page);
      if ((merged.totalResultCount ?? 0) <= (liveInventory.totalResultCount ?? 0) && page.coverage.hasMore) {
        merged.coverage = { ...merged.coverage!, complete: false, hasMore: false, stopReason: 'no-new-records' };
        setNextInventoryFirstRecord(null);
      } else {
        setNextInventoryFirstRecord(page.coverage.nextFirstRecord ?? null);
      }
      setLiveInventory(merged);
    } catch {
      if (!controller.signal.aborted && liveInventory.coverage) {
        setLiveInventory({
          ...liveInventory,
          coverage: { ...liveInventory.coverage, complete: false, hasMore: true, stopReason: 'page-request-failed' },
        });
      }
    } finally {
      setIsLoadingMoreInventory(false);
    }
  }, [isLoadingMoreInventory, liveInventory, marketIntelligenceRadius, marketLocation.zipCode, nextInventoryFirstRecord, vehicle]);

  // Google One Tap integration for high-intent MMP page
  const { shouldShowOneTap, isAuthenticated } = useGoogleOneTap({
    pageType: 'mmp',
    vehicleInfo: vehicle ? {
      year: parseInt(vehicle.year),
      make: vehicle.make,
      model: vehicle.model,
    } : undefined,
  });

  // Fetch rating from Supabase in production
  const category = vehicle ? getCategory(vehicle.bodyStyle) : '';
  const { rating: supabaseRating } = useSupabaseRating(
    vehicle?.id || '',
    category,
    vehicle?.staffRating || 0
  );

  const handleCloseModal = () => {
    setIsModalOpen(false);
  };

  // Track recently viewed vehicles
  useEffect(() => {
    if (vehicle) {
      addRecentlyViewed({
        id: vehicle.id,
        year: vehicle.year,
        make: vehicle.make,
        model: vehicle.model,
        slug: vehicle.slug,
        image: vehicle.image,
        priceMin: vehicle.priceMin,
      });
    }
  }, [vehicle]);

  // Get accurate trim data from service
  const trimData = useMemo(() => {
    if (!vehicle) return [];
    return getVehicleTrims(vehicle.make, vehicle.model, vehicle.priceMin, vehicle.priceMax);
  }, [vehicle]);

  // Get recommended trim name
  const recommendedTrimName = useMemo(() => {
    if (!vehicle) return '';
    return getRecommendedTrimName(vehicle.make, vehicle.model);
  }, [vehicle]);

  if (!vehicle) {
    return (
      <div className="vehicle-page vehicle-page--not-found">
        <div className="container">
          <h1>Vehicle Not Found</h1>
          <p>Sorry, we couldn't find the vehicle you're looking for.</p>
          <Link to="/vehicles" className="vehicle-page__back-link">
            <ArrowLeft size={18} />
            Browse All Vehicles
          </Link>
        </div>
      </div>
    );
  }

  // Build vehicle data for Hero component (use Supabase rating in production)
  const vehicleData = {
    make: vehicle.make,
    model: vehicle.model,
    year: parseInt(vehicle.year),
    condition: vehicle.condition,
    tagline: `The ${vehicle.make} ${vehicle.model}delivers ${vehicle.features?.slice(0, 2).join(' and ') || 'excellent features and value'}. A compelling choice in the ${vehicle.bodyStyle.toLowerCase()} segment.`,
    rating: supabaseRating,
    priceRange: vehicle.priceRange,
    image: vehicle.image,
    galleryImages: vehicle.galleryImages || [],
    photographer: 'CAR AND DRIVER',
    editorsChoice: vehicle.editorsChoice,
    tenBest: vehicle.tenBest,
    evOfTheYear: vehicle.evOfTheYear,
    mpg: vehicle.mpg,
    horsepower: vehicle.horsepower,
    seatingCapacity: vehicle.seatingCapacity,
    cargoSpace: vehicle.cargoSpace,
    fuelType: vehicle.fuelType,
    drivetrain: vehicle.drivetrain,
    reviewSummary: buildHeroReviewSummary(vehicle, supabaseRating),
  };

  // SEO structured data
  const structuredData = createVehicleStructuredData({
    name: `${vehicle.year} ${vehicle.make} ${vehicle.model}`,
    description: `Expert review, specs, and pricing for the ${vehicle.year} ${vehicle.make} ${vehicle.model}. Starting at ${vehicle.priceRange}.`,
    image: vehicle.image,
    brand: vehicle.make,
    model: vehicle.model,
    year: vehicle.year,
    priceMin: vehicle.priceMin,
    priceMax: vehicle.priceMax,
    rating: supabaseRating,
    reviewCount: vehicle.reviewCount,
  });

  const openLocalMarketHub = (event?: ReactMouseEvent<HTMLElement>) => {
    const opener = event?.currentTarget;
    if (opener) {
      const classSelector = Array.from(opener.classList)
        .map((className) => `.${CSS.escape(className)}`)
        .join('');
      marketHubOpenerSelectorRef.current = opener.id
        ? `#${CSS.escape(opener.id)}`
        : `${opener.tagName.toLowerCase()}${classSelector}`;
    }
    const query = new URLSearchParams({ radius: String(marketIntelligenceRadius) });
    if (marketLocation.zipCode) query.set('zip', marketLocation.zipCode);
    const condition = getVehicleMarketCondition(vehicle);
    setMarketHubConditionOverride(condition);
    query.set('condition', condition);
    navigate(`/${vehicle.slug}/local-market-hub?${query.toString()}`, {
      state: { localMarketHubOpenerSelector: marketHubOpenerSelectorRef.current },
    });
  };

  const closeLocalMarketHub = () => {
    const openerSelector = navigationState?.localMarketHubOpenerSelector ?? marketHubOpenerSelectorRef.current;
    setIsMarketIntelligenceOpen(false);
    navigate(`/${vehicle.slug}`, {
      state: openerSelector ? { restoreMarketHubFocusSelector: openerSelector } : null,
    });
    marketHubOpenerSelectorRef.current = null;
  };

  if (marketHubOnly) {
    return (
      <>
        <SEO
          title={`${vehicle.year} ${vehicle.make} ${vehicle.model} Local Market Hub`}
          description={`Compare live local ${vehicle.year} ${vehicle.make} ${vehicle.model} listings, prices, and dealer inventory.`}
          image={vehicle.image}
          type="website"
        />
        <VehicleMarketIntelligenceModal
          isOpen={marketHubOnly || isMarketIntelligenceOpen}
          onClose={closeLocalMarketHub}
          vehicle={marketHubVehicle ?? vehicle}
          showConditionToggle
          onConditionChange={(condition) => {
            setMarketHubConditionOverride(condition);
            const nextParams = new URLSearchParams(searchParams);
            nextParams.set('condition', condition);
            setSearchParams(nextParams);
          }}
          location={marketLocation}
          radiusMiles={marketIntelligenceRadius}
          liveInventory={liveInventory}
          liveInventoryStatus={liveInventoryStatus}
          onLoadMoreInventory={loadMoreInventory}
          isLoadingMoreInventory={isLoadingMoreInventory}
          requireLiveInventory
          onLocationChange={setMarketLocation}
          onRadiusChange={setMarketIntelligenceRadius}
          experience={marketExperience}
        />
      </>
    );
  }

  return (
    <>
      <SEO
        title={`${vehicle.year} ${vehicle.make} ${vehicle.model} Review, Pricing, and Specs`}
        description={`Read Car and Driver's expert review of the ${vehicle.year} ${vehicle.make} ${vehicle.model}. Get pricing starting at ${vehicle.priceRange}, specs, photos, and more.`}
        image={vehicle.image}
        type="article"
        keywords={[vehicle.make, vehicle.model, vehicle.bodyStyle, vehicle.fuelType, 'car review', 'pricing']}
        structuredData={structuredData}
      />

      {/* Google One Tap for non-authenticated users on high-intent pages */}
      {shouldShowOneTap && (
        <GoogleOneTap
          pageType="mmp"
          vehicleInfo={{
            year: parseInt(vehicle.year),
            make: vehicle.make,
            model: vehicle.model,
          }}
          isAuthenticated={isAuthenticated}
        />
      )}

      <main className="main">
        <Hero vehicle={vehicleData} animateButtons />
        <OfficialELotCarousel
          year={vehicle.year}
          make={vehicle.make}
          model={vehicle.model}
          bodyStyle={vehicle.bodyStyle}
          location="Miami, FL"
          priceThreshold={vehicle.priceMax}
          liveInventory={liveInventory}
          liveInventoryStatus={liveInventoryStatus}
        />

        {/* Content with Sidebar - Part 1 */}
        <div className="content-with-sidebar content-with-sidebar--no-bottom-padding">
          <div className="content-main">
            <QuickSpecs
              specs={{
                mpg: vehicle.mpg || 'N/A',
                seating: vehicle.seatingCapacity ? `${vehicle.seatingCapacity} Seats` : 'N/A',
                powertrain: vehicle.fuelType || 'Gas',
                drivetrain: vehicle.drivetrain || 'N/A',
                warranty: '3 Years/36,000 Miles',
              }}
            />
            <MarketIntelligenceSnapshot
              vehicle={vehicle}
              location={marketLocation}
              radiusMiles={marketIntelligenceRadius}
              liveInventory={liveInventory}
              liveInventoryStatus={liveInventoryStatus}
              onLoadMoreInventory={loadMoreInventory}
              isLoadingMoreInventory={isLoadingMoreInventory}
              onLocationChange={setMarketLocation}
              onRadiusChange={setMarketIntelligenceRadius}
              onSeeLocalInventory={openLocalMarketHub}
              showLocalComparison={showLocalComparison}
              variant={marketSnapshotVariant}
              experience="decision-support"
            />
            <VehicleOverview
              content={`The ${vehicle.make} ${vehicle.model} delivers ${vehicle.features?.slice(0, 2).join(' and ') || 'excellent value'}. With ${vehicle.horsepower || 'competitive'} horsepower and ${vehicle.mpg || 'efficient'} MPG, it's a compelling choice for buyers in this segment.`}
              highs={vehicle.features?.slice(0, 5) || undefined}
              year={parseInt(vehicle.year)}
              verdict={`The ${vehicle.year} ${vehicle.make} ${vehicle.model} is a solid choice in the ${vehicle.bodyStyle.toLowerCase()} segment with ${vehicle.fuelType?.toLowerCase() || 'efficient'} power and a starting price of ${vehicle.priceRange}. With a staff rating of ${supabaseRating}/10, it delivers good value for its class.`}
            />
            <PaymentCalculator
              msrp={vehicle.priceMin}
              priceMax={vehicle.priceMax}
              vehicleName={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
              make={vehicle.make}
              model={vehicle.model}
              onEstimateTradeIn={() => setIsTradeInModalOpen(true)}
              tradeInEstimate={calculatorTradeInEstimate}
            />
            <FuelEconomy
              year={parseInt(vehicle.year)}
              make={vehicle.make}
              model={vehicle.model}
              bodyStyle={vehicle.bodyStyle}
            />
          </div>
          <AdSidebar />
        </div>

        {/* Full Width Ad Banner */}
        <AdBanner
          imageUrl="https://hips.hearstapps.com/mtg-prod/693a37c1e2108b000272edd6/nissan.jpg"
          altText="Nissan Advertisement"
          link="https://www.nissanusa.com"
        />

        {/* Full Width Ad Banner - After Incentives */}
        <AdBanner
          imageUrl="https://hips.hearstapps.com/mtg-prod/693a37c1e2108b000272edd6/nissan.jpg"
          altText="Nissan Advertisement"
          link="https://www.nissanusa.com"
        />

        {/* Content with Sidebar - Part 3 */}
        <div className="content-with-sidebar content-with-sidebar--no-bottom-padding">
          <div className="content-main">
            <BuyingPotential
              bodyStyle={vehicle.bodyStyle}
              vehicleName={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
              vehicleImage={vehicle.image}
            />
            <VehicleRanking
              bodyStyle={vehicle.bodyStyle}
              currentVehicleId={vehicle.id}
              maxPrice={vehicle.priceMax + 15000}
              showScore={true}
            />
            <MarketSpeed
              vehicleName={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
              make={vehicle.make}
              model={vehicle.model}
              bodyStyle={vehicle.bodyStyle}
              msrp={vehicle.priceMin}
            />
          </div>
          <AdSidebar />
        </div>

        {/* Full Width Ad Banner - After MarketSpeed */}
        <AdBanner
          imageUrl="https://hips.hearstapps.com/mtg-prod/693a37c1e2108b000272edd6/nissan.jpg"
          altText="Nissan Advertisement"
          link="https://www.nissanusa.com"
        />

        <section id="pricing">
          <TrimSelector
            trims={trimData}
            subtitle={`The ${recommendedTrimName} trim provides the best balance of features and value for the ${vehicle.make} ${vehicle.model}.`}
            vehicleName={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
          />
        </section>

        <Comparison
          currentVehicle={{ make: vehicle.make, model: vehicle.model }}
        />
      </main>

      {/* Exit Intent Modal */}
      <ExitIntentModal
        vehicleName={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
        vehicleImage={vehicle.image || undefined}
        isOpen={isModalOpen}
        onClose={handleCloseModal}
      />
      <VehicleMarketIntelligenceModal
        isOpen={isMarketIntelligenceOpen}
        onClose={() => setIsMarketIntelligenceOpen(false)}
        vehicle={vehicle}
        location={marketLocation}
        radiusMiles={marketIntelligenceRadius}
        liveInventory={liveInventory}
        liveInventoryStatus={liveInventoryStatus}
        onLoadMoreInventory={loadMoreInventory}
        isLoadingMoreInventory={isLoadingMoreInventory}
        onLocationChange={setMarketLocation}
        onRadiusChange={setMarketIntelligenceRadius}
        experience={marketExperience}
      />
      <TradeInEstimateModal
        isOpen={isTradeInModalOpen}
        initialVehicle={calculatorTradeInEstimate?.vehicle}
        initialMileage={calculatorTradeInEstimate?.mileage}
        initialCondition={calculatorTradeInEstimate?.condition}
        description={`Add your current vehicle, mileage, and condition. We will apply the estimate to this ${vehicle.make} ${vehicle.model} payment calculation.`}
        onClose={() => setIsTradeInModalOpen(false)}
        onApply={(estimate) => setCalculatorTradeInEstimate({ ...estimate, appliedAt: Date.now() })}
      />
    </>
  );
};

export default VehiclePage;
