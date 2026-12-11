# Channels Setup

MindInbox uses pluggable adapters under `apps/server/src/channels/`. Each channel is optional—configure only the ones you want in `.env`.

## 1. Telegram (Fastest to Test)
1. Create a bot with `@BotFather` on Telegram and copy the bot token.
2. Set `TELEGRAM_BOT_TOKEN` and a random `TELEGRAM_WEBHOOK_SECRET` in `.env`.
3. Register the webhook URL pointing to `https://<your-domain>/webhooks/telegram` with the secret token header.
4. In MindInbox Web Settings, generate a pairing code and message `/link <code>` to your bot.

## 2. Email (Inbound + Outbound)
1. Choose an inbound email router that forwards emails to a webhook (e.g., Cloudflare Email Workers, Mailgun Inbound Routes, or Postmark Inbound).
2. Configure `EMAIL_INBOUND_DOMAIN` and `EMAIL_WEBHOOK_SECRET` in `.env`, forwarding `u_*@<EMAIL_INBOUND_DOMAIN>` to `POST https://<your-domain>/webhooks/email`.
3. For outbound email reminders, configure `SMTP_URL` and `EMAIL_FROM`.

## 3. SMS (Twilio)
1. Provision a Twilio phone number (and complete A2P 10DLC registration if sending US SMS).
2. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_SMS_NUMBER` in `.env`.
3. Point the number's incoming messaging webhook to `POST https://<your-domain>/webhooks/sms`.
4. Each user links and verifies their phone number via SMS OTP inside Web Settings.

## 4. WhatsApp (Meta Cloud API or Twilio)
1. Configure either Meta WhatsApp Business Cloud API (`WHATSAPP_PROVIDER=meta`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`) or Twilio WhatsApp (`WHATSAPP_PROVIDER=twilio`).
2. Point the webhook to `https://<your-domain>/webhooks/whatsapp`.
3. Configure a fallback channel (Telegram, SMS, or Email) in user settings for reminders scheduled more than 24 hours ahead.
