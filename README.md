# Notify API — Central Notification Service

This is a lightweight Vercel serverless API that handles FCM push notifications for all NFD web apps.

## Architecture

```
Web App (repair-app, subscription, etc.)
  └─ POST /api/send {app_id, title, body, ...}
       └─ Notify API (this project)
            ├─ Looks up device tokens in Supabase
            ├─ Authenticates with Firebase using service account
            └─ Sends FCM push to all registered devices
```

**Web apps don't need any Firebase credentials.** They just POST to this API.

## Setup

### 1. Deploy to Vercel

```bash
cd notify-api
vercel
```

### 2. Set Environment Variables in Vercel

| Variable | Value |
|----------|-------|
| `FIREBASE_SERVICE_ACCOUNT_JSON` | The entire JSON content from Firebase Console → Project Settings → Service Accounts → Generate New Private Key |
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Your Supabase service role key |

### 3. Create the Database Table

Run this in Supabase SQL Editor:

```sql
CREATE TABLE IF NOT EXISTS public.nf_hub_devices (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  device_token TEXT NOT NULL UNIQUE,
  app_id TEXT NOT NULL,
  platform TEXT DEFAULT 'android',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_nf_hub_devices_app_id ON public.nf_hub_devices(app_id);
CREATE INDEX IF NOT EXISTS idx_nf_hub_devices_token ON public.nf_hub_devices(device_token);
ALTER TABLE public.nf_hub_devices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role can manage nf_hub_devices"
  ON public.nf_hub_devices FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
```

## Endpoints

### POST /api/send
Send a push notification to all devices registered for an app.

```json
{
  "app_id": "nfd-repairs",
  "title": "New Booking",
  "body": "iPhone 13 screen replacement — John Smith",
  "category": "new_booking",
  "deep_link": "https://repairs.nfd.com.au/admin/bookings/123",
  "priority": "high"
}
```

### POST /api/register-device
Register or unregister a device token.

```json
{
  "action": "register",
  "device_token": "firebase-token-here",
  "app_id": "nfd-repairs",
  "platform": "android"
}
```

## How Web Apps Connect

1. Add a `public/.well-known/notify-config.json` file to the web app
2. Set `notify_endpoint` to `https://your-notify-api.vercel.app/api/register-device`
3. Set `send_endpoint` to `https://your-notify-api.vercel.app/api/send`
4. That's it — no Firebase keys, no server code needed in the web app
