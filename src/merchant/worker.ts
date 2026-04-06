import profileData from './data/profile.json';
import catalogData from './data/catalog.json';
import type {
  Env,
  CheckoutSession,
  Order,
  SearchRequest,
  SearchResult,
  CheckoutSessionCreateRequest,
  CheckoutCompleteRequest,
  PrismSettleRequest,
  PrismSettleResponse,
  MoneyAmount,
  UCPProfile
} from './types/ucp';

// In-memory storage (persists across requests in same worker instance)
const sessions = new Map<string, CheckoutSession>();
const orders = new Map<string, Order>();

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    // CORS headers for all responses
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, UCP-Agent',
    };

    // Handle OPTIONS for CORS preflight
    if (method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    try {
      // Route handlers
      if (path === '/' && method === 'GET') {
        return handleRoot(corsHeaders);
      }

      if (path === '/.well-known/ucp' && method === 'GET') {
        return handleDiscovery(request, corsHeaders, env);
      }

      if (path === '/search' && method === 'POST') {
        return await handleSearch(request, corsHeaders);
      }

      if (path === '/checkout-sessions' && method === 'POST') {
        return await handleCheckoutCreate(request, corsHeaders, env);
      }

      if (path.startsWith('/checkout-sessions/') && method === 'PUT') {
        const sessionId = path.split('/')[2];
        return await handleCheckoutUpdate(request, sessionId, corsHeaders, env);
      }

      if (path.startsWith('/checkout-sessions/') && path.endsWith('/complete') && method === 'POST') {
        const sessionId = path.split('/')[2];
        return await handleCheckoutComplete(request, sessionId, corsHeaders, env);
      }

      if (path.startsWith('/orders/') && method === 'GET') {
        const orderId = path.split('/')[2];
        return handleOrderGet(orderId, corsHeaders);
      }

      return jsonResponse({ error: 'Not found' }, 404, corsHeaders);
    } catch (error) {
      console.error('Request error:', error);
      return jsonResponse(
        { error: 'Internal server error', message: error instanceof Error ? error.message : 'Unknown error' },
        500,
        corsHeaders
      );
    }
  },
};

// Root info page
function handleRoot(corsHeaders: Record<string, string>): Response {
  const html = `
<!DOCTYPE html>
<html>
<head>
  <title>FrecciaRossa UCP Merchant</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 800px; margin: 50px auto; padding: 20px; }
    h1 { color: #d50032; }
    code { background: #f4f4f4; padding: 2px 6px; border-radius: 3px; }
    .endpoint { margin: 20px 0; padding: 15px; background: #f9f9f9; border-left: 3px solid #d50032; }
    .method { display: inline-block; width: 60px; font-weight: bold; color: #0066cc; }
  </style>
</head>
<body>
  <h1>FrecciaRossa UCP Merchant</h1>
  <p>Universal Commerce Protocol (UCP) merchant implementation for train ticket booking.</p>
  
  <h2>Available Endpoints</h2>
  
  <div class="endpoint">
    <div><span class="method">GET</span> <code>/.well-known/ucp</code></div>
    <p>UCP discovery profile with x402 payment handler</p>
  </div>
  
  <div class="endpoint">
    <div><span class="method">POST</span> <code>/search</code></div>
    <p>Search train catalog (Milan-Bologna routes)</p>
  </div>
  
  <div class="endpoint">
    <div><span class="method">POST</span> <code>/checkout-sessions</code></div>
    <p>Create a new checkout session</p>
  </div>
  
  <div class="endpoint">
    <div><span class="method">PUT</span> <code>/checkout-sessions/{id}</code></div>
    <p>Update an existing checkout session</p>
  </div>
  
  <div class="endpoint">
    <div><span class="method">POST</span> <code>/checkout-sessions/{id}/complete</code></div>
    <p>Complete checkout with x402 payment credential</p>
  </div>
  
  <div class="endpoint">
    <div><span class="method">GET</span> <code>/orders/{id}</code></div>
    <p>Retrieve order details</p>
  </div>
  
  <h2>Payment Support</h2>
  <p><strong>xyz.fd.prism_payment</strong> - Crypto payments via x402 protocol (Base USDC)</p>
  
  <h2>Quick Start</h2>
  <p>Start with discovery: <code>curl http://127.0.0.1:8787/.well-known/ucp</code></p>
</body>
</html>
  `;
  
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html',
      ...corsHeaders
    }
  });
}

