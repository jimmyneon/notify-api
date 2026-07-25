import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Central Notification API — Send endpoint
 * POST /api/send
 *
 * Body: {
 *   app_id: string,      // e.g. "nfd-repairs"
 *   title: string,
 *   body: string,
 *   category?: string,
 *   deep_link?: string,
 *   priority?: 'normal' | 'high',
 *   data?: Record<string, any>
 * }
 *
 * This endpoint handles FCM authentication internally.
 * Web apps don't need any Firebase credentials — they just POST here.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { app_id, title, body: messageBody, category, deep_link, priority, data } = body;

    if (!app_id || !title || !messageBody) {
      return NextResponse.json(
        { error: 'app_id, title, and body are required' },
        { status: 400 }
      );
    }

    // Load Firebase service account
    let serviceAccount: any;
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    } else {
      return NextResponse.json(
        { error: 'Firebase service account not configured. Set FIREBASE_SERVICE_ACCOUNT_JSON env var.' },
        { status: 500 }
      );
    }

    // Get device tokens from the database (Supabase)
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json(
        { error: 'Database not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY env vars.' },
        { status: 500 }
      );
    }

    // Fetch device tokens for this app
    const tokenResponse = await fetch(
      `${supabaseUrl}/rest/v1/nf_hub_devices?select=device_token&app_id=eq.${encodeURIComponent(app_id)}`,
      {
        headers: {
          'apikey': supabaseKey,
          'Authorization': `Bearer ${supabaseKey}`,
        },
      }
    );

    if (!tokenResponse.ok) {
      const errText = await tokenResponse.text();
      console.error('[Notify API] Failed to fetch devices:', errText);
      return NextResponse.json(
        { error: 'Failed to fetch registered devices' },
        { status: 500 }
      );
    }

    const devices = await tokenResponse.json();
    if (!devices || devices.length === 0) {
      return NextResponse.json({
        success: true,
        sent: 0,
        total: 0,
        message: 'No devices registered for this app',
      });
    }

    // Get OAuth2 access token for FCM v1 API
    const accessToken = await getAccessToken(serviceAccount);
    const projectId = serviceAccount.project_id;
    const fcmUrl = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;

    // Send to each device
    const tokens = devices.map((d: any) => d.device_token);
    const results: boolean[] = [];

    for (const token of tokens) {
      const fcmMessage: any = {
        token,
        notification: { title, body: messageBody },
        android: {
          priority: priority === 'high' ? 'high' : 'normal',
          notification: {
            sound: 'default',
            priority: priority === 'high' ? 'max' : 'default',
          },
        },
        data: {
          app_id,
          category: category || '',
          deep_link: deep_link || '',
          priority: priority || 'normal',
          ...(data || {}),
        },
      };

      try {
        const fcmResponse = await fetch(fcmUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ message: fcmMessage }),
        });

        if (!fcmResponse.ok) {
          const errText = await fcmResponse.text();
          console.error(`[Notify API] FCM send failed for token ${token.slice(0, 12)}...:`, fcmResponse.status, errText);
          results.push(false);
        } else {
          results.push(true);
        }
      } catch (e) {
        console.error(`[Notify API] Failed to send to token:`, e);
        results.push(false);
      }
    }

    const successCount = results.filter(Boolean).length;
    console.log(`[Notify API] Sent to ${successCount}/${tokens.length} devices for app ${app_id}`);

    return NextResponse.json({
      success: true,
      sent: successCount,
      total: tokens.length,
    });
  } catch (error) {
    console.error('[Notify API] Error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// OAuth2 token generation
let cachedToken: { token: string; expiresAt: number } | null = null;

async function getAccessToken(serviceAccount: any): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 60000) {
    return cachedToken.token;
  }

  const { createSign } = await import('crypto');
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: serviceAccount.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  };

  const header = { alg: 'RS256', typ: 'JWT' };
  const encodedHeader = Buffer.from(JSON.stringify(header)).toString('base64url');
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signInput = `${encodedHeader}.${encodedPayload}`;

  const signer = createSign('RSA-SHA256');
  signer.update(signInput);
  const signature = signer.sign(serviceAccount.private_key.replace(/\\n/g, '\n'), 'base64url');

  const jwt = `${signInput}.${signature}`;

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to get OAuth2 token: ${response.status} ${errorText}`);
  }

  const data = await response.json();
  cachedToken = {
    token: data.access_token,
    expiresAt: now * 1000 + data.expires_in * 1000,
  };

  return cachedToken.token;
}
