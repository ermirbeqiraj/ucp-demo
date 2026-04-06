// Test runner: sends scenario prompts to the platform /run SSE endpoint and logs results

const BASE_URL = process.env.PLATFORM_URL || 'http://localhost:3001';

interface StepEvent {
  step: number;
  tool: string;
  input: unknown;
  output?: unknown;
  error?: string;
  status: string;
  durationMs?: number;
}

interface ScenarioResult {
  name: string;
  passed: boolean;
  response: string;
  steps: StepEvent[];
  checks: { label: string; passed: boolean }[];
  error?: string;
}

async function runScenario(name: string, prompt: string, checks: (response: string, steps: StepEvent[]) => { label: string; passed: boolean }[]): Promise<ScenarioResult> {
  const steps: StepEvent[] = [];
  let response = '';

  try {
    const res = await fetch(`${BASE_URL}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: prompt }),
    });

    const text = await res.text();

    // Parse SSE events
    for (const block of text.split('\n\n')) {
      const lines = block.trim().split('\n');
      let event = '';
      let data = '';
      for (const line of lines) {
        if (line.startsWith('event: ')) event = line.slice(7);
        if (line.startsWith('data: ')) data = line.slice(6);
      }
      if (!event || !data) continue;

      try {
        const parsed = JSON.parse(data);
        if (event === 'step') steps.push(parsed);
        if (event === 'done') response = parsed.text;
        if (event === 'error') throw new Error(parsed.message);
      } catch (e) {
        if (event === 'error') throw e;
      }
    }

    const checkResults = checks(response, steps);
    const passed = checkResults.every(c => c.passed);

    return { name, passed, response, steps, checks: checkResults };
  } catch (err) {
    return {
      name,
      passed: false,
      response,
      steps,
      checks: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// -- Scenarios --

const scenarios = [
  {
    name: '01-discover',
    prompt: 'Discover the merchant at http://localhost:8787. Just tell me what UCP services and payment methods it supports, nothing else.',
    checks: (response: string, steps: StepEvent[]) => {
      const httpSteps = steps.filter(s => s.tool === 'http_request');
      const discoverStep = httpSteps.find(s => {
        const input = s.input as any;
        return input?.method === 'GET' && input?.url?.includes('.well-known/ucp');
      });
      return [
        { label: 'Used http_request tool', passed: httpSteps.length > 0 },
        { label: 'Called GET /.well-known/ucp', passed: !!discoverStep },
        { label: 'Response mentions UCP or services', passed: /ucp|service|shopping/i.test(response) },
        { label: 'Response mentions x402 or payment', passed: /x402|payment/i.test(response) },
      ];
    },
  },
  {
    name: '02-search',
    prompt: 'Search for business class trains from Milan to Bologna.',
    checks: (response: string, steps: StepEvent[]) => {
      const httpSteps = steps.filter(s => s.tool === 'http_request');
      const searchStep = httpSteps.find(s => {
        const input = s.input as any;
        return input?.method === 'POST' && input?.url?.includes('/search');
      });
      return [
        { label: 'Used http_request tool', passed: httpSteps.length > 0 },
        { label: 'Called POST /search', passed: !!searchStep },
        { label: 'Response mentions train or ticket', passed: /train|ticket|FR|freccia/i.test(response) },
        { label: 'Response mentions price', passed: /\d+.*USD|\$\d+|USDC|price/i.test(response) },
      ];
    },
  },
  {
    name: '03-checkout-no-pay',
    prompt: 'I want a standard ticket on the noon train from Milan to Bologna. Name: Marco Rossi, email: marco@example.com. Create the checkout but do NOT pay.',
    checks: (response: string, steps: StepEvent[]) => {
      const httpSteps = steps.filter(s => s.tool === 'http_request');
      const checkoutStep = httpSteps.find(s => {
        const input = s.input as any;
        return input?.method === 'POST' && input?.url?.includes('/checkout-sessions') && !input?.url?.includes('/complete');
      });
      const walletSteps = steps.filter(s => s.tool === 'wallet_authorize_payment');
      return [
        { label: 'Created checkout session', passed: !!checkoutStep },
        { label: 'Did NOT call wallet', passed: walletSteps.length === 0 },
        { label: 'Response mentions session or checkout', passed: /session|checkout/i.test(response) },
        { label: 'Response mentions total or price', passed: /total|price|\d+/i.test(response) },
      ];
    },
  },
  {
    name: '04-full-purchase',
    prompt: 'Book me a standard ticket on the noon train from Milan to Bologna. Name: Elena Bianchi, email: elena@example.com. Go ahead and pay for it.',
    checks: (response: string, steps: StepEvent[]) => {
      const httpSteps = steps.filter(s => s.tool === 'http_request');
      const walletSteps = steps.filter(s => s.tool === 'wallet_authorize_payment');
      const checkoutCreate = httpSteps.find(s => {
        const input = s.input as any;
        return input?.method === 'POST' && input?.url?.includes('/checkout-sessions') && !input?.url?.includes('/complete');
      });
      const completeStep = httpSteps.find(s => {
        const input = s.input as any;
        return input?.method === 'POST' && input?.url?.includes('/complete');
      });
      return [
        { label: 'Created checkout session', passed: !!checkoutCreate },
        { label: 'Called wallet_authorize_payment', passed: walletSteps.length > 0 },
        { label: 'Called checkout complete', passed: !!completeStep },
        { label: 'Response mentions order or confirmed', passed: /order|confirmed|confirmation|complete/i.test(response) },
        { label: 'Response shows transaction hash', passed: /transaction|tx_?hash|0x[a-f0-9]{10,}/i.test(response) },
      ];
    },
  },
  {
    name: '05a-empty-results',
    prompt: 'Find me a train from London to Paris.',
    checks: (response: string, steps: StepEvent[]) => {
      const httpSteps = steps.filter(s => s.tool === 'http_request');
      const searchStep = httpSteps.find(s => {
        const input = s.input as any;
        return input?.method === 'POST' && input?.url?.includes('/search');
      });
      return [
        { label: 'Called POST /search', passed: !!searchStep },
        { label: 'Response handles no results', passed: /no|empty|not found|unavailable|don.t have|aren.t any|couldn.t find/i.test(response) },
      ];
    },
  },
  {
    name: '05d-multiple-items',
    prompt: 'Book two tickets on the noon train from Milan to Bologna: one business and one standard. Name: Test User, email: test@example.com. Create checkout only, do not pay.',
    checks: (response: string, steps: StepEvent[]) => {
      const httpSteps = steps.filter(s => s.tool === 'http_request');
      const checkoutStep = httpSteps.find(s => {
        const input = s.input as any;
        if (input?.method !== 'POST' || !input?.url?.includes('/checkout-sessions') || input?.url?.includes('/complete')) return false;
        const items = input?.body?.line_items;
        return Array.isArray(items) && items.length >= 2;
      });
      const walletSteps = steps.filter(s => s.tool === 'wallet_authorize_payment');
      return [
        { label: 'Created checkout with 2+ items', passed: !!checkoutStep },
        { label: 'Did NOT call wallet', passed: walletSteps.length === 0 },
        { label: 'Response mentions both tickets', passed: /business/i.test(response) && /standard/i.test(response) },
      ];
    },
  },
];

// -- Runner --

async function main() {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`UCP Platform Test Runner`);
  console.log(`Target: ${BASE_URL}`);
  console.log(`${'='.repeat(60)}\n`);

  // Quick health check
  try {
    const health = await fetch(BASE_URL);
    if (!health.ok) throw new Error(`${health.status}`);
  } catch {
    console.error(`✗ Platform not reachable at ${BASE_URL}`);
    console.error(`  Start it with: npm run dev`);
    process.exit(1);
  }

  const results: ScenarioResult[] = [];

  for (const scenario of scenarios) {
    console.log(`▶ ${scenario.name}: "${scenario.prompt.slice(0, 60)}..."`);

    const result = await runScenario(scenario.name, scenario.prompt, scenario.checks);
    results.push(result);

    if (result.error) {
      console.log(`  ✗ ERROR: ${result.error}`);
    } else {
      for (const check of result.checks) {
        console.log(`  ${check.passed ? '✓' : '✗'} ${check.label}`);
      }
      console.log(`  Steps: ${result.steps.map(s => s.tool).join(' → ')}`);
      console.log(`  Response: ${result.response.slice(0, 120)}...`);
    }

    console.log(`  Result: ${result.passed ? 'PASS' : 'FAIL'}\n`);
  }

  // Summary
  const passed = results.filter(r => r.passed).length;
  const total = results.length;

  console.log(`${'='.repeat(60)}`);
  console.log(`Results: ${passed}/${total} passed`);
  console.log(`${'='.repeat(60)}\n`);

  process.exit(passed === total ? 0 : 1);
}

main();
