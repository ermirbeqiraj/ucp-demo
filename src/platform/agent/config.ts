// Configuration Loader and Parser

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import type { WalletConfig } from '../wallet/index.js';

export interface Config {
  ai: {
    model: string;
  };
  merchant: {
    url: string;
  };
  wallet: WalletConfig;
}

interface RawConfig {
  ai: {
    model: string;
  };
  merchant: {
    url: string;
  };
  wallet: WalletConfig;
}

export function loadConfig(): Config {
  const configPath = join(process.cwd(), 'config.json');
  
  if (!existsSync(configPath)) {
    throw new Error(
      `config.json not found. Please copy config.example.json to config.json and configure it.`
    );
  }
  
  const rawConfig: RawConfig = JSON.parse(readFileSync(configPath, 'utf-8'));
  
  if (!rawConfig.ai?.model) {
    throw new Error('ai.model is required in config.json (e.g., "gpt-4.1", "claude-haiku-4.5")');
  }
  
  return {
    ai: { model: rawConfig.ai.model },
    merchant: rawConfig.merchant,
    wallet: rawConfig.wallet,
  };
}
