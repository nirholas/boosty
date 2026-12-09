import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const KEYS = [
  'OPENAI_API_KEY', 'EMBEDDING_MODEL', 'COMPLETION_MODEL', 'MAX_TOKENS', 'TEMPERATURE',
  'SESSION_TTL', 'REDIS_URL', 'RATE_LIMIT_PER_MINUTE', 'ENABLE_CACHING', 'DEBUG_MODE',
  'PORT', 'HOST', 'CORS_ORIGINS', 'API_PREFIX', 'TRUST_PROXY',
  'MCP_PRICES_URL', 'MCP_WALLETS_URL', 'MCP_YIELDS_URL', 'MCP_COMBINED_URL',
];

async function loadConfig() {
  vi.resetModules();
  return import('./config.js');
}

describe('config', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    vi.restoreAllMocks();
  });

  it('uses documented defaults when nothing is set', async () => {
    const { config, serverConfig, mcpEndpoints } = await loadConfig();
    expect(config.embeddingModel).toBe('text-embedding-3-small');
    expect(config.maxTokens).toBe(1000);
    expect(config.temperature).toBeCloseTo(0.3);
    expect(config.sessionTTL).toBe(3600);
    expect(config.rateLimitPerMinute).toBe(60);
    expect(config.enableCaching).toBe(true);
    expect(config.debugMode).toBe(false);
    expect(serverConfig.port).toBe(3100);
    expect(serverConfig.apiPrefix).toBe('/api/v1');
    expect(mcpEndpoints.prices).toBe('http://localhost:3001');
  });

  it('reads numbers, booleans and lists from the environment', async () => {
    process.env.MAX_TOKENS = '256';
    process.env.PORT = '4100';
    process.env.ENABLE_CACHING = 'false';
    process.env.DEBUG_MODE = '1';
    process.env.CORS_ORIGINS = 'https://a.example,https://b.example';
    process.env.MCP_YIELDS_URL = 'http://yields.internal:9000';
    const { config, serverConfig, mcpEndpoints } = await loadConfig();
    expect(config.maxTokens).toBe(256);
    expect(config.enableCaching).toBe(false);
    expect(config.debugMode).toBe(true);
    expect(serverConfig.port).toBe(4100);
    expect(serverConfig.corsOrigins).toEqual(['https://a.example', 'https://b.example']);
    expect(mcpEndpoints.yields).toBe('http://yields.internal:9000');
  });

  it('falls back to the default for a non-numeric number', async () => {
    process.env.MAX_TOKENS = 'lots';
    const { config } = await loadConfig();
    expect(config.maxTokens).toBe(1000);
  });

  it('warns about the missing optional services', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { validateConfig } = await loadConfig();
    validateConfig();
    const text = warn.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(text).toContain('OPENAI_API_KEY');
    expect(text).toContain('REDIS_URL');
  });

  it('stays quiet when the optional services are configured', async () => {
    process.env.OPENAI_API_KEY = 'sk-test-not-a-real-key';
    process.env.REDIS_URL = 'redis://localhost:6379';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { validateConfig } = await loadConfig();
    validateConfig();
    expect(warn).not.toHaveBeenCalled();
  });
});
