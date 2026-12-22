import assert from 'node:assert';
import {
  handleProxyRequest,
  isBypassedHost,
  extractCustomerSubdomain,
} from '../cloudflare/wildcard-proxy/src/index';

export async function runCloudflareWildcardProxyTests(): Promise<void> {
  console.log('\n--- Running Cloudflare Free Wildcard Proxy Tests ---');

  // 1. Valid customer subdomain -> forwarded to Netlify origin with path preserved
  {
    let capturedUrl = '';
    let capturedInit: any = null;
    const mockFetch: typeof fetch = async (input: any, init?: any) => {
      capturedUrl = typeof input === 'string' ? input : input.url;
      capturedInit = init;
      return new Response('<html><body>Salon Nova</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    };

    const req = new Request('https://salon-nova.onceclic.com/services', { method: 'GET' });
    const res = await handleProxyRequest(req, {}, mockFetch);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(capturedUrl, 'https://onceclic.netlify.app/services');
    assert.strictEqual(capturedInit.cf?.cacheEverything, false);
    assert.strictEqual(extractCustomerSubdomain('salon-nova.onceclic.com'), 'salon-nova');
    console.log('  ✓ 1. Valid customer subdomain forwarded to Netlify origin');
  }

  // 2. Unknown / reserved / multi-level customer subdomain handling
  {
    // Reserved or multi-level subdomain returns safe 404 without hitting origin
    let originCalled = false;
    const mockFetch: typeof fetch = async () => {
      originCalled = true;
      return new Response('ok', { status: 200 });
    };
    const multiRes = await handleProxyRequest(
      new Request('https://a.b.onceclic.com/'),
      {},
      mockFetch
    );
    assert.strictEqual(multiRes.status, 404);
    assert.strictEqual(originCalled, false);

    // Unknown valid-format subdomain passes through origin/API 404 safely
    const notFoundFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ success: false, error: 'Published website not found for host.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    const unknownRes = await handleProxyRequest(
      new Request('https://unknown-biz.onceclic.com/api/public/sites/by-host?host=unknown-biz.onceclic.com'),
      {},
      notFoundFetch
    );
    assert.strictEqual(unknownRes.status, 404);
    console.log('  ✓ 2. Unknown and invalid/multi-level customer subdomains handled safely');
  }

  // 3, 4, 5. Apex, www, and api domain bypass
  {
    const bypassedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input: any) => {
      bypassedUrls.push(typeof input === 'string' ? input : input.url);
      return new Response('bypassed', { status: 200 });
    };

    for (const host of ['onceclic.com', 'www.onceclic.com', 'api.onceclic.com']) {
      assert.strictEqual(isBypassedHost(host), true, `${host} must be bypassed`);
      const res = await handleProxyRequest(new Request(`https://${host}/test`), {}, mockFetch);
      assert.strictEqual(res.status, 200);
    }

    assert.deepStrictEqual(bypassedUrls, [
      'https://onceclic.com/test',
      'https://www.onceclic.com/test',
      'https://api.onceclic.com/test',
    ]);
    console.log('  ✓ 3-5. Apex (onceclic.com), www.onceclic.com, and api.onceclic.com bypass verified');
  }

  // 6 & 7. Original hostname preservation & forwarded-host spoofing rejection
  {
    let upstreamHeaders: Headers | null = null;
    const mockFetch: typeof fetch = async (_input: any, init?: any) => {
      upstreamHeaders = new Headers(init.headers);
      return new Response('ok', { status: 200, headers: { 'Content-Type': 'text/html' } });
    };

    const spoofedReq = new Request('https://legit-clinic.onceclic.com/', {
      headers: {
        'X-Forwarded-Host': 'victim.onceclic.com',
        'X-Onceclic-Original-Host': 'evil.example.com',
        Forwarded: 'host=victim.onceclic.com;proto=http',
        'X-Forwarded-Proto': 'http',
      },
    });

    await handleProxyRequest(spoofedReq, {}, mockFetch);

    assert.strictEqual(upstreamHeaders!.get('host'), 'onceclic.netlify.app');
    assert.strictEqual(upstreamHeaders!.get('x-forwarded-host'), 'legit-clinic.onceclic.com');
    assert.strictEqual(upstreamHeaders!.get('x-onceclic-original-host'), 'legit-clinic.onceclic.com');
    assert.strictEqual(upstreamHeaders!.get('x-forwarded-proto'), 'https');
    assert.strictEqual(upstreamHeaders!.get('forwarded'), null);
    console.log('  ✓ 6-7. Original hostname preserved and client forwarded-host spoofing stripped');
  }

  // 8. Query-string preservation
  {
    let capturedUrl = '';
    const mockFetch: typeof fetch = async (input: any) => {
      capturedUrl = typeof input === 'string' ? input : input.url;
      return new Response('ok', { status: 200 });
    };

    await handleProxyRequest(
      new Request('https://acme.onceclic.com/book?service=cleaning&date=2027-02-10&ref=ig'),
      {},
      mockFetch
    );
    assert.strictEqual(
      capturedUrl,
      'https://onceclic.netlify.app/book?service=cleaning&date=2027-02-10&ref=ig'
    );
    console.log('  ✓ 8. Query-string parameters preserved');
  }

  // 9. POST body preservation
  {
    let capturedMethod = '';
    let capturedBody = '';
    const mockFetch: typeof fetch = async (_input: any, init?: any) => {
      capturedMethod = init.method;
      capturedBody = await new Response(init.body).text();
      return new Response(JSON.stringify({ success: true }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const payload = JSON.stringify({ message: 'Do you have openings at 2pm?' });
    const res = await handleProxyRequest(
      new Request('https://acme.onceclic.com/api/public/chat/acme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      }),
      {},
      mockFetch
    );
    assert.strictEqual(res.status, 201);
    assert.strictEqual(capturedMethod, 'POST');
    assert.strictEqual(capturedBody, payload);
    console.log('  ✓ 9. POST method and JSON body preserved');
  }

  // 10. Cookies preserved & origin cookie Domain rewritten
  {
    let sentCookie = '';
    const mockFetch: typeof fetch = async (_input: any, init?: any) => {
      sentCookie = new Headers(init.headers).get('cookie') || '';
      return new Response('ok', {
        status: 200,
        headers: {
          'Set-Cookie': 'oc_session=abc123; Path=/; Domain=onceclic.netlify.app; HttpOnly; Secure',
        },
      });
    };

    const res = await handleProxyRequest(
      new Request('https://acme.onceclic.com/', {
        headers: { Cookie: 'oc_pref=dark' },
      }),
      {},
      mockFetch
    );

    assert.strictEqual(sentCookie, 'oc_pref=dark');
    const setCookie = res.headers.get('set-cookie') || '';
    assert.ok(setCookie.includes('Domain=acme.onceclic.com'), `Expected rewritten domain in: ${setCookie}`);
    assert.ok(!setCookie.includes('onceclic.netlify.app'));
    console.log('  ✓ 10. Request cookies preserved and Netlify Set-Cookie Domain rewritten');
  }

  // 11. Redirect handling & loop protection
  {
    const redirectFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { Location: 'https://onceclic.netlify.app/contact?from=home' },
      });

    const res = await handleProxyRequest(
      new Request('https://acme.onceclic.com/'),
      {},
      redirectFetch
    );
    assert.strictEqual(res.status, 302);
    assert.strictEqual(res.headers.get('location'), 'https://acme.onceclic.com/contact?from=home');

    const loopFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { Location: 'https://acme.onceclic.com/pricing?x=1' },
      });

    const loopRes = await handleProxyRequest(
      new Request('https://acme.onceclic.com/pricing?x=1'),
      {},
      loopFetch
    );
    assert.strictEqual(loopRes.status, 508);
    console.log('  ✓ 11. Redirect Location rewritten and self-redirect loops blocked (508)');
  }

  // 12. No cross-tenant cache leakage on HTML/API + safe origin error
  {
    const mockFetch: typeof fetch = async () =>
      new Response('{"tenant":"acme"}', {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=3600',
        },
      });

    const apiRes = await handleProxyRequest(
      new Request('https://acme.onceclic.com/api/public/sites/by-host'),
      {},
      mockFetch
    );
    assert.strictEqual(apiRes.headers.get('cache-control'), 'private, no-store, no-cache, must-revalidate');
    assert.ok((apiRes.headers.get('vary') || '').includes('Host'));

    const failingFetch: typeof fetch = async () => {
      throw new Error('ECONNREFUSED onceclic.netlify.app');
    };
    const errRes = await handleProxyRequest(
      new Request('https://acme.onceclic.com/'),
      {},
      failingFetch
    );
    assert.strictEqual(errRes.status, 502);
    const errBody = await errRes.text();
    assert.ok(!errBody.includes('onceclic.netlify.app'), 'Origin hostname must not leak in error');
    console.log('  ✓ 12. Cross-tenant cache isolation (no-store + Vary: Host) and safe 502 error verified');
  }

  // 13. Reserved slug parity & WebSocket upgrade forwarding
  {
    for (const reserved of ['dashboard', 'auth', 'billing', 'blog', 'docs', 'status', 'support', 'webhook']) {
      assert.strictEqual(
        extractCustomerSubdomain(`${reserved}.onceclic.com`),
        null,
        `${reserved}.onceclic.com must be rejected as reserved`
      );
    }

    let wsUpstreamUrl = '';
    let wsUpgradeHeader = '';
    const wsMockFetch: typeof fetch = async (input: any, init?: any) => {
      wsUpstreamUrl = typeof input === 'string' ? input : input.url;
      wsUpgradeHeader = new Headers(init.headers).get('upgrade') || '';
      return new Response('switching protocols', { status: 200, headers: { 'X-WS-Mock': 'ok' } });
    };

    const wsRes = await handleProxyRequest(
      new Request('https://salon-nova.onceclic.com/ws', {
        headers: { Upgrade: 'websocket', Connection: 'Upgrade' },
      }),
      {},
      wsMockFetch
    );
    assert.strictEqual(wsUpstreamUrl, 'https://onceclic.netlify.app/ws');
    assert.strictEqual(wsUpgradeHeader.toLowerCase(), 'websocket');
    assert.strictEqual(wsRes.headers.get('x-ws-mock'), 'ok');
    console.log('  ✓ 13. Reserved slug parity and WebSocket upgrade forwarding verified');
  }

  console.log('All Cloudflare Free Wildcard Proxy tests passed!\n');
}

runCloudflareWildcardProxyTests().catch((err) => {
  console.error('Cloudflare wildcard proxy tests failed:', err);
  process.exit(1);
});
