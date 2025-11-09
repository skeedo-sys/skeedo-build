import { NextRequest, NextResponse } from 'next/server';

export async function POST(req: NextRequest) {
  try {
    const { url } = await req.json();

    if (!url) {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 });
    }

    const apiKey = process.env.FIRECRAWL_API_KEY;
    if (!apiKey) {
      console.error('[scrape-screenshot] FIRECRAWL_API_KEY not configured');
      return NextResponse.json({ error: 'Firecrawl API key not configured' }, { status: 500 });
    }

    // Call Firecrawl REST API directly to avoid SDK stream/body issues
    const firecrawlRes = await fetch('https://api.firecrawl.dev/v1/scrape', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url,
        formats: ['screenshot'],
        waitFor: 3000,
        timeout: 30000,
        blockAds: true,
        maxAge: 3600000,
        actions: [
          { type: 'wait', milliseconds: 2000 },
          { type: 'screenshot', fullPage: false },
        ],
      }),
    });

    if (!firecrawlRes.ok) {
      const text = await firecrawlRes.text().catch(() => '');
      throw new Error(`Firecrawl API error: ${text || firecrawlRes.statusText}`);
    }

    const result = await firecrawlRes.json();
    const data = result?.data || {};

    const screenshot = data?.screenshot || data?.actions?.screenshots?.[0] || null;
    if (!screenshot) {
      throw new Error('Screenshot not available in response');
    }

    return NextResponse.json({
      success: true,
      screenshot,
      metadata: data?.metadata || {},
      cached: Boolean(data?.cached),
    });
  } catch (error: any) {
    console.error('[scrape-screenshot] Screenshot capture error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to capture screenshot' }, { status: 500 });
  }
}
