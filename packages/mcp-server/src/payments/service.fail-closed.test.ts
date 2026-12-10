import { afterEach, describe, expect, it, vi } from 'vitest';
import type { X402Config } from './types.js';

const config = (facilitatorUrl = 'http://127.0.0.1:9/facilitator'): X402Config => ({
  enabled: true,
  payToAddress: '0x2222222222222222222222222222222222222222',
  defaultNetwork: 'eip155:8453',
  facilitatorUrl,
  defaultPrice: '$0.001',
  toolPricing: [{ tool: 'paid_tool', price: '$0.01', network: 'eip155:8453', requiresPayment: true }],
});

const paymentHeader = Buffer.from(JSON.stringify({ x402Version: 2, payload: { signature: '0xdead' } })).toString('base64');

afterEach(() => {
  vi.doUnmock('@x402/core/server');
  vi.resetModules();
});

describe('x402 payment service fails closed', () => {
  it('keeps payment enforcement on when the x402 SDK cannot be loaded', async () => {
    vi.doMock('@x402/core/server', () => {
      throw new Error('Cannot find package @x402/core');
    });
    const { X402PaymentService } = await import('./service.js');
    const service = new X402PaymentService(config());

    const verification = await service.verifyPayment(paymentHeader, 'paid_tool');
    expect(verification.isValid).toBe(false);
    expect(verification.invalidReason).toMatch(/x402 SDK/i);

    const settlement = await service.settlePayment(paymentHeader, 'paid_tool');
    expect(settlement.success).toBe(false);

    expect(service.requiresPayment('paid_tool')).toBe(true);
  });

  it('retries SDK initialization instead of caching the failure', async () => {
    let fail = true;
    const real = await vi.importActual<typeof import('@x402/core/server')>('@x402/core/server');
    vi.doMock('@x402/core/server', () => {
      if (fail) throw new Error('transient load failure');
      return real;
    });
    const { X402PaymentService } = await import('./service.js');
    const service = new X402PaymentService(config());

    expect((await service.verifyPayment(paymentHeader, 'paid_tool')).isValid).toBe(false);
    fail = false;
    vi.resetModules();
    const second = await service.verifyPayment(paymentHeader, 'paid_tool');
    expect(second.isValid).toBe(false);
    expect(second.invalidReason).not.toMatch(/x402 SDK/i);
  });

  it('rejects verification and settlement when the facilitator is unreachable', async () => {
    const { X402PaymentService } = await import('./service.js');
    const service = new X402PaymentService(config());

    expect((await service.verifyPayment(paymentHeader, 'paid_tool')).isValid).toBe(false);
    expect((await service.settlePayment(paymentHeader, 'paid_tool')).success).toBe(false);
  });
});

describe('x402 payment middleware with an unreachable facilitator', () => {
  it('does not allow the tool call and does not report a settlement', async () => {
    const { X402PaymentMiddleware } = await import('./middleware.js');
    const middleware = new X402PaymentMiddleware(config());
    const context = { toolName: 'paid_tool', arguments: {}, headers: { 'x-payment': paymentHeader } };

    const check = await middleware.checkToolCall(context);
    expect(check.allowed).toBe(false);

    vi.spyOn(middleware.getService(), 'settlePaymentWithRetry').mockImplementation((header, tool, category) =>
      middleware.getService().settlePayment(header, tool, category),
    );
    const settlement = await middleware.settleAfterExecution(context, true);
    expect(settlement.settled).toBe(false);
  });
});
