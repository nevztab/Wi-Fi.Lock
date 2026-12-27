using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using WiFiLock.Api.Data;
using WiFiLock.Api.Models;

namespace WiFiLock.Api.WebSockets;

public sealed record TestLedSnapshot(
    bool IsOn,
    bool ConfirmedByDevice,
    string UpdatedBy,
    DateTime? UpdatedAtUtc
);

public sealed class LockWebSocketHub(ILockStore store, ILogger<LockWebSocketHub> logger)
{
    private sealed class ManagedSocket(WebSocket socket) : IDisposable
    {
        private long _lastSeenTicks = DateTime.UtcNow.Ticks;

        public WebSocket Socket { get; } = socket;
        public SemaphoreSlim SendLock { get; } = new(1, 1);
        public DateTime LastSeenUtc => new(Interlocked.Read(ref _lastSeenTicks), DateTimeKind.Utc);

        public void Touch() => Interlocked.Exchange(ref _lastSeenTicks, DateTime.UtcNow.Ticks);

        public async Task SendTextAsync(string message, CancellationToken ct)
        {
            if (Socket.State != WebSocketState.Open) return;
            await SendLock.WaitAsync(ct);
            try
            {
                if (Socket.State != WebSocketState.Open) return;
                var bytes = Encoding.UTF8.GetBytes(message);
                await Socket.SendAsync(bytes, WebSocketMessageType.Text, true, ct);
            }
            finally
            {
                SendLock.Release();
            }
        }

        public void Dispose() => SendLock.Dispose();
    }

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly ConcurrentDictionary<string, ManagedSocket> _devices = new();
    private readonly ConcurrentDictionary<string, ManagedSocket> _dashboards = new();

    private readonly object _ledSync = new();
    private TestLedSnapshot _ledState = new(false, false, "init", null);

    private readonly object _lockSync = new();
    private LockStateSnapshot _lockState = new("LOCKED", "INIT", "system", null, null, false);

    private readonly object _stationsSync = new();
    private ApStationsSnapshot _apStations = new([], null, "init");

    public bool HasConnectedGateway => _devices.Values.Any(s => s.Socket.State == WebSocketState.Open);

    public IReadOnlyList<string> ConnectedGateways =>
        _devices.Where(kv => kv.Value.Socket.State == WebSocketState.Open)
                .Select(kv => kv.Key)
                .ToList();

    public TestLedSnapshot CurrentLedState
    {
        get { lock (_ledSync) return _ledState; }
    }

    public LockStateSnapshot CurrentLockState
    {
        get { lock (_lockSync) return _lockState; }
    }

    public ApStationsSnapshot CurrentApStations
    {
        get { lock (_stationsSync) return _apStations; }
    }

    public async Task PruneStaleGatewaysAsync(TimeSpan timeout, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        foreach (var (deviceId, managed) in _devices.ToArray())
        {
            var isDead = managed.Socket.State != WebSocketState.Open ||
                         (now - managed.LastSeenUtc) > timeout;
            if (!isDead) continue;

            if (_devices.TryRemove(new KeyValuePair<string, ManagedSocket>(deviceId, managed)))
            {
                logger.LogWarning(
                    "ESP-Gateway zaman aşımına uğradı ({Elapsed:F0}s sessiz), düşürülüyor: {DeviceId}",
                    (now - managed.LastSeenUtc).TotalSeconds,
                    deviceId);
                try { managed.Socket.Abort(); } catch { /* yoksay */ }
                await HandleGatewayOfflineBroadcastsAsync(deviceId, ct);
            }
        }
    }

