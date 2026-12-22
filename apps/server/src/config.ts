import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().default(3001),
  BASE_URL: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().default('file:./data/mindinbox.db'),
  DATABASE_AUTH_TOKEN: z.string().optional(), // only for remote LibSQL / Turso
  SESSION_SECRET: z.string().default('dev-session-secret-change-in-production'),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  // Anyone can sign up while true; the first account can always be created.
  ALLOW_REGISTRATION: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  // Read client IPs from X-Forwarded-For (only behind a trusted reverse proxy).
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  // SMS (Twilio)
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_SMS_NUMBER: z.string().optional(),

  // WhatsApp
  WHATSAPP_PROVIDER: z.enum(['meta', 'twilio']).default('meta'),
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),

  // Telegram
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),

  // Email
  EMAIL_INBOUND_DOMAIN: z.string().optional(),
  EMAIL_WEBHOOK_SECRET: z.string().optional(),
  SMTP_URL: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
});

export const config = envSchema.parse(process.env);

export function getChannelStatus() {
  return {
    sms: Boolean(config.TWILIO_ACCOUNT_SID && config.TWILIO_AUTH_TOKEN && config.TWILIO_SMS_NUMBER),
    telegram: Boolean(config.TELEGRAM_BOT_TOKEN),
    whatsapp: Boolean(
      config.WHATSAPP_PROVIDER === 'meta'
        ? config.WHATSAPP_TOKEN && config.WHATSAPP_PHONE_NUMBER_ID
        : config.TWILIO_ACCOUNT_SID && config.TWILIO_AUTH_TOKEN,
    ),
    email: Boolean(config.EMAIL_INBOUND_DOMAIN || config.SMTP_URL),
  };
}
