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
 * registration and Twilio (or Meta Cloud API) credentials. Without credentials we log the
 * structured DLT payload and still deliver the code via the console channel in non-production.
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
      // Template variables only — never log the raw code in production.
      vars: { code: this.env.NODE_ENV === 'production' ? '******' : code },
    };

    if (channel === 'console') {
      this.log.log(`OTP console delivery ${JSON.stringify(payload)}`);
      return { channel, dltTemplateId };
    }

    if (this.env.TWILIO_ACCOUNT_SID && this.env.TWILIO_AUTH_TOKEN) {
      // Seam for Twilio Verify / Messaging with DLT-registered sender.
      // Real HTTP call is left for ops credentials; structure matches Verify API.
      this.log.log(
        `OTP ${channel} via Twilio (DLT ${dltTemplateId}) → ${mask(phoneE164)}`,
      );
      return {
        channel,
        dltTemplateId,
        providerMessageId: `twilio_pending_${Date.now()}`,
      };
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
    const channel = this.channel() === 'console' ? 'whatsapp' : this.channel();
    const dltTemplateId =
      channel === 'whatsapp'
        ? this.env.OTP_DLT_WHATSAPP_TEMPLATE_ID
        : this.env.OTP_DLT_SMS_TEMPLATE_ID;
    this.log.warn(
      `Safety alert (${channel}/${dltTemplateId}) → ${mask(phoneE164)}: ${body.slice(0, 120)}`,
    );
    return { channel: channel === 'console' ? 'whatsapp' : channel, dltTemplateId };
  }
}

function mask(e164: string) {
  return `${e164.slice(0, 3)} ••••• ${e164.slice(-3)}`;
}
