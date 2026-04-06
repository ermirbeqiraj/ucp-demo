// Wallet module exports

export * from './contract.js';
export * from './mcp-client.js';

import type { WalletTools } from './contract.js';
import { MCPWalletClient } from './mcp-client.js';

export interface WalletConfig {
  type: 'mcp';
  mcpServerUrl: string;
  userId: string;
}

export function createWalletClient(config: WalletConfig): WalletTools {
  if (config.type === 'mcp') {
    return new MCPWalletClient(config.mcpServerUrl, config.userId);
  }
  throw new Error(`Unknown wallet type: ${config.type}`);
}
