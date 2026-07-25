import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Central Notification API — Device Registration
 * POST /api/register-device
 *
 * Body: {
 *   action: 'register' | 'unregister',
 *   device_token: string,
 *   app_id: string,
 *   platform?: string
 * }
 *
 * Stores device tokens in Supabase so notifications can be sent to them.
 */
export async function POST(request: NextRequest) {
  try {
    const { action, device_token, app_id, platform } = await request.json();

    if (!device_token || !app_id) {
      return NextResponse.json(
        { error: 'device_token and app_id are required' },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json(
        { error: 'Database not configured' },
        { status: 500 }
      );
    }

    const headers = {
      'apikey': supabaseKey,
      'Authorization': `Bearer ${supabaseKey}`,
      'Content-Type': 'application/json',
      'Prefer': 'resolution=merge-duplicates',
    };

    if (action === 'register') {
      const response = await fetch(
        `${supabaseUrl}/rest/v1/nf_hub_devices`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            device_token,
            app_id,
            platform: platform || 'android',
            updated_at: new Date().toISOString(),
          }),
        }
      );

      if (!response.ok && response.status !== 409) {
        const errText = await response.text();
        console.error('[Notify API] Register failed:', errText);
        return NextResponse.json(
          { error: 'Failed to register device' },
          { status: 500 }
        );
      }

      return NextResponse.json({ success: true });
    } else if (action === 'unregister') {
      const response = await fetch(
        `${supabaseUrl}/rest/v1/nf_hub_devices?device_token=eq.${encodeURIComponent(device_token)}`,
        {
          method: 'DELETE',
          headers,
        }
      );

      if (!response.ok) {
        const errText = await response.text();
        console.error('[Notify API] Unregister failed:', errText);
        return NextResponse.json(
          { error: 'Failed to unregister device' },
          { status: 500 }
        );
      }

      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (error) {
    console.error('[Notify API] Error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
