import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import type { DbPool } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';

export type NotificationChannel = 'in_app' | 'email' | 'sms' | 'push';

export interface NotificationDeliveryResult {
  status: 'sent' | 'failed' | 'skipped_unconfigured';
  provider: string;
  responseCode?: string;
  errorMessage?: string;
}

export interface NotificationProviderAdapter {
  readonly channel: NotificationChannel;
  send(params: {
    recipientAddress: string | null;
    subject: string | null;
    body: string;
    payload: Record<string, unknown>;
  }): Promise<NotificationDeliveryResult>;
}

export interface EmailProviderStatus {
  configured: boolean;
  provider: 'smtp' | 'resend' | 'brevo' | 'email_relay' | 'dev_outbox' | 'unconfigured';
  fromEmail: string;
  details: string;
}

export function getEmailProviderStatus(): EmailProviderStatus {
  const fromEmail = process.env.EMAIL_FROM?.trim() || process.env.SMTP_USER?.trim() || 'noreply@warehousekinetics.local';
  if (process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim()) {
    return {
      configured: true,
      provider: 'smtp',
      fromEmail,
      details: `SMTP (${process.env.SMTP_HOST.trim()}:${process.env.SMTP_PORT?.trim() || '465'})`,
    };
  }
  if (process.env.RESEND_API_KEY?.trim()) {
    return { configured: true, provider: 'resend', fromEmail, details: 'Resend API (Free tier: 3,000 emails/mo)' };
  }
  if (process.env.BREVO_API_KEY?.trim()) {
    return { configured: true, provider: 'brevo', fromEmail, details: 'Brevo API (Free tier: 300 emails/day)' };
  }
  if (process.env.EMAIL_RELAY_URL?.trim()) {
    return { configured: true, provider: 'email_relay', fromEmail, details: `HTTP Email Relay (${process.env.EMAIL_RELAY_URL.trim()})` };
  }
  if (process.env.EMAIL_DEV_OUTBOX === 'true') {
    return { configured: true, provider: 'dev_outbox', fromEmail, details: 'Built-in Local Dev Outbox (captured in notification_outbox — configure SMTP_HOST/USER/PASS or BREVO_API_KEY for real inbox delivery)' };
  }
  return {
    configured: false,
    provider: 'unconfigured',
    fromEmail,
    details: 'Set SMTP_HOST/USER/PASS (Gmail App Password), BREVO_API_KEY, RESEND_API_KEY, EMAIL_RELAY_URL, or EMAIL_DEV_OUTBOX=true.',
  };
}

class ConfiguredExternalProviderAdapter implements NotificationProviderAdapter {
  constructor(public readonly channel: 'email' | 'sms' | 'push') {}

  public async send(params: {
    recipientAddress: string | null;
    subject: string | null;
    body: string;
    payload: Record<string, unknown>;
  }): Promise<NotificationDeliveryResult> {
    if (this.channel === 'email') {
      const fromEmail = process.env.EMAIL_FROM?.trim() || process.env.SMTP_USER?.trim() || 'noreply@warehousekinetics.local';
      const fromName = process.env.EMAIL_FROM_NAME?.trim() || 'Warehouse Kinetics WMS';
      const subject = params.subject ?? 'Warehouse Kinetics Notification';
      const htmlBody = typeof params.payload.html === 'string'
        ? params.payload.html
        : `<div style="font-family:sans-serif;line-height:1.5"><h3>${subject}</h3><p>${params.body.replace(/\n/g, '<br/>')}</p></div>`;

      const smtpHost = process.env.SMTP_HOST?.trim();
      const smtpUser = process.env.SMTP_USER?.trim();
      const smtpPass = process.env.SMTP_PASS?.trim();
      if (smtpHost && smtpUser && smtpPass && params.recipientAddress) {
        const port = Number(process.env.SMTP_PORT?.trim() || '465');
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port,
          secure: port === 465,
          auth: { user: smtpUser, pass: smtpPass },
        });
        const info = await transporter.sendMail({
          from: `${fromName} <${fromEmail}>`,
          to: params.recipientAddress,
          subject,
          text: params.body,
          html: htmlBody,
        });
        return {
          status: 'sent',
          provider: 'smtp',
          responseCode: info.messageId || '250',
        };
      }