    public async Task HandleDeviceSocketAsync(string deviceId, WebSocket socket, CancellationToken ct)
    {
        using var managed = new ManagedSocket(socket);

        // Aynı deviceId ile daha önce kalmış yarı-açık (zombie) soket varsa hemen kapat
        if (_devices.TryGetValue(deviceId, out var previous) && !ReferenceEquals(previous, managed))
        {
            logger.LogInformation("Eski ESP-Gateway soketi kapatılıyor (yeniden bağlandı): {DeviceId}", deviceId);
            try { previous.Socket.Abort(); } catch { /* yoksay */ }
        }

        _devices[deviceId] = managed;
        logger.LogInformation("ESP-Gateway bağlandı: {DeviceId}", deviceId);

        try
        {
            await SendTimeSyncAsync(managed, ct);
            await SendRulesSyncAsync(managed, ct);
            await BroadcastGatewayStatusAsync(deviceId, true, ct);

            await ReceiveLoopAsync(socket, async message =>
            {
                managed.Touch();
                logger.LogInformation("[DEVICE->{DeviceId}] {Message}", deviceId, message);

                var recordedLog = TryRecordAccessEvent(message);
                TryUpdateLedStateFromDevice(deviceId, message);
                TryUpdateLockStateFromDevice(deviceId, message);
                TryUpdateApStationsFromDevice(deviceId, message);

                if (recordedLog is not null)
                {
                    // Zenginleştirilmiş (gerçek id ve occurredAtUtc içeren) logu tüm dashboard'lara anlık yayınla
                    await BroadcastLogAddedAsync(recordedLog, ct);
                }
                else
                {
                    await BroadcastToDashboardsAsync(message, ct);
                }
            }, ct);
        }
        catch (WebSocketException ex)
        {
            logger.LogWarning("ESP-Gateway WebSocket kapandı ({DeviceId}): {Reason}", deviceId, ex.Message);
        }
        catch (OperationCanceledException)
        {
            // Normal iptal / sunucu kapanışı
        }
        finally
        {
            // KRİTİK: Yalnızca bu soket hâlâ aktif kayıtsa sil; yeni bağlanan soketi asla silme!
            var removed = _devices.TryRemove(new KeyValuePair<string, ManagedSocket>(deviceId, managed));
            if (removed)
            {
                logger.LogInformation("ESP-Gateway ayrıldı: {DeviceId}", deviceId);
                await HandleGatewayOfflineBroadcastsAsync(deviceId, CancellationToken.None);
            }
            else
            {
                logger.LogInformation("Eski ESP-Gateway soketi temizlendi (yeni bağlantı aktif): {DeviceId}", deviceId);
            }
        }
    }

    public async Task HandleDashboardSocketAsync(WebSocket socket, CancellationToken ct)
    {
        var clientId = Guid.NewGuid().ToString("N");
        using var managed = new ManagedSocket(socket);
        _dashboards[clientId] = managed;
        logger.LogInformation("Dashboard istemcisi bağlandı: {ClientId}", clientId);

        try
        {
            // Yeni bağlanan panele tüm canlı anlık durumları hemen gönder
            await SendGatewayStatusSnapshotAsync(managed, ct);
            await SendLockStateSnapshotAsync(managed, ct);
            await SendApStationsSnapshotAsync(managed, ct);
            await SendLedStateSnapshotAsync(managed, ct);
            await SendRulesSnapshotToDashboardAsync(managed, ct);

            await ReceiveLoopAsync(socket, async message =>
            {
                logger.LogInformation("[DASHBOARD] {Message}", message);
                await SendToDevicesAsync(message, ct);
            }, ct);
        }
        catch (WebSocketException ex)
        {
            logger.LogDebug("Dashboard WebSocket kapandı ({ClientId}): {Reason}", clientId, ex.Message);
        }
        catch (OperationCanceledException)
        {
            // Normal iptal
        }
        finally
        {
            _dashboards.TryRemove(new KeyValuePair<string, ManagedSocket>(clientId, managed));
            logger.LogInformation("Dashboard istemcisi ayrıldı: {ClientId}", clientId);
        }
    }

