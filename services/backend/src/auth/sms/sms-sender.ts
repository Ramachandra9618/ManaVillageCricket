import { Injectable, Logger } from '@nestjs/common';

export const SMS_SENDER = Symbol('SMS_SENDER');

export interface SmsSender {
  send(phoneE164: string, message: string): Promise<void>;
}

/**
 * Development-only SMS sender: writes the message to the server log.
 * loadConfig() refuses to start a production server with this provider.
 */
@Injectable()
export class ConsoleSmsSender implements SmsSender {
  private readonly logger = new Logger('DevSms');

  async send(phoneE164: string, message: string): Promise<void> {
    this.logger.warn(`[DEV SMS] to ${phoneE164}: ${message}`);
  }
}

export interface SmsGatewaySettings {
  url: string;
  username: string;
  password: string;
}

/**
 * Sends SMS through the open-source "SMS Gateway for Android" app (https://sms-gate.app): an Android phone with a
 * SIM sends each message as an ordinary text, so there is no SMS company and no per-message fee beyond the SIM's
 * plan. Default URL: the app's free cloud relay (POST /3rdparty/v1/messages, Basic auth with the username and
 * password shown in the app). The relay queues the message and the phone sends it within seconds while online.
 */
export class AndroidGatewaySmsSender implements SmsSender {
  private readonly logger = new Logger('SmsGateway');

  constructor(private readonly gateway: SmsGatewaySettings) {}

  async send(phoneE164: string, message: string): Promise<void> {
    let res: Response;
    try {
      res = await fetch(this.gateway.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Basic ${Buffer.from(`${this.gateway.username}:${this.gateway.password}`).toString('base64')}`,
        },
        // An OTP is useless after it expires: let the gateway drop it if the phone is offline for 5 minutes.
        body: JSON.stringify({ textMessage: { text: message }, phoneNumbers: [phoneE164], ttl: 300, priority: 100 }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      this.logger.error(`SMS gateway unreachable: ${e instanceof Error ? e.message : String(e)}`);
      throw new Error('SMS gateway unreachable');
    }
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 200);
      this.logger.error(`SMS gateway refused the message: HTTP ${res.status} ${detail}`);
      throw new Error(`SMS gateway error ${res.status}`);
    }
  }
}
