// HTTP server: serves the frontend and exposes /run as an SSE stream

import { createServer, IncomingMessage, ServerResponse } from 'http';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { loadConfig } from './agent/config.js';
import { AgentOrchestrator } from './agent/orchestrator.js';
import type { StepEvent } from './agent/tools.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3001);

const config = loadConfig();
const orchestrator = new AgentOrchestrator(config);

function serveHTML(res: ServerResponse) {
  const html = readFileSync(join(__dirname, 'public', 'index.html'), 'utf-8');
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(html);
}

function serveDemo(res: ServerResponse) {
  const html = readFileSync(join(__dirname, 'public', 'demo.html'), 'utf-8');
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(html);
}

async function handleRun(req: IncomingMessage, res: ServerResponse) {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', async () => {
    let message: string;
    try {
      message = JSON.parse(body).message;
      if (!message) throw new Error('missing message');
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Body must be { "message": "..." }' }));
      return;
    }

    // SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });

    const send = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const onStep = (evt: StepEvent) => send('step', evt);

    try {
      const finalText = await orchestrator.executeStreaming(message, onStep);
      send('done', { text: finalText });
    } catch (err) {
      send('error', { message: err instanceof Error ? err.message : String(err) });
    }

    res.end();
  });
}

const server = createServer((req, res) => {
  const url = req.url ?? '/';
  const method = req.method ?? 'GET';

  // CORS preflight
  if (method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' });
    res.end();
    return;
  }

  if (method === 'GET' && url === '/') return serveDemo(res);
  if (method === 'GET' && url === '/dev') return serveHTML(res);
  if (method === 'POST' && url === '/run') return void handleRun(req, res);

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, () => {
  console.log(`\n=== UCP Agent UI ===`);
  console.log(`Open http://localhost:${PORT} in your browser\n`);
});
