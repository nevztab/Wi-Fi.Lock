using WiFiLock.Api.WebSockets;

namespace WiFiLock.Api.Endpoints;

public sealed record SetTestLedRequest(bool On, string? RequestedBy = null);

public static class TestEndpoints
{
    public static IEndpointRouteBuilder MapTestEndpoints(this IEndpointRouteBuilder app)
    {
        var test = app.MapGroup("/test");

        // Tarayıcıdan doğrudan açılabilen korumalı API Test Arayüzü (/test)
        test.MapGet("", () => Results.Content(TestApiConsoleHtml, "text/html; charset=utf-8"));

        test.MapGet("/status", (LockWebSocketHub hub) => Results.Ok(new
        {
            status = "ok",
            gatewayConnected = hub.HasConnectedGateway,
            connectedGateways = hub.ConnectedGateways,
            led = hub.CurrentLedState,
            utcTime = DateTime.UtcNow
        }));

        test.MapGet("/led", (LockWebSocketHub hub) => Results.Ok(new
        {
            gatewayConnected = hub.HasConnectedGateway,
            led = hub.CurrentLedState
        }));

        test.MapPost("/led", async (SetTestLedRequest req, LockWebSocketHub hub, CancellationToken ct) =>
        {
            var requestedBy = string.IsNullOrWhiteSpace(req.RequestedBy) ? "api-test" : req.RequestedBy.Trim();
            var (delivered, state) = await hub.SendTestLedCommandAsync(req.On, requestedBy, ct);
            return Results.Ok(new
            {
                deliveredToGateway = delivered,
                gatewayConnected = hub.HasConnectedGateway,
                led = state,
                message = delivered
                    ? $"LED {(req.On ? "AÇ" : "KAPAT")} komutu ESP-Gateway'e iletildi."
                    : "ESP-Gateway şu anda çevrimdışı (durum test paneline yansıtıldı)."
            });
        });

        test.MapPost("/led/toggle", async (LockWebSocketHub hub, CancellationToken ct) =>
        {
            var nextOn = !hub.CurrentLedState.IsOn;
            var (delivered, state) = await hub.SendTestLedCommandAsync(nextOn, "api-test-toggle", ct);
            return Results.Ok(new
            {
                deliveredToGateway = delivered,
                gatewayConnected = hub.HasConnectedGateway,
                led = state,
                message = delivered
                    ? $"LED {(nextOn ? "AÇ" : "KAPAT")} komutu ESP-Gateway'e iletildi."
                    : "ESP-Gateway şu anda çevrimdışı (durum test paneline yansıtıldı)."
            });
        });

        return app;
    }

