// UCP Type Definitions

export interface UCPProfile {
  ucp: {
    version: string;
    services: Record<string, Array<{
      version: string;
      transport: string;
      endpoint?: string;
    }>>;
    capabilities: Record<string, Array<{ version: string }>>;
    payment_handlers?: Record<string, Array<PaymentHandler>>;
  };
}

export interface PaymentHandler {
  id: string;
  version: string;
  available_instruments?: Array<{ type: string }>;
  config?: Record<string, any>;
}

export interface SearchRequest {
  query: string;
  filters?: {
    origin?: string;
    destination?: string;
    travel_class?: string;
    seat_type?: string;
  };
}

export interface SearchResult {
  items: Array<{
    id: string;
    type: string;
    name: string;
    description: string;
    price: MoneyAmount;
    metadata?: Record<string, any>;
  }>;
}

export interface MoneyAmount {
  amount: string;
  currency: string;
}

export interface CheckoutSessionCreateRequest {
  line_items: Array<{
    variant_id: string;
    quantity: number;
  }>;
  buyer?: {
    given_name?: string;
    family_name?: string;
    email?: string;
  };
}

export interface CheckoutSession {
  id: string;
  status: 'open' | 'payment_pending' | 'completed' | 'failed';
  line_items: Array<{
    variant_id: string;
    quantity: number;
    unit_price: MoneyAmount;
    total_price: MoneyAmount;
    name?: string;
  }>;
  totals: {
    subtotal: MoneyAmount;
    tax?: MoneyAmount;
    total: MoneyAmount;
  };
  buyer?: {
    given_name?: string;
    family_name?: string;
    email?: string;
  };
  payment_handlers: Record<string, Array<PaymentHandler>>;
  created_at: string;
  updated_at: string;
}

export interface CheckoutCompleteRequest {
  payment: {
    instruments: Array<{
      handler_id: string;
      type: string;
      credential: any;
    }>;
  };
}

export interface Order {
  id: string;
  status: 'confirmed' | 'failed';
  line_items: Array<{
    variant_id: string;
    quantity: number;
    unit_price: MoneyAmount;
    total_price: MoneyAmount;
    name?: string;
  }>;
  totals: {
    subtotal: MoneyAmount;
    tax?: MoneyAmount;
    total: MoneyAmount;
  };
  buyer?: {
    given_name?: string;
    family_name?: string;
    email?: string;
  };
  payment: {
    handler_id: string;
    status: 'settled' | 'failed';
    transaction?: string;
    settled_at?: string;
  };
  created_at: string;
}

export interface PrismSettleRequest {
  paymentPayload: any;
  paymentRequirements: any;
}

export interface PrismSettleResponse {
  success: boolean;
  payer?: string;
  transaction: string;
  network: string;
  errorReason?: string;
}

export interface Env {
  PRISM_BASE_URL: string;
  PRISM_FACILITATOR_API_KEY: string;
  MERCHANT_WALLET_ADDRESS: string;
}
