import { useState, useRef, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { 
  Send, 
  Sparkles, 
  Car,
  X, 
  MessageCircle,
  ChevronRight,
  Fuel,
  Users,
  DollarSign,
  Gauge,
  Loader2,
  ThumbsUp,
  ThumbsDown,
  RotateCcw,
  Maximize2,
  Minimize2,
  MapPin,
} from 'lucide-react';
import { vehicleDatabase } from '../../data/vehicles';
import type { Vehicle } from '../../types/vehicle';
import { fetchLiveInventoryForVehicle, type LiveInventoryDealer, type LiveInventoryResponse, type LiveInventoryVehicle } from '../../services/liveInventoryService';
import { fetchGeminiCarFinderReply } from '../../services/geminiChatService';
import { OptimizedImage } from '../OptimizedImage';
import './CarFinderChat.css';

interface CarFinderChatProps {
  /** Callback when user selects a vehicle */
  onVehicleSelect?: (vehicle: Vehicle) => void;
  /** Initial open state */
  defaultOpen?: boolean;
  /** Floating mode (bottom-right corner) */
  floating?: boolean;
  /** Position for floating mode */
  position?: 'bottom-right' | 'bottom-left';
  /** Vehicle associated with the current single-vehicle page, when unambiguous. */
  contextVehicle?: Pick<Vehicle, 'year' | 'make' | 'model' | 'bodyStyle' | 'fuelType' | 'priceMin' | 'priceMax'>;
  /** Search context supplied by the local-market Hub. */
  marketContext?: { zipCode: string; radius: number; condition: 'new' | 'used' };
  /** Keep the floating chat above the Hub modal layer. */
  aboveModal?: boolean;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  vehicles?: Vehicle[];
  listings?: AutotraderChatListing[];
  hubContextListings?: AutotraderChatListing[];
  timestamp: Date;
  feedback?: 'positive' | 'negative';
  responseSource?: 'gemini' | 'catalog';
}

interface AutotraderChatListing {
  vehicle: LiveInventoryVehicle;
  dealer: LiveInventoryDealer;
  matchReasons: string[];
  source?: LiveInventoryResponse['source'];
}

interface ConversationContext {
  budget?: { min: number; max: number };
  bodyStyles?: string[];
  fuelTypes?: string[];
  seatingCapacity?: number;
  features?: string[];
  priorities?: string[];
  makes?: string[];
  vehicleFocus?: {
    year: number;
    make: string;
    model: string;
    bodyStyle?: string;
    priceMin?: number;
    priceMax?: number;
  };
  zipCode?: string;
}

type ResultMode = 'autotrader' | 'editorial';

const DEFAULT_CHAT_ZIP = '33101';

const formatChatMessageHtml = (content: string): string => content
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')
  .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
  .replace(/\n/g, '<br />');

// Suggested prompts for users
const suggestedPrompts = [
  "Find me a family SUV under $45,000",
  "What's the best electric car for commuting?",
  "I need a truck for towing",
  "Show me fuel-efficient sedans",
  "What sports cars are under $60,000?",
];

// Parse user intent and extract preferences
const parseUserIntent = (message: string): Partial<ConversationContext> => {
  const context: Partial<ConversationContext> = {};
  const lowerMessage = message.toLowerCase();
  
  // Budget extraction
  const budgetMatch = lowerMessage.match(/(?:under|below|less than|max|budget|around)\s*\$?([\d,]+)(?:k|000)?/i);
  if (budgetMatch) {
    const amount = parseInt(budgetMatch[1].replace(/,/g, ''));
    const budget = amount < 1000 ? amount * 1000 : amount;
    context.budget = { min: 0, max: budget };
  }
  
  const budgetRangeMatch = lowerMessage.match(/\$?([\d,]+)(?:k|000)?\s*(?:to|-)\s*\$?([\d,]+)(?:k|000)?/i);
  if (budgetRangeMatch) {
    let min = parseInt(budgetRangeMatch[1].replace(/,/g, ''));
    let max = parseInt(budgetRangeMatch[2].replace(/,/g, ''));
    min = min < 1000 ? min * 1000 : min;
    max = max < 1000 ? max * 1000 : max;
    context.budget = { min, max };
  }
  
  // Body style extraction
  const bodyStyles: string[] = [];
  if (/suv|crossover/i.test(lowerMessage)) bodyStyles.push('SUV');
  if (/sedan/i.test(lowerMessage)) bodyStyles.push('Sedan');
  if (/truck|pickup/i.test(lowerMessage)) bodyStyles.push('Truck');
  if (/coupe/i.test(lowerMessage)) bodyStyles.push('Coupe');
  if (/hatchback/i.test(lowerMessage)) bodyStyles.push('Hatchback');
  if (/convertible/i.test(lowerMessage)) bodyStyles.push('Convertible');
  if (/wagon/i.test(lowerMessage)) bodyStyles.push('Wagon');
  if (/sports?\s*car/i.test(lowerMessage)) bodyStyles.push('Coupe', 'Convertible');
  if (bodyStyles.length > 0) context.bodyStyles = bodyStyles;
  
  // Fuel type extraction
  const fuelTypes: string[] = [];
  if (/electric|ev\b|battery/i.test(lowerMessage)) fuelTypes.push('Electric');
  if (/hybrid|phev/i.test(lowerMessage)) fuelTypes.push('Hybrid', 'Plug-in Hybrid');
  if (/gas|gasoline|petrol/i.test(lowerMessage)) fuelTypes.push('Gasoline');
  if (/diesel/i.test(lowerMessage)) fuelTypes.push('Diesel');
  if (/fuel.?efficient|good\s*mpg|great\s*mpg/i.test(lowerMessage)) {
    context.priorities = [...(context.priorities || []), 'fuel-efficiency'];
  }
  if (fuelTypes.length > 0) context.fuelTypes = fuelTypes;
  
  // Seating capacity
  if (/family|kids|children/i.test(lowerMessage)) {
    context.seatingCapacity = 5;
    context.priorities = [...(context.priorities || []), 'family-friendly'];
  }
  if (/7.?seat|third.?row|3rd.?row/i.test(lowerMessage)) {
    context.seatingCapacity = 7;
  }
  
  // Features and priorities
  const features: string[] = [];
  if (/tow|towing|haul/i.test(lowerMessage)) features.push('towing');
  if (/commut/i.test(lowerMessage)) features.push('commuting');
  if (/luxury|premium/i.test(lowerMessage)) features.push('luxury');
  if (/reliable|reliability/i.test(lowerMessage)) features.push('reliability');
  if (/fast|speed|performance|powerful/i.test(lowerMessage)) features.push('performance');
  if (/safe|safety/i.test(lowerMessage)) features.push('safety');
  if (/awd|all.?wheel|4x4|4wd/i.test(lowerMessage)) features.push('AWD');
  if (features.length > 0) context.features = features;
  
  // Make extraction
  const makes: string[] = [];
  const isExploringAlternatives = /similar|alternative|compare|other options|different/i.test(lowerMessage);
  const knownMakes = ['Toyota', 'Honda', 'Ford', 'Chevrolet', 'BMW', 'Mercedes', 'Audi', 'Lexus', 'Mazda', 'Hyundai', 'Kia', 'Subaru', 'Volkswagen', 'Nissan', 'Jeep', 'Ram', 'Tesla', 'Porsche', 'Volvo', 'Acura'];
  knownMakes.forEach(make => {
    if (lowerMessage.includes(make.toLowerCase())) {
      makes.push(make);
    }
  });
  if (makes.length > 0 && !isExploringAlternatives) context.makes = makes;

  const mentionedVehicle = vehicleDatabase.find(vehicle =>
    lowerMessage.includes(vehicle.make.toLowerCase()) && lowerMessage.includes(vehicle.model.toLowerCase())
  );
  if (mentionedVehicle) {
    context.vehicleFocus = {
      year: Number(mentionedVehicle.year),
      make: mentionedVehicle.make,
      model: mentionedVehicle.model,
      bodyStyle: mentionedVehicle.bodyStyle,
      priceMin: mentionedVehicle.priceMin,
      priceMax: mentionedVehicle.priceMax,
    };
  }

  const zipMatch = lowerMessage.match(/\b(?:zip(?:\s+code)?\s*(?:is\s*)?[:#]?\s*|near(?:by)?\s+|in\s+)(\d{5})\b/i)
    ?? lowerMessage.trim().match(/^(\d{5})$/);
  if (zipMatch) context.zipCode = zipMatch[1];
  
  return context;
};

const fetchAutotraderListings = async (
  vehicles: Vehicle[],
  zipCode: string,
  radius = 25,
  condition?: 'new' | 'used',
  vehicleFocus?: ConversationContext['vehicleFocus'],
  hubVehicle?: Vehicle,
  preferences: ConversationContext = {},
): Promise<{ listings: AutotraderChatListing[]; hubContextListings: AutotraderChatListing[]; hadErrors: boolean }> => {
  // Keep the active Hub model available as context, but do not treat it as a
  // preference match unless the returned vehicle satisfies the shopper's filters.
  const candidates = Array.from(new Map(
    [hubVehicle, ...vehicles].filter((vehicle): vehicle is Vehicle => Boolean(vehicle))
      .map(vehicle => [`${vehicle.year}-${vehicle.make}-${vehicle.model}`.toLowerCase(), vehicle]),
  ).values()).slice(0, 4);
  const anchorVehicle = vehicleFocus
    ? vehicleDatabase.find(vehicle => sameVehicleModel(vehicle, vehicleFocus)
      && Number(vehicle.year) === vehicleFocus.year)
      ?? vehicleDatabase.find(vehicle => sameVehicleModel(vehicle, vehicleFocus))
    : vehicles[0];
  const responses = await Promise.allSettled(candidates.map((vehicle) => fetchLiveInventoryForVehicle({
    make: vehicle.make,
    model: vehicle.model,
    year: Number(vehicle.year),
    zip: zipCode,
    radius,
  })));

  const categorizedListings = responses.flatMap((response, candidateIndex) => {
    if (response.status !== 'fulfilled') return [];
    return response.value.dealers.flatMap((dealer) => dealer.inventory
      .filter((vehicle) => !condition || vehicle.isNew === (condition === 'new'))
      .map((vehicle) => {
        const candidate = candidates[candidateIndex];
        const isHubModel = Boolean(contextVehicleMatch(candidate, hubVehicle));
        const isAnchorModel = isHubModel || Boolean(contextVehicleMatch(candidate, anchorVehicle));
        const mismatches = getListingPreferenceMismatches(candidate, vehicle, preferences);
        const matchReasons = [
          isHubModel ? 'Current local-market model' : isAnchorModel ? 'Model you asked about' : `Similar ${candidate.bodyStyle}`,
          ...getStartingPriceReason(candidate, anchorVehicle, isAnchorModel),
          ...(preferences.budget && vehicle.price >= preferences.budget.min && vehicle.price <= preferences.budget.max ? ['within budget'] : []),
          ...(mismatches.length ? [`Does not match: ${mismatches.join(', ')}`] : []),
        ];
        return { vehicle, dealer, matchReasons, source: response.value.source, candidateIndex, isAnchorModel, isHubModel, mismatches };
      }));
  });
  const uniqueListings = Array.from(new Map(categorizedListings.map((listing) => [
    listing.vehicle.vin || listing.vehicle.dealerUrl || `${listing.dealer.dealerId}-${listing.vehicle.stockNumber || listing.vehicle.year + listing.vehicle.make + listing.vehicle.model + listing.vehicle.price}`,
    listing,
  ])).values());

  // Put the selected model first, then choose nearby-price alternatives. Within
  // each model, keep the ask closest to the reference model's starting price.
  const ordered = uniqueListings.filter(listing => listing.mismatches.length === 0).sort((a, b) => {
    const candidateOrder = a.candidateIndex - b.candidateIndex;
    if (candidateOrder) return candidateOrder;
    const referencePrice = anchorVehicle?.priceMin ?? vehicles[0]?.priceMin;
    if (referencePrice) {
      return Math.abs(a.vehicle.price - referencePrice) - Math.abs(b.vehicle.price - referencePrice);
    }
    return a.vehicle.price - b.vehicle.price;
  });
  const balanced: AutotraderChatListing[] = [];
  const modelCounts = new Map<string, number>();
  for (const listing of ordered) {
    const modelKey = `${listing.vehicle.make}-${listing.vehicle.model}`.toLowerCase();
    const count = modelCounts.get(modelKey) ?? 0;
    const perModelLimit = listing.isAnchorModel ? 2 : 1;
    if (count >= perModelLimit) continue;
    const { candidateIndex: _candidateIndex, isAnchorModel: _isAnchorModel, ...displayListing } = listing;
    balanced.push(displayListing);
    modelCounts.set(modelKey, count + 1);
    if (balanced.length === 5) break;
  }

  const hubContextListings = uniqueListings
    .filter(listing => listing.isHubModel && listing.mismatches.length > 0)
    .slice(0, 2)
    .map(({ candidateIndex: _candidateIndex, isAnchorModel: _isAnchorModel, isHubModel: _isHubModel, mismatches: _mismatches, ...listing }) => listing);

  return {
    listings: balanced,
    hubContextListings,
    hadErrors: responses.some((response) => response.status === 'rejected'),
  };
};

const sameVehicleModel = (a?: Pick<Vehicle, 'make' | 'model'>, b?: Pick<Vehicle, 'make' | 'model'>): boolean => Boolean(a && b
  && a.make.toLowerCase() === b.make.toLowerCase()
  && a.model.toLowerCase() === b.model.toLowerCase());

const contextVehicleMatch = (candidate?: Pick<Vehicle, 'make' | 'model'>, anchor?: Pick<Vehicle, 'make' | 'model'>): boolean => sameVehicleModel(candidate, anchor);

const normalizedFuel = (value?: string): string => {
  const fuel = value?.toLowerCase() ?? '';
  if (/plug.?in|phev/.test(fuel)) return 'plug-in hybrid';
  if (/hybrid/.test(fuel)) return 'hybrid';
  if (/electric|\bev\b|battery/.test(fuel)) return 'electric';
  if (/diesel/.test(fuel)) return 'diesel';
  if (/gas|petrol|combustion/.test(fuel)) return 'gasoline';
  return fuel;
};

const formatPrice = (price: number): string => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 0,
}).format(price);

const getListingPreferenceMismatches = (
  candidate: Vehicle,
  listing: LiveInventoryVehicle,
  context: ConversationContext,
): string[] => {
  const mismatches: string[] = [];
  if (context.budget && (listing.price < context.budget.min || listing.price > context.budget.max)) {
    mismatches.push(context.budget.min === 0
      ? `asking price over ${formatPrice(context.budget.max)}`
      : `asking price outside ${formatPrice(context.budget.min)}–${formatPrice(context.budget.max)}`);
  }
  const bodyStyle = listing.bodyStyle || candidate.bodyStyle;
  if (context.bodyStyles?.length && !context.bodyStyles.some(style => style.toLowerCase() === bodyStyle?.toLowerCase())) {
    mismatches.push(bodyStyle ? `not a ${context.bodyStyles.join(' or ')}` : `body style not verified`);
  }
  const fuelType = listing.fuelType || candidate.fuelType;
  if (context.fuelTypes?.length && !context.fuelTypes.some(fuel => normalizedFuel(fuel) === normalizedFuel(fuelType))) {
    mismatches.push(fuelType ? `not ${context.fuelTypes.join(' or ')}` : `${context.fuelTypes.join(' or ')} powertrain not verified`);
  }
  if (context.makes?.length && !context.makes.some(make => make.toLowerCase() === listing.make.toLowerCase())) {
    mismatches.push(`not a ${context.makes.join(' or ')}`);
  }
  if (context.seatingCapacity && (!candidate.seatingCapacity || candidate.seatingCapacity < context.seatingCapacity)) {
    mismatches.push(candidate.seatingCapacity ? `fewer than ${context.seatingCapacity} seats` : `seat count not verified for ${context.seatingCapacity}+ seats`);
  }
  return mismatches;
};

const getStartingPriceReason = (candidate: Vehicle, anchor: Vehicle | undefined, isAnchorModel: boolean): string[] => {
  if (!anchor) return [];
  if (isAnchorModel) return [`C/D starts at ${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(candidate.priceMin)}`];
  const difference = candidate.priceMin - anchor.priceMin;
  if (Math.abs(difference) < 500) return ['Similar C/D starting price'];
  const amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Math.abs(difference));
  return [`C/D starts ${amount} ${difference < 0 ? 'less' : 'more'}`];
};

const buildLocalHubHref = (
  vehicle: LiveInventoryVehicle,
  marketContext: CarFinderChatProps['marketContext'],
  fallbackZip: string,
): string => {
  const make = vehicle.make.toLowerCase();
  const listedModel = vehicle.model.toLowerCase();
  const catalogVehicle = vehicleDatabase
    .filter(candidate => Number(candidate.year) === Number(vehicle.year)
      && candidate.make.toLowerCase() === make
      && (candidate.model.toLowerCase() === listedModel || listedModel.startsWith(candidate.model.toLowerCase())))
    .sort((a, b) => b.model.length - a.model.length)[0];
  const modelSlug = vehicle.model.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const vehicleSlug = catalogVehicle?.slug ?? `${vehicle.year}/${make}/${modelSlug}`;
  const params = new URLSearchParams();
  const zip = marketContext?.zipCode ?? fallbackZip;
  if (/^\d{5}$/.test(zip)) params.set('zip', zip);
  if (marketContext) {
    params.set('radius', String(marketContext.radius));
    params.set('condition', marketContext.condition);
  }
  const query = params.toString();
  return `/${vehicleSlug}/local-market-hub${query ? `?${query}` : ''}`;
};

const reverseGeocodeZip = async (latitude: number, longitude: number): Promise<string> => {
  const params = new URLSearchParams({
    format: 'jsonv2',
    lat: String(latitude),
    lon: String(longitude),
    zoom: '18',
    addressdetails: '1',
  });
  const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`, {
    headers: { 'Accept-Language': 'en-US,en' },
  });
  if (!response.ok) throw new Error('Location lookup failed');
  const result = await response.json() as { address?: { postcode?: string } };
  const zip = result.address?.postcode?.match(/\b\d{5}\b/)?.[0];
  if (!zip) throw new Error('No ZIP code was found for this location');
  return zip;
};

// Search vehicles based on context
const searchVehicles = (context: ConversationContext): Vehicle[] => {
  let results = [...vehicleDatabase];
  
  // Filter by budget
  if (context.budget) {
    results = results.filter(v => 
      v.priceMin <= context.budget!.max && 
      (context.budget!.min === 0 || v.priceMax >= context.budget!.min)
    );
  }
  
  // Filter by body style
  if (context.bodyStyles && context.bodyStyles.length > 0) {
    results = results.filter(v => 
      context.bodyStyles!.some(style => 
        v.bodyStyle.toLowerCase() === style.toLowerCase()
      )
    );
  }

  // When a vehicle page supplies the anchor, keep alternatives in that body
  // style unless the shopper explicitly asks for another one.
  if ((!context.bodyStyles || context.bodyStyles.length === 0) && context.vehicleFocus?.bodyStyle) {
    results = results.filter(v => v.bodyStyle.toLowerCase() === context.vehicleFocus!.bodyStyle!.toLowerCase());
  }
  
  // Filter by fuel type
  if (context.fuelTypes && context.fuelTypes.length > 0) {
    results = results.filter(v => 
      context.fuelTypes!.some(fuel => 
        v.fuelType.toLowerCase().includes(fuel.toLowerCase())
      )
    );
  }
  
  // Filter by make
  if (context.makes && context.makes.length > 0) {
    results = results.filter(v => 
      context.makes!.some(make => 
        v.make.toLowerCase() === make.toLowerCase()
      )
    );
  }

  // Honor seat counts where the catalog has a known value. Unknown capacity
  // stays eligible because it is better to disclose a data gap than guess.
  if (context.seatingCapacity) {
    results = results.filter(v => !v.seatingCapacity || v.seatingCapacity >= context.seatingCapacity!);
  }

  // Keep unbudgeted alternatives in a useful price neighborhood of the
  // selected model. An explicit shopper budget remains the controlling range.
  const anchorPrice = context.vehicleFocus?.priceMin;
  if (!context.budget && anchorPrice) {
    const priceWindow = Math.max(8000, anchorPrice * 0.35);
    results = results.filter(v => contextVehicleMatch(v, context.vehicleFocus)
      || Math.abs(v.priceMin - anchorPrice) <= priceWindow);
  }
  
  // Apply user constraints first; then rank by fit and editorial quality.
  results.sort((a, b) => {
    const aIsAnchor = contextVehicleMatch(a, context.vehicleFocus);
    const bIsAnchor = contextVehicleMatch(b, context.vehicleFocus);
    if (aIsAnchor !== bIsAnchor) return aIsAnchor ? -1 : 1;

    let scoreA = 0;
    let scoreB = 0;

    const addPreferenceFit = (vehicle: Vehicle) => {
      let score = vehicle.staffRating;
      if (vehicle.editorsChoice) score += 0.5;
      if (vehicle.tenBest) score += 0.3;
      if (context.vehicleFocus && contextVehicleMatch(vehicle, context.vehicleFocus)) score += 8;
      if (context.vehicleFocus && !context.budget && !contextVehicleMatch(vehicle, context.vehicleFocus)) {
        const relativePriceDistance = Math.abs(vehicle.priceMin - context.vehicleFocus.priceMin!) / Math.max(context.vehicleFocus.priceMin!, 1);
        score += Math.max(0, 3 - relativePriceDistance * 6);
      }
      if (context.budget) {
        const midpoint = (context.budget.min + context.budget.max) / 2;
        const price = vehicle.priceMin;
        score += Math.max(0, 1 - Math.abs(price - midpoint) / Math.max(midpoint, 1)) * 2;
      }
      if (context.seatingCapacity && vehicle.seatingCapacity) {
        score += vehicle.seatingCapacity >= context.seatingCapacity ? 1.5 : -2;
      }
      if (context.features?.includes('AWD') && /AWD|4WD/.test(vehicle.drivetrain)) score += 1.5;
      if (context.features?.length) {
        const searchableDetails = [...(vehicle.features ?? []), ...(vehicle.tags ?? [])].join(' ').toLowerCase();
        for (const feature of context.features) {
          const terms = feature === 'reliability' ? ['reliable', 'reliability', 'warranty']
            : feature === 'performance' ? ['performance', 'sport', 'horsepower', 'power']
              : feature === 'safety' ? ['safety', 'driver assist', 'collision']
                : feature === 'towing' ? ['towing', 'tow', 'payload']
                  : feature === 'commuting' ? ['commute', 'fuel efficient', 'comfort']
                    : feature === 'luxury' ? ['luxury', 'premium', 'leather'] : [];
          if (terms.some(term => searchableDetails.includes(term))) score += 1;
        }
      }
      if (context.priorities?.includes('fuel-efficiency')) {
        const mpg = parseInt(vehicle.mpg?.split('/')[1] || vehicle.mpg?.match(/\d+/)?.[0] || '0', 10);
        score += mpg / 100;
      }
      if (context.priorities?.includes('performance') && vehicle.horsepower) score += vehicle.horsepower / 1000;
      if (context.priorities?.includes('family-friendly') && vehicle.cargoSpace) score += vehicle.cargoSpace / 100;
      return score;
    };
    
    scoreA = addPreferenceFit(a);
    scoreB = addPreferenceFit(b);
    const scoreDifference = scoreB - scoreA;
    if (Math.abs(scoreDifference) > 0.001) return scoreDifference;
    const focusYear = context.vehicleFocus?.year;
    if (focusYear) return Math.abs(Number(a.year) - focusYear) - Math.abs(Number(b.year) - focusYear);
    return Number(b.year) - Number(a.year);
  });

  // Avoid returning several model years of the same vehicle as if they were
  // distinct recommendations. The viewed model/year wins when it passes the
  // shopper's constraints; otherwise keep the closest year and best-ranked row.
  const uniqueModels = new Map<string, Vehicle>();
  results.forEach(vehicle => {
    const modelKey = `${vehicle.make}-${vehicle.model}`.toLowerCase();
    if (!uniqueModels.has(modelKey)) uniqueModels.set(modelKey, vehicle);
  });
  return [...uniqueModels.values()].slice(0, 5);
};

const describeMatchingApproach = (context: ConversationContext): string => {
  const filters = [
    ...(context.budget ? [`asking price up to ${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(context.budget.max)}`] : []),
    ...(context.bodyStyles ?? []),
    ...(context.fuelTypes ?? []),
    ...(context.makes ?? []),
    ...(context.seatingCapacity ? [`${context.seatingCapacity}+ seats`] : []),
  ];
  const priorities = [
    ...(context.priorities?.includes('fuel-efficiency') ? ['fuel economy'] : []),
    ...(context.priorities?.includes('family-friendly') ? ['family practicality'] : []),
    ...(context.features ?? []),
  ];
  if (!filters.length && !priorities.length) return '';
  const filteredBy = filters.length ? `Matching ${filters.join(', ')}` : 'Matching your stated requirements';
  const prioritized = priorities.length ? `, with ${priorities.join(', ')} treated as priorities` : '';
  return `${filteredBy}${prioritized}; model suggestions are ordered using Car and Driver ratings and awards.`;
};

// Generate AI response based on context and results
const generateResponse = (
  context: ConversationContext, 
  vehicles: Vehicle[],
  _userMessage: string
): string => {
  if (vehicles.length === 0) {
    return "I couldn't find any vehicles matching your criteria. Could you try adjusting your budget or preferences? I'm here to help you find the perfect car!";
  }
  
  const topPick = vehicles[0];
  let response = '';
  
  // Personalized intro based on what they're looking for
  if (context.bodyStyles?.includes('SUV') && context.priorities?.includes('family-friendly')) {
    response = `Great choice for a family SUV! Based on your preferences, I'd recommend the **${topPick.year} ${topPick.make} ${topPick.model}**. `;
  } else if (context.fuelTypes?.includes('Electric')) {
    response = `For electric vehicles, the **${topPick.year} ${topPick.make} ${topPick.model}** stands out. `;
  } else if (context.features?.includes('towing')) {
    response = `For towing capability, I'd suggest the **${topPick.year} ${topPick.make} ${topPick.model}**. `;
  } else if (context.features?.includes('performance')) {
    response = `If you're looking for performance, check out the **${topPick.year} ${topPick.make} ${topPick.model}**. `;
  } else {
    response = `Based on your needs, I'd recommend the **${topPick.year} ${topPick.make} ${topPick.model}**. `;
  }
  
  // Add rating info
  if (topPick.staffRating >= 9) {
    response += `It has an excellent ${topPick.staffRating}/10 rating from our experts`;
  } else if (topPick.staffRating >= 8) {
    response += `It scores a solid ${topPick.staffRating}/10 from our team`;
  }
  
  // Add accolades
  if (topPick.editorsChoice) {
    response += ' and is an **Editor\'s Choice**';
  }
  if (topPick.tenBest) {
    response += ', plus it made our **10Best** list';
  }
  response += '.';
  
  // Add price context
  if (context.budget) {
    if (topPick.priceMin < context.budget.max * 0.7) {
      response += ` At ${topPick.priceRange}, it's well within your budget, leaving room for options.`;
    } else {
      response += ` Starting at ${topPick.priceRange}, it fits nicely in your budget.`;
    }
  }
  
  // Add more options teaser
  if (vehicles.length > 1) {
    response += `\n\nI've also found ${vehicles.length - 1} other great ${context.bodyStyles?.[0]?.toLowerCase() || 'vehicle'}${vehicles.length > 2 ? 's' : ''} that match what you're looking for. Take a look below!`;
  }
  
  return response;
};

