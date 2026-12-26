using WiFiLock.Api.WebSockets;

namespace WiFiLock.Api.Services;

/// <summary>
/// ESP-Gateway bağlantılarının canlılığını her 5 saniyede bir kontrol eder.
/// 22 saniyeden uzun süredir HEARTBEAT/mesaj göndermeyen yarı-açık (zombie) soketleri
/// anında düşürüp tüm dashboard'lara çevrimdışı (GATEWAY_STATUS) bildirimi yayınlar.
/// </summary>
public sealed class GatewayWatchdogService(
    LockWebSocketHub hub,
    ILogger<GatewayWatchdogService> logger) : BackgroundService
{
    private static readonly TimeSpan CheckInterval = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan StaleTimeout = TimeSpan.FromSeconds(22);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(CheckInterval);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (!await timer.WaitForNextTickAsync(stoppingToken)) break;
                await hub.PruneStaleGatewaysAsync(StaleTimeout, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Gateway watchdog kontrol hatası");
            }
        }
    }
}
