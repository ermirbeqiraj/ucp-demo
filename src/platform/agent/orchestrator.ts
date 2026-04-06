// Agent Orchestrator

import { CopilotClient, approveAll } from '@github/copilot-sdk';
import { createAgentTools, resetStepCounter } from './tools.js';
import type { OnStepFn } from './tools.js';
import type { Config } from './config.js';

export class AgentOrchestrator {
  private config: Config;
  private client: CopilotClient;

  constructor(config: Config) {
    this.config = config;
    // Strip GITHUB_TOKEN from env — the ghp_ PAT lacks Copilot API access.
    // Without it, the CLI falls back to the keyring OAuth token which works.
    const env = { ...process.env };
    delete env.GITHUB_TOKEN;
    this.client = new CopilotClient({ env });
  }

  async execute(userMessage: string): Promise<string> {
    return this.run(userMessage);
  }

  async executeStreaming(userMessage: string, onStep: OnStepFn): Promise<string> {
    return this.run(userMessage, onStep);
  }

  private async run(userMessage: string, onStep?: OnStepFn): Promise<string> {
    resetStepCounter();
    console.log('\n[User]:', userMessage);
    console.log('[Agent]: Processing...\n');

    const tools = createAgentTools(this.config.wallet, onStep);

    const systemPrompt = `You are a helpful shopping assistant that helps users discover, search, and purchase products from UCP merchants.

You have two tools:
- http_request: Make HTTP requests to merchant endpoints (GET, POST, PUT)
- wallet_authorize_payment: Authorize x402 crypto payments via the wallet

The merchant URL is ${this.config.merchant.url}.

## How to shop via UCP

Follow these steps IN ORDER:

1. DISCOVER: Call GET ${this.config.merchant.url}/.well-known/ucp to check merchant capabilities.
   Include headers: Content-Type: application/json, UCP-Agent: profile="https://platform.example/ucp/profile"

2. SEARCH: Call POST ${this.config.merchant.url}/search with { "query": "...", "filters": { ... } }
   Present results clearly with names, prices, and variant IDs.

3. CHECKOUT: When user picks items, call POST ${this.config.merchant.url}/checkout-sessions with:
   { "line_items": [{ "variant_id": "...", "quantity": 1 }], "buyer": { "given_name": "...", "family_name": "...", "email": "..." } }
   Save the session ID and payment_handlers from the response.

4. PAYMENT: From the checkout response, find the payment handler with id "x402" in payment_handlers["xyz.fd.prism_payment"].
   Take its entire "config" object and pass it AS-IS to wallet_authorize_payment as the paymentRequirements parameter.
   Do NOT extract or reconstruct individual fields. The config object already contains x402Version, resource, and accepts.
   Then call wallet_authorize_payment with: { "paymentRequirements": <the entire config object> }

5. COMPLETE: The wallet_authorize_payment tool returns a data object containing { status, authorization }.
   Take the ENTIRE response from wallet_authorize_payment and pass it as the "credential" field.
   Call POST ${this.config.merchant.url}/checkout-sessions/{sessionId}/complete with:
   { "payment": { "instruments": [{ "handler_id": "x402", "type": "x402", "credential": <entire wallet response as-is> }] } }
   Do NOT extract or modify any part of the wallet response. Pass it through exactly.
   The response contains order.payment.transaction which is the blockchain transaction hash.
   IMPORTANT: Always show the transaction hash in your receipt. It is the on-chain proof of payment.

Always include these headers in every http_request:
  Content-Type: application/json
  UCP-Agent: profile="https://platform.example/ucp/profile"

Never modify the credential from the wallet. Pass it through exactly as received.
Your wallet is configured and ready to authorize x402 crypto payments.

When an order is confirmed, always show a receipt including:
- Order ID
- Transaction hash (from order.payment.transaction) as a blockchain proof of payment
- Total paid
- Settlement status

## CRITICAL: All monetary amounts are in minor units (ISO 4217)

Every amount from the merchant is in the currency's smallest unit. You MUST divide before displaying.

| Currency | Exponent | Divide by | Example: 500 means |
|----------|----------|-----------|---------------------|
| USD      | 2        | 100       | $5.00               |
| EUR      | 2        | 100       | 5.00 EUR            |
| GBP      | 2        | 100       | 5.00 GBP            |
| JPY      | 0        | 1         | 500 JPY             |
| KWD      | 3        | 1000      | 0.500 KWD           |

NEVER display raw amounts to the user. Always convert: amount / (10 ^ exponent).
For example, if the merchant returns { "amount": "350", "currency": "USD" }, display $3.50, NOT $350.`;

    try {
      const session = await this.client.createSession({
        model: this.config.ai.model,
        onPermissionRequest: approveAll,
        tools,
        systemMessage: { content: systemPrompt },
      });

      const response = await session.sendAndWait({ prompt: userMessage }, 180_000);
      const text = response?.data?.content ?? 'No response from agent.';

      console.log('[Agent]:', text);
      return text;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error('[Error]:', errorMessage);
      console.error('[Full Error]:', error);
      return `Sorry, I encountered an error: ${errorMessage}`;
    }
  }
}
