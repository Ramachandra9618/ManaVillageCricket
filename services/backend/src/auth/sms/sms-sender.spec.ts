import { loadConfig } from '../../config/app-config';
import { AndroidGatewaySmsSender } from './sms-sender';

describe('AndroidGatewaySmsSender', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('posts the text to the gateway with Basic auth, a 5-minute TTL and high priority', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init! });
      return new Response('{"id":"m1","state":"Pending"}', { status: 202 });
    }) as typeof fetch;
    await new AndroidGatewaySmsSender({ url: 'https://api.sms-gate.app/3rdparty/v1/messages', username: 'USER', password: 'pass' }).send('+919876543210', '123456 is your code');
    expect(calls[0].url).toBe('https://api.sms-gate.app/3rdparty/v1/messages');
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from('USER:pass').toString('base64')}`);
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ textMessage: { text: '123456 is your code' }, phoneNumbers: ['+919876543210'], ttl: 300, priority: 100 });
  });

  it('fails the OTP send when the gateway refuses or is unreachable', async () => {
    const sender = new AndroidGatewaySmsSender({ url: 'https://gw.example/messages', username: 'u', password: 'p' });
    global.fetch = jest.fn(async () => new Response('{"error":"QueueLimitExceeded"}', { status: 503 })) as typeof fetch;
    await expect(sender.send('+919876543210', 'x')).rejects.toThrow('SMS gateway error 503');
    global.fetch = jest.fn(async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    await expect(sender.send('+919876543210', 'x')).rejects.toThrow('SMS gateway unreachable');
  });
});

describe('SMS settings', () => {
  const base = { DATABASE_URL: 'postgres://x', JWT_ACCESS_SECRET: 'a'.repeat(40), OTP_PEPPER: 'b'.repeat(40) };

  it('needs the gateway login for android-gateway, and is accepted in production', () => {
    expect(() => loadConfig({ ...base, SMS_PROVIDER: 'android-gateway' })).toThrow('SMS_GATEWAY_USERNAME');
    const c = loadConfig({ ...base, NODE_ENV: 'production', SMS_PROVIDER: 'android-gateway', SMS_GATEWAY_USERNAME: 'u', SMS_GATEWAY_PASSWORD: 'p' });
    expect(c.sms).toEqual({ provider: 'android-gateway', gateway: { url: 'https://api.sms-gate.app/3rdparty/v1/messages', username: 'u', password: 'p' } });
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow('SMS_PROVIDER=console is not allowed in production');
    expect(() => loadConfig({ ...base, SMS_PROVIDER: 'carrier-pigeon' })).toThrow('Unsupported SMS_PROVIDER');
  });
});
