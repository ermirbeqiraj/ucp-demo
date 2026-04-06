// Direct MCP server client for wallet operations
// Bypasses fdx CLI due to testnet authentication issues

import type { WalletTools, PaymentRequirements, PaymentAuthorization } from './contract.js';

interface MCPResponse<T = any> {
  jsonrpc: string;
  id: number;
  result?: {
    content: Array<{
      type: string;
      text?: string;
    }>;
    isError?: boolean;
  };
  error?: {
    code: number;
    message: string;
  };
}

export class MCPWalletClient implements WalletTools {
  private mcpServerUrl: string;
  private userId: string;

  constructor(mcpServerUrl: string, userId: string) {
    this.mcpServerUrl = mcpServerUrl;
    this.userId = userId;
  }

  async authorizePayment(
    requirements: PaymentRequirements,
    autoApprove: boolean = true
  ): Promise<PaymentAuthorization> {
    const paymentRequirementsJson = JSON.stringify(requirements);

    console.log('[Wallet] Sending payment authorization request to MCP server');
    console.log('[Wallet] Requirements:', JSON.stringify(requirements, null, 2));

    const requestBody = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'authorizePayment',
        arguments: {
          paymentRequirementsResponseJson: paymentRequirementsJson,
          autoApprove,
        },
      },
    };

    const response = await fetch(this.mcpServerUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Developer-User-Id': this.userId,
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      throw new Error(`MCP server error: ${response.status} ${response.statusText}`);
    }

    const responseText = await response.text();
    console.log('[Wallet] Raw MCP response:', responseText.substring(0, 500));
    let data: MCPResponse;

    // Handle Server-Sent Events (SSE) format
    const trimmed = responseText.trim();
    if (trimmed.startsWith('event: message')) {
      const lines = trimmed.split('\n');
      for (const line of lines) {
        if (line.startsWith('data: ')) {
          try {
            data = JSON.parse(line.substring(6));
          } catch (err) {
            console.error('Failed to parse SSE data line:');
            console.error('Full response:', responseText);
            console.error('Data line:', line.substring(6));
            throw err;
          }
          break;
        }
      }
      if (!data!) {
        console.error('No data line found in SSE response:', responseText);
        throw new Error('Failed to parse SSE response');
      }
    } else {
      // Handle plain JSON or error text
      try {
        data = JSON.parse(responseText);
      } catch (err) {
        console.error('Failed to parse response as JSON:');
        console.error('Full response:', responseText);
        throw new Error(`Invalid response format: ${responseText.substring(0, 100)}`);
      }
    }

    if (data.error) {
      throw new Error(`MCP error: ${data.error.message} (code: ${data.error.code})`);
    }

    if (!data.result?.content?.[0]?.text) {
      throw new Error('Invalid MCP response: no content returned');
    }

    // Check if the result indicates an error
    if (data.result.isError) {
      const errorText = data.result.content[0].text;
      throw new Error(`MCP tool error: ${errorText}`);
    }

    // Parse the text content as JSON
    const resultData = JSON.parse(data.result.content[0].text);
    console.log('[Wallet] Parsed result:', JSON.stringify(resultData, null, 2));

    // Check for success
    if (!resultData.success) {
      console.error('[Wallet] Authorization failed:', JSON.stringify(resultData));
      throw new Error(`Authorization failed: ${JSON.stringify(resultData)}`);
    }

    console.log('[Wallet] Authorization successful');

    // Return the authorization envelope (paymentPayload + paymentRequirements)
    return resultData.data.authorization;
  }
}
