// CLI Entry Point

import * as readline from 'readline';
import { loadConfig } from './config.js';
import { AgentOrchestrator } from './orchestrator.js';

async function main() {
  console.log('='.repeat(60));
  console.log('UCP Agent Platform');
  console.log('='.repeat(60));

  // Load configuration
  console.log('\nLoading configuration...');
  let config;
  try {
    config = loadConfig();
    console.log(`✓ Model: ${config.ai.model}`);
    console.log(`✓ Merchant: ${config.merchant.url}`);
    const walletInfo = config.wallet.type === 'mcp' 
      ? `${config.wallet.mcpServerUrl} (${config.wallet.userId})`
      : 'configured';
    console.log(`✓ Wallet: ${config.wallet.type} (${walletInfo})`);
  } catch (error) {
    console.error('\n✗ Configuration error:', error instanceof Error ? error.message : error);
    process.exit(1);
  }

  // Initialize orchestrator
  const orchestrator = new AgentOrchestrator(config);

  // Create readline interface
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: '\nYou: ',
  });

  console.log('\n' + '='.repeat(60));
  console.log('Agent ready! Type your request or "exit" to quit.');
  console.log('='.repeat(60));

  rl.prompt();

  rl.on('line', async (line) => {
    const input = line.trim();

    if (!input) {
      rl.prompt();
      return;
    }

    if (input.toLowerCase() === 'exit' || input.toLowerCase() === 'quit') {
      console.log('\nGoodbye!');
      rl.close();
      return;
    }

    try {
      await orchestrator.execute(input);
    } catch (error) {
      console.error('\nUnexpected error:', error);
    }

    rl.prompt();
  });

  rl.on('close', () => {
    process.exit(0);
  });
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