    public async Task<(bool DeliveredToGateway, LockStateSnapshot State, AccessLogEntry Log)> SendUnlockCommandAsync(
        int durationMs,
        string? reason,
        CancellationToken ct)
    {
        var safeDuration = Math.Clamp(durationMs, 1000, 10000);
        var effectiveReason = string.IsNullOrWhiteSpace(reason) ? "REMOTE_UNLOCK" : reason.Trim();
        var now = DateTime.UtcNow;

        var envelope = new
        {
            type = "UNLOCK_CMD",
            timestamp = now,
            source = "api",
            payload = new
            {
                requestedBy = "dashboard",
                durationMs = safeDuration,
                reason = effectiveReason
            }
        };

        var delivered = await SendToDevicesAsync(JsonSerializer.Serialize(envelope, JsonOptions), ct);
        var log = store.AddLog("REMOTE", "dashboard", null, delivered, delivered ? effectiveReason : "GATEWAY_OFFLINE");

        LockStateSnapshot snapshot;
        lock (_lockSync)
        {
            if (delivered)
            {
                _lockState = new LockStateSnapshot("UNLOCKED", effectiveReason, "dashboard", now, safeDuration, false);
            }
            snapshot = _lockState;
        }

        if (delivered)
        {
            await BroadcastToDashboardsAsync(BuildLockStateEnvelope(snapshot), ct);
        }
        await BroadcastLogAddedAsync(log, ct);

        return (delivered, snapshot, log);
    }

    public async Task<(bool DeliveredToGateway, LockStateSnapshot State, AccessLogEntry Log)> SendLockCommandAsync(
        CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var envelope = new
        {
            type = "LOCK_CMD",
            timestamp = now,
            source = "api",
            payload = new { requestedBy = "dashboard" }
        };

        var delivered = await SendToDevicesAsync(JsonSerializer.Serialize(envelope, JsonOptions), ct);
        var log = store.AddLog("REMOTE", "dashboard", null, delivered, delivered ? "REMOTE_LOCK" : "GATEWAY_OFFLINE");

        LockStateSnapshot snapshot;
        lock (_lockSync)
        {
            if (delivered)
            {
                _lockState = new LockStateSnapshot("LOCKED", "REMOTE_LOCK", "dashboard", now, null, false);
            }
            snapshot = _lockState;
        }

        if (delivered)
        {
            await BroadcastToDashboardsAsync(BuildLockStateEnvelope(snapshot), ct);
        }
        await BroadcastLogAddedAsync(log, ct);

        return (delivered, snapshot, log);
    }

    public async Task<bool> SyncAllToDevicesAsync(CancellationToken ct)
    {
        var anySent = false;
        foreach (var managed in _devices.Values.Where(s => s.Socket.State == WebSocketState.Open))
        {
            try
            {
                await SendTimeSyncAsync(managed, ct);
                await SendRulesSyncAsync(managed, ct);
                anySent = true;
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Cihaz senkronizasyon gönderim hatası");
            }
        }
        return anySent;
    }

    public Task<bool> RequestApStationsAsync(CancellationToken ct)
    {
        var envelope = new
        {
            type = "GET_AP_STATIONS",
            timestamp = DateTime.UtcNow,
            source = "api",
            payload = new { requestedBy = "dashboard" }
        };
        return SendToDevicesAsync(JsonSerializer.Serialize(envelope, JsonOptions), ct);
    }

    public async Task<(bool DeliveredToGateway, TestLedSnapshot State)> SendTestLedCommandAsync(
        bool on,
        string requestedBy,
        CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var cmdEnvelope = new
        {
            type = "TEST_LED_CMD",
            timestamp = now,
            source = "api",
            payload = new { on, requestedBy }
        };

        var delivered = await SendToDevicesAsync(JsonSerializer.Serialize(cmdEnvelope, JsonOptions), ct);

        TestLedSnapshot snapshot;
        lock (_ledSync)
        {
            _ledState = new TestLedSnapshot(on, false, requestedBy, now);
            snapshot = _ledState;
        }

        var stateEnvelope = BuildLedStateEnvelope(snapshot, delivered);
        await BroadcastToDashboardsAsync(stateEnvelope, ct);

        return (delivered, snapshot);
    }

    public async Task BroadcastRulesToDevicesAsync(CancellationToken ct)
    {
        foreach (var managed in _devices.Values.Where(s => s.Socket.State == WebSocketState.Open))
        {
            try
            {
                await SendRulesSyncAsync(managed, ct);
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "SYNC_RULES gönderim hatası");
            }
        }

