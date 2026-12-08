import { Inject, Injectable, Logger } from '@nestjs/common';

import { ENV, type Env } from '../../config/env.js';

export type OtpChannel = 'console' | 'whatsapp' | 'sms';

export type OtpSendResult = {
  channel: OtpChannel;
  /** TRAI DLT template id used (or would be used) for India SMS/WhatsApp. */
  dltTemplateId: string;
  providerMessageId?: string;
};

/**
 * India-first OTP delivery. Production WhatsApp/SMS require TRAI DLT entity + template
 * registration and Twilio credentials.
 */
@Injectable()
export class OtpProvider {
  private readonly log = new Logger('OtpProvider');

  constructor(@Inject(ENV) private readonly env: Env) {}

  channel(): OtpChannel {
    if (this.env.OTP_PROVIDER === 'whatsapp') return 'whatsapp';
    if (this.env.OTP_PROVIDER === 'sms' || this.env.OTP_PROVIDER === 'twilio')
      return 'sms';
    return 'console';
  }

  async send(phoneE164: string, code: string): Promise<OtpSendResult> {
    const channel = this.channel();
    const dltTemplateId =
      channel === 'whatsapp'
        ? this.env.OTP_DLT_WHATSAPP_TEMPLATE_ID
        : this.env.OTP_DLT_SMS_TEMPLATE_ID;

    const payload = {
      channel,
      to: mask(phoneE164),
      dltEntityId: this.env.OTP_DLT_ENTITY_ID,
      dltTemplateId,
      vars: { code: this.env.NODE_ENV === 'production' ? '******' : code },
    };

    if (channel === 'console') {
      this.log.log(`OTP console delivery ${JSON.stringify(payload)}`);
      return { channel, dltTemplateId };
    }

    if (this.env.TWILIO_ACCOUNT_SID && this.env.TWILIO_AUTH_TOKEN) {
      const providerMessageId = await this.twilioMessage(
        phoneE164,
        channel,
        // DLT-registered templates inject {{1}} = code; body must match approved text.
        channel === 'whatsapp'
          ? `Your Gather code is ${code}. Valid for 10 minutes.`
          : `Your Gather verification code is ${code}. Do not share it.`,
      );
      this.log.log(
        `OTP ${channel} via Twilio (DLT ${dltTemplateId}) → ${mask(phoneE164)}`,
      );
      return { channel, dltTemplateId, providerMessageId };
    }

    if (this.env.NODE_ENV === 'production') {
      throw new Error(
        `OTP provider ${channel} needs TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN and TRAI DLT registration.`,
      );
    }

    this.log.warn(
      `OTP ${channel} credentials missing — falling back to console. Would send: ${JSON.stringify(payload)}`,
    );
    this.log.log(`OTP for ${mask(phoneE164)}: ${code}`);
    return { channel, dltTemplateId };
  }

  /** Free-text safety alert (plan share / SOS) over the same WhatsApp/SMS channel. */
  async alert(phoneE164: string, body: string): Promise<OtpSendResult> {
    const preferred = this.channel() === 'console' ? 'whatsapp' : this.channel();
    const dltTemplateId =
      preferred === 'whatsapp'
        ? this.env.OTP_DLT_WHATSAPP_TEMPLATE_ID
        : this.env.OTP_DLT_SMS_TEMPLATE_ID;

    if (this.env.TWILIO_ACCOUNT_SID && this.env.TWILIO_AUTH_TOKEN) {
      const providerMessageId = await this.twilioMessage(
        phoneE164,
        preferred,
        body.slice(0, 1000),
      );
      this.log.warn(
        `Safety alert (${preferred}/${dltTemplateId}) → ${mask(phoneE164)}`,
      );
      return { channel: preferred, dltTemplateId, providerMessageId };
    }

    this.log.warn(
      `Safety alert (${preferred}/${dltTemplateId}) → ${mask(phoneE164)}: ${body.slice(0, 120)}`,
    );
    if (this.env.NODE_ENV === 'production') {
      throw new Error('Safety alerts require Twilio credentials in production.');
    }
    return { channel: preferred, dltTemplateId };
  }

  private async twilioMessage(
    toE164: string,
    channel: OtpChannel,
    body: string,
  ): Promise<string> {
    const sid = this.env.TWILIO_ACCOUNT_SID!;
    const token = this.env.TWILIO_AUTH_TOKEN!;
    const from =
      channel === 'whatsapp'
        ? this.env.TWILIO_WHATSAPP_FROM || `whatsapp:${this.env.TWILIO_FROM_SMS ?? ''}`
        : this.env.TWILIO_FROM_SMS;
    if (!from) {
      throw new Error(
        channel === 'whatsapp'
          ? 'TWILIO_WHATSAPP_FROM (or TWILIO_FROM_SMS) is required.'
          : 'TWILIO_FROM_SMS is required.',
      );
    }

    const to = channel === 'whatsapp' && !toE164.startsWith('whatsapp:')
      ? `whatsapp:${toE164}`
      : toE164;
    const fromAddr =
      channel === 'whatsapp' && !from.startsWith('whatsapp:')
        ? `whatsapp:${from}`
        : from;

    const auth = Buffer.from(`${sid}:${token}`).toString('base64');
    const params = new URLSearchParams({ To: to, From: fromAddr, Body: body });
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params,
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      sid?: string;
      message?: string;
      error_message?: string;
    };
    if (!res.ok) {
      throw new Error(
        json.error_message || json.message || `Twilio HTTP ${res.status}`,
      );
    }
    return json.sid ?? `twilio_${Date.now()}`;
  }
}

function mask(e164: string) {
  return `${e164.slice(0, 3)} ••••• ${e164.slice(-3)}`;
}