    private const string TestApiConsoleHtml = """
        <!doctype html>
        <html lang="tr">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>Wi-Fi.Lock — API Test Arayüzü (/test)</title>
          <style>
            :root { color-scheme: dark; font-family: system-ui, -apple-system, sans-serif; }
            body { margin: 0; background: #0f172a; color: #e2e8f0; }
            .wrap { max-width: 820px; margin: 0 auto; padding: 28px 18px; }
            .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 18px; margin-bottom: 16px; }
            .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
            .badge { padding: 4px 10px; border-radius: 999px; font-size: .85rem; font-weight: 600; }
            .ok { background: #14532d; color: #86efac; }
            .warn { background: #713f12; color: #fde047; }
            .err { background: #7f1d1d; color: #fca5a5; }
            .led { width: 18px; height: 18px; border-radius: 50%; display: inline-block; border: 2px solid #475569; }
            .led.on { background: #22c55e; box-shadow: 0 0 14px #22c55e; border-color: #86efac; }
            .led.off { background: #334155; }
            button { background: #2563eb; color: #fff; border: 0; border-radius: 8px; padding: 9px 14px; font-weight: 600; cursor: pointer; }
            button.secondary { background: #475569; }
            button.danger { background: #dc2626; }
            pre { background: #020617; border: 1px solid #1e293b; border-radius: 8px; padding: 12px; overflow: auto; max-height: 280px; font-size: .82rem; }
            code { color: #93c5fd; }
          </style>
        </head>
        <body>
          <div class="wrap">
            <h1 style="margin:0 0 6px">Wi-Fi.Lock — API Test Arayüzü (<code>/test</code>)</h1>
            <p style="color:#94a3b8;margin:0 0 18px">HTTP Basic Auth ile korumalı canlı ESP LED &amp; WebSocket test konsolu.</p>

            <div class="card">
              <div class="row" style="justify-content:space-between;margin-bottom:14px">
                <div class="row">
                  <span id="ledDot" class="led off"></span>
                  <strong id="ledText">LED: KAPALI</strong>
                  <span id="confirmBadge" class="badge warn">ESP Onayı Bekleniyor</span>
                </div>
                <div class="row">
                  <span id="wsBadge" class="badge err">WS: Çevrimdışı</span>
                  <span id="gwBadge" class="badge warn">ESP-Gateway: Bekleniyor</span>
                </div>
              </div>
              <div class="row">
                <button onclick="setLed(true)">LED AÇ (POST /test/led)</button>
                <button class="danger" onclick="setLed(false)">LED KAPAT (POST /test/led)</button>
                <button class="secondary" onclick="toggleLed()">TOGGLE (POST /test/led/toggle)</button>
                <button class="secondary" onclick="refreshStatus()">DURUM YENİLE (GET /test/status)</button>
              </div>
              <p id="msg" style="color:#94a3b8;margin:10px 0 0"></p>
            </div>

            <div class="card">
              <h3 style="margin:0 0 8px">Test Endpoint'leri</h3>
              <ul style="margin:0;padding-left:18px;line-height:1.7">
                <li><code>GET /test/status</code> — Gateway bağlantı ve LED durumu</li>
                <li><code>GET /test/led</code> — Anlık LED durumu</li>
                <li><code>POST /test/led</code> — Body: <code>{"on": true}</code></li>
                <li><code>POST /test/led/toggle</code> — LED durumunu tersine çevirir</li>
                <li><code>WS /test/ws</code> — Canlı WebSocket akışı</li>
              </ul>
            </div>

            <div class="card">
              <h3 style="margin:0 0 8px">Canlı WebSocket Akışı</h3>
              <pre id="log">Bağlanıyor...</pre>
            </div>
          </div>

          <script>
            const logEl = document.getElementById('log');
            const wsBadge = document.getElementById('wsBadge');
            const gwBadge = document.getElementById('gwBadge');
            const ledDot = document.getElementById('ledDot');
            const ledText = document.getElementById('ledText');
            const confirmBadge = document.getElementById('confirmBadge');
            const msgEl = document.getElementById('msg');
            const lines = [];

            function appendLog(line) {
              lines.unshift(`[${new Date().toLocaleTimeString('tr-TR')}] ${line}`);
              if (lines.length > 40) lines.pop();
              logEl.textContent = lines.join('\n');
            }

            function renderLed(isOn, confirmed) {
              ledDot.className = 'led ' + (isOn ? 'on' : 'off');
              ledText.textContent = 'LED: ' + (isOn ? 'AÇIK' : 'KAPALI');
              confirmBadge.className = 'badge ' + (confirmed ? 'ok' : 'warn');
              confirmBadge.textContent = confirmed ? 'ESP Onaylı' : 'Komut Gönderildi / Bekleniyor';
            }

            function renderGateway(online) {
              gwBadge.className = 'badge ' + (online ? 'ok' : 'warn');
              gwBadge.textContent = 'ESP-Gateway: ' + (online ? 'Çevrimiçi' : 'Bekleniyor');
            }

            async function refreshStatus() {
              const res = await fetch('/test/status', { credentials: 'include' });
              const data = await res.json();
              renderGateway(data.gatewayConnected);
              renderLed(data.led.isOn, data.led.confirmedByDevice);
              appendLog('HTTP GET /test/status -> ' + JSON.stringify(data));
            }

            async function setLed(on) {
              const res = await fetch('/test/led', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ on, requestedBy: 'api-test-console' })
              });
              const data = await res.json();
              msgEl.textContent = data.message;
              renderGateway(data.gatewayConnected);
              renderLed(data.led.isOn, data.led.confirmedByDevice);
            }

            async function toggleLed() {
              const res = await fetch('/test/led/toggle', { method: 'POST', credentials: 'include' });
              const data = await res.json();
              msgEl.textContent = data.message;
              renderGateway(data.gatewayConnected);
              renderLed(data.led.isOn, data.led.confirmedByDevice);
            }

            function connectWs() {
              const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
              const ws = new WebSocket(`${proto}//${location.host}/test/ws`);
              ws.onopen = () => {
                wsBadge.className = 'badge ok';
                wsBadge.textContent = 'WS: Bağlı';
                appendLog('WebSocket bağlandı (/test/ws)');
              };
              ws.onclose = () => {
                wsBadge.className = 'badge err';
                wsBadge.textContent = 'WS: Çevrimdışı';
                appendLog('WebSocket kapandı, 3 sn sonra yeniden denenecek...');
                setTimeout(connectWs, 3000);
              };
              ws.onmessage = (ev) => {
                appendLog('WS <- ' + ev.data);
                try {
                  const env = JSON.parse(ev.data);
                  if (env.type === 'TEST_LED_STATE') {
                    renderLed(Boolean(env.payload.on), Boolean(env.payload.confirmedByDevice));
                  } else if (env.type === 'GATEWAY_STATUS') {
                    renderGateway(Boolean(env.payload.gatewayConnected));
                  } else if (env.type === 'HEARTBEAT') {
                    renderGateway(true);
                  }
                } catch {}
              };
            }

            refreshStatus();
            connectWs();
          </script>
        </body>
        </html>
        """;
}
