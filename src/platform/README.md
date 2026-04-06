# UCP Agent Platform

AI-powered agent platform implementing the Universal Commerce Protocol (UCP) with x402 crypto payment support.

## Status

**Implemented**:
- UCP Module (decoupled, contract-based)
- Discovery, Search, Checkout Create/Update
- Agent orchestrator with Vercel AI SDK
- OpenAI provider support
- Config file-based setup

**Pending**:
- x402 wallet integration (awaiting external tool)
- Checkout complete with payment
- Additional AI providers (Anthropic, GitHub Copilot)

## Architecture

```
src/platform/
├── ucp/                  # Fully decoupled UCP module
│   ├── contract.ts       # Tool interfaces (agent boundary)
│   ├── client.ts         # HTTP client for merchants
│   ├── tools/            # Tool implementations
│   └── types.ts          # UCP domain types
│
├── agent/                # Agent orchestration
│   ├── config.ts         # Config loader
│   ├── orchestrator.ts   # Main agent logic
│   ├── tools.ts          # UCP → AI SDK tool converter
│   └── index.ts          # CLI entry point
│
├── config.json           # Configuration (gitignored)
└── test.ts               # Integration tests
```

## Setup

### 1. Install Dependencies

```bash
cd src/platform
npm install
```

### 2. Configure

Copy example config:
```bash
cp config.example.json config.json
```

Edit `config.json`:
```json
{
  "ai": {
    "provider": "openai/gpt-4o-mini",
    "apiKey": "<your-openai-api-key>"
  },
  "merchant": {
    "url": "http://localhost:8787"
  },
  "wallet": {
    "type": "cli",
    "command": "x402-sign"
  }
}
```

### 3. Start Merchant

In another terminal:
````bash
cd src/merchant
npm run dev
```

### 4. Test UCP Integration

```bash
npm test
```

Expected output:
```
Testing UCP Module...

1. Testing discovery...
✓ Discovery successful
  Payment handlers: [ 'xyz.fd.prism_payment' ]

2. Testing search...
✓ Search successful
  Found 3 items
  Example: FR 9522 - business class (window) - 5400 EUR

3. Testing checkout create...
✓ Checkout create successful
  Session ID: sess_...
  Status: open
  Total: 5400 EUR

✓ All tests passed!
```

### 5. Run Agent (interactive)

```bash
npm run dev
```

Example interaction:
```
You: Find business class window seats from Milan to Bologna
[Agent]: [calls ucp_discover and ucp_search]
[Agent]: I found 3 options for you...

You: Book the first one for John Doe (john@example.com)
[Agent]: [calls ucp_checkout_create]
[Agent]: Checkout created! Session ID: sess_...
```

## Configuration Options

### AI Providers

Currently supported:
- `openai/gpt-4o`
- `openai/gpt-4o-mini`
- `openai/gpt-3.5-turbo`

Coming soon:
- `anthropic/claude-3-5-sonnet-20241022`
- `github/copilot`

### Merchant URL

Point to any UCP-compliant merchant:
- Local: `http://localhost:8787`
- Production: `https://merchant.example.com`

### Wallet Integration

Two modes:
- `"type": "mcp"` - MCP tool integration
- `"type": "cli"` - CLI command execution

## UCP Module

The UCP module is **fully decoupled** from the agent:

**Contract** (`ucp/contract.ts`):
```typescript
export interface UCPTools {
  discover(input: DiscoverInput): Promise<UCPToolOutput>;
  search(input: SearchInput): Promise<UCPToolOutput>;
  checkoutCreate(input: CheckoutCreateInput): Promise<UCPToolOutput>;
  checkoutUpdate(input: CheckoutUpdateInput): Promise<UCPToolOutput>;
  checkoutComplete(input: CheckoutCompleteInput): Promise<UCPToolOutput>;
}
```

**Usage** (agent never imports implementations):
```typescript
import type { UCPTools } from '../ucp/contract';
import { createUCPTools } from '../ucp';

const ucpTools: UCPTools = createUCPTools();
const result = await ucpTools.discover({ merchantUrl });
```

## Testing

### Unit Test
```bash
npm test
```

Tests UCP tools against local merchant.

### Manual Agent Test

1. Start merchant: `cd src/merchant && npm run dev`
2. Start agent: `cd src/platform && npm run dev`
3. Chat with the agent

## Next Steps

### 1. x402 Wallet Integration

Waiting for external wallet tool (MCP or CLI). Once provided:

1. Create `agent/wallet.ts` with executors
2. Add `x402_sign` tool to `agent/tools.ts`
3. Update orchestrator to handle payment flow
4. Test checkout complete with signed credential

### 2. Additional AI Providers

Add to `agent/orchestrator.ts`:
```typescript
if (providerName === 'anthropic') {
  return anthropic(model);
}
if (providerName === 'github') {
  return githubCopilot(model);
}
```

### 3. UCP Module Extraction

After implementation, evaluate:
- MCP server wrapper (multi-agent use)
- NPM package (multi-project use)
- Keep as-is (simplicity)

See `TODO-platform.md` for criteria.

## Files

### UCP Module
- `ucp/contract.ts` - Tool interfaces
- `ucp/client.ts` - HTTP client
- `ucp/tools/index.ts` - Tool implementations
- `ucp/types.ts` - Domain types
- `ucp/index.ts` - Public exports

### Agent Module
- `agent/config.ts` - Config loader
- `agent/orchestrator.ts` - Main agent loop
- `agent/tools.ts` - UCP → AI SDK converter
- `agent/index.ts` - CLI entry point

### Config
- `config.json` - Active config (gitignored)
- `config.example.json` - Template (committed)

### Tests
- `test.ts` - Integration test script

## Troubleshooting

**"config.json not found"**
- Copy `config.example.json` to `config.json`

**"Discovery failed: 404"**
- Make sure merchant is running on `http://localhost:8787`
- Check `config.json` merchant URL

**"Invalid provider format"**
- Use format: `provider/model` (e.g., `openai/gpt-4o-mini`)

**TypeScript errors**
- Run `npm run build` to see compilation errors
- All imports must use `.js` extensions (ES modules)

## License

MIT
