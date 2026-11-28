// Loopback acceptance only. No production route or session authentication.
import { createPrivateExpeditionGateway } from '../../game/multiplayer/private-expedition-gateway.mjs';

const protocol = 'climboria-expedition-qa-v1';
const denied = () => new Response(null, { status: 404 });

export class ExpeditionBrowserRoom {
  constructor(state, env) {
    this.now = 1000;
    this.gateway = createPrivateExpeditionGateway({
      storage: state.storage,
      clock: () => this.now,
      allowAccount: id => id === env.FIXTURE_ACCOUNT_A || id === env.FIXTURE_ACCOUNT_B,
    });
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.method === 'POST') {
      if (path === '/internal-tick') {
        this.now += 100;
        return Response.json(this.gateway.tick());
      }
      if (path === '/internal-ticket') {
        return Response.json(await this.gateway.issueVerifiedAccount(await request.text()));
      }
      if (path === '/internal-stock') {
        const { account, stock } = await request.json();
        return Response.json(await this.gateway.provisionVerifiedFixture(account, stock));
      }
      return denied();
    }
    if (path !== '/ws' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return denied();
    const offered = request.headers.get('Sec-WebSocket-Protocol')?.split(',').map(value => value.trim());
    if (offered?.length !== 2 || offered[0] !== protocol || !/^t-[a-f0-9]{64}$/.test(offered[1])) {
      return new Response(null, { status: 401 });
    }
    const session = await this.gateway.connect(offered[1].slice(2));
    if (!session.ok) return new Response(null, { status: 401 });
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    server.addEventListener('close', () => session.close());
    server.addEventListener('error', () => session.close());
    server.addEventListener('message', async event => {
      const result = await session.receive(event.data);
      if (server.readyState !== WebSocket.OPEN) return;
      server.send(JSON.stringify(result));
      if (['station-message-limit', 'station-session-closed'].includes(result.reason)) {
        server.close(1008, 'Station session ended');
      }
    });
    server.send(JSON.stringify({ type: 'joined', snapshot: session.snapshot }));
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': protocol } });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (env.FIXTURE_ENABLED !== 'true' || url.origin !== env.FIXTURE_ORIGIN || request.method !== 'GET') return denied();
    const headers = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    };
    if (url.pathname === '/station-qa') return new Response(env.FIXTURE_PAGE, {
      headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
    });
    if (url.pathname === '/crafting-panel.mjs') return new Response(env.FIXTURE_PANEL, {
      headers: { ...headers, 'Content-Type': 'text/javascript' },
    });
    if (url.pathname !== '/ws' || request.headers.get('Origin') !== env.FIXTURE_ORIGIN ||
        request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return denied();
    return env.ROOM.get(env.ROOM.idFromName('expedition-browser-qa')).fetch(request);
  },
};
