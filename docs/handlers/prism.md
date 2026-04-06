# Prism Payment Handler

* **Handler Name:** `xyz.fd.prism_payment`
* **Version:** `2026-01-23`

## Introduction

This handler integrates Finance District's Prism settlement infrastructure
into UCP, allowing businesses to accept stablecoin payments on the chains and
tokens they configure in the Prism console. At checkout the platform's wallet
produces an x402 authorization, the business forwards it to Prism, and Prism
settles the transfer on-chain.

### Key Benefits

* Crypto-native payments settled on-chain with blockchain proof (txHash)
* No card networks, no tokenization step: wallet signs, Prism settles
* Platform never handles sensitive data; the wallet produces a self-contained
  authorization envelope

### Integration Guide

| Participant  | Integration Section                           |
| :----------- | :-------------------------------------------- |
| **Business** | [Business Integration](#business-integration) |
| **Platform** | [Platform Integration](#platform-integration) |

---

## Participants

> **Note on Terminology:**
> While this specification refers to the participant as the **"business,"**
> technical schema fields may retain the standard industry nomenclature
> **`merchant_*`** (e.g., `merchant_id`). Mappings are documented below.

| Participant  | Role                                                                  | Prerequisites                                          |
| :----------- | :-------------------------------------------------------------------- | :----------------------------------------------------- |
| **Business** | Advertises handler, receives x402 credentials, forwards to Prism      | Yes, onboarded with Finance District (Prism API key)   |
| **Platform** | Discovers handler, authorizes x402 payment via wallet, submits checkout | Yes, has an x402-capable signing wallet                |
| **Prism**    | Prepares payment requirements, settles payments on-chain               | Operated by Finance District                           |

```text
+------------+                   +-----------+                   +----------+
|  Platform  |                   |  Business |                   |  Prism   |
|  (Wallet)  |                   | (Merchant)|                   |  (FD)    |
+-----+------+                   +-----+-----+                   +----+-----+
      |                                |                              |
      |  1. GET /.well-known/ucp       |                              |
      |------------------------------->|  (fetches handlers from      |
      |                                |   Prism at discovery)        |
      |                                |----------------------------->|
      |                                |<-----------------------------|
      |  2. Profile with handler       |                              |
      |<-------------------------------|                              |
      |                                |                              |
      |  3. POST /checkout-sessions    |                              |
      |------------------------------->|  (Prism resolves merchant's  |
      |                                |   chain/token/conditions     |
      |                                |   into x402 payment reqs)   |
      |                                |----------------------------->|
      |                                |<-----------------------------|
      |  4. Session + payment reqs     |                              |
      |<-------------------------------|                              |
      |                                |                              |
      |  5. Wallet signs x402          |                              |
      |     authorization              |                              |
      |                                |                              |
      |  6. POST /checkout-sessions    |                              |
      |     /{id}/complete             |                              |
      |------------------------------->|  (forwards credential        |
      |                                |   to Prism for settlement)   |
      |                                |----------------------------->|
      |                                |                              |
      |                                |  7. On-chain settlement      |
      |                                |<-----------------------------|
      |  8. Order + txHash             |                              |
      |<-------------------------------|                              |
```

---

## Business Integration

### Prerequisites

Businesses **MUST** complete onboarding with Finance District's Prism platform
before advertising this handler. During onboarding, the merchant configures
their preferred chains, tokens, and settlement wallet address in the Prism
console.

### Handler Configuration

Businesses advertise support for this handler in their UCP profile's
`payment_handlers` registry.

#### Handler Schema

**Schema URL:** `https://prism-gw.test.1stdigital.tech/ucp/schema.json`

The handler schema defines three config variants for different contexts. See
[Payment Handler Guide: Defining the Schema](https://ucp.dev/2026-01-23/docs/specification/payment-handler-guide#defining-the-schema)
for the full pattern.

| Config Variant    | Context            | Purpose                                          |
| :---------------- | :----------------- | :----------------------------------------------- |
| `business_config` | Business discovery | None. The handler is advertised without config; chain/token preferences are managed in Prism. |
| `platform_config` | Platform discovery | None. The platform declares handler support without config. |
| `response_config` | Checkout responses | Runtime: UCP handler config with x402 `paymentRequirements` inside `config` |

#### Response Config Fields

At checkout time, the business calls Prism's `checkout-prepare` endpoint.
Prism resolves the merchant's pre-configured profile (chosen chains, tokens,
conditions) and returns a UCP-compatible handler object. Inside the `config`
field of that object is an x402-compliant `paymentRequirements` payload,
with amounts and addresses already resolved. The business returns this
directly to the platform as part of the checkout session response.

The `config` object conforms to the [x402 Payment Requirements specification](https://github.com/coinbase/x402/blob/main/specs/x402-specification-v2.md)

#### Example Business Handler Declaration (Discovery)

```json
{
  "ucp": {
    "version": "2026-01-23",
    "payment_handlers": {
      "xyz.fd.prism_payment": [
        {
          "id": "prism_default",
          "version": "2026-01-23"
        }
      ]
    }
  }
}
```

Note: The business declares the handler without `config`, `spec`, `schema`, or
`available_instruments` at discovery time. All payment details are resolved at
checkout via Prism.

#### Example Response Config (Checkout Session)

```json
{
  "id": "prism_default",
  "version": "2026-01-23",
  "config": {
    "x402Version": 2,
    "resource": {
      "url": "https://merchant.example/checkout-sessions/sess_abc123",
      "description": "FR 9530 - business class (window)"
    },
    "accepts": [
      {
        "scheme": "exact",
        "network": "eip155:84532",
        "amount": "5000000",
        "asset": "0x036cbd53842c5426634e7929541ec2318f3dcf7e",
        "payTo": "0x40a01003f7543a3a3ee64fFB05504173BDb1C4fD",
        "maxTimeoutSeconds": 300,
        "extra": {
          "name": "USDC",
          "version": "2"
        }
      },
      {
        "scheme": "exact",
        "network": "eip155:97",
        "amount": "5000000000000000000",
        "asset": "0xaB27f55DB008704Ed8098f0dfBCf5e1aA387b9d9",
        "payTo": "0x40a01003f7543a3a3ee64fFB05504173BDb1C4fD",
        "maxTimeoutSeconds": 300,
        "extra": {
          "name": "First Digital USD",
          "version": "1"
        }
      }
    ]
  }
}
```

Note: Prism returns one entry per chain/token pair. Amounts reflect the token's
decimals (e.g., 6 for USDC, 18 for FDUSD).

### Processing Payments

Upon receiving a checkout-complete request with this handler's instrument,
businesses **MUST**:

1. **Validate Handler:** Confirm `instrument.handler_id` matches an advertised
   handler.
2. **Ensure Idempotency:** If the request matches a previous `checkout_id`,
   return the previous result without re-processing.
3. **Forward to Prism:** Send the credential (the wallet's authorization
   envelope) to Prism's settlement endpoint.
4. **Await Settlement:** Prism settles the payment on-chain and returns the
   transaction hash.
5. **Return Response:** Respond with the finalized order including
   `payment.transaction` (the blockchain txHash as proof of settlement).

#### Settlement Request (Business to Prism)

```http
POST {PRISM_BASE_URL}/api/v2/payment/settle
X-API-Key: {PRISM_FACILITATOR_API_KEY}
Content-Type: application/json

{credential}
```

The credential (the entire wallet authorization output) is forwarded directly.

#### Settlement Response

The response depends on the merchant's Prism configuration (chosen chain and
token). Example for a merchant settling on Ethereum mainnet:

```json
{
  "success": true,
  "transaction": "0x7a3b9c...d4e8f1",
  "network": "eip155:1"
}
```

---

## Platform Integration

### Prerequisites

Before using this handler, platforms **MUST**:

1. Have an x402-capable wallet that can sign payment authorizations

**Prerequisites Output:**

| Field            | Description                                      |
| :--------------- | :----------------------------------------------- |
| Signing wallet   | Wallet capable of producing x402 authorizations  |

### Handler Configuration

Platforms advertise support for this handler in their UCP profile's
`payment_handlers` registry. No `config` is needed; the platform declares
the handler with `spec` and `schema`.

> **Why no `available_instruments`?**
> This handler has a single instrument type with no meaningful constraints to
> narrow. Per UCP, when `available_instruments` is absent every instrument is
> considered available. Declaring it explicitly would add nothing for the
> business to intersect against.

#### Example Platform Handler Declaration

```json
{
  "ucp": {
    "version": "2026-01-23",
    "payment_handlers": {
      "xyz.fd.prism_payment": [
        {
          "id": "prism_default",
          "version": "2026-01-23",
          "spec": "https://prism-gw.test.1stdigital.tech/ucp/prism.md",
          "schema": "https://prism-gw.test.1stdigital.tech/ucp/schema.json"
        }
      ]
    }
  }
}
```

### Payment Protocol

Platforms **MUST** follow this flow to acquire a payment instrument:

#### Step 1: Discover Handler

The platform identifies `xyz.fd.prism_payment` in the business's UCP profile
`payment_handlers` registry (from `/.well-known/ucp`).

```json
{
  "ucp": {
    "payment_handlers": {
      "xyz.fd.prism_payment": [
        {
          "id": "prism_default",
          "version": "2026-01-23"
        }
      ]
    }
  }
}
```

#### Step 2: Create Checkout Session

The platform creates a checkout session. The response includes the handler's
`config` populated with x402 payment requirements from Prism (amount, network,
asset, payTo address, etc.).

```json
POST /checkout-sessions
Content-Type: application/json
UCP-Agent: profile="https://platform.example/ucp/profile"

{
  "line_items": [
    { "item": { "id": "var_001" }, "quantity": 1 }
  ]
}
```

The checkout session response includes the handler's `config` with the full
payment requirements object needed for wallet authorization.

#### Step 3: Authorize Payment

The platform passes the `config` object from the checkout response to its
x402-capable wallet. The wallet produces a signed payment object as defined by
the [x402 specification v2](https://github.com/coinbase/x402/blob/main/specs/x402-specification-v2.md).
The input and output formats below are standard x402, not specific to this
handler.

**Input:** The x402 `paymentRequirements` (the `config` object from Step 2).

**Output:** A signed x402 payment object. The platform passes it verbatim to
the business as the credential in Step 4.

##### Example: Finance District Agentic Wallet

**Input:**

```json
{
  "paymentRequirements": {
    "x402Version": 2,
    "resource": {
      "url": "https://merchant.example/checkout-sessions/sess_abc123",
      "description": "FR 9530 - business class (window)"
    },
    "accepts": [
      {
        "scheme": "exact",
        "network": "eip155:97",
        "amount": "5000000000000000000",
        "asset": "0xaB27f55DB008704Ed8098f0dfBCf5e1aA387b9d9",
        "payTo": "0x40a01003f7543a3a3ee64fFB05504173BDb1C4fD",
        "maxTimeoutSeconds": 300,
        "extra": { "name": "First Digital USD", "version": "1" }
      }
    ]
  }
}
```

**Output:**

```json
{
  "x402Version": 2,
  "paymentPayload": {
    "x402Version": 2,
    "resource": {
      "url": "https://merchant.example/checkout-sessions/sess_abc123",
      "description": "FR 9530 - business class (window)"
    },
    "accepted": {
      "scheme": "exact",
      "network": "eip155:97",
      "amount": "5000000000000000000",
      "payTo": "0x40a0...",
      "asset": "0xaB27...",
      "maxTimeoutSeconds": 300
    },
    "payload": {
      "signature": "0x...",
      "authorization": {
        "from": "0x3F04...",
        "to": "0x40a0...",
        "value": "5000000000000000000",
        "validAfter": "...",
        "validBefore": "...",
        "nonce": "0x..."
      }
    }
  },
  "paymentRequirements": {
    "scheme": "exact",
    "network": "eip155:97",
    "amount": "5000000000000000000",
    "payTo": "0x40a0...",
    "asset": "0xaB27..."
  }
}
```

#### Step 4: Complete Checkout

The platform submits the checkout with the wallet's output as the credential.
The `credential` is the complete x402 payment object from Step 3, passed
through verbatim. It is a ready-to-use payload that the business forwards
directly to Prism's `/settle` endpoint without modification.

> **A note on `type` fields.** UCP requires `instrument.type` and
> `credential.type` as schema discriminators. In a card handler,
> `instrument.type` would be `"card"` (the payment method) and
> `credential.type` might be `"pan"` or `"network_token"` (the credential
> shape). This handler has exactly one instrument and one credential shape,
> so neither value carries information. Both are set to `"default"`.
> Platforms and businesses should treat them as opaque, required strings.

```json
POST /checkout-sessions/{checkout_id}/complete
Content-Type: application/json
UCP-Agent: profile="https://platform.example/ucp/profile"

{
  "payment": {
    "instruments": [
      {
        "id": "fd_agentwallet_tx_123",
        "handler_id": "prism_default",
        "type": "default",
        "credential": {
          "type": "default",
          "...": "...entire wallet output from Step 3..."
        }
      }
    ]
  }
}
```

The response is a standard UCP checkout object (see
[Checkout REST: Complete Checkout](https://ucp.dev/2026-01-23/docs/specification/checkout-rest#complete-checkout)).
Handler-relevant fields:

```json
{
  "id": "chk_abc123",
  "status": "completed",
  "order": {
    "id": "ord_abc123",
    "permalink_url": "https://merchant.example/orders/ord_abc123"
  },
  "payment": {
    "instruments": [
      {
        "id": "fd_agentwallet_tx_123",
        "handler_id": "prism_default",
        "type": "default"
      }
    ]
  },
  "...": "other standard UCP checkout fields (line_items, totals, links, etc.)"
}
```

---

## Security Considerations

| Requirement           | Description                                                                                                    |
| :-------------------- | :------------------------------------------------------------------------------------------------------------- |
| **Binding required**  | The business **MUST** set `resource.url` to the unique checkout session URL.                                   |
| **Binding placement** | The `resource.url` is embedded within the signed `paymentPayload`, covered by the wallet's signature.          |
| **Expiry**            | Authorizations expire after `maxTimeoutSeconds`. Prism rejects expired credentials.                            |
| **No raw secrets**    | The platform never handles private keys directly. The wallet produces a self-contained signed envelope.         |
| **TLS/HTTPS**         | All traffic between participants **MUST** be encrypted.                                                        |

---

## References

* **Handler Spec:** [https://prism-gw.test.1stdigital.tech/ucp/prism.md](https://prism-gw.test.1stdigital.tech/ucp/prism.md)
* **Handler Schema:** [https://prism-gw.test.1stdigital.tech/ucp/schema.json](https://prism-gw.test.1stdigital.tech/ucp/schema.json)
