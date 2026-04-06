// Agent Tools: http_request + wallet_authorize_payment

import { defineTool } from '@github/copilot-sdk';
import { createWalletClient } from '../wallet/index.js';
import type { WalletConfig } from '../wallet/index.js';
import { appendFileSync, mkdirSync } from 'fs';
import { resolve } from 'path';

const LOG_DIR = resolve(process.cwd(), '../../.logs');
try { mkdirSync(LOG_DIR, { recursive: true }); } catch {}

function logToFile(label: string, data: unknown) {
  const ts = new Date().toISOString();
  const line = `[${ts}] ${label}: ${JSON.stringify(data, null, 2)}\n`;
  try { appendFileSync(resolve(LOG_DIR, 'platform.log'), line); } catch {}
}

export interface StepEvent {
  step: number;
  tool: string;
  input: unknown;
  output?: unknown;
  error?: string;
  status: 'running' | 'done' | 'error';
  durationMs?: number;
}

export type OnStepFn = (event: StepEvent) => void;

let _stepCounter = 0;
const MAX_TOOL_CALLS = 7;

function wrap<TInput, TOutput>(
  name: string,
  fn: (input: TInput) => Promise<TOutput>,
  onStep?: OnStepFn
): (input: TInput) => Promise<TOutput> {
  return async (input: TInput) => {
    const step = ++_stepCounter;
    if (step > MAX_TOOL_CALLS) {
      throw new Error(`Tool call limit reached (${MAX_TOOL_CALLS}). Stop and present results to the user.`);
    }
    const start = Date.now();
    onStep?.({ step, tool: name, input, status: 'running' });
    logToFile(`TOOL[${step}] ${name} INPUT`, input);
    try {
      const output = await fn(input);
      logToFile(`TOOL[${step}] ${name} OUTPUT`, output);
      onStep?.({ step, tool: name, input, output, status: 'done', durationMs: Date.now() - start });
      return output;
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      logToFile(`TOOL[${step}] ${name} ERROR`, error);
      onStep?.({ step, tool: name, input, error, status: 'error', durationMs: Date.now() - start });
      throw err;
    }
  };
}

export function resetStepCounter() {
  _stepCounter = 0;
}

export function createAgentTools(walletConfig?: WalletConfig, onStep?: OnStepFn) {
  const wallet = walletConfig ? createWalletClient(walletConfig) : null;

  return [
    defineTool('http_request', {
      description: 'Make an HTTP request to any URL. Use this to call UCP merchant endpoints (discover, search, checkout, complete).',
      parameters: {
        type: 'object',
        properties: {
          method: { type: 'string', enum: ['GET', 'POST', 'PUT'], description: 'HTTP method' },
          url: { type: 'string', description: 'Full URL to call' },
          body: { type: 'object', description: 'JSON body (for POST/PUT)' },
          headers: { type: 'object', description: 'Additional HTTP headers' },
        },
        required: ['method', 'url'],
      },
      handler: wrap('http_request', async (args: { method: string; url: string; body?: any; headers?: Record<string, string> }) => {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'UCP-Agent': 'profile="https://platform.example/ucp/profile"',
          ...args.headers,
        };

        const init: RequestInit = { method: args.method, headers };
        if (args.body && (args.method === 'POST' || args.method === 'PUT')) {
          init.body = JSON.stringify(args.body);
        }

        const response = await fetch(args.url, init);
        const responseBody = await response.text();

        let data: any;
        try {
          data = JSON.parse(responseBody);
        } catch {
          data = responseBody;
        }

        return { status: response.status, body: data };
      }, onStep),
    }),

    defineTool('wallet_authorize_payment', {
      description: 'Authorize an x402 crypto payment. Pass the ENTIRE config object from payment_handlers["xyz.fd.prism_payment"][0].config exactly as received from the checkout session. Do NOT extract or modify individual fields.',
      parameters: {
        type: 'object',
        properties: {
          paymentRequirements: {
            type: 'object',
            description: 'The complete config object from the checkout session payment handler. Pass it exactly as received, with no modifications.',
          },
        },
        required: ['paymentRequirements'],
      },
      handler: wrap('wallet_authorize_payment', async (args: {
        paymentRequirements: any;
      }) => {
        if (!wallet) {
          throw new Error('No wallet configured');
        }

        const walletData = await wallet.authorizePayment(args.paymentRequirements, true);

        // Return the wallet data object (status + authorization).
        // The agent passes this as the credential when completing checkout.
        return walletData;
      }, onStep),
    }),
  ];
}