// Phase 1: Discovery
async function handleDiscovery(request: Request, corsHeaders: Record<string, string>, env: Env): Promise<Response> {
  const profile = JSON.parse(JSON.stringify(profileData)) as UCPProfile;
  const origin = new URL(request.url).origin;

  // Advertise the actual base URL serving this discovery document.
  for (const serviceKey of Object.keys(profile.ucp.services || {})) {
    const serviceEntries = profile.ucp.services[serviceKey] || [];
    for (const serviceEntry of serviceEntries) {
      serviceEntry.endpoint = origin;
    }
  }

  // Fetch x402 payment handler from Prism and merge into profile
  try {
    const prismResp = await fetch(`${env.PRISM_BASE_URL}/api/v2/merchant/payment-profile`, {
      headers: { 'X-API-Key': env.PRISM_FACILITATOR_API_KEY },
    });
    if (prismResp.ok) {
      const prismHandlers = await prismResp.json() as Record<string, any[]>;
      const handlers = profile.ucp.payment_handlers || {};
      for (const [key, entries] of Object.entries(prismHandlers)) {
        handlers[key] = entries;
      }
      profile.ucp.payment_handlers = handlers;
    }
  } catch (e) {
    console.error('Failed to fetch payment profile from Prism:', e);
  }

  return jsonResponse(profile, 200, corsHeaders);
}

// Phase 2: Catalog Search
async function handleSearch(request: Request, corsHeaders: Record<string, string>): Promise<Response> {
  const body = await request.json() as SearchRequest;
  const filters = body.filters || {};

  // Find matching variants from catalog
  const results: SearchResult['items'] = [];
  
  for (const route of (catalogData as any).routes) {
    // Filter by origin/destination if specified
    if (filters.origin && !route.origin.toLowerCase().includes(filters.origin.toLowerCase())) {
      continue;
    }
    if (filters.destination && !route.destination.toLowerCase().includes(filters.destination.toLowerCase())) {
      continue;
    }

    for (const train of route.trains) {
      for (const variant of train.variants) {
        // Skip unavailable variants
        if (!variant.available) {
          continue;
        }
        // Filter by class and seat type
        if (filters.travel_class && variant.class !== filters.travel_class) {
          continue;
        }
        if (filters.seat_type && filters.seat_type !== 'any' && variant.seat_type !== filters.seat_type) {
          continue;
        }

        results.push({
          id: variant.id,
          type: 'train_ticket',
          name: `${train.number} - ${variant.class} class${variant.seat_type !== 'any' ? ` (${variant.seat_type})` : ''}`,
          description: `${route.origin} → ${route.destination} | Dep: ${train.departure} Arr: ${train.arrival}`,
          price: variant.price,
          metadata: {
            train_number: train.number,
            origin: route.origin,
            destination: route.destination,
            departure: train.departure,
            arrival: train.arrival,
            class: variant.class,
            seat_type: variant.seat_type
          }
        });
      }
    }
  }

  return jsonResponse({ items: results }, 200, corsHeaders);
}