const CarFinderChat = ({
  onVehicleSelect,
  defaultOpen = false,
  floating = false,
  position = 'bottom-right',
  contextVehicle,
  marketContext,
  aboveModal = false,
}: CarFinderChatProps) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [isExpanded, setIsExpanded] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [zipCode, setZipCode] = useState(marketContext?.zipCode ?? DEFAULT_CHAT_ZIP);
  const [resultMode, setResultMode] = useState<ResultMode>('autotrader');
  const [isLocatingZip, setIsLocatingZip] = useState(false);
  const [locationLookupMessage, setLocationLookupMessage] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [conversationContext, setConversationContext] = useState<ConversationContext>({});
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const marketContextKey = marketContext ? `${marketContext.condition}-${marketContext.zipCode}-${marketContext.radius}` : 'general';
  const pageContextKey = `${contextVehicle ? `${contextVehicle.year}-${contextVehicle.make}-${contextVehicle.model}` : 'generic'}:${marketContextKey}`;
  const previousPageContextKeyRef = useRef(pageContextKey);
  const seededPromptContextKeyRef = useRef<string | null>(null);
  const conversationGenerationRef = useRef(0);
  const resetAfterCloseRef = useRef(false);
  const restoreFabFocusRef = useRef(false);

  const buildContextPrompt = () => {
    if (!contextVehicle) return '';
    const powertrain = contextVehicle.fuelType === 'Electric' ? ' electric'
      : contextVehicle.fuelType === 'Hybrid' || contextVehicle.fuelType === 'Plug-in Hybrid' ? ` ${contextVehicle.fuelType.toLowerCase()}` : '';
    const bodyStyle = contextVehicle.bodyStyle.toUpperCase() === 'SUV' ? 'SUVs' : `${contextVehicle.bodyStyle.toLowerCase()}s`;
    if (marketContext) {
      return `Compare the ${contextVehicle.year} ${contextVehicle.make} ${contextVehicle.model} and similar${powertrain} ${bodyStyle} using ${marketContext.condition} listings near ZIP ${marketContext.zipCode} within ${marketContext.radius} miles.`;
    }
    return `Compare the ${contextVehicle.year} ${contextVehicle.make} ${contextVehicle.model} with similar${powertrain} ${bodyStyle}.`;
  };

  useEffect(() => {
    if (previousPageContextKeyRef.current === pageContextKey) return;
    if (isOpen) {
      resetAfterCloseRef.current = true;
    } else {
      conversationGenerationRef.current += 1;
      seededPromptContextKeyRef.current = null;
      setMessages([]);
      setConversationContext({});
      setInputValue('');
      setIsTyping(false);
    }
    if (marketContext?.zipCode) setZipCode(marketContext.zipCode);
    previousPageContextKeyRef.current = pageContextKey;
  }, [isOpen, marketContext?.zipCode, pageContextKey]);

  const findZipFromCurrentLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationLookupMessage('Location is unavailable. Enter a ZIP code instead.');
      return;
    }

    setIsLocatingZip(true);
    setLocationLookupMessage('');
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      try {
        const detectedZip = await reverseGeocodeZip(coords.latitude, coords.longitude);
        setZipCode(detectedZip);
        setLocationLookupMessage(`Using ZIP ${detectedZip}`);
      } catch {
        setLocationLookupMessage('Could not find a ZIP code for your location. Enter one instead.');
      } finally {
        setIsLocatingZip(false);
      }
    }, () => {
      setIsLocatingZip(false);
      setLocationLookupMessage('Location permission was unavailable. Enter a ZIP code instead.');
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 });
  }, []);

  useEffect(() => {
    if (!navigator.permissions?.query) return;
    navigator.permissions.query({ name: 'geolocation' })
      .then((permission) => {
        if (permission.state === 'granted') findZipFromCurrentLocation();
      })
      .catch(() => undefined);
  }, [findZipFromCurrentLocation]);

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 100);
    } else if (restoreFabFocusRef.current) {
      fabRef.current?.focus();
      restoreFabFocusRef.current = false;
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !contextVehicle || messages.length > 0 || inputValue.trim() || seededPromptContextKeyRef.current === pageContextKey) return;
    setInputValue(buildContextPrompt());
    seededPromptContextKeyRef.current = pageContextKey;
  }, [contextVehicle, inputValue, isOpen, messages.length, pageContextKey]);

  const closeChat = () => {
    restoreFabFocusRef.current = true;
    if (resetAfterCloseRef.current) {
      conversationGenerationRef.current += 1;
      setMessages([]);
      setConversationContext({});
      setInputValue('');
      setIsTyping(false);
      seededPromptContextKeyRef.current = null;
      resetAfterCloseRef.current = false;
    }
    setIsOpen(false);
  };

  const openChat = () => {
    if (contextVehicle && messages.length === 0 && !inputValue.trim()) {
      setInputValue(buildContextPrompt());
      seededPromptContextKeyRef.current = pageContextKey;
    }
    setIsOpen(true);
  };

  const handlePanelKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && floating) {
      event.stopPropagation();
      closeChat();
    }
  };

  // Send message
  const sendMessage = useCallback(async (content: string) => {
    if (!content.trim()) return;
    const conversationGeneration = conversationGenerationRef.current;
    
    // Add user message
    const userMessage: Message = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: content.trim(),
      timestamp: new Date(),
    };
    
    setMessages(prev => [...prev, userMessage]);
    setInputValue('');
    setIsTyping(true);
    
    // Parse intent and update context
    const newContext = parseUserIntent(content);
    const requestedZip = newContext.zipCode ?? zipCode;
    const validZip = /^\d{5}$/.test(requestedZip) ? requestedZip : undefined;
    const routeFocus = contextVehicle ? {
      year: Number(contextVehicle.year),
      make: contextVehicle.make,
      model: contextVehicle.model,
      bodyStyle: contextVehicle.bodyStyle,
      priceMin: contextVehicle.priceMin,
      priceMax: contextVehicle.priceMax,
    } : undefined;
    const parsedFocus = newContext.vehicleFocus;
    const vehicleFocus = parsedFocus
      ? (routeFocus && sameVehicleModel(parsedFocus, routeFocus) ? routeFocus : parsedFocus)
      : conversationContext.vehicleFocus ?? routeFocus;
    const updatedContext = { ...conversationContext, ...newContext, vehicleFocus, zipCode: validZip };
    if (newContext.zipCode) setZipCode(newContext.zipCode);
    setConversationContext(updatedContext);
    
    // Search for vehicles
    const vehicles = searchVehicles(updatedContext);

    let listings: AutotraderChatListing[] = [];
    let hubContextListings: AutotraderChatListing[] = [];
    let responseContent = generateResponse(updatedContext, vehicles, content);
    if (!updatedContext.zipCode) {
      responseContent = vehicles.length
        ? `${responseContent}\n\nThese are editorial model suggestions, not live listings yet. Send me your 5-digit ZIP code and I’ll search current Autotrader inventory within ${marketContext?.radius ?? 25} miles.`
        : `${responseContent}\n\nSend me your 5-digit ZIP code so I can check current Autotrader inventory near you.`;
    } else if (vehicles.length > 0 || (marketContext && contextVehicle)) {
      try {
        const hubVehicle = marketContext && contextVehicle
          ? vehicleDatabase.find(vehicle => Number(vehicle.year) === Number(contextVehicle.year)
            && sameVehicleModel(vehicle, contextVehicle))
          : undefined;
        const inventoryResult = await fetchAutotraderListings(
          vehicles,
          updatedContext.zipCode,
          marketContext?.radius ?? 25,
          marketContext?.condition,
          updatedContext.vehicleFocus,
          hubVehicle,
          updatedContext,
        );
        listings = inventoryResult.listings;
        hubContextListings = inventoryResult.hubContextListings;
        const listingSource = listings[0]?.source ?? hubContextListings[0]?.source;
        const sourceLabel = listingSource === 'autotrader' ? 'Autotrader' : listingSource === 'dealer-feeds' ? 'dealer inventory' : 'live inventory';
        const matchSummary = listings.length
          ? `Showing ${listings.length} current ${sourceLabel} example${listings.length === 1 ? '' : 's'} that match your stated filters near ${updatedContext.zipCode}. ${describeMatchingApproach(updatedContext)} This is a short selection, not a complete inventory count.`
          : `I couldn't verify a current listing that meets all of your stated filters near ${updatedContext.zipCode}.`;
        const hubContextSummary = hubContextListings.length
          ? ` The ${contextVehicle?.make ?? hubVehicle?.make} ${contextVehicle?.model ?? hubVehicle?.model} listings for this Hub are shown separately as context because they do not meet or cannot verify every requested filter.`
          : '';
        responseContent = inventoryResult.hadErrors && !listings.length && !hubContextListings.length
          ? `I couldn’t reach live inventory right now. Please try again in a moment.`
          : `${matchSummary}${hubContextSummary} Dealer prices are asking prices; C/D starting-price notes are separate model-level context. Availability can change.`;
      } catch {
        responseContent = `I couldn’t reach live Autotrader inventory right now. Please try again in a moment.`;
      }
    }

    const catalogResponse = responseContent;
    let responseSource: Message['responseSource'] = 'catalog';
    try {
      responseContent = await fetchGeminiCarFinderReply({
        message: content.trim(),
        history: messages.slice(-8).map(({ role, content: priorContent }) => ({ role, content: priorContent })),
        marketContext: marketContext ? {
          zipCode: updatedContext.zipCode ?? marketContext.zipCode,
          radius: marketContext.radius,
          condition: marketContext.condition,
        } : undefined,
        editorialVehicles: vehicles.slice(0, 8).map(vehicle => ({
          year: vehicle.year,
          make: vehicle.make,
          model: vehicle.model,
          bodyStyle: vehicle.bodyStyle,
          fuelType: vehicle.fuelType,
          priceRange: vehicle.priceRange,
          priceMin: vehicle.priceMin,
          priceMax: vehicle.priceMax,
          staffRating: vehicle.staffRating,
          communityRating: vehicle.communityRating,
          reviewCount: vehicle.reviewCount,
          drivetrain: vehicle.drivetrain,
          transmission: vehicle.transmission,
          mpg: vehicle.mpg,
          horsepower: vehicle.horsepower,
          seatingCapacity: vehicle.seatingCapacity,
          cargoSpace: vehicle.cargoSpace,
          features: vehicle.features,
          editorsChoice: vehicle.editorsChoice,
          tenBest: vehicle.tenBest,
          award: vehicle.award,
        })),
        autotraderListings: listings.map(({ vehicle, dealer, matchReasons, source }) => ({
          vehicle: {
            year: vehicle.year,
            make: vehicle.make,
            model: vehicle.model,
            trim: vehicle.trim,
            price: vehicle.price,
            msrp: vehicle.msrp,
            isNew: vehicle.isNew,
            mileage: vehicle.mileage,
            daysOnLot: vehicle.daysOnLot,
            exteriorColor: vehicle.exteriorColor,
            dealerUrl: vehicle.dealerUrl,
          },
          dealer: { name: dealer.name, distance: dealer.distance },
          source,
          matchReasons,
        })),
        hubContextListings: hubContextListings.map(({ vehicle, dealer, matchReasons, source }) => ({
          vehicle: {
            year: vehicle.year,
            make: vehicle.make,
            model: vehicle.model,
            trim: vehicle.trim,
            price: vehicle.price,
            msrp: vehicle.msrp,
            isNew: vehicle.isNew,
            mileage: vehicle.mileage,
            daysOnLot: vehicle.daysOnLot,
            exteriorColor: vehicle.exteriorColor,
            dealerUrl: vehicle.dealerUrl,
          },
          dealer: { name: dealer.name, distance: dealer.distance },
          source,
          matchReasons,
        })),
      });
      responseSource = 'gemini';
    } catch {
      responseContent = `${catalogResponse}\n\nThe AI assistant is temporarily unavailable, so this reply uses the vehicle catalog and listing results only.`;
    }
    
    // Add assistant message
    if (conversationGenerationRef.current !== conversationGeneration) return;
    const assistantMessage: Message = {
      id: `assistant-${Date.now()}`,
      role: 'assistant',
      content: responseContent,
      vehicles: vehicles.length > 0 ? vehicles : undefined,
      listings,
      hubContextListings,
      timestamp: new Date(),
      responseSource,
    };
    
    setMessages(prev => [...prev, assistantMessage]);
    setIsTyping(false);
  }, [contextVehicle, conversationContext, marketContext, messages, zipCode]);

  // Handle form submit
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(inputValue);
  };

  // Handle suggested prompt click
  const handleSuggestedPrompt = (prompt: string) => {
    sendMessage(prompt);
  };

  // Handle feedback
  const handleFeedback = (messageId: string, feedback: 'positive' | 'negative') => {
    setMessages(prev => 
      prev.map(msg => 
        msg.id === messageId ? { ...msg, feedback } : msg
      )
    );
  };

  // Reset conversation
  const resetConversation = () => {
    conversationGenerationRef.current += 1;
    setMessages([]);
    setConversationContext({});
    setInputValue('');
    setIsTyping(false);
    setResultMode('autotrader');
    inputRef.current?.focus();
  };

  // Format price
  const formatPrice = (price: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(price);
  };

  // Render vehicle card
  const renderVehicleCard = (vehicle: Vehicle) => (
    <button
      key={vehicle.id}
      className="car-finder-chat__vehicle-card"
      onClick={() => onVehicleSelect?.(vehicle)}
    >
      <div className="car-finder-chat__vehicle-image">
        <img src={vehicle.image} alt={`${vehicle.year} ${vehicle.make} ${vehicle.model}`} />
        {vehicle.editorsChoice && (
          <span className="car-finder-chat__vehicle-badge">Editor's Choice</span>
        )}
      </div>
      <div className="car-finder-chat__vehicle-info">
        <h4 className="car-finder-chat__vehicle-name">
          {vehicle.year} {vehicle.make} {vehicle.model}
        </h4>
        <div className="car-finder-chat__vehicle-meta">
          <span className="car-finder-chat__vehicle-price">
            {formatPrice(vehicle.priceMin)}+
          </span>
          <span className="car-finder-chat__vehicle-rating">
            ★ {vehicle.staffRating}
          </span>
        </div>
        <div className="car-finder-chat__vehicle-specs">
          {vehicle.mpg && (
            <span><Fuel size={12} /> {vehicle.mpg}</span>
          )}
          {vehicle.horsepower && (
            <span><Gauge size={12} /> {vehicle.horsepower} hp</span>
          )}
        </div>
      </div>
      <ChevronRight size={16} className="car-finder-chat__vehicle-arrow" />
    </button>
  );

  // Floating button (when closed)
  if (floating && !isOpen) {
    return (
      <button
        ref={fabRef}
        className={`car-finder-chat__fab car-finder-chat__fab--${position} ${aboveModal ? 'car-finder-chat__fab--above-modal' : ''}`}
        onClick={openChat}
        aria-label={contextVehicle ? `Ask about the ${contextVehicle.make} ${contextVehicle.model}` : 'Open car finder chat'}
      >
        <Sparkles size={24} />
        <span className="car-finder-chat__fab-label">{contextVehicle ? `Ask about ${contextVehicle.model}` : 'Find My Car'}</span>
      </button>
    );
  }

  return (
    <div 
      className={`car-finder-chat ${floating ? 'car-finder-chat--floating' : ''} ${floating ? `car-finder-chat--${position}` : ''} ${isExpanded ? 'car-finder-chat--expanded' : ''} ${aboveModal ? 'car-finder-chat--above-modal' : ''}`}
      onKeyDown={handlePanelKeyDown}
    >
      {/* Header */}
      <div className="car-finder-chat__header">
        <div className="car-finder-chat__header-left">
          <div className="car-finder-chat__avatar">
            <Sparkles size={20} />
          </div>
          <div className="car-finder-chat__header-text">
            <h3 className="car-finder-chat__title">Car Finder AI</h3>
            <span className="car-finder-chat__status">
              <span className="car-finder-chat__status-dot" />
              Autotrader listings + C/D editorial picks
            </span>
          </div>
        </div>
        <div className="car-finder-chat__header-actions">
          {messages.length > 0 && (
            <button
              className="car-finder-chat__header-btn"
              onClick={resetConversation}
              title="Start new conversation"
            >
              <RotateCcw size={18} />
            </button>
          )}
          {floating && (
            <>
              <button
                className="car-finder-chat__header-btn"
                onClick={() => setIsExpanded(!isExpanded)}
                title={isExpanded ? 'Minimize' : 'Expand'}
              >
                {isExpanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
              </button>
              <button
                className="car-finder-chat__header-btn"
                onClick={closeChat}
                title="Close"
                aria-label="Close car finder"
              >
                <X size={18} />
              </button>
            </>
          )}
        </div>
      </div>

      {marketContext && contextVehicle && (
        <div className="car-finder-chat__market-context" aria-label="Current local market context">
          <span className="car-finder-chat__market-context-label">CURRENT HUB VIEW</span>
          <span>{contextVehicle.year} {contextVehicle.make} {contextVehicle.model} · {marketContext.condition} · ZIP {marketContext.zipCode} · {marketContext.radius} miles</span>
        </div>
      )}

      <div className="car-finder-chat__result-controls">
        <label className="car-finder-chat__zip-control">
          <span>ZIP</span>
          <input
            aria-label="Search ZIP code"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={5}
            value={zipCode}
            onChange={(event) => setZipCode(event.target.value.replace(/\D/g, '').slice(0, 5))}
          />
        </label>
        <button
          className="car-finder-chat__location-button"
          type="button"
          onClick={findZipFromCurrentLocation}
          disabled={isLocatingZip}
          title="Use your current location to find your ZIP code"
        >
          {isLocatingZip ? <Loader2 size={14} className="car-finder-chat__location-spinner" /> : <MapPin size={14} />}
          <span>{isLocatingZip ? 'Finding…' : 'Use my location'}</span>
        </button>
        <div className="car-finder-chat__result-toggle" role="group" aria-label="Vehicle result source">
          <button
            type="button"
            className={resultMode === 'autotrader' ? 'car-finder-chat__result-toggle-button--active' : undefined}
            aria-pressed={resultMode === 'autotrader'}
            onClick={() => setResultMode('autotrader')}
          >
            Autotrader
          </button>
          <button
            type="button"
            className={resultMode === 'editorial' ? 'car-finder-chat__result-toggle-button--active' : undefined}
            aria-pressed={resultMode === 'editorial'}
            onClick={() => setResultMode('editorial')}
          >
            Editorial
          </button>
        </div>
      </div>
      {locationLookupMessage && <p className="car-finder-chat__location-message" role="status">{locationLookupMessage}</p>}

      {/* Messages */}
      <div className="car-finder-chat__messages">
        {messages.length === 0 ? (
          <div className="car-finder-chat__welcome">
            <div className="car-finder-chat__welcome-icon">
              <Sparkles size={32} />
            </div>
            <h4 className="car-finder-chat__welcome-title">
              Hi! I'm your AI car shopping assistant
            </h4>
            <p className="car-finder-chat__welcome-text">
              Tell me what you're looking for and I'll help you find the perfect vehicle. 
              You can describe your needs, budget, or preferences.
            </p>
            
            <div className="car-finder-chat__suggestions">
              <span className="car-finder-chat__suggestions-label">Try asking:</span>
              <div className="car-finder-chat__suggestions-list">
                {suggestedPrompts.map((prompt, index) => (
                  <button
                    key={index}
                    className="car-finder-chat__suggestion"
                    onClick={() => handleSuggestedPrompt(prompt)}
                  >
                    <MessageCircle size={14} />
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            {messages.map((message) => (
              <div
                key={message.id}
                className={`car-finder-chat__message car-finder-chat__message--${message.role}`}
              >
                {message.role === 'assistant' && (
                  <div className="car-finder-chat__message-avatar">
                    <Sparkles size={16} />
                  </div>
                )}
                <div className="car-finder-chat__message-content">
                  <div 
                    className="car-finder-chat__message-text"
                    dangerouslySetInnerHTML={{ 
                      __html: formatChatMessageHtml(message.content)
                    }}
                  />
                  {message.role === 'assistant' && message.responseSource === 'gemini' && (
                    <p className="car-finder-chat__response-source">Gemini AI · Grounded in Car and Driver vehicle data and available live inventory</p>
                  )}
                  
                  {resultMode === 'editorial' && message.vehicles && message.vehicles.length > 0 && (
                    <div className="car-finder-chat__vehicles">
                      {message.vehicles.map(renderVehicleCard)}
                    </div>
                  )}

                  {resultMode === 'autotrader' && message.listings && message.listings.length > 0 && (
                    <div className="car-finder-chat__autotrader-listings">
                      <p className="car-finder-chat__autotrader-heading">
                        {marketContext && contextVehicle
                          ? 'Listings matching your filters'
                          : message.listings[0].source === 'autotrader'
                          ? 'Live Autotrader listings'
                          : message.listings[0].source === 'dealer-feeds'
                            ? 'Live dealer inventory'
                            : 'Available inventory'}
                      </p>
                      {message.listings.map(({ vehicle, dealer, matchReasons }, index) => (
                        <article className="car-finder-chat__autotrader-card" key={vehicle.vin || vehicle.dealerUrl || `${dealer.dealerId}-${index}`}>
                          <OptimizedImage
                            src={vehicle.imageUrl ?? vehicle.imageUrls?.[0] ?? ''}
                            alt={`${vehicle.year} ${vehicle.make} ${vehicle.model} listing photo`}
                            aspectRatio="4/3"
                            wrapperClassName="car-finder-chat__autotrader-photo"
                          />
                          <div className="car-finder-chat__autotrader-copy">
                            <div className="car-finder-chat__autotrader-primary">
                              <strong>{vehicle.year} {vehicle.make} {vehicle.model}{vehicle.trim ? ` ${vehicle.trim}` : ''}</strong>
                              <span className="car-finder-chat__autotrader-price">{formatPrice(vehicle.price)}</span>
                            </div>
                            <span className="car-finder-chat__autotrader-dealer">{dealer.name} · {dealer.distance != null ? `${dealer.distance.toFixed(1)} mi away` : 'Distance unavailable'}</span>
                            <span className="car-finder-chat__autotrader-meta">
                              {vehicle.mileage != null ? `${vehicle.mileage.toLocaleString()} mi` : vehicle.isNew ? 'New' : 'Mileage not reported'}
                              {vehicle.daysOnLot != null ? ` · ${vehicle.daysOnLot} days listed` : ''}
                            </span>
                            <span className="car-finder-chat__autotrader-reasons">{matchReasons.join(' · ')}</span>
                            {vehicle.dealerUrl && <a href={vehicle.dealerUrl} target="_blank" rel="noopener noreferrer">View listing <ChevronRight size={13} /></a>}
                            <Link className="car-finder-chat__autotrader-hub-link" to={buildLocalHubHref(vehicle, marketContext, zipCode)}>
                              <MapPin size={12} /> View local listings
                            </Link>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}

                  {resultMode === 'autotrader' && message.hubContextListings && message.hubContextListings.length > 0 && (
                    <div className="car-finder-chat__autotrader-listings car-finder-chat__similar-local-options">
                      <p className="car-finder-chat__autotrader-heading">Current Hub model · doesn’t match every filter</p>
                      <p className="car-finder-chat__similar-local-caption">
                        These listings are for the vehicle on this page. They’re shown for context and are not counted as matches to your request.
                      </p>
                      {message.hubContextListings.map(({ vehicle, dealer, matchReasons }, index) => (
                        <article className="car-finder-chat__autotrader-card" key={vehicle.vin || vehicle.dealerUrl || `${dealer.dealerId}-${index}`}>
                          <OptimizedImage
                            src={vehicle.imageUrl ?? vehicle.imageUrls?.[0] ?? ''}
                            alt={`${vehicle.year} ${vehicle.make} ${vehicle.model} listing photo`}
                            aspectRatio="4/3"
                            wrapperClassName="car-finder-chat__autotrader-photo"
                          />
                          <div className="car-finder-chat__autotrader-copy">
                            <div className="car-finder-chat__autotrader-primary">
                              <strong>{vehicle.year} {vehicle.make} {vehicle.model}{vehicle.trim ? ` ${vehicle.trim}` : ''}</strong>
                              <span className="car-finder-chat__autotrader-price">{formatPrice(vehicle.price)}</span>
                            </div>
                            <span className="car-finder-chat__autotrader-dealer">{dealer.name} · {dealer.distance != null ? `${dealer.distance.toFixed(1)} mi away` : 'Distance unavailable'}</span>
                            <span className="car-finder-chat__autotrader-meta">
                              {vehicle.mileage != null ? `${vehicle.mileage.toLocaleString()} mi` : vehicle.isNew ? 'New' : 'Mileage not reported'}
                              {vehicle.daysOnLot != null ? ` · ${vehicle.daysOnLot} days listed` : ''}
                            </span>
                            <span className="car-finder-chat__autotrader-reasons">{matchReasons.join(' · ')}</span>
                            {vehicle.dealerUrl && <a href={vehicle.dealerUrl} target="_blank" rel="noopener noreferrer">View listing <ChevronRight size={13} /></a>}
                            <Link className="car-finder-chat__autotrader-hub-link" to={buildLocalHubHref(vehicle, marketContext, zipCode)}>
                              <MapPin size={12} /> View local listings
                            </Link>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}

                  {message.role === 'assistant' && (
                    <div className="car-finder-chat__feedback">
                      <span className="car-finder-chat__feedback-label">Was this helpful?</span>
                      <button
                        className={`car-finder-chat__feedback-btn ${message.feedback === 'positive' ? 'car-finder-chat__feedback-btn--active' : ''}`}
                        onClick={() => handleFeedback(message.id, 'positive')}
                      >
                        <ThumbsUp size={14} />
                      </button>
                      <button
                        className={`car-finder-chat__feedback-btn ${message.feedback === 'negative' ? 'car-finder-chat__feedback-btn--active' : ''}`}
                        onClick={() => handleFeedback(message.id, 'negative')}
                      >
                        <ThumbsDown size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
            
            {isTyping && (
              <div className="car-finder-chat__message car-finder-chat__message--assistant">
                <div className="car-finder-chat__message-avatar">
                  <Sparkles size={16} />
                </div>
                <div className="car-finder-chat__message-content">
                  <div className="car-finder-chat__typing">
                    <Loader2 size={16} className="car-finder-chat__typing-spinner" />
                    <span>Finding the best options for you...</span>
                  </div>
                </div>
              </div>
            )}
            
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Input */}
      <form className="car-finder-chat__input-area" onSubmit={handleSubmit}>
        <div className="car-finder-chat__input-wrapper">
          <input
            ref={inputRef}
            type="text"
            className="car-finder-chat__input"
            placeholder="Describe your ideal car..."
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            disabled={isTyping}
          />
          <button
            type="submit"
            className="car-finder-chat__send-btn"
            disabled={!inputValue.trim() || isTyping}
          >
            <Send size={18} />
          </button>
        </div>
        <div className="car-finder-chat__input-hints">
          <button type="button" onClick={() => setInputValue('under $40,000')}>
            <DollarSign size={12} /> Budget
          </button>
          <button type="button" onClick={() => setInputValue(inputValue + ' SUV')}>
            <Car size={12} /> SUV
          </button>
          <button type="button" onClick={() => setInputValue(inputValue + ' electric')}>
            <Fuel size={12} /> Electric
          </button>
          <button type="button" onClick={() => setInputValue(inputValue + ' family')}>
            <Users size={12} /> Family
          </button>
        </div>
      </form>
    </div>
  );
};

export default CarFinderChat;