      const resendKey = process.env.RESEND_API_KEY?.trim();
      if (resendKey && params.recipientAddress) {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            authorization: `Bearer ${resendKey}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            from: `${fromName} <${fromEmail}>`,
            to: [params.recipientAddress],
            subject,
            text: params.body,
            html: htmlBody,
          }),
        });
        return res.ok
          ? { status: 'sent', provider: 'resend', responseCode: String(res.status) }
          : { status: 'failed', provider: 'resend', responseCode: String(res.status), errorMessage: `HTTP ${res.status}` };
      }

      const brevoKey = process.env.BREVO_API_KEY?.trim();
      if (brevoKey && params.recipientAddress) {
        const res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': brevoKey,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            sender: { name: fromName, email: fromEmail },
            to: [{ email: params.recipientAddress }],
            subject,
            textContent: params.body,
            htmlContent: htmlBody,
          }),
        });
        return res.ok
          ? { status: 'sent', provider: 'brevo', responseCode: String(res.status) }
          : { status: 'failed', provider: 'brevo', responseCode: String(res.status), errorMessage: `HTTP ${res.status}` };
      }

      const relayUrl = process.env.EMAIL_RELAY_URL?.trim();
      if (relayUrl) {
        const res = await fetch(relayUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            from: fromEmail,
            to: params.recipientAddress,
            subject,
            body: params.body,
            html: htmlBody,
            payload: params.payload,
          }),
        });
        return res.ok
          ? { status: 'sent', provider: 'smtp_relay', responseCode: String(res.status) }
          : { status: 'failed', provider: 'smtp_relay', responseCode: String(res.status), errorMessage: `HTTP ${res.status}` };
      }

      if (process.env.EMAIL_DEV_OUTBOX === 'true') {
        return {
          status: 'sent',
          provider: 'dev_outbox',
          responseCode: '200',
        };
      }

      return {
        status: 'skipped_unconfigured',
        provider: 'smtp_relay',
        errorMessage: 'External email provider not configured (set RESEND_API_KEY, BREVO_API_KEY, EMAIL_RELAY_URL, or EMAIL_DEV_OUTBOX=true).',
      };
    }

    if (this.channel === 'sms') {
      const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
      const token = process.env.TWILIO_AUTH_TOKEN?.trim();
      const from = process.env.TWILIO_FROM_NUMBER?.trim();
      if (!sid || !token || !from || !params.recipientAddress) {
        return {
          status: 'skipped_unconfigured',
          provider: 'twilio',
          errorMessage: 'Twilio SMS credentials or recipient phone not configured.',
        };
      }
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: 'POST',
        headers: {
          authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          From: from,
          To: params.recipientAddress,
          Body: params.body,
        }),
      });
      return res.ok
        ? { status: 'sent', provider: 'twilio', responseCode: String(res.status) }
        : { status: 'failed', provider: 'twilio', responseCode: String(res.status), errorMessage: `HTTP ${res.status}` };
    }

    const fcmKey = process.env.FCM_SERVER_KEY?.trim();
    if (!fcmKey || !params.recipientAddress) {
      return {
        status: 'skipped_unconfigured',
        provider: 'fcm',
        errorMessage: 'FCM push credentials or device token not configured.',
      };
    }
    const res = await fetch('https://fcm.googleapis.com/fcm/send', {
      method: 'POST',
      headers: {
        authorization: `key=${fcmKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        to: params.recipientAddress,
        notification: { title: params.subject ?? 'WMS Alert', body: params.body },
        data: params.payload,
      }),
    });
    return res.ok
      ? { status: 'sent', provider: 'fcm', responseCode: String(res.status) }
      : { status: 'failed', provider: 'fcm', responseCode: String(res.status), errorMessage: `HTTP ${res.status}` };
  }
}

export class NotificationsService {
  private readonly adapters: Map<NotificationChannel, NotificationProviderAdapter>;