// Phase 3: Checkout Create
async function handleCheckoutCreate(
  request: Request,
  corsHeaders: Record<string, string>,
  env: Env
): Promise<Response> {
  const body = await request.json() as CheckoutSessionCreateRequest;
  
  // Generate session ID
  const sessionId = `sess_${generateId()}`;
  
  // Calculate line items with prices from catalog
  const lineItems = body.line_items.map(item => {
    const variant = findVariantById(item.variant_id);
    if (!variant) {
      throw new Error(`Variant ${item.variant_id} not found`);
    }
    
    const unitPrice = variant.price;
    const totalPrice = {
      amount: String(parseInt(unitPrice.amount) * item.quantity),
      currency: unitPrice.currency
    };
    
    return {
      variant_id: item.variant_id,
      quantity: item.quantity,
      unit_price: unitPrice,
      total_price: totalPrice,
      name: variant.name
    };
  });

  // Calculate totals
  const subtotal = lineItems.reduce((sum, item) => sum + parseInt(item.total_price.amount), 0);
  const totals = {
    subtotal: { amount: String(subtotal), currency: 'USD' },
    total: { amount: String(subtotal), currency: 'USD' }
  };

  // Build resource for this checkout session
  const origin = new URL(request.url).origin;
  const resourceUrl = `${origin}/checkout-sessions/${sessionId}`;
  const description = lineItems.map(li => li.name).join(', ');

  // Get payment handlers from Prism with converted amounts
  const paymentHandlers = await fetchCheckoutHandlers(env, subtotal, 'USD', resourceUrl, description);

  const session: CheckoutSession = {
    id: sessionId,
    status: 'open',
    line_items: lineItems,
    totals,
    buyer: body.buyer,
    payment_handlers: paymentHandlers,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  // Store in memory
  sessions.set(sessionId, session);

  return jsonResponse(session, 201, corsHeaders);
}

// Phase 3: Checkout Update
async function handleCheckoutUpdate(
  request: Request,
  sessionId: string,
  corsHeaders: Record<string, string>,
  env: Env
): Promise<Response> {
  const session = sessions.get(sessionId);
  if (!session) {
    return jsonResponse({ error: 'Session not found' }, 404, corsHeaders);
  }

  const body = await request.json() as Partial<CheckoutSessionCreateRequest>;

  // Update buyer info if provided
  if (body.buyer) {
    session.buyer = { ...session.buyer, ...body.buyer };
  }

  // Update line items if provided
  if (body.line_items) {
    const lineItems = body.line_items.map(item => {
      const variant = findVariantById(item.variant_id);
      if (!variant) {
        throw new Error(`Variant ${item.variant_id} not found`);
      }
      
      const unitPrice = variant.price;
      const totalPrice = {
        amount: String(parseInt(unitPrice.amount) * item.quantity),
        currency: unitPrice.currency
      };
      
      return {
        variant_id: item.variant_id,
        quantity: item.quantity,
        unit_price: unitPrice,
        total_price: totalPrice,
        name: variant.name
      };
    });

    session.line_items = lineItems;
    
    // Recalculate totals and payment handlers with new amount
    const subtotal = lineItems.reduce((sum, item) => sum + parseInt(item.total_price.amount), 0);
    session.totals = {
      subtotal: { amount: String(subtotal), currency: 'USD' },
      total: { amount: String(subtotal), currency: 'USD' }
    };
    const origin = new URL(request.url).origin;
    const resourceUrl = `${origin}/checkout-sessions/${sessionId}`;
    const description = lineItems.map(li => li.name).join(', ');
    session.payment_handlers = await fetchCheckoutHandlers(env, subtotal, 'USD', resourceUrl, description);
  }

  session.updated_at = new Date().toISOString();
  sessions.set(sessionId, session);

  return jsonResponse(session, 200, corsHeaders);
}

// Phase 4: Checkout Complete with Prism Integration
async function handleCheckoutComplete(
  request: Request,
  sessionId: string,
  corsHeaders: Record<string, string>,
  env: Env
): Promise<Response> {
  const session = sessions.get(sessionId);
  if (!session) {
    return jsonResponse({ error: 'Session not found' }, 404, corsHeaders);
  }

  if (session.status !== 'open') {
    return jsonResponse({ error: 'Session already processed' }, 400, corsHeaders);
  }

  const body = await request.json() as CheckoutCompleteRequest;

  // Extract payment credential
  if (!body.payment?.instruments?.length) {
    return jsonResponse({ error: 'No payment instruments provided' }, 400, corsHeaders);
  }

  const instrument = body.payment.instruments[0];
  const credential = instrument.credential;

  console.log('[Checkout Complete] Credential received:');
  console.log(JSON.stringify(credential, null, 2));

  // Forward credential directly to Prism
  const prismRequest = credential;

  console.log('[Checkout Complete] Prism settle request:');
  console.log(JSON.stringify(prismRequest, null, 2));

  console.log('[Checkout Complete] Prism settle request:');
  console.log(JSON.stringify(prismRequest, null, 2));

  let settled = false;
  let settlementError: string | undefined;
  let txHash: string | undefined;

  try {
    const prismResponse = await fetch(`${env.PRISM_BASE_URL}/api/v2/payment/settle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': env.PRISM_FACILITATOR_API_KEY,
      },
      body: JSON.stringify(prismRequest)
    });

    const responseBody = await prismResponse.text();
    console.log(`[Checkout Complete] Prism response (${prismResponse.status}):`, responseBody);

    if (!prismResponse.ok) {
      settlementError = `Prism settle failed (${prismResponse.status}): ${responseBody}`;
    } else {
      const prismResult = JSON.parse(responseBody) as PrismSettleResponse;
      settled = prismResult.success;
      txHash = prismResult.transaction;
      settlementError = prismResult.errorReason;
    }
  } catch (error) {
    console.error('Prism call failed:', error);
    settlementError = `Prism call failed: ${error instanceof Error ? error.message : 'Unknown error'}`;
  }

  // Update session status
  session.status = settled ? 'completed' : 'failed';
  session.updated_at = new Date().toISOString();
  sessions.set(sessionId, session);

  if (!settled) {
    return jsonResponse(
      {
        error: 'Payment settlement failed',
        message: settlementError,
        session
      },
      402,
      corsHeaders
    );
  }

  // Create order
  const orderId = `ord_${generateId()}`;
  const order: Order = {
    id: orderId,
    status: 'confirmed',
    line_items: session.line_items,
    totals: session.totals,
    buyer: session.buyer,
    payment: {
      handler_id: instrument.handler_id,
      status: 'settled',
      transaction: txHash,
      settled_at: new Date().toISOString()
    },
    created_at: new Date().toISOString()
  };

  orders.set(orderId, order);

  return jsonResponse({ order, session }, 200, corsHeaders);
}

// Phase 4: Order Retrieval
function handleOrderGet(orderId: string, corsHeaders: Record<string, string>): Response {
  const order = orders.get(orderId);
  if (!order) {
    return jsonResponse({ error: 'Order not found' }, 404, corsHeaders);
  }

  return jsonResponse(order, 200, corsHeaders);
}

// Helper functions
async function fetchCheckoutHandlers(
  env: Env,
  amountCents: number,
  currency: string,
  resourceUrl: string,
  description: string
): Promise<Record<string, any[]>> {
  try {
    const resp = await fetch(`${env.PRISM_BASE_URL}/api/v2/merchant/checkout-prepare`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': env.PRISM_FACILITATOR_API_KEY,
      },
      body: JSON.stringify({
        amount: String(amountCents),
        currency,
        resource: { url: resourceUrl, description },
      }),
    });
    if (!resp.ok) {
      console.error(`Prism checkout-prepare failed (${resp.status}):`, await resp.text());
      return {};
    }
    return await resp.json() as Record<string, any[]>;
  } catch (e) {
    console.error('Failed to fetch checkout handlers from Prism:', e);
    return {};
  }
}

function findVariantById(variantId: string): { price: MoneyAmount; name: string } | null {
  for (const route of (catalogData as any).routes) {
    for (const train of route.trains) {
      for (const variant of train.variants) {
        if (variant.id === variantId) {
          return {
            price: variant.price,
            name: `${train.number} - ${variant.class} class${variant.seat_type !== 'any' ? ` (${variant.seat_type})` : ''}`
          };
        }
      }
    }
  }
  return null;
}

function generateId(): string {
  return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
}

function jsonResponse(data: any, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers
    }
  });
}
