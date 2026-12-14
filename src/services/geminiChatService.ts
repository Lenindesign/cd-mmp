export interface CarFinderChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface CarFinderChatListingEvidence {
  source?: 'autotrader' | 'dealer-feeds' | 'test-fixture';
  vehicle: {
    year: number;
    make: string;
    model: string;
    trim: string;
    price: number;
    msrp?: number;
    isNew: boolean;
    mileage?: number;
    daysOnLot?: number;
    exteriorColor?: string;
    dealerUrl?: string;
  };
  dealer: { name: string; distance?: number };
  matchReasons: string[];
}

export interface CarFinderEditorialEvidence {
  year: string;
  make: string;
  model: string;
  bodyStyle: string;
  fuelType: string;
  priceRange: string;
  priceMin: number;
  priceMax: number;
  staffRating: number;
  communityRating: number;
  reviewCount: number;
  drivetrain: string;
  transmission: string;
  mpg?: string;
  horsepower?: number;
  seatingCapacity?: number;
  cargoSpace?: number;
  features?: string[];
  editorsChoice?: boolean;
  tenBest?: boolean;
  award?: string;
}

interface CarFinderChatRequest {
  message: string;
  history: CarFinderChatTurn[];
  marketContext?: { zipCode: string; radius: number; condition: 'new' | 'used' };
  editorialVehicles: CarFinderEditorialEvidence[];
  autotraderListings: CarFinderChatListingEvidence[];
  hubContextListings: CarFinderChatListingEvidence[];
}

export const fetchGeminiCarFinderReply = async (payload: CarFinderChatRequest): Promise<string> => {
  const response = await fetch('/.netlify/functions/gemini-chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const result = await response.json() as { reply?: string; error?: string };
  if (!response.ok || !result.reply) {
    throw new Error(result.error || 'The AI assistant is temporarily unavailable.');
  }
  return result.reply;
};
