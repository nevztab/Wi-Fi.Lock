using WiFiLock.Api.Data;
using WiFiLock.Api.Models;
using WiFiLock.Api.WebSockets;

namespace WiFiLock.Api.Endpoints;

public static class ApiEndpoints
{
    public static IEndpointRouteBuilder MapWiFiLockEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api");

        api.MapGet("/health", (LockWebSocketHub hub) => Results.Ok(new
        {
            status = "ok",
            gatewayConnected = hub.HasConnectedGateway,
            utcTime = DateTime.UtcNow
        }));

        api.MapPost("/lock/unlock", async (LockWebSocketHub hub, CancellationToken ct) =>
        {
            var queued = await hub.SendUnlockCommandAsync(ct);
            return Results.Ok(new
            {
                queued,
                message = queued
                    ? "Kilit açma komutu ESP-Gateway'e iletildi."
                    : "ESP-Gateway şu anda çevrimdışı."
            });
        });

        // Yetkili Wi-Fi Cihazları (Yakın Mesafe)
        api.MapGet("/devices", (ILockStore store) => Results.Ok(store.GetDevices()));

        api.MapPost("/devices", async (CreateDeviceRequest req, ILockStore store, LockWebSocketHub hub, CancellationToken ct) =>
        {
            var created = store.AddDevice(req);
            await hub.BroadcastRulesToDevicesAsync(ct);
            return Results.Created($"/api/devices/{created.Id}", created);
        });

        api.MapDelete("/devices/{id:int}", async (int id, ILockStore store, LockWebSocketHub hub, CancellationToken ct) =>
        {
            if (!store.DeleteDevice(id)) return Results.NotFound();
            await hub.BroadcastRulesToDevicesAsync(ct);
            return Results.NoContent();
        });

        // Misafir RFID Kartları ve Zaman Kuralları
        api.MapGet("/rfid-cards", (ILockStore store) => Results.Ok(store.GetRfidCards()));

        api.MapPost("/rfid-cards", async (CreateRfidCardRequest req, ILockStore store, LockWebSocketHub hub, CancellationToken ct) =>
        {
            var created = store.AddRfidCard(req);
            await hub.BroadcastRulesToDevicesAsync(ct);
            return Results.Created($"/api/rfid-cards/{created.Id}", created);
        });

        api.MapDelete("/rfid-cards/{id:int}", async (int id, ILockStore store, LockWebSocketHub hub, CancellationToken ct) =>
        {
            if (!store.DeleteRfidCard(id)) return Results.NotFound();
            await hub.BroadcastRulesToDevicesAsync(ct);
            return Results.NoContent();
        });

        // Erişim Logları
        api.MapGet("/logs", (ILockStore store, int? take) =>
            Results.Ok(store.GetLogs(Math.Clamp(take ?? 50, 1, 200))));

        return app;
    }
}
