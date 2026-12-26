using System.Text.RegularExpressions;
using WiFiLock.Api.Data;
using WiFiLock.Api.Models;
using WiFiLock.Api.WebSockets;

namespace WiFiLock.Api.Endpoints;

public static partial class ApiEndpoints
{
    [GeneratedRegex("^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$")]
    private static partial Regex MacRegex();

    [GeneratedRegex("^([01][0-9]|2[0-3]):[0-5][0-9]$")]
    private static partial Regex TimeRegex();

    public static IEndpointRouteBuilder MapWiFiLockEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api");

        MapLockEndpoints(api);
        MapDeviceEndpoints(api);
        MapRfidEndpoints(api);
        MapLogEndpoints(api);

        return app;
    }

    private static void MapLockEndpoints(RouteGroupBuilder api)
    {
        api.MapGet("/health", (LockWebSocketHub hub) => Results.Ok(new
        {
            status = "ok",
            gatewayConnected = hub.HasConnectedGateway,
            connectedGateways = hub.ConnectedGateways,
            utcTime = DateTime.UtcNow
        }));

        api.MapGet("/lock/status", (LockWebSocketHub hub, ILockStore store) => Results.Ok(new
        {
            gatewayConnected = hub.HasConnectedGateway,
            connectedGateways = hub.ConnectedGateways,
            @lock = hub.CurrentLockState,
            activeDeviceCount = store.GetDevices().Count(d => d.IsActive),
            totalDeviceCount = store.GetDevices().Count,
            activeRfidCardCount = store.GetRfidCards().Count(c => c.IsActive),
            totalRfidCardCount = store.GetRfidCards().Count,
            utcTime = DateTime.UtcNow
        }));

        api.MapPost("/lock/unlock", async (UnlockLockRequest? req, LockWebSocketHub hub, CancellationToken ct) =>
        {
            var duration = req?.DurationMs ?? 4000;
            var (delivered, state, log) = await hub.SendUnlockCommandAsync(duration, req?.Reason, ct);
            return Results.Ok(new
            {
                queued = delivered,
                @lock = state,
                log,
                message = delivered
                    ? $"Kilit açma komutu ({Math.Clamp(duration, 1000, 10000)} ms) ESP-Gateway'e iletildi."
                    : "ESP-Gateway şu anda çevrimdışı."
            });
        });

        api.MapPost("/lock/lock", async (LockWebSocketHub hub, CancellationToken ct) =>
        {
            var (delivered, state, log) = await hub.SendLockCommandAsync(ct);
            return Results.Ok(new
            {
                queued = delivered,
                @lock = state,
                log,
                message = delivered
                    ? "Kilitleme komutu ESP-Gateway'e iletildi."
                    : "ESP-Gateway şu anda çevrimdışı."
            });
        });

        api.MapPost("/lock/sync", async (LockWebSocketHub hub, CancellationToken ct) =>
        {
            var synced = await hub.SyncAllToDevicesAsync(ct);
            return Results.Ok(new
            {
                synced,
                message = synced
                    ? "Güncel saat (TIME_SYNC) ve kurallar (SYNC_RULES) ESP-Gateway'e gönderildi."
                    : "ESP-Gateway şu anda çevrimdışı; bağlandığında otomatik senkronize edilecek."
            });
        });

        api.MapGet("/lock/stations", (LockWebSocketHub hub) =>
        {
            var snap = hub.CurrentApStations;
            return Results.Ok(new
            {
                gatewayConnected = hub.HasConnectedGateway,
                stations = snap.Stations,
                updatedAtUtc = snap.UpdatedAtUtc,
                source = snap.Source
            });
        });

        api.MapPost("/lock/stations/refresh", async (LockWebSocketHub hub, CancellationToken ct) =>
        {
            var requested = await hub.RequestApStationsAsync(ct);
            return Results.Ok(new
            {
                requested,
                message = requested
                    ? "Hotspot bağlı cihaz listesi ESP'den istendi."
                    : "ESP-Gateway şu anda çevrimdışı."
            });
        });
    }

    private static void MapDeviceEndpoints(RouteGroupBuilder api)
    {
        api.MapGet("/devices", (ILockStore store) => Results.Ok(store.GetDevices()));

        api.MapPost("/devices", async (CreateDeviceRequest req, ILockStore store, LockWebSocketHub hub, CancellationToken ct) =>
        {
            var err = ValidateDevice(req.Name, req.MacAddress, req.RssiThreshold);
            if (err is not null) return Results.BadRequest(new { error = err });

            if (store.GetDeviceByMac(req.MacAddress) is not null)
            {
                return Results.Conflict(new { error = "Bu MAC adresi zaten kayıtlı." });
            }

            var created = store.AddDevice(req);
            await hub.BroadcastRulesToDevicesAsync(ct);
            return Results.Created($"/api/devices/{created.Id}", created);
        });

        api.MapPut("/devices/{id:int}", async (int id, UpdateDeviceRequest req, ILockStore store, LockWebSocketHub hub, CancellationToken ct) =>
        {
            var err = ValidateDevice(req.Name, req.MacAddress, req.RssiThreshold);
            if (err is not null) return Results.BadRequest(new { error = err });

            var duplicate = store.GetDeviceByMac(req.MacAddress);
            if (duplicate is not null && duplicate.Id != id)
            {
                return Results.Conflict(new { error = "Bu MAC adresi başka bir cihazda kayıtlı." });
            }

            var updated = store.UpdateDevice(id, req);
            if (updated is null) return Results.NotFound();

            await hub.BroadcastRulesToDevicesAsync(ct);
            return Results.Ok(updated);
        });

        api.MapPatch("/devices/{id:int}/toggle", async (int id, ILockStore store, LockWebSocketHub hub, CancellationToken ct) =>
        {
            var updated = store.ToggleDevice(id);
            if (updated is null) return Results.NotFound();

            await hub.BroadcastRulesToDevicesAsync(ct);
            return Results.Ok(updated);
        });

        api.MapDelete("/devices/{id:int}", async (int id, ILockStore store, LockWebSocketHub hub, CancellationToken ct) =>
        {
            if (!store.DeleteDevice(id)) return Results.NotFound();
            await hub.BroadcastRulesToDevicesAsync(ct);
            return Results.NoContent();
        });
    }

    private static void MapRfidEndpoints(RouteGroupBuilder api)
    {
        api.MapGet("/rfid-cards", (ILockStore store) => Results.Ok(store.GetRfidCards()));

        api.MapPost("/rfid-cards", async (CreateRfidCardRequest req, ILockStore store, LockWebSocketHub hub, CancellationToken ct) =>
        {
            var err = ValidateRfidCard(req.GuestName, req.CardUid, req.AllowedDaysMask, req.StartTimeLocal, req.EndTimeLocal);
            if (err is not null) return Results.BadRequest(new { error = err });

            if (store.GetRfidCardByUid(req.CardUid) is not null)
            {
                return Results.Conflict(new { error = "Bu RFID kart UID'si zaten kayıtlı." });
            }

            var created = store.AddRfidCard(req);
            await hub.BroadcastRulesToDevicesAsync(ct);
            return Results.Created($"/api/rfid-cards/{created.Id}", created);
        });

        api.MapPut("/rfid-cards/{id:int}", async (int id, UpdateRfidCardRequest req, ILockStore store, LockWebSocketHub hub, CancellationToken ct) =>
        {
            var err = ValidateRfidCard(req.GuestName, req.CardUid, req.AllowedDaysMask, req.StartTimeLocal, req.EndTimeLocal);
            if (err is not null) return Results.BadRequest(new { error = err });

            var duplicate = store.GetRfidCardByUid(req.CardUid);
            if (duplicate is not null && duplicate.Id != id)
            {
                return Results.Conflict(new { error = "Bu RFID kart UID'si başka bir kayıtta kullanılıyor." });
            }

            var updated = store.UpdateRfidCard(id, req);
            if (updated is null) return Results.NotFound();

            await hub.BroadcastRulesToDevicesAsync(ct);
            return Results.Ok(updated);
        });

        api.MapPatch("/rfid-cards/{id:int}/toggle", async (int id, ILockStore store, LockWebSocketHub hub, CancellationToken ct) =>
        {
            var updated = store.ToggleRfidCard(id);
            if (updated is null) return Results.NotFound();

            await hub.BroadcastRulesToDevicesAsync(ct);
            return Results.Ok(updated);
        });

        api.MapDelete("/rfid-cards/{id:int}", async (int id, ILockStore store, LockWebSocketHub hub, CancellationToken ct) =>
        {
            if (!store.DeleteRfidCard(id)) return Results.NotFound();
            await hub.BroadcastRulesToDevicesAsync(ct);
            return Results.NoContent();
        });
    }

    private static void MapLogEndpoints(RouteGroupBuilder api)
    {
        api.MapGet("/logs", (ILockStore store, int? take, string? method, bool? granted, string? q) =>
            Results.Ok(store.GetLogs(Math.Clamp(take ?? 50, 1, 200), method, granted, q)));

        api.MapDelete("/logs", async (ILockStore store, LockWebSocketHub hub, CancellationToken ct) =>
        {
            var removed = store.ClearLogs();
            await hub.BroadcastLogsClearedAsync(ct);
            return Results.Ok(new { removed });
        });
    }

    private static string? ValidateDevice(string name, string macAddress, int rssiThreshold)
    {
        if (string.IsNullOrWhiteSpace(name))
            return "Cihaz adı boş olamaz.";
        if (string.IsNullOrWhiteSpace(macAddress) || !MacRegex().IsMatch(macAddress.Trim()))
            return "Geçerli bir MAC adresi girin (ör. AA:BB:CC:DD:EE:FF).";
        if (rssiThreshold < -95 || rssiThreshold > -20)
            return "RSSI eşiği -95 ile -20 dBm arasında olmalıdır.";
        return null;
    }

    private static string? ValidateRfidCard(
        string guestName,
        string cardUid,
        int allowedDaysMask,
        string startTimeLocal,
        string endTimeLocal)
    {
        if (string.IsNullOrWhiteSpace(guestName))
            return "Misafir adı boş olamaz.";
        if (string.IsNullOrWhiteSpace(cardUid) || cardUid.Trim().Length < 4)
            return "Geçerli bir RFID kart UID'si girin (ör. 04:A1:B2:C3).";
        if (allowedDaysMask < 1 || allowedDaysMask > 127)
            return "En az bir gün seçilmelidir (1-127 bitmask).";
        if (!TimeRegex().IsMatch(startTimeLocal.Trim()) || !TimeRegex().IsMatch(endTimeLocal.Trim()))
            return "Başlangıç ve bitiş saati HH:mm formatında olmalıdır (ör. 08:00).";
        if (string.CompareOrdinal(startTimeLocal.Trim(), endTimeLocal.Trim()) >= 0)
            return "Bitiş saati başlangıç saatinden sonra olmalıdır.";
        return null;
    }
}
