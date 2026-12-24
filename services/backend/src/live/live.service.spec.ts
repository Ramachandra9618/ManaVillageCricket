import { loadConfig } from '../config/app-config';
import { LiveService, TICKET_TTL_SECONDS } from './live.service';

describe('LiveService tickets', () => {
  const config = loadConfig({ ...process.env, NODE_ENV: 'test', JWT_ACCESS_SECRET: 'x'.repeat(40), OTP_PEPPER: 'y'.repeat(40) });
  const live = new LiveService(config);
  const id = '3f1c7a52-9b1e-4c1a-8f00-0a1b2c3d4e5f';

  it('accepts its own ticket until it expires', () => {
    const now = Date.now();
    const { ticket } = live.issueTicket(id, now);
    expect(live.verifyTicket(ticket, now)).toBe(id);
    expect(live.verifyTicket(ticket, now + (TICKET_TTL_SECONDS - 1) * 1000)).toBe(id);
    expect(live.verifyTicket(ticket, now + (TICKET_TTL_SECONDS + 1) * 1000)).toBeNull();
  });

  it('refuses tampered, foreign and malformed tickets', () => {
    const { ticket } = live.issueTicket(id);
    const [, exp, sig] = ticket.split('.');
    expect(live.verifyTicket(`aaaaaaaa-9b1e-4c1a-8f00-0a1b2c3d4e5f.${exp}.${sig}`)).toBeNull(); // another match
    expect(live.verifyTicket(`${id}.${Number(exp) + 3600}.${sig}`)).toBeNull(); // extended expiry
    const other = new LiveService(loadConfig({ ...process.env, NODE_ENV: 'test', JWT_ACCESS_SECRET: 'z'.repeat(40), OTP_PEPPER: 'y'.repeat(40) }));
    expect(other.verifyTicket(ticket)).toBeNull(); // another server's secret
    for (const bad of [undefined, 42, '', 'a.b.c', `${id}.${exp}`, 'x'.repeat(500)]) expect(live.verifyTicket(bad)).toBeNull();
  });

  it('publishes changes once a gateway is attached', () => {
    const got: unknown[] = [];
    live.matchChanged(id, 'ball'); // nothing attached yet: dropped silently
    live.attach((u) => got.push(u));
    live.matchChanged(id.toUpperCase(), 'ball');
    expect(got).toEqual([expect.objectContaining({ matchId: id, reason: 'ball' })]);
  });
});
