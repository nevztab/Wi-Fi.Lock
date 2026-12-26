using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using WiFiLock.Api.Data;

namespace WiFiLock.Api.WebSockets;

public sealed class LockWebSocketHub(ILockStore store, ILogger<LockWebSocketHub> logger)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly ConcurrentDictionary<string, WebSocket> _devices = new();
    private readonly ConcurrentDictionary<string, WebSocket> _dashboards = new();

    public bool HasConnectedGateway => _devices.Values.Any(s => s.State == WebSocketState.Open);

    public async Task HandleDeviceSocketAsync(string deviceId, WebSocket socket, CancellationToken ct)
    {
        _devices[deviceId] = socket;
        logger.LogInformation("ESP-Gateway bağlandı: {DeviceId}", deviceId);

        await SendTimeSyncAsync(socket, ct);
        await SendRulesSyncAsync(socket, ct);

        try
        {
            await ReceiveLoopAsync(socket, async message =>
            {
                logger.LogInformation("[DEVICE->{DeviceId}] {Message}", deviceId, message);
                TryRecordAccessEvent(message);
                await BroadcastToDashboardsAsync(message, ct);
            }, ct);
        }
        finally
        {
            _devices.TryRemove(deviceId, out _);
            logger.LogInformation("ESP-Gateway ayrıldı: {DeviceId}", deviceId);
        }
    }

    public async Task HandleDashboardSocketAsync(WebSocket socket, CancellationToken ct)
    {
        var clientId = Guid.NewGuid().ToString("N");
        _dashboards[clientId] = socket;
        logger.LogInformation("Dashboard istemcisi bağlandı: {ClientId}", clientId);

        try
        {
            await ReceiveLoopAsync(socket, async message =>
            {
                logger.LogInformation("[DASHBOARD] {Message}", message);
                await SendToDevicesAsync(message, ct);
            }, ct);
        }
        finally
        {
            _dashboards.TryRemove(clientId, out _);
            logger.LogInformation("Dashboard istemcisi ayrıldı: {ClientId}", clientId);
        }
    }

    public async Task<bool> SendUnlockCommandAsync(CancellationToken ct)
    {
        var envelope = new
        {
            type = "UNLOCK_CMD",
            timestamp = DateTime.UtcNow,
            source = "api",
            payload = new { requestedBy = "dashboard" }
        };
        var json = JsonSerializer.Serialize(envelope, JsonOptions);
        var sent = await SendToDevicesAsync(json, ct);
        store.AddLog("REMOTE", "dashboard", null, sent, sent ? "REMOTE_UNLOCK_SENT" : "GATEWAY_OFFLINE");
        return sent;
    }

    public async Task BroadcastRulesToDevicesAsync(CancellationToken ct)
    {
        foreach (var socket in _devices.Values.Where(s => s.State == WebSocketState.Open))
        {
            await SendRulesSyncAsync(socket, ct);
        }
    }

    private async Task SendTimeSyncAsync(WebSocket socket, CancellationToken ct)
    {
        var envelope = new
        {
            type = "TIME_SYNC",
            timestamp = DateTime.UtcNow,
            source = "api",
            payload = new
            {
                epochUtc = DateTimeOffset.UtcNow.ToUnixTimeSeconds(),
                tzOffsetMinutes = 180 // Europe/Istanbul (UTC+3)
            }
        };
        await SendTextAsync(socket, JsonSerializer.Serialize(envelope, JsonOptions), ct);
    }

    private async Task SendRulesSyncAsync(WebSocket socket, CancellationToken ct)
    {
        var envelope = new
        {
            type = "SYNC_RULES",
            timestamp = DateTime.UtcNow,
            source = "api",
            payload = new
            {
                devices = store.GetDevices(),
                rfidCards = store.GetRfidCards()
            }
        };
        await SendTextAsync(socket, JsonSerializer.Serialize(envelope, JsonOptions), ct);
    }

    private async Task<bool> SendToDevicesAsync(string json, CancellationToken ct)
    {
        var anySent = false;
        foreach (var socket in _devices.Values.Where(s => s.State == WebSocketState.Open))
        {
            await SendTextAsync(socket, json, ct);
            anySent = true;
        }
        return anySent;
    }

    private async Task BroadcastToDashboardsAsync(string json, CancellationToken ct)
    {
        foreach (var socket in _dashboards.Values.Where(s => s.State == WebSocketState.Open))
        {
            await SendTextAsync(socket, json, ct);
        }
    }

    private void TryRecordAccessEvent(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (!doc.RootElement.TryGetProperty("type", out var typeProp) ||
                typeProp.GetString() != "ACCESS_EVENT" ||
                !doc.RootElement.TryGetProperty("payload", out var payload))
            {
                return;
            }

            var method = payload.TryGetProperty("method", out var m) ? m.GetString() ?? "UNKNOWN" : "UNKNOWN";
            var identifier = payload.TryGetProperty("identifier", out var id) ? id.GetString() ?? "-" : "-";
            int? rssi = payload.TryGetProperty("rssi", out var r) && r.TryGetInt32(out var rVal) ? rVal : null;
            var granted = payload.TryGetProperty("granted", out var g) && g.GetBoolean();
            var reason = payload.TryGetProperty("reason", out var re) ? re.GetString() ?? "" : "";

            store.AddLog(method, identifier, rssi, granted, reason);
        }
        catch (JsonException)
        {
            // Geçersiz JSON loglanıp geçilir
        }
    }

    private static async Task ReceiveLoopAsync(
        WebSocket socket,
        Func<string, Task> onMessage,
        CancellationToken ct)
    {
        var buffer = new byte[4096];
        var sb = new StringBuilder();

        while (socket.State == WebSocketState.Open && !ct.IsCancellationRequested)
        {
            var result = await socket.ReceiveAsync(buffer, ct);
            if (result.MessageType == WebSocketMessageType.Close)
            {
                await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "Closed", ct);
                break;
            }

            sb.Append(Encoding.UTF8.GetString(buffer, 0, result.Count));
            if (result.EndOfMessage)
            {
                var msg = sb.ToString();
                sb.Clear();
                if (!string.IsNullOrWhiteSpace(msg))
                {
                    await onMessage(msg);
                }
            }
        }
    }

    private static Task SendTextAsync(WebSocket socket, string message, CancellationToken ct)
    {
        var bytes = Encoding.UTF8.GetBytes(message);
        return socket.SendAsync(bytes, WebSocketMessageType.Text, true, ct);
    }
}
