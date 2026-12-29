import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type UIEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BadgeCheck,
  Info,
  X,
} from 'lucide-react';
import { Badge } from '../Badge';
import { Button } from '../Button';
import { Tabs, type TabItem } from '../Tabs';
import MarketIntelligenceSnapshot from '../MarketIntelligenceSnapshot';
import SimilarLocalModels from '../SimilarLocalModels/SimilarLocalModels';
import TrimPriceByTrim, { type TrimConfigurationRange, type TrimPriceRange } from './TrimPriceByTrim';
import { formatPrice, type DealerWithScore, type VehicleInventoryItem } from '../../services/dealerService';
import {
  getVehicleMarketInventory,
  type DealerRadius,
  type MarketLocation,
} from '../../services/marketIntelligenceService';
import type { LiveInventoryResponse } from '../../services/liveInventoryService';
import type { Vehicle as VehicleRecord } from '../../services/vehicleService';
import type {
  MarketSnapshotExperience,
  MarketSnapshotFilteredInventorySummary,
} from '../MarketIntelligenceSnapshot/MarketIntelligenceSnapshot';
import './VehicleMarketIntelligenceModal.css';

type TrendDirection = 'up' | 'down' | 'flat' | 'unavailable';
type MarketWindow = '30d' | '90d' | '12m';

interface VehicleMarketIntelligenceModalProps {
  isOpen: boolean;
  onClose: () => void;
  vehicle: VehicleRecord;
  location: MarketLocation;
  radiusMiles: DealerRadius;
  onLocationChange: (location: MarketLocation) => void;
  onRadiusChange: (radiusMiles: DealerRadius) => void;
  liveInventory?: LiveInventoryResponse | null;
  liveInventoryStatus?: 'loading' | 'ready' | 'error';
  onLoadMoreInventory?: () => void;
  isLoadingMoreInventory?: boolean;
  requireLiveInventory?: boolean;
  experience?: MarketSnapshotExperience;
  showConditionToggle?: boolean;
  onConditionChange?: (condition: 'new' | 'used') => void;
}

interface TimelineMetric {
  label: string;
  trend: TrendDirection;
  trendLabel?: string;
  insight: string;
}

const windowOptions: { value: MarketWindow; label: string }[] = [
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
  { value: '12m', label: '12 months' },
];

const marketWindowTabs: TabItem<MarketWindow>[] = windowOptions.map((option) => ({
  value: option.value,
  label: option.label,
}));

const formatPercent = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;

const getAutotraderResultsUrl = (
  vehicle: VehicleRecord,
  location: MarketLocation,
  radiusMiles: DealerRadius,
  condition: 'new' | 'used',
) => {
  const toSlug = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const makeSlug = toSlug(vehicle.make);
  // Autotrader catalogs RAV4 Hybrid under the RAV4 model family.
  const modelName = vehicle.make.toLowerCase() === 'toyota' && vehicle.model.toLowerCase() === 'rav4 hybrid'
    ? 'RAV4'
    : vehicle.model;
  const modelSlug = toSlug(modelName);
  const conditionPath = condition === 'new' ? 'new-cars' : 'used-cars';
  const year = Number.parseInt(vehicle.year, 10);
  const params = new URLSearchParams({
    searchRadius: String(radiusMiles),
    isNewSearch: 'true',
    marketExtension: 'include',
    showAccelerateBanner: 'false',
    sortBy: 'derivedpriceASC',
    numRecords: '25',
  });
  if (location.zipCode) params.set('zip', location.zipCode);
  if (Number.isFinite(year)) {
    params.set('startYear', String(year));
    params.set('endYear', String(year));
  }

  return `https://www.autotrader.com/cars-for-sale/${conditionPath}/${makeSlug}/${modelSlug}/${encodeURIComponent(location.zipCode || '')}?${params.toString()}`;
};

const getTrendDirection = (value: number): TrendDirection => {
  if (value > 0.75) return 'up';
  if (value < -0.75) return 'down';
  return 'flat';
};

interface DealerVisitChecklistProps {
  vehicle: VehicleRecord;
  condition: 'new' | 'used';
  location: MarketLocation;
  radiusMiles: DealerRadius;
  priceReference?: { dealer: DealerWithScore; vehicle: VehicleInventoryItem };
  pricesByTrim: TrimPriceRange[];
}