        // Tüm açık dashboard sekmelerini de anlık olarak güncelle
        await BroadcastRulesToDashboardsAsync(ct);
    }

    public Task BroadcastLogsClearedAsync(CancellationToken ct)
    {
        var envelope = new
        {
            type = "LOGS_CLEARED",
            timestamp = DateTime.UtcNow,
            source = "api",
            payload = new { cleared = true }
        };
        return BroadcastToDashboardsAsync(JsonSerializer.Serialize(envelope, JsonOptions), ct);
    }

    private async Task HandleGatewayOfflineBroadcastsAsync(string deviceId, CancellationToken ct)
    {
        if (!HasConnectedGateway)
        {
            lock (_stationsSync)
            {
                _apStations = new ApStationsSnapshot([], DateTime.UtcNow, "offline");
            }

            var emptyStationsEnvelope = new
            {
                type = "AP_STATIONS",
                timestamp = DateTime.UtcNow,
                source = "api",
                payload = new
                {
                    stations = Array.Empty<ApStationInfo>(),
                    updatedAtUtc = DateTime.UtcNow
                }
            };
            await BroadcastToDashboardsAsync(JsonSerializer.Serialize(emptyStationsEnvelope, JsonOptions), ct);
        }

        await BroadcastGatewayStatusAsync(deviceId, false, ct);
    }

    private Task BroadcastRulesToDashboardsAsync(CancellationToken ct)
    {
        var envelope = new
        {
            type = "RULES_UPDATED",
            timestamp = DateTime.UtcNow,
            source = "api",
            payload = new
            {
                devices = store.GetDevices(),
                rfidCards = store.GetRfidCards()
            }
        };
        return BroadcastToDashboardsAsync(JsonSerializer.Serialize(envelope, JsonOptions), ct);
    }

    private Task SendRulesSnapshotToDashboardAsync(ManagedSocket managed, CancellationToken ct)
    {
        var envelope = new
        {
            type = "RULES_UPDATED",
            timestamp = DateTime.UtcNow,
            source = "api",
            payload = new
            {
                devices = store.GetDevices(),
                rfidCards = store.GetRfidCards()
            }
        };
        return managed.SendTextAsync(JsonSerializer.Serialize(envelope, JsonOptions), ct);
    }

    private Task SendTimeSyncAsync(ManagedSocket managed, CancellationToken ct)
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
        return managed.SendTextAsync(JsonSerializer.Serialize(envelope, JsonOptions), ct);
    }

    private Task SendRulesSyncAsync(ManagedSocket managed, CancellationToken ct)
    {
        var envelope = new
        {
            type = "SYNC_RULES",
            timestamp = DateTime.UtcNow,
            source = "api",
            payload = new
            {
                devices = store.GetDevices().Where(d => d.IsActive).ToList(),
                rfidCards = store.GetRfidCards().Where(c => c.IsActive).ToList()
            }
        };
        return managed.SendTextAsync(JsonSerializer.Serialize(envelope, JsonOptions), ct);
    }

    private Task BroadcastGatewayStatusAsync(string deviceId, bool connected, CancellationToken ct)
    {
        var envelope = new
        {
            type = "GATEWAY_STATUS",
            timestamp = DateTime.UtcNow,
            source = "api",
            payload = new
            {
                gatewayConnected = HasConnectedGateway,
                deviceId,
                eventType = connected ? "CONNECTED" : "DISCONNECTED",
                connectedGateways = ConnectedGateways
            }
        };
        return BroadcastToDashboardsAsync(JsonSerializer.Serialize(envelope, JsonOptions), ct);
    }

    private Task BroadcastLogAddedAsync(AccessLogEntry entry, CancellationToken ct)
    {
        var envelope = new
        {
            type = "ACCESS_EVENT",
            timestamp = entry.OccurredAtUtc,
            source = "api",
            payload = new
            {
                id = entry.Id,
                method = entry.Method,
                identifier = entry.Identifier,
                displayName = entry.DisplayName,
                rssi = entry.Rssi,
                granted = entry.Granted,
                reason = entry.Reason,
                occurredAtUtc = entry.OccurredAtUtc
            }
        };
        return BroadcastToDashboardsAsync(JsonSerializer.Serialize(envelope, JsonOptions), ct);
    }

    private Task SendGatewayStatusSnapshotAsync(ManagedSocket managed, CancellationToken ct)
    {
        var envelope = new
        {
            type = "GATEWAY_STATUS",
            timestamp = DateTime.UtcNow,
            source = "api",
            payload = new
            {
                gatewayConnected = HasConnectedGateway,
                eventType = "SNAPSHOT",
                connectedGateways = ConnectedGateways
            }
        };
        return managed.SendTextAsync(JsonSerializer.Serialize(envelope, JsonOptions), ct);
    }

    private Task SendLockStateSnapshotAsync(ManagedSocket managed, CancellationToken ct)
    {
        return managed.SendTextAsync(BuildLockStateEnvelope(CurrentLockState), ct);
    }

    private Task SendApStationsSnapshotAsync(ManagedSocket managed, CancellationToken ct)
    {
        var snap = CurrentApStations;
        var envelope = new
        {
            type = "AP_STATIONS",
            timestamp = snap.UpdatedAtUtc ?? DateTime.UtcNow,
            source = snap.Source,
            payload = new
            {
                stations = snap.Stations,
                updatedAtUtc = snap.UpdatedAtUtc
            }
        };
        return managed.SendTextAsync(JsonSerializer.Serialize(envelope, JsonOptions), ct);
    }

    private Task SendLedStateSnapshotAsync(ManagedSocket managed, CancellationToken ct)
    {
        var json = BuildLedStateEnvelope(CurrentLedState, HasConnectedGateway);
        return managed.SendTextAsync(json, ct);
    }

    private static string BuildLockStateEnvelope(LockStateSnapshot snapshot)
    {
        var envelope = new
        {
            type = "LOCK_STATE",
            timestamp = snapshot.UpdatedAtUtc ?? DateTime.UtcNow,
            source = snapshot.ConfirmedByDevice ? snapshot.UpdatedBy : "api",
            payload = new
            {
                state = snapshot.State,
                reason = snapshot.Reason,
                updatedBy = snapshot.UpdatedBy,
                updatedAtUtc = snapshot.UpdatedAtUtc,
                durationMs = snapshot.DurationMs,
                confirmedByDevice = snapshot.ConfirmedByDevice
            }
        };
        return JsonSerializer.Serialize(envelope, JsonOptions);
    }

    private static string BuildLedStateEnvelope(TestLedSnapshot snapshot, bool deliveredToGateway)
    {
        var envelope = new
        {
            type = "TEST_LED_STATE",
            timestamp = snapshot.UpdatedAtUtc ?? DateTime.UtcNow,
            source = snapshot.ConfirmedByDevice ? snapshot.UpdatedBy : "api",
            payload = new
            {
                on = snapshot.IsOn,
                confirmedByDevice = snapshot.ConfirmedByDevice,
                deliveredToGateway,
                updatedBy = snapshot.UpdatedBy,
                updatedAtUtc = snapshot.UpdatedAtUtc
            }
        };
        return JsonSerializer.Serialize(envelope, JsonOptions);
    }

    private async Task<bool> SendToDevicesAsync(string json, CancellationToken ct)
    {
        var anySent = false;
        foreach (var managed in _devices.Values.Where(s => s.Socket.State == WebSocketState.Open))
        {
            try
            {
                await managed.SendTextAsync(json, ct);
                anySent = true;
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Cihaz WebSocket gönderim hatası");
            }
        }
        return anySent;
    }

    private async Task BroadcastToDashboardsAsync(string json, CancellationToken ct)
    {
        foreach (var managed in _dashboards.Values.Where(s => s.Socket.State == WebSocketState.Open))
        {
            try
            {
                await managed.SendTextAsync(json, ct);
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Dashboard WebSocket gönderim hatası");
            }
        }
    }

    private void TryUpdateLockStateFromDevice(string deviceId, string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (!doc.RootElement.TryGetProperty("type", out var typeProp) ||
                typeProp.GetString() != "LOCK_STATE" ||
                !doc.RootElement.TryGetProperty("payload", out var payload))
            {
                return;
            }

            var state = payload.TryGetProperty("state", out var s) ? s.GetString() : null;
            if (state is not ("LOCKED" or "UNLOCKED")) return;

            var reason = payload.TryGetProperty("reason", out var r) ? r.GetString() ?? "DEVICE" : "DEVICE";
            int? duration = payload.TryGetProperty("durationMs", out var d) && d.TryGetInt32(out var dv) ? dv : null;

            lock (_lockSync)
            {
                _lockState = new LockStateSnapshot(state, reason, deviceId, DateTime.UtcNow, duration, true);
            }
        }
        catch (JsonException)
        {
            // Geçersiz JSON yoksayılır
        }
    }

    private void TryUpdateApStationsFromDevice(string deviceId, string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (!doc.RootElement.TryGetProperty("type", out var typeProp) ||
                typeProp.GetString() != "AP_STATIONS" ||
                !doc.RootElement.TryGetProperty("payload", out var payload) ||
                !payload.TryGetProperty("stations", out var stationsEl) ||
                stationsEl.ValueKind != JsonValueKind.Array)
            {
                return;
            }

            var now = DateTime.UtcNow;
            var list = new List<ApStationInfo>();
            foreach (var item in stationsEl.EnumerateArray())
            {
                var mac = item.TryGetProperty("macAddress", out var m)
                    ? m.GetString()
                    : (item.TryGetProperty("mac", out var m2) ? m2.GetString() : null);
                if (string.IsNullOrWhiteSpace(mac)) continue;

                var rssi = item.TryGetProperty("rssi", out var r) && r.TryGetInt32(out var rVal) ? rVal : -100;
                var ip = item.TryGetProperty("ip", out var ipProp) ? ipProp.GetString() : null;

                list.Add(new ApStationInfo(mac.Trim().ToUpperInvariant(), rssi, ip, now));
            }

            lock (_stationsSync)
            {
                _apStations = new ApStationsSnapshot(list, now, deviceId);
            }
        }
        catch (JsonException)
        {
            // Geçersiz JSON yoksayılır
        }
    }

    private void TryUpdateLedStateFromDevice(string deviceId, string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (!doc.RootElement.TryGetProperty("type", out var typeProp) ||
                typeProp.GetString() != "TEST_LED_STATE" ||
                !doc.RootElement.TryGetProperty("payload", out var payload))
            {
                return;
            }

            if (payload.TryGetProperty("on", out var onProp) &&
                (onProp.ValueKind == JsonValueKind.True || onProp.ValueKind == JsonValueKind.False))
            {
                var isOn = onProp.GetBoolean();
                lock (_ledSync)
                {
                    _ledState = new TestLedSnapshot(isOn, true, deviceId, DateTime.UtcNow);
                }
            }
        }
        catch (JsonException)
        {
            // Geçersiz JSON yoksayılır
        }
    }

    private AccessLogEntry? TryRecordAccessEvent(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (!doc.RootElement.TryGetProperty("type", out var typeProp) ||
                typeProp.GetString() != "ACCESS_EVENT" ||
                !doc.RootElement.TryGetProperty("payload", out var payload))
            {
                return null;
            }

            var method = payload.TryGetProperty("method", out var m) ? m.GetString() ?? "UNKNOWN" : "UNKNOWN";
            var identifier = payload.TryGetProperty("identifier", out var id) ? id.GetString() ?? "-" : "-";
            int? rssi = payload.TryGetProperty("rssi", out var r) && r.TryGetInt32(out var rVal) ? rVal : null;
            var granted = payload.TryGetProperty("granted", out var g) && g.GetBoolean();
            var reason = payload.TryGetProperty("reason", out var re) ? re.GetString() ?? "" : "";

            return store.AddLog(method, identifier, rssi, granted, reason);
        }
        catch (JsonException)
        {
            return null;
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
}
