import { Inject, Injectable, Logger } from '@nestjs/common';

import { ENV, type Env } from '../../config/env.js';

export type KycStartResult = {
  provider: string;
  providerReference: string;
  sessionUrl: string;
};

/**
 * Licensed Indian KYC partners. We never receive Aadhaar numbers or selfies — only a session URL
 * and a later webhook verdict (see VerificationService.completeFromWebhook).
 */
@Injectable()
export class KycProvider {
  private readonly log = new Logger('KycProvider');

  constructor(@Inject(ENV) private readonly env: Env) {}

  async startSession(input: {
    userId: string;
    type: 'photo' | 'id';
    reference: string;
  }): Promise<KycStartResult> {
    const provider = this.env.VERIFICATION_PROVIDER;
    switch (provider) {
      case 'hyperverge':
        return this.hyperverge(input);
      case 'idfy':
        return this.idfy(input);
      case 'signzy':
        return this.signzy(input);
      default:
        return {
          provider: 'sim',
          providerReference: input.reference,
          sessionUrl: `https://verify.gather.app/session/${input.reference}`,
        };
    }
  }

  private async hyperverge(input: {
    userId: string;
    type: 'photo' | 'id';
    reference: string;
  }): Promise<KycStartResult> {
    const appId = this.env.HYPERVERGE_APP_ID;
    const appKey = this.env.HYPERVERGE_APP_KEY;
    const workflowId =
      input.type === 'photo'
        ? this.env.HYPERVERGE_PHOTO_WORKFLOW_ID
        : this.env.HYPERVERGE_ID_WORKFLOW_ID;
    if (!appId || !appKey || !workflowId) {
      throw new Error(
        'HyperVerge needs HYPERVERGE_APP_ID, HYPERVERGE_APP_KEY and workflow ids.',
      );
    }
    const res = await fetch(
      this.env.HYPERVERGE_BASE_URL.replace(/\/$/, '') + '/v1/link-session',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          appId,
          appKey,
        },
        body: JSON.stringify({
          workflowId,
          transactionId: input.reference,
          redirectUrl: `${this.env.PUBLIC_API_URL}/v1/webhooks/verification/return`,
          metadata: { userId: input.userId, type: input.type },
        }),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      result?: { startKycUrl?: string; sessionId?: string };
      error?: string;
      message?: string;
    };
    if (!res.ok || !json.result?.startKycUrl) {
      this.log.warn(`HyperVerge start failed: ${JSON.stringify(json).slice(0, 200)}`);
      throw new Error(json.error || json.message || `HyperVerge HTTP ${res.status}`);
    }
    return {
      provider: 'hyperverge',
      providerReference: json.result.sessionId ?? input.reference,
      sessionUrl: json.result.startKycUrl,
    };
  }

  private async idfy(input: {
    userId: string;
    type: 'photo' | 'id';
    reference: string;
  }): Promise<KycStartResult> {
    const accountId = this.env.IDFY_ACCOUNT_ID;
    const apiKey = this.env.IDFY_API_KEY;
    if (!accountId || !apiKey) {
      throw new Error('IDfy needs IDFY_ACCOUNT_ID and IDFY_API_KEY.');
    }
    const profile =
      input.type === 'photo'
        ? this.env.IDFY_PHOTO_PROFILE_ID
        : this.env.IDFY_ID_PROFILE_ID;
    const res = await fetch(
      this.env.IDFY_BASE_URL.replace(/\/$/, '') + '/v3/workflows',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'account-id': accountId,
          'api-key': apiKey,
        },
        body: JSON.stringify({
          group_id: input.reference,
          task_id: input.reference,
          data: {
            profile: profile || 'ind_liveness',
            custom: { user_id: input.userId, type: input.type },
          },
        }),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      request_id?: string;
      config?: { id?: string };
      error?: string;
      message?: string;
      redirect_url?: string;
    };
    if (!res.ok) {
      throw new Error(json.error || json.message || `IDfy HTTP ${res.status}`);
    }
    const sessionUrl =
      json.redirect_url ||
      `${this.env.IDFY_BASE_URL.replace(/\/$/, '')}/session/${json.request_id ?? input.reference}`;
    return {
      provider: 'idfy',
      providerReference: json.request_id ?? input.reference,
      sessionUrl,
    };
  }

  private async signzy(input: {
    userId: string;
    type: 'photo' | 'id';
    reference: string;
  }): Promise<KycStartResult> {
    const username = this.env.SIGNZY_USERNAME;
    const password = this.env.SIGNZY_PASSWORD;
    if (!username || !password) {
      throw new Error('Signzy needs SIGNZY_USERNAME and SIGNZY_PASSWORD.');
    }
    const login = await fetch(
      this.env.SIGNZY_BASE_URL.replace(/\/$/, '') + '/api/v2/patrons/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      },
    );
    const loginJson = (await login.json().catch(() => ({}))) as {
      id?: string;
      userId?: string;
      error?: { message?: string };
    };
    if (!login.ok || !loginJson.id) {
      throw new Error(
        loginJson.error?.message || `Signzy login HTTP ${login.status}`,
      );
    }
    const res = await fetch(
      this.env.SIGNZY_BASE_URL.replace(/\/$/, '') +
        `/api/v2/patrons/${loginJson.userId}/digitalme/url`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: loginJson.id,
        },
        body: JSON.stringify({
          task: input.type === 'photo' ? 'liveness' : 'digilocker',
          essentials: {
            callbackUrl: `${this.env.PUBLIC_API_URL}/v1/webhooks/verification`,
            referenceId: input.reference,
          },
        }),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      result?: { url?: string };
      error?: { message?: string };
    };
    if (!res.ok || !json.result?.url) {
      throw new Error(
        json.error?.message || `Signzy session HTTP ${res.status}`,
      );
    }
    return {
      provider: 'signzy',
      providerReference: input.reference,
      sessionUrl: json.result.url,
    };
  }
}