const DealerVisitChecklist = ({ vehicle, condition, location, radiusMiles, priceReference, pricesByTrim }: DealerVisitChecklistProps) => {
  const checklistItems = [
    'Confirm this exact vehicle is still available and ask the dealer to verify its VIN or stock number.',
    condition === 'used'
      ? 'Confirm the odometer, title status, accident history, service records, and warranty.'
      : 'Confirm the exact trim, equipment, and reported MSRP match the listing.',
    'Get itemized out-the-door quotes from at least three dealers for the same vehicle configuration. Ask by phone or in person, and request each quote in writing so you can compare taxes, registration, dealer fees, add-ons, and incentives.',
    'Ask whether the asking price has changed and compare the quote with similar local listings.',
    'Review financing and trade-in offers separately so each price is clear.',
  ];
  const [checkedItems, setCheckedItems] = useState<number[]>([]);
  const listingDetails = priceReference
    ? [
        `Local price reference: ${priceReference.vehicle.year} ${priceReference.vehicle.make} ${priceReference.vehicle.model} ${priceReference.vehicle.trim}`,
        `Dealer: ${priceReference.dealer.name}`,
        `Asking price: ${formatPrice(priceReference.vehicle.price)}`,
        priceReference.vehicle.exteriorColor ? `Exterior: ${priceReference.vehicle.exteriorColor}` : '',
        priceReference.vehicle.mileage !== undefined ? `Mileage: ${priceReference.vehicle.mileage.toLocaleString()} miles` : '',
        priceReference.vehicle.vin ? `VIN: ${priceReference.vehicle.vin}` : '',
        priceReference.vehicle.stockNumber ? `Stock number: ${priceReference.vehicle.stockNumber}` : '',
      ].filter(Boolean)
    : [];
  const heading = `${vehicle.year} ${vehicle.make} ${vehicle.model} dealer visit checklist`;
  const checklistText = [
    heading,
    `Search area: ${location.zipCode ? `ZIP ${location.zipCode}` : location.label}, within ${radiusMiles} miles · ${condition} listings`,
    '',
    ...listingDetails,
    ...(listingDetails.length ? [''] : []),
    ...(pricesByTrim.length
      ? [
          `Local asking prices by trim for ${vehicle.year} ${vehicle.make} ${vehicle.model} (${condition}). These trim totals may include different reported equipment; use the Prices by trim section for feature-matched comparisons:`,
          ...pricesByTrim.map((item) => `${item.trim}: low ${formatPrice(item.minimum)}, median ${formatPrice(item.median)}, high ${formatPrice(item.maximum)}; price distribution ${item.lowerQuarterCount} lower-quarter, ${item.middleHalfCount} middle-half, ${item.upperQuarterCount} upper-quarter listings (${item.listingCount} listings across ${item.dealerCount} dealers; lowest ask at ${item.dealerName})`),
          '',
        ]
      : []),
    'Before you visit:',
    ...checklistItems.map((item, index) => `[${checkedItems.includes(index) ? 'x' : ' '}] ${item}`),
  ].join('\n');
  const subject = encodeURIComponent(heading);
  const body = encodeURIComponent(checklistText);
  const downloadChecklist = () => {
    const url = URL.createObjectURL(new Blob([checklistText], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${vehicle.year}-${vehicle.make}-${vehicle.model}-dealer-checklist.txt`.replace(/[^a-z0-9.-]+/gi, '-');
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className="market-intelligence-modal__visit-checklist" aria-labelledby="market-intelligence-modal-visit-checklist-title">
      <div className="market-intelligence-modal__visit-checklist-heading">
        <div>
          <h4 id="market-intelligence-modal-visit-checklist-title">Dealer visit checklist</h4>
          <p>Check off what you’ve confirmed, then take the list with you.</p>
        </div>
        <div className="market-intelligence-modal__visit-checklist-actions">
          <Button type="button" variant="outline" size="small" onClick={downloadChecklist}>Download text</Button>
          <Button as="a" href={`mailto:?subject=${subject}&body=${body}`} variant="outline" size="small">Email checklist</Button>
        </div>
      </div>
      {priceReference && (
        <p className="market-intelligence-modal__visit-checklist-reference">
          Price reference: <strong>{priceReference.vehicle.year} {priceReference.vehicle.make} {priceReference.vehicle.model} · {priceReference.vehicle.trim}</strong> · {priceReference.dealer.name} · {formatPrice(priceReference.vehicle.price)}
        </p>
      )}
      {pricesByTrim.length > 0 && (
        <section className="market-intelligence-modal__trim-prices" aria-label={`Local asking price range by trim for ${vehicle.year} ${vehicle.make} ${vehicle.model}`}>
          <div>
            <h5>Local price range by trim</h5>
            <p>Ask prices and listing counts by price tier for matching {condition} vehicles within {radiusMiles} miles of {location.zipCode ? `ZIP ${location.zipCode}` : location.label}. These trim totals can mix equipment; <a href="#market-intelligence-trim-prices">compare the same reported feature lists</a> in Prices by trim.</p>
          </div>
          <ul>
            {pricesByTrim.map((item) => (
              <li key={item.trim}>
                <span className="market-intelligence-modal__trim-price-name">
                  <strong>{item.trim}</strong>
                  <small>Lowest ask at {item.dealerName} · {item.listingCount} {item.listingCount === 1 ? 'listing' : 'listings'} · {item.dealerCount} {item.dealerCount === 1 ? 'dealer' : 'dealers'}</small>
                </span>
                <span className="market-intelligence-modal__trim-price-values">
                  <span><small>Low</small><strong>{formatPrice(item.minimum)}</strong></span>
                  <span><small>Median</small><strong>{formatPrice(item.median)}</strong></span>
                  <span><small>High</small><strong>{formatPrice(item.maximum)}</strong></span>
                </span>
                <span className="market-intelligence-modal__trim-price-counts" aria-label={`Price distribution: ${item.lowerQuarterCount} lower quarter, ${item.middleHalfCount} middle half, ${item.upperQuarterCount} upper quarter listings`}>
                  <span><strong>{item.lowerQuarterCount}</strong> lower quarter</span>
                  <span><strong>{item.middleHalfCount}</strong> middle half</span>
                  <span><strong>{item.upperQuarterCount}</strong> upper quarter</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="market-intelligence-modal__trim-prices-note">Counts split listings by sorted asking-price rank: lower 25%, middle 50%, and upper 25%; identical prices at a cutoff can fall in adjacent groups. Asking prices exclude taxes, fees, and incentives.</p>
        </section>
      )}
      <ul>
        {checklistItems.map((item, index) => (
          <li key={item}>
            <label>
              <input
                type="checkbox"
                checked={checkedItems.includes(index)}
                onChange={(event) => setCheckedItems((current) => event.target.checked
                  ? [...current, index]
                  : current.filter((checkedIndex) => checkedIndex !== index))}
              />
              <span>{item}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="market-intelligence-modal__visit-checklist-note">Email opens a draft for you to review; nothing is sent automatically.</p>
    </section>
  );
};

const ConditionToggle = ({
  condition,
  counts,
  onChange,
}: {
  condition: 'new' | 'used';
  counts?: { new: number; used: number };
  onChange?: (condition: 'new' | 'used') => void;
}) => (
  <div className="market-intelligence-modal__condition-toggle ui-segmented-control" role="group" aria-label="Inventory condition">
    <button type="button" aria-pressed={condition === 'new'} onClick={() => onChange?.('new')}>
      New {counts && <span className="market-intelligence-modal__condition-count">({counts.new})</span>}
    </button>
    <button type="button" aria-pressed={condition === 'used'} onClick={() => onChange?.('used')}>
      Used {counts && <span className="market-intelligence-modal__condition-count">({counts.used})</span>}
    </button>
  </div>
);

const BudgetControl = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const existingCap = Number(searchParams.get('maxPrice'));
  const savedBudgetAmount = searchParams.get('budgetAmount');
  const savedBudgetMode = searchParams.get('budgetMode');
  const [mode, setMode] = useState<'monthly' | 'price'>(() => savedBudgetMode === 'monthly' ? 'monthly' : 'price');
  const [amount, setAmount] = useState(() => savedBudgetAmount || (existingCap > 0 ? String(existingCap) : '30000'));
  const [budgetError, setBudgetError] = useState('');
  const [isBudgetPopoverOpen, setIsBudgetPopoverOpen] = useState(false);
  const budgetSummaryRef = useRef<HTMLElement>(null);
  const priceCap = Number.isFinite(existingCap) && existingCap > 0 ? Math.floor(existingCap) : null;
  const formattedAmount = amount ? Number(amount).toLocaleString('en-US') : '';

  useEffect(() => {
    setMode(priceCap && savedBudgetMode === 'monthly' ? 'monthly' : 'price');
    setAmount(priceCap ? savedBudgetAmount || String(priceCap) : '30000');
    setBudgetError('');
  }, [priceCap, savedBudgetAmount, savedBudgetMode]);

  const closeBudgetPopover = () => {
    setIsBudgetPopoverOpen(false);
    window.setTimeout(() => budgetSummaryRef.current?.focus(), 0);
  };

  const applyBudget = () => {
    const entered = Number(amount.replace(/,/g, ''));
    if (!Number.isFinite(entered) || entered <= 0) {
      setBudgetError(mode === 'monthly' ? 'Enter a monthly payment greater than $0.' : 'Enter a vehicle price greater than $0.');
      return;
    }
    setBudgetError('');
    let cap = entered;
    if (mode === 'monthly') {
      const monthlyRate = 0.069 / 12;
      const months = 72;
      const financedAmount = entered * (1 - (1 + monthlyRate) ** -months) / monthlyRate;
      cap = Math.floor((financedAmount / 0.9) / 100) * 100;
    }
    const next = new URLSearchParams(searchParams);
    next.set('maxPrice', String(Math.max(100, Math.floor(cap))));
    next.set('budgetMode', mode);
    next.set('budgetAmount', String(Math.floor(entered)));
    setSearchParams(next, { replace: true });
    closeBudgetPopover();
  };

  const clearBudget = () => {
    const next = new URLSearchParams(searchParams);
    ['maxPrice', 'budgetMode', 'budgetAmount'].forEach((key) => next.delete(key));
    setSearchParams(next, { replace: true });
    setMode('price');
    setAmount('30000');
    setBudgetError('');
    closeBudgetPopover();
  };

  const changeMode = (nextMode: 'monthly' | 'price') => {
    if (nextMode === mode) return;
    if (nextMode === 'price') {
      setAmount(priceCap ? String(priceCap) : '30000');
    } else if (priceCap) {
      const monthlyRate = 0.069 / 12;
      const months = 72;
      const estimatedPayment = priceCap * 0.9 * monthlyRate / (1 - (1 + monthlyRate) ** -months);
      setAmount(savedBudgetMode === 'monthly' && savedBudgetAmount ? savedBudgetAmount : String(Math.round(estimatedPayment)));
    } else {
      setAmount('500');
    }
    setMode(nextMode);
    setBudgetError('');
  };

  return (
    <details
      className="market-intelligence-modal__budget-control"
      open={isBudgetPopoverOpen}
    >
      <summary
        ref={budgetSummaryRef}
        aria-label={priceCap ? `Budget filter, maximum ${formatPrice(priceCap)}` : 'Set a vehicle budget'}
        onClick={(event) => {
          event.preventDefault();
          setIsBudgetPopoverOpen((open) => !open);
        }}
      >
        {priceCap ? `${formatPrice(priceCap)} max` : 'Set Budget'}
      </summary>
      <div className="market-intelligence-modal__budget-popover">
        <strong>Set your budget</strong>
        <div className="market-intelligence-modal__budget-modes ui-segmented-control" role="group" aria-label="Budget type">
          <button type="button" aria-pressed={mode === 'monthly'} onClick={() => changeMode('monthly')}>Monthly payment</button>
          <button type="button" aria-pressed={mode === 'price'} onClick={() => changeMode('price')}>Vehicle price</button>
        </div>
        <label>
          <span>{mode === 'monthly' ? 'Monthly payment' : 'Maximum vehicle price'}</span>
          <div className="market-intelligence-modal__budget-input-wrap">
            <span aria-hidden="true">$</span>
            <input
              type="text"
              pattern="[0-9,]*"
              inputMode="numeric"
              value={formattedAmount}
              aria-invalid={Boolean(budgetError)}
              aria-describedby={budgetError ? 'market-intelligence-budget-error' : undefined}
              onChange={(event) => {
                setAmount(event.target.value.replace(/\D/g, ''));
                if (budgetError) setBudgetError('');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  applyBudget();
                }
              }}
              aria-label={mode === 'monthly' ? 'Monthly payment budget in dollars' : 'Maximum vehicle price in dollars'}
            />
            {mode === 'monthly' && <span>/mo</span>}
          </div>
        </label>
        {budgetError && <p id="market-intelligence-budget-error" className="market-intelligence-modal__budget-error" role="alert">{budgetError}</p>}
        {mode === 'monthly' && <p>Estimated vehicle price uses 6.9% APR, 72 months, and 10% down. Taxes and fees are excluded.</p>}
        <div className="market-intelligence-modal__budget-actions">
          {priceCap && <button type="button" className="market-intelligence-modal__budget-clear" onClick={clearBudget}>Clear</button>}
          <button type="button" className="market-intelligence-modal__budget-apply" onClick={applyBudget}>Apply Budget</button>
        </div>
      </div>
    </details>
  );
};

const VehicleMarketIntelligenceModal = ({
  isOpen,
  onClose,
  vehicle,
  location,
  radiusMiles,
  onLocationChange,
  onRadiusChange,
  liveInventory = null,
  liveInventoryStatus = 'loading',
  onLoadMoreInventory,
  isLoadingMoreInventory,
  requireLiveInventory = false,
  experience = 'unified',
  showConditionToggle = false,
  onConditionChange,
}: VehicleMarketIntelligenceModalProps) => {
  const modalBodyRef = useRef<HTMLDivElement>(null);
  const modalDialogRef = useRef<HTMLDivElement>(null);
  const modalHeaderRef = useRef<HTMLDivElement>(null);
  const headerHeightBeforeCompactRef = useRef<number | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const [isHeaderCompact, setIsHeaderCompact] = useState(false);
  const handleModalBodyScroll = (event: UIEvent<HTMLDivElement>) => {
    const scrollTop = event.currentTarget.scrollTop;
    const nextCompactState = isHeaderCompact ? scrollTop > 32 : scrollTop > 96;
    if (isHeaderCompact === nextCompactState) return;
    headerHeightBeforeCompactRef.current = modalHeaderRef.current?.getBoundingClientRect().height ?? null;
    setIsHeaderCompact(nextCompactState);
  };
  useLayoutEffect(() => {
    const header = modalHeaderRef.current;
    const fromHeight = headerHeightBeforeCompactRef.current;
    headerHeightBeforeCompactRef.current = null;
    if (!header || fromHeight === null || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const toHeight = header.getBoundingClientRect().height;
    if (Math.abs(fromHeight - toHeight) < 1) return;

    const animation = header.animate(
      [{ height: `${fromHeight}px` }, { height: `${toHeight}px` }],
      { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    );
    return () => animation.cancel();
  }, [isHeaderCompact]);
  const handleHubSectionNavigation = (event: MouseEvent<HTMLAnchorElement>) => {
    const body = modalBodyRef.current;
    const targetId = event.currentTarget.hash.slice(1);
    const target = document.getElementById(targetId);
    if (!body || !target) return;

    event.preventDefault();
    const targetTop = target.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
    body.scrollTo({ top: targetTop, behavior: 'smooth' });
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}#${targetId}`);
  };
  useEffect(() => {
    if (!isOpen) setIsHeaderCompact(false);
  }, [isOpen]);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [marketWindow, setMarketWindow] = useState<MarketWindow>('90d');
  const [filteredInventorySummary, setFilteredInventorySummary] = useState<MarketSnapshotFilteredInventorySummary | null>(null);
  const handleFilteredInventorySummaryChange = useCallback((nextSummary: MarketSnapshotFilteredInventorySummary) => {
    setFilteredInventorySummary((currentSummary) => {
      if (currentSummary
        && currentSummary.count === nextSummary.count
        && currentSummary.dealerCount === nextSummary.dealerCount
        && currentSummary.bestPrice === nextSummary.bestPrice
        && currentSummary.medianPrice === nextSummary.medianPrice
        && currentSummary.highestPrice === nextSummary.highestPrice
        && currentSummary.averageDaysOnLot === nextSummary.averageDaysOnLot
        && currentSummary.potentialSavings === nextSummary.potentialSavings
        && currentSummary.isFiltered === nextSummary.isFiltered) {
        return currentSummary;
      }
      return nextSummary;
    });
  }, []);
  useEffect(() => {
    if (!isOpen) return undefined;

    returnFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const previousBodyOverflow = document.body.style.overflow;
    let focusFrame = 0;

    const getFocusableElements = () => {
      const dialog = modalDialogRef.current;
      if (!dialog) return [];
      return Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [contenteditable="true"], [tabindex]:not([tabindex="-1"])'
      )).filter((element) => (
        element.getClientRects().length > 0
        && getComputedStyle(element).visibility !== 'hidden'
        && !element.closest('[aria-hidden="true"]')
      ));
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab') return;

      const dialog = modalDialogRef.current;
      if (!dialog) return;
      const focusableElements = getFocusableElements();
      if (focusableElements.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      const activeElement = document.activeElement;
      if (!dialog.contains(activeElement)) {
        event.preventDefault();
        (event.shiftKey ? lastElement : firstElement).focus();
      } else if (event.shiftKey && activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleEscape);
    focusFrame = window.requestAnimationFrame(() => {
      const closeButton = modalDialogRef.current?.querySelector<HTMLElement>('.market-intelligence-modal__close');
      (closeButton ?? modalDialogRef.current)?.focus({ preventScroll: true });
    });

    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousBodyOverflow;
      document.removeEventListener('keydown', handleEscape);
      if (returnFocusRef.current?.isConnected) {
        returnFocusRef.current.focus({ preventScroll: true });
      }
      returnFocusRef.current = null;
    };
  }, [isOpen]);

  const inventoryForMarket = useMemo<LiveInventoryResponse | null>(() => (
    liveInventoryStatus === 'error' || (requireLiveInventory && liveInventoryStatus === 'loading')
      ? {
          dealers: [],
          fetchedAt: '',
          source: 'autotrader',
          totalResultCount: 0,
          zip: location.zipCode,
          searchRadius: radiusMiles,
        }
      : liveInventory
  ), [liveInventory, liveInventoryStatus, location.zipCode, radiusMiles, requireLiveInventory]);

  const marketData = useMemo(() => {
    const year = parseInt(vehicle.year, 10);
    const localMarket = getVehicleMarketInventory({ vehicle, location, radiusMiles, liveInventory: inventoryForMarket });
    const sameYearUsedMarket = getVehicleMarketInventory({
      vehicle: { ...vehicle, year: String(year), condition: 'used' },
      location,
      radiusMiles,
      liveInventory: inventoryForMarket,
    });
    const sameYearNewMarket = getVehicleMarketInventory({
      vehicle: { ...vehicle, year: String(year), condition: 'new' },
      location,
      radiusMiles,
      liveInventory: inventoryForMarket,
    });
    const comparisonYear = localMarket.condition === 'new' ? year - 1 : Math.max(year, 2026);
    const comparisonCondition = localMarket.condition === 'new' ? 'used' : 'new';
    const comparisonMarket = getVehicleMarketInventory({
      vehicle: { ...vehicle, year: String(comparisonYear), condition: comparisonCondition },
      location,
      radiusMiles,
      liveInventory: inventoryForMarket,
    });
    const comparisonUsesSameSource = localMarket.dataSource === 'sample' || comparisonMarket.dataSource === 'live';

    const bestPriceMatch = localMarket.bestPriceMatch;
    const bestPrice = bestPriceMatch ? { dealer: bestPriceMatch.dealer, vehicle: bestPriceMatch.unit } : undefined;
    const bestValueMatch = localMarket.bestValueMatch;
    const bestValue = bestValueMatch ? { dealer: bestValueMatch.dealer, vehicle: bestValueMatch.unit } : undefined;
    const averageAskingPrice = localMarket.averagePrice;
    const avgDaysOnLot = localMarket.averageDaysOnLot;
    const localInventory = localMarket.inventoryCount;
    const prices = localMarket.matches.map(({ unit }) => unit.price).sort((a, b) => a - b);
    const med = prices.length ? prices[Math.floor((prices.length - 1) / 2)] : averageAskingPrice;
    const qualityMatches = localMarket.matches.filter(({ unit }) =>
      unit.owners === 1 && unit.accidents === 0 && (unit.mileage ?? Infinity) < 30000
    );
    const averageMsrpValues = localMarket.matches
      .map(({ unit }) => unit.msrp)
      .filter((value): value is number => value !== undefined && value > 0);
    const averageMsrp = averageMsrpValues.length
      ? Math.round(averageMsrpValues.reduce((sum, value) => sum + value, 0) / averageMsrpValues.length)
      : undefined;

    const windowDays = marketWindow === '30d' ? 30 : marketWindow === '90d' ? 90 : 365;
    const windowStart = Date.now() - windowDays * 24 * 60 * 60 * 1000;
    const historicalPriceChanges = localMarket.matches.flatMap(({ unit }) => {
      const points = (unit.pricingHistory ?? [])
        .filter((point) => Date.parse(point.date) >= windowStart && Date.parse(point.date) <= Date.now() && point.price > 0)
        .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
      const firstObserved = points[0];
      if (!firstObserved || firstObserved.price === unit.price) return [];
      return [((unit.price - firstObserved.price) / firstObserved.price) * 100];
    });
    const priceTrend = historicalPriceChanges.length
      ? Number((historicalPriceChanges.reduce((sum, value) => sum + value, 0) / historicalPriceChanges.length).toFixed(1))
      : undefined;
    const priceTrendDirection = priceTrend === undefined ? 'unavailable' : getTrendDirection(priceTrend);
    const selectedWindowLabel = windowOptions.find((option) => option.value === marketWindow)?.label ?? '90 days';
    const currentAskingMedian = prices.length % 2 === 0 && prices.length > 1
      ? Math.round((prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2)
      : med;

    const timelineMetrics: TimelineMetric[] = [
      { label: `Asking price movement · ${selectedWindowLabel}`, trend: priceTrendDirection, trendLabel: priceTrend === undefined ? 'Not reported' : `${formatPercent(priceTrend)}`, insight: priceTrend === undefined ? `No dated price history is available for the selected ${selectedWindowLabel.toLowerCase()} window. Current asking prices remain available above.` : `Average change in listed prices across listings with dated price history; this is not transaction-price history.` },
    ];

    const listings = [...localMarket.matches].sort((a, b) => a.unit.price - b.unit.price);
    const conditionCompareHasLiveData = comparisonMarket.dataSource === 'live';
    return {
      bestPrice,
      bestValue,
      averageAskingPrice,
      avgDaysOnLot,
      localInventory,
      conditionCounts: {
        new: sameYearNewMarket.inventoryCount,
        used: sameYearUsedMarket.inventoryCount,
      },
      dealerCount: localMarket.dealerCount,
      feedUpdatedAt: localMarket.fetchedAt,
      condition: localMarket.condition,
      statistics: localMarket.statistics,
      qualityMatchCount: qualityMatches.length,
      averageMsrp,
      priceTrend,
      heroImageUrl: localMarket.matches.find(({ unit }) => unit.imageUrl)?.unit.imageUrl,
      modelYearCounts: [
        { year: year - 2, count: localMarket.statistics.twoYearsAgoCount },
        { year: year - 1, count: localMarket.statistics.previousYearCount },
        { year, count: localMarket.statistics.currentYearCount },
        { year: year + 1, count: localMarket.statistics.followingYearCount },
        { year: year + 2, count: localMarket.statistics.twoYearsAheadCount },
      ],
      conditionComparison: {
        year: comparisonYear,
        condition: comparisonMarket.condition,
        count: conditionCompareHasLiveData ? comparisonMarket.inventoryCount : 0,
        averagePrice: comparisonMarket.averagePrice,
        sourceUnavailable: !comparisonUsesSameSource,
      },
      currentAskingMedian,
      timelineMetrics,
      listings,
      isLive: localMarket.dataSource === 'live',
      sourceNote: localMarket.dataSource === 'live'
        ? `Current Autotrader listings within ${radiusMiles} miles of ${location.label}. Asking prices and availability can change; taxes and fees are not included.`
        : `Sample inventory preview for ${location.label}. Live Autotrader listings are not available in this session. Verify asking prices and availability with the seller.`,
    };
  }, [inventoryForMarket, location, marketWindow, radiusMiles, vehicle]);

  const averageReportedMileage = useMemo(() => {
    const values = marketData.listings.map(({ unit }) => unit.mileage).filter((value): value is number => value !== undefined && value >= 0);
    return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : undefined;
  }, [marketData.listings]);
  const benchmarkRows = useMemo(() => marketData.condition === 'used'
    ? [
        {
          label: 'Average reported mileage',
          value: averageReportedMileage !== undefined ? `${averageReportedMileage.toLocaleString()} mi` : 'Not reported',
          comparison: 'Mileage from the returned used listings; confirm each vehicle’s odometer.'
        },
        {
          label: 'Listings with reported price reductions',
          value: String(marketData.statistics.priceDropCount),
          comparison: 'Confirm the prior price and current offer with the dealer.'
        },
      ]
    : [
        ...(marketData.averageMsrp
          ? [{ label: 'Average reported MSRP', value: formatPrice(marketData.averageMsrp), comparison: 'MSRP reported in local listing records.' }]
          : [{ label: 'Average asking price', value: formatPrice(marketData.averageAskingPrice), comparison: 'Current local listing prices; incentives and fees are separate.' }]),
        ...(marketData.averageMsrp ? [{
          label: 'Average ask vs. average MSRP',
          value: `${marketData.averageAskingPrice >= marketData.averageMsrp ? '+' : '−'}${formatPrice(Math.abs(marketData.averageAskingPrice - marketData.averageMsrp))}`,
          comparison: 'Local averages can reflect a different mix of trims and equipment; incentives and fees are separate.'
        }] : []),
      ], [averageReportedMileage, marketData]);
  const { trimPriceRanges, trimConfigurations } = useMemo(() => {
    const pricesByTrim = new Map<string, {
      trim: string;
      prices: number[];
      dealerIds: Set<string>;
      dealerName: string;
      minimum: number;
      configurationKeys: Set<string>;
      missingFeatureCount: number;
    }>();
    const configurationGroups = new Map<string, {
      key: string;
      trim: string;
      features: string[];
      prices: number[];
      dealerIds: Set<string>;
    }>();
    marketData.listings.forEach(({ dealer, unit }) => {
      if (
        unit.year !== Number(vehicle.year)
        || unit.make.toLowerCase() !== vehicle.make.toLowerCase()
        || unit.model.toLowerCase() !== vehicle.model.toLowerCase()
        || !Number.isFinite(unit.price)
        || unit.price <= 0
      ) return;

      const trim = unit.trim.trim() || 'Trim not reported';
      const key = trim.toLowerCase();
      const current = pricesByTrim.get(key) ?? {
        trim,
        prices: [],
        dealerIds: new Set<string>(),
        dealerName: dealer.name,
        minimum: unit.price,
        configurationKeys: new Set<string>(),
        missingFeatureCount: 0,
      };
      current.prices.push(unit.price);
      current.dealerIds.add(dealer.id);
      if (unit.price < current.minimum) {
        current.minimum = unit.price;
        current.dealerName = dealer.name;
      }

      const reportedFeatures = new Map<string, string>();
      unit.vehicleFeatures?.forEach(({ items }) => items.forEach((item) => {
        const label = item.trim().replace(/\s+/g, ' ');
        const normalized = label.normalize('NFKC').toLocaleLowerCase();
        if (normalized) reportedFeatures.set(normalized, label);
      }));
      const canonicalFeatures = [...reportedFeatures.entries()].sort(([left], [right]) => left.localeCompare(right));
      if (canonicalFeatures.length === 0) {
        current.missingFeatureCount += 1;
      } else {
        const signature = JSON.stringify([key, canonicalFeatures.map(([normalized]) => normalized)]);
        const configuration = configurationGroups.get(signature) ?? {
          key: signature,
          trim,
          features: canonicalFeatures.map(([, label]) => label),
          prices: [],
          dealerIds: new Set<string>(),
        };
        configuration.prices.push(unit.price);
        configuration.dealerIds.add(dealer.id);
        configurationGroups.set(signature, configuration);
        current.configurationKeys.add(signature);
      }
      pricesByTrim.set(key, current);
    });

    const getMedian = (values: number[]) => {
      const middle = Math.floor(values.length / 2);
      return values.length % 2 === 0
        ? Math.round((values[middle - 1] + values[middle]) / 2)
        : values[middle];
    };
    const trimConfigurations: TrimConfigurationRange[] = [...configurationGroups.values()]
      .map(({ key, trim, features, prices, dealerIds }) => {
        const orderedPrices = [...prices].sort((a, b) => a - b);
        return {
          key,
          trim,
          features,
          minimum: orderedPrices[0],
          median: getMedian(orderedPrices),
          maximum: orderedPrices[orderedPrices.length - 1],
          listingCount: orderedPrices.length,
          dealerCount: dealerIds.size,
        };
      })
      .sort((left, right) => right.listingCount - left.listingCount || left.trim.localeCompare(right.trim));

    const trimPriceRanges: TrimPriceRange[] = [...pricesByTrim.values()]
      .map(({ trim, prices, dealerIds, dealerName, configurationKeys, missingFeatureCount }) => {
        const orderedPrices = [...prices].sort((a, b) => a - b);
        const median = getMedian(orderedPrices);
        const lowerQuarterCount = Math.ceil(orderedPrices.length * 0.25);
        const upperQuarterCount = Math.min(lowerQuarterCount, orderedPrices.length - lowerQuarterCount);
        return {
          trim,
          minimum: orderedPrices[0],
          median,
          maximum: orderedPrices[orderedPrices.length - 1],
          listingCount: orderedPrices.length,
          dealerCount: dealerIds.size,
          dealerName,
          lowerQuarterCount,
          middleHalfCount: orderedPrices.length - lowerQuarterCount - upperQuarterCount,
          upperQuarterCount,
          configurationCount: configurationKeys.size,
          missingFeatureCount,
        };
      })
      .sort((left, right) => right.listingCount - left.listingCount || left.trim.localeCompare(right.trim));
    return { trimPriceRanges, trimConfigurations };
  }, [marketData.listings, vehicle.make, vehicle.model, vehicle.year]);
  const bestPricesByTrim = marketData.isLive ? trimPriceRanges : [];
  const conditionToggleCounts = liveInventoryStatus === 'loading' || liveInventoryStatus === 'error'
    ? undefined
    : marketData.conditionCounts;
  const hasFilteredInventorySummary = filteredInventorySummary?.isFiltered === true;
  const headerListingCount = hasFilteredInventorySummary
    ? filteredInventorySummary.count
    : marketData.localInventory;
  const headerDealerCount = hasFilteredInventorySummary
    ? filteredInventorySummary.dealerCount
    : marketData.dealerCount;
  const headerLowPrice = hasFilteredInventorySummary
    ? filteredInventorySummary.bestPrice
    : marketData.statistics.lowPrice ?? null;
  const headerMedianPrice = hasFilteredInventorySummary
    ? filteredInventorySummary.medianPrice
    : marketData.currentAskingMedian;
  const headerHighPrice = hasFilteredInventorySummary
    ? filteredInventorySummary.highestPrice
    : marketData.statistics.highPrice ?? null;
  const headerAverageDaysOnLot = hasFilteredInventorySummary
    ? filteredInventorySummary.averageDaysOnLot
    : marketData.avgDaysOnLot > 0 ? marketData.avgDaysOnLot : null;
  const nextRadiusMiles = ([10, 25, 50, 75] as const).find((radius) => radius > radiusMiles);
  if (!isOpen) return null;

  if (!marketData.bestPrice) {
    return createPortal(
      <div className="market-intelligence-modal__overlay" onClick={onClose}>
        <div
          className="market-intelligence-modal"
          ref={modalDialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="market-intelligence-modal-title"
          tabIndex={-1}
          onClick={(event) => event.stopPropagation()}
        >
          <div ref={modalHeaderRef} className={`market-intelligence-modal__header${isHeaderCompact ? ' market-intelligence-modal__header--compact' : ''}`}>
            <div className="market-intelligence-modal__header-main container">
              <div className="market-intelligence-modal__header-topline">
                <p className="market-intelligence-modal__eyebrow">The local buyer’s guide · {location.label}</p>
                {experience === 'unified' && <BudgetControl />}
                {showConditionToggle && (
                  <ConditionToggle condition={vehicle.condition === 'used' ? 'used' : 'new'} counts={conditionToggleCounts} onChange={onConditionChange} />
                )}
              </div>
              <div className="market-intelligence-modal__hero-copy">
                <h2 id="market-intelligence-modal-title" className="market-intelligence-modal__title">
                  {vehicle.year} {vehicle.make} {vehicle.model}
                </h2>
                <p className="market-intelligence-modal__header-status">
              {liveInventoryStatus === 'loading'
                ? 'Searching local inventory'
                : liveInventoryStatus === 'error'
                  ? 'Local inventory unavailable'
                  : 'Local market results'}
                </p>
              </div>
              <button className="market-intelligence-modal__close" onClick={onClose} aria-label="Close market intelligence">
                <X size={20} />
              </button>
            </div>
          </div>
          <div className="market-intelligence-modal__body" ref={modalBodyRef} onScroll={handleModalBodyScroll}>
            {liveInventoryStatus === 'ready' && marketData.localInventory === 0 && (
              <section className="market-intelligence-modal__empty-state container" role="status" aria-live="polite">
                <div>
                  <h3>No {marketData.condition} {vehicle.year} {vehicle.make} {vehicle.model} listings found in this area.</h3>
                  <p>Try a wider search radius or switch conditions to see other local inventory.</p>
                </div>
                <div className="market-intelligence-modal__empty-actions">
                  {nextRadiusMiles !== undefined && (
                    <Button variant="outline" size="small" onClick={() => onRadiusChange(nextRadiusMiles)}>
                      Search within {nextRadiusMiles} miles
                    </Button>
                  )}
                  {showConditionToggle && onConditionChange && (
                    <Button
                      variant="primary"
                      size="small"
                      onClick={() => onConditionChange(marketData.condition === 'new' ? 'used' : 'new')}
                    >
                      Switch to {marketData.condition === 'new' ? 'used' : 'new'} listings
                    </Button>
                  )}
                </div>
              </section>
            )}
            <MarketIntelligenceSnapshot
              vehicle={vehicle}
              location={location}
              radiusMiles={radiusMiles}
              liveInventory={inventoryForMarket}
              liveInventoryStatus={liveInventoryStatus}
              onLoadMoreInventory={onLoadMoreInventory}
              isLoadingMoreInventory={isLoadingMoreInventory}
              onLocationChange={onLocationChange}
              onRadiusChange={onRadiusChange}
              onSeeLocalInventory={() => undefined}
              showLocalComparison
              variant="modal"
              idPrefix="market-intelligence-modal-local-signals"
              experience={experience}
            />
            {liveInventoryStatus !== 'ready' && (
              <p className="market-intelligence-modal__source-note container" role="status" aria-live="polite">
                {liveInventoryStatus === 'loading'
                  ? 'Searching Autotrader for listings near this ZIP code…'
                  : `Live listings could not be loaded near ZIP ${location.zipCode ?? ''}. Change the ZIP code or radius to search again.`}
              </p>
            )}
          </div>
        </div>
      </div>,
      document.body
    );
  }

  const guidancePriceReference = marketData.bestValue ?? marketData.bestPrice;

  return createPortal(
    <div
      className="market-intelligence-modal__overlay"
      onClick={onClose}
    >
      <div
        className="market-intelligence-modal"
        ref={modalDialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="market-intelligence-modal-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div ref={modalHeaderRef} className={`market-intelligence-modal__header${isHeaderCompact ? ' market-intelligence-modal__header--compact' : ''}`}>
          <div className="market-intelligence-modal__header-main container">
            <div className="market-intelligence-modal__header-topline">
              <p className="market-intelligence-modal__eyebrow">The local buyer’s guide · {location.label}</p>
              {experience === 'unified' && <BudgetControl />}
              {showConditionToggle && (
                <ConditionToggle condition={vehicle.condition === 'used' ? 'used' : 'new'} counts={conditionToggleCounts} onChange={onConditionChange} />
              )}
            </div>
            <div className="market-intelligence-modal__hero-copy">
              <h2 id="market-intelligence-modal-title" className="market-intelligence-modal__title">
                {vehicle.year} {vehicle.make} {vehicle.model}
              </h2>
            </div>
            <div className="market-intelligence-modal__vehicle-rating" aria-label={`Car and Driver rating ${vehicle.staffRating} out of 10`}>
              <span className="market-intelligence-modal__vehicle-rating-label"><BadgeCheck size={14} aria-hidden="true" /> C/D rating</span>
              <span className="market-intelligence-modal__vehicle-rating-divider" aria-hidden="true" />
              <strong><span>{vehicle.staffRating}</span><small>/10</small></strong>
            </div>
          <button
            className="market-intelligence-modal__close"
            onClick={onClose}
            aria-label="Close market intelligence"
          >
            <X size={20} />
          </button>
          </div>
          <div className="market-intelligence-modal__header-context container">
            <div className="market-intelligence-modal__market-summary" aria-label={`Local market summary for ${marketData.condition} vehicles`}>
              <div className="market-intelligence-modal__market-summary-meta">
                <p className="market-intelligence-modal__header-status">
                  {marketData.isLive
                    ? `${headerListingCount} matching ${marketData.condition} listings · ${headerDealerCount} dealers${marketData.feedUpdatedAt ? ` · Updated ${new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(marketData.feedUpdatedAt))}` : ''}`
                    : `${headerListingCount} sample ${marketData.condition} listings · ${headerDealerCount} dealers`}
                </p>
                <details className="market-intelligence-modal__source-disclosure">
                  <summary aria-label="About local listing data"><Info size={14} aria-hidden="true" /></summary>
                  <p>{marketData.sourceNote}</p>
                </details>
              </div>
              <div className="market-intelligence-modal__market-summary-metrics">
                <div>
                  <span>Lowest asking price</span>
                  <strong>{headerLowPrice !== null ? formatPrice(headerLowPrice) : '—'}</strong>
                </div>
                <div>
                  <span>Median asking price</span>
                  <strong>{headerListingCount > 0 && headerMedianPrice !== null ? formatPrice(headerMedianPrice) : '—'}</strong>
                </div>
                <div>
                  <span>Highest asking price</span>
                  <strong>{headerHighPrice !== null ? formatPrice(headerHighPrice) : '—'}</strong>
                </div>
                <div>
                  <span>Average days on lot</span>
                  <strong>{headerAverageDaysOnLot !== null ? `${headerAverageDaysOnLot} days` : 'Not reported'}</strong>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="market-intelligence-modal__body" ref={modalBodyRef} onScroll={handleModalBodyScroll}>
          <MarketIntelligenceSnapshot
            vehicle={vehicle}
            location={location}
            radiusMiles={radiusMiles}
            liveInventory={inventoryForMarket}
            liveInventoryStatus={liveInventoryStatus}
            onLoadMoreInventory={onLoadMoreInventory}
            isLoadingMoreInventory={isLoadingMoreInventory}
            onLocationChange={onLocationChange}
            onRadiusChange={onRadiusChange}
            onSeeLocalInventory={() => document.getElementById('market-intelligence-modal-local-signals-local-matches')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
            showLocalComparison
            variant="modal"
            idPrefix="market-intelligence-modal-local-signals"
            experience={experience}
            onFilteredInventorySummaryChange={handleFilteredInventorySummaryChange}
          />

          <nav className="market-intelligence-modal__section-nav container" aria-label="Hub sections">
            <a href="#market-intelligence-modal-local-signals-local-matches" onClick={handleHubSectionNavigation}>Inventory</a>
            <a href="#market-intelligence-price-context" onClick={handleHubSectionNavigation}>Price context</a>
            <a href="#market-intelligence-similar-models" onClick={handleHubSectionNavigation}>Similar models</a>
            <a href="#market-intelligence-modal-local-signals-inventory-chart" onClick={handleHubSectionNavigation}>Price comparison</a>
            <a href="#market-intelligence-market-movement" onClick={handleHubSectionNavigation}>Market movement</a>
            <a href="#market-intelligence-guidance" onClick={handleHubSectionNavigation}>Buyer guidance</a>
            <a href="#market-intelligence-trim-prices" onClick={handleHubSectionNavigation}>Prices by trim</a>
          </nav>

          <div className="market-intelligence-modal__more-details container">
            <div className="market-intelligence-modal__more-details-body">
          <section className="market-intelligence-modal__section" id="market-intelligence-price-context">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Price context · {marketData.condition}</p>
                <h3 className="market-intelligence-modal__section-title">A local baseline for asking prices.</h3>
                <p className="market-intelligence-modal__source-note">
                  {hasFilteredInventorySummary
                    ? 'This average uses all local listings before filters; the summary above reflects your filtered results.'
                    : 'The average complements the median above; individual listings vary by trim and equipment.'}
                </p>
              </div>
            </div>
            <article className="market-intelligence-modal__intelligence-card">
              <div>
                <Badge variant="primary">Asking-price snapshot</Badge>
                <p className="market-intelligence-modal__intelligence-copy">Use this average as a broad reference, not a target offer.</p>
                <p className="market-intelligence-modal__intelligence-method">
                  Calculated by averaging current {marketData.condition} {vehicle.year} {vehicle.make} {vehicle.model} listings within {radiusMiles} miles of {location.label}, before your inventory filters. These are asking prices, not completed sale prices; incentives and fees are separate.
                </p>
              </div>
              <dl className="market-intelligence-modal__intelligence-metrics">
                <div>
                  <dt>Average asking price</dt>
                  <dd>{formatPrice(marketData.averageAskingPrice)}</dd>
                </div>
              </dl>
            </article>
          </section>

          <SimilarLocalModels
            vehicle={vehicle}
            location={location}
            radiusMiles={radiusMiles}
            condition={marketData.condition}
            currentMedian={marketData.isLive && marketData.localInventory > 0 ? marketData.currentAskingMedian : null}
          />

          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">{marketData.condition === 'used' ? 'Used vehicle benchmark' : 'New vehicle benchmark'}</p>
                <h3 className="market-intelligence-modal__section-title">A quick read on the current local prices.</h3>
                <p className="market-intelligence-modal__source-note">
                  {hasFilteredInventorySummary
                    ? 'These averages use all local listings before filters; incentives, mileage, and equipment can affect comparisons.'
                    : marketData.condition === 'used'
                      ? 'Read mileage and reported history alongside price; a lower ask may reflect a different vehicle.'
                      : 'Reported MSRP gives each listing a reference point; dealer incentives can change the final cost.'}
                </p>
              </div>
            </div>
            <div className="market-intelligence-modal__split">
              <div className="market-intelligence-modal__ladder">
                {benchmarkRows.map((row) => (
                  <div
                    key={row.label}
                    className="market-intelligence-modal__ladder-row"
                  >
                    <div className="market-intelligence-modal__ladder-copy">
                      <strong>{row.label}</strong>
                      <span>{row.comparison}</span>
                    </div>
                    <strong className="market-intelligence-modal__ladder-value">{row.value}</strong>
                  </div>
                ))}
              </div>
              <p className="market-intelligence-modal__source-note">
                {marketData.condition === 'used'
                  ? 'Compare mileage and reported history before weighing the median asking price.'
                  : 'Use the chart above to compare each asking price with that vehicle’s reported MSRP; market averages can hide trim differences.'}
              </p>
            </div>
          </section>

          <section className="market-intelligence-modal__section" id="market-intelligence-market-movement">
            <div className="market-intelligence-modal__section-head market-intelligence-modal__section-head--controls">
              <div>
                <p className="market-intelligence-modal__section-kicker">Market movement</p>
                <h3 className="market-intelligence-modal__section-title">Signals to keep in view.</h3>
                <p className="market-intelligence-modal__source-note">
                  Current Autotrader listings and dated listing price changes. The feed does not include historical inventory or transaction prices.
                </p>
              </div>
              <Tabs
                items={marketWindowTabs}
                value={marketWindow}
                onChange={setMarketWindow}
                variant="pills"
                fullWidth={false}
                ariaLabel="Market scenario window"
              />
            </div>
            <div className="market-intelligence-modal__timeline-grid">
              {marketData.timelineMetrics.filter((metric) => metric.label.startsWith('Asking price movement')).map((metric) => (
                metric.trend === 'unavailable' ? (
                  <p key={metric.label} className="market-intelligence-modal__timeline-empty" role="status">{metric.insight}</p>
                ) : (
                  <article key={metric.label} className="market-intelligence-modal__timeline-card">
                    <div className="market-intelligence-modal__timeline-head">
                      <strong>{metric.label}</strong>
                      <Badge variant={metric.trend === 'up' ? 'success' : metric.trend === 'down' ? 'info' : 'neutral'}>
                        {metric.trendLabel ?? (metric.trend === 'up' ? 'Rising' : metric.trend === 'down' ? 'Falling' : metric.trend === 'flat' ? 'Flat' : 'Not reported')}
                      </Badge>
                    </div>
                    <p>{metric.insight}</p>
                  </article>
                )
              ))}
            </div>
          </section>

          <section className="market-intelligence-modal__section market-intelligence-modal__section--expert-tip" id="market-intelligence-guidance">
            <div className="market-intelligence-modal__section-head">
              <div>
                <div className="market-intelligence-modal__expert-tip-header">
                  <BadgeCheck size={24} aria-hidden="true" />
                  <p>C/D Expert Tip:</p>
                </div>
                <h3 className="market-intelligence-modal__section-title">Walk in with a plan, not just a price.</h3>
              </div>
            </div>
            <div className="market-intelligence-modal__strategy-grid">
              <article className="market-intelligence-modal__strategy-card">
                <strong>{marketData.bestValue ? 'Start with a value-ranked listing' : 'Start with a price reference'}</strong>
                <p>{marketData.bestValue
                  ? <>{marketData.bestValue.dealer.name} has a listing that ranks well against comparable local vehicles and reported condition details at <strong className="market-intelligence-modal__data-point">{formatPrice(marketData.bestValue.vehicle.price)}</strong>. Confirm its trim, equipment, condition, and availability.</>
                  : <>{marketData.bestPrice.dealer.name} has the lowest current asking price at <strong className="market-intelligence-modal__data-point">{formatPrice(marketData.bestPrice.vehicle.price)}</strong>. There is not enough detail to rank a best value, so use this as a price reference and confirm trim, equipment, condition, and availability.</>}</p>
              </article>
              <article className="market-intelligence-modal__strategy-card">
                <strong>Ask for the out-the-door total</strong>
                <p>Request an itemized quote, then compare taxes, dealer fees, incentives, financing, and equipment with similar vehicles.</p>
              </article>
            </div>
            <div className="market-intelligence-modal__toolkit">
              <div className="market-intelligence-modal__toolkit-heading">
                <strong>Questions to take to the dealer</strong>
                <span>Use the live listing details to keep the conversation specific.</span>
              </div>
              <div className="market-intelligence-modal__toolkit-notes">
                <article>
                  <h4>Ask about this listing</h4>
                  <p>Ask how long this specific vehicle has been listed and whether its asking price has changed. Time listed can start a conversation, but does not guarantee a discount.</p>
                </article>
                <article>
                  <h4>Set a price reference</h4>
                  <p>“I’m comparing similar local listings, including one currently asking <strong className="market-intelligence-modal__data-point">{formatPrice(guidancePriceReference.vehicle.price)}</strong>. Can you provide your best itemized out-the-door price?”</p>
                </article>
                <article>
                  <h4>Verify before you visit</h4>
                  <p>Confirm the vehicle is still available, then compare trim, equipment, taxes, dealer fees, incentives, and financing in writing.</p>
                </article>
              </div>
              <DealerVisitChecklist
                vehicle={vehicle}
                condition={marketData.condition}
                location={location}
                radiusMiles={radiusMiles}
                priceReference={guidancePriceReference}
                pricesByTrim={bestPricesByTrim}
              />
            </div>
          </section>

          {marketData.condition === 'used' && <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Used vehicle history</p>
                <h3 className="market-intelligence-modal__section-title">Find listings with stronger reported history.</h3>
                <p className="market-intelligence-modal__source-note">Use this as a first-pass filter; verify the VIN history, service records, and warranty.</p>
              </div>
            </div>
            <div className="market-intelligence-modal__quality-grid">
              <article>
                <span>One owner, no reported accidents, under 30,000 miles</span>
                <strong>{marketData.qualityMatchCount} of {marketData.localInventory}</strong>
                <p>{marketData.isLive ? 'Current Autotrader listings' : 'Sample listings'} meet these reported filters.</p>
              </article>
            </div>
          </section>}

          {marketData.modelYearCounts.some(({ year, count }) => year !== Number(vehicle.year) && count > 0) && (
          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Widen the search, not the guesswork</p>
                <h3 className="market-intelligence-modal__section-title">The buying equation changes by year and condition.</h3>
                <p className="market-intelligence-modal__source-note">
                  Nearby year counts include new and used listings. {vehicle.year} reflects the selected {marketData.condition} search.
                </p>
              </div>
            </div>
            <div className="market-intelligence-modal__year-grid" aria-label="Nearby model year inventory">
              {marketData.modelYearCounts.map(({ year, count }) => (
                <article key={year} aria-current={year === parseInt(vehicle.year, 10) ? 'true' : undefined}>
                  <strong>{year}</strong>
                  <span>{count} nearby</span>
                </article>
              ))}
            </div>
            <div className="market-intelligence-modal__condition-grid">
              <article>
                <span>{marketData.conditionComparison.year} · {marketData.conditionComparison.condition} · comparison</span>
                <strong>{marketData.conditionComparison.sourceUnavailable ? 'Live data unavailable' : marketData.conditionComparison.count ? formatPrice(marketData.conditionComparison.averagePrice) : 'No local listings'}</strong>
                <p>{marketData.conditionComparison.sourceUnavailable ? `The live feed did not return ${marketData.conditionComparison.condition} listings for this area.` : `${marketData.conditionComparison.count} vehicles in the same area. Compare warranty, financing, taxes, fees, and total cost before choosing.`}</p>
              </article>
            </div>
          </section>
          )}

          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Behind the numbers</p>
                <h3 className="market-intelligence-modal__section-title">Useful guidance. Clear limits.</h3>
              </div>
            </div>
            <div className="market-intelligence-modal__method-grid">
              <article>
                <strong>What this market covers</strong>
                <p>Compares {vehicle.year} {marketData.condition} listings within {radiusMiles} miles of {location.label}. It reflects current asking prices, not completed sales.</p>
              </article>
              <article>
                <strong>How to read the signals</strong>
                <p>Typical-price signals compare similar local listings. A lower ask can still reflect a different trim, equipment, or vehicle history.</p>
              </article>
            </div>
          </section>

          <TrimPriceByTrim
            vehicle={vehicle}
            locationLabel={location.label}
            radiusMiles={radiusMiles}
            condition={marketData.condition}
            isLive={marketData.isLive}
            ranges={trimPriceRanges}
            configurations={trimConfigurations}
          />
            </div>
          </div>
        </div>

        <div className="market-intelligence-modal__footer">
          <div className="market-intelligence-modal__footer-inner container">
          <div className="market-intelligence-modal__footer-summary">
            <div>
              <span>
                {filteredInventorySummary?.isFiltered
                  ? filteredInventorySummary.count === 0
                    ? 'Filtered inventory'
                    : `Best price in ${filteredInventorySummary.count} filtered listings`
                  : 'Lowest current ask'}
              </span>
              <strong>
                {filteredInventorySummary?.isFiltered
                  ? filteredInventorySummary.bestPrice === null ? 'No cars match' : formatPrice(filteredInventorySummary.bestPrice)
                  : formatPrice(marketData.bestPrice.vehicle.price)}
              </strong>
            </div>
            <div>
              <span>{filteredInventorySummary?.isFiltered ? 'Price gap vs. filtered average ask' : 'Price gap vs. average ask'}</span>
              <strong>
                {filteredInventorySummary?.isFiltered
                  ? filteredInventorySummary.potentialSavings === null ? '—' : formatPrice(filteredInventorySummary.potentialSavings)
                  : formatPrice(Math.max(0, marketData.averageAskingPrice - marketData.bestPrice.vehicle.price))}
              </strong>
            </div>
          </div>
          <div className="market-intelligence-modal__footer-actions">
            <Link className="market-intelligence-modal__methodology-link" to={`/${vehicle.slug}/local-market-hub/how-it-works`}>
              How the Local Market Hub works
            </Link>
            <Button
              as="a"
              href={getAutotraderResultsUrl(vehicle, location, radiusMiles, marketData.condition)}
              target="_blank"
              rel="noopener noreferrer"
              size="small"
            >
              View Autotrader Listings
            </Button>
          </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default VehicleMarketIntelligenceModal;