  constructor(
    private readonly pool: DbPool | null,
    customAdapters?: Partial<Record<NotificationChannel, NotificationProviderAdapter>>,
  ) {
    this.adapters = new Map<NotificationChannel, NotificationProviderAdapter>([
      ['email', customAdapters?.email ?? new ConfiguredExternalProviderAdapter('email')],
      ['sms', customAdapters?.sms ?? new ConfiguredExternalProviderAdapter('sms')],
      ['push', customAdapters?.push ?? new ConfiguredExternalProviderAdapter('push')],
    ]);
  }

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' });
    }
    return this.pool;
  }

  public async dispatchNotification(params: {
    idempotencyKey: string;
    eventType: string;
    channels: NotificationChannel[];
    recipientUserId?: string | null;
    recipientAddress?: string | null;
    clientId?: string | null;
    subject?: string | null;
    body: string;
    payload?: Record<string, unknown>;
  }): Promise<{ outboxIds: string[]; statuses: Record<string, string> }> {
    const pool = this.requirePool();
    const outboxIds: string[] = [];
    const statuses: Record<string, string> = {};

    for (const channel of params.channels) {
      const channelKey = `${params.idempotencyKey}:${channel}`;

      if (params.recipientUserId) {
        const pref = await pool.query<{ enabled: boolean }>(
          `SELECT enabled FROM notification_preferences
           WHERE user_id = $1 AND event_type = $2 AND channel = $3`,
          [params.recipientUserId, params.eventType, channel],
        );
        if (pref.rows[0]?.enabled === false) {
          statuses[channel] = 'opted_out';
          continue;
        }
      }

      const existing = await pool.query<{ id: string; status: string }>(
        `SELECT id, status FROM notification_outbox WHERE idempotency_key = $1`,
        [channelKey],
      );
      if (existing.rows[0]) {
        outboxIds.push(existing.rows[0].id);
        statuses[channel] = existing.rows[0].status;
        continue;
      }

      const outboxId = randomUUID();
      await pool.query(
        `INSERT INTO notification_outbox (
           id, idempotency_key, event_type, channel, recipient_user_id,
           recipient_address, subject, body, payload, status, attempts
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, 'pending', 0)`,
        [
          outboxId,
          channelKey,
          params.eventType,
          channel,
          params.recipientUserId ?? null,
          params.recipientAddress ?? null,
          params.subject ?? null,
          params.body,
          JSON.stringify(params.payload ?? {}),
        ],
      );

      const status = await this.deliverOutboxRow(outboxId, channel, {
        recipientAddress: params.recipientAddress ?? null,
        subject: params.subject ?? null,
        body: params.body,
        payload: params.payload ?? {},
        clientId: params.clientId ?? null,
        recipientUserId: params.recipientUserId ?? null,
        eventType: params.eventType,
      });

      outboxIds.push(outboxId);
      statuses[channel] = status;
    }

    return { outboxIds, statuses };
  }

  private async deliverOutboxRow(
    outboxId: string,
    channel: NotificationChannel,
    ctx: {
      recipientAddress: string | null;
      subject: string | null;
      body: string;
      payload: Record<string, unknown>;
      clientId: string | null;
      recipientUserId: string | null;
      eventType: string;
    },
  ): Promise<string> {
    const pool = this.requirePool();
    let result: NotificationDeliveryResult;

    if (channel === 'in_app') {
      if (ctx.clientId) {
        await pool.query(
          `INSERT INTO client_notifications (
             id, client_id, user_id, category, severity, title, message, entity_type, entity_id
           ) VALUES ($1, $2, $3, 'system', 'info', $4, $5, 'notification', $1)`,
          [randomUUID(), ctx.clientId, ctx.recipientUserId, ctx.subject ?? ctx.eventType, ctx.body],
        );
      }
      result = { status: 'sent', provider: 'in_app_db', responseCode: '200' };
    } else {
      const adapter = this.adapters.get(channel)!;
      try {
        result = await adapter.send({
          recipientAddress: ctx.recipientAddress,
          subject: ctx.subject,
          body: ctx.body,
          payload: ctx.payload,
        });
      } catch (err) {
        result = {
          status: 'failed',
          provider: channel,
          errorMessage: err instanceof Error ? err.message : 'Delivery error',
        };
      }
    }

    const upd = await pool.query<{ attempts: number }>(
      `UPDATE notification_outbox
       SET attempts = attempts + 1,
           status = $2::varchar,
           last_error = $3,
           sent_at = CASE WHEN $2::varchar = 'sent' THEN CURRENT_TIMESTAMP ELSE sent_at END,
           next_retry_at = CASE WHEN $2::varchar = 'failed' THEN CURRENT_TIMESTAMP + INTERVAL '5 minutes' ELSE NULL END
       WHERE id = $1
       RETURNING attempts`,
      [outboxId, result.status, result.errorMessage ?? null],
    );

    await pool.query(
      `INSERT INTO notification_delivery_attempts (
         id, outbox_id, attempt_number, provider, status, response_code, error_message
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        randomUUID(),
        outboxId,
        upd.rows[0]?.attempts ?? 1,
        result.provider,
        result.status,
        result.responseCode ?? null,
        result.errorMessage ?? null,
      ],
    );

    return result.status;
  }

  public async retryOutbox(outboxId: string): Promise<{ id: string; status: string }> {
    const pool = this.requirePool();
    const res = await pool.query<{
      id: string;
      channel: NotificationChannel;
      recipient_address: string | null;
      recipient_user_id: string | null;
      subject: string | null;
      body: string;
      payload: Record<string, unknown>;
      event_type: string;
      status: string;
      attempts: number;
      max_attempts: number;
      client_id: string | null;
    }>(`SELECT * FROM notification_outbox WHERE id = $1`, [outboxId]);
    const row = res.rows[0];
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbox item not found.' });
    }
    if (row.status === 'sent') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Notification has already been sent.',
      });
    }
    if (row.attempts >= row.max_attempts) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Notification has reached its maximum retry attempts.',
      });
    }
    const status = await this.deliverOutboxRow(row.id, row.channel, {
      recipientAddress: row.recipient_address,
      subject: row.subject,
      body: row.body,
      payload: row.payload ?? {},
      clientId: row.client_id ?? null,
      recipientUserId: row.recipient_user_id,
      eventType: row.event_type,
    });
    return { id: row.id, status };
  }

  public async listOutbox(limit = 50): Promise<unknown[]> {
    const pool = this.requirePool();
    const res = await pool.query(
      `SELECT id, idempotency_key, event_type, channel, recipient_user_id, recipient_address,
              subject, body, status, attempts, last_error, sent_at, created_at
       FROM notification_outbox
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit],
    );
    return res.rows;
  }

  public async updatePreference(
    userId: string,
    eventType: string,
    channel: NotificationChannel,
    enabled: boolean,
  ): Promise<void> {
    const pool = this.requirePool();
    await pool.query(
      `INSERT INTO notification_preferences (user_id, event_type, channel, enabled, updated_at)
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id, event_type, channel)
       DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = CURRENT_TIMESTAMP`,
      [userId, eventType, channel, enabled],
    );
  }
}
