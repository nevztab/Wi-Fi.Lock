using WiFiLock.Api.Config;
using WiFiLock.Api.Data;
using WiFiLock.Api.Endpoints;
using WiFiLock.Api.Middleware;
using WiFiLock.Api.Services;
using WiFiLock.Api.WebSockets;

// Yerel geliştirmede api/.env dosyasını yükle (.env asla git'e eklenmez)
DotEnvLoader.LoadIfExists(Path.Combine(Directory.GetCurrentDirectory(), ".env"));

var builder = WebApplication.CreateBuilder(args);

var corsRaw = Environment.GetEnvironmentVariable("CORS_ALLOWED_ORIGINS") ?? "http://localhost:5173";
var allowedOrigins = corsRaw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
        policy.WithOrigins(allowedOrigins)
              .AllowAnyHeader()
              .AllowAnyMethod()
              .AllowCredentials());
});

builder.Services.AddSingleton<ILockStore, JsonFileLockStore>();
builder.Services.AddSingleton<LockWebSocketHub>();
builder.Services.AddHostedService<GatewayWatchdogService>();

var app = builder.Build();

app.UseCors();
// Tarayıcı HTTP Basic Auth koruması (/ws/device hariç — o X-Device-Token kullanır)
app.UseMiddleware<BasicAuthMiddleware>();
app.UseWebSockets(new WebSocketOptions
{
    KeepAliveInterval = TimeSpan.FromSeconds(15)
});

// WebSocket: ESP-Gateway bağlantısı (/ws/device)
app.Map("/ws/device", async (HttpContext ctx, LockWebSocketHub hub) =>
{
    if (!ctx.WebSockets.IsWebSocketRequest)
    {
        ctx.Response.StatusCode = StatusCodes.Status400BadRequest;
        return;
    }

    var expectedToken = Environment.GetEnvironmentVariable("DEVICE_AUTH_TOKEN");
    var providedToken = ctx.Request.Headers["X-Device-Token"].ToString();
    if (string.IsNullOrWhiteSpace(expectedToken) || providedToken != expectedToken)
    {
        ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return;
    }

    var deviceId = ctx.Request.Headers["X-Device-Id"].ToString();
    if (string.IsNullOrWhiteSpace(deviceId))
    {
        deviceId = "esp-gateway-unknown";
    }

    using var ws = await ctx.WebSockets.AcceptWebSocketAsync();
    await hub.HandleDeviceSocketAsync(deviceId, ws, ctx.RequestAborted);
});

// WebSocket: React Dashboard bağlantısı (/ws/dashboard)
app.Map("/ws/dashboard", async (HttpContext ctx, LockWebSocketHub hub) =>
{
    if (!ctx.WebSockets.IsWebSocketRequest)
    {
        ctx.Response.StatusCode = StatusCodes.Status400BadRequest;
        return;
    }

    using var ws = await ctx.WebSockets.AcceptWebSocketAsync();
    await hub.HandleDashboardSocketAsync(ws, ctx.RequestAborted);
});

// WebSocket: İzole Test Paneli bağlantısı (/test/ws)
app.Map("/test/ws", async (HttpContext ctx, LockWebSocketHub hub) =>
{
    if (!ctx.WebSockets.IsWebSocketRequest)
    {
        ctx.Response.StatusCode = StatusCodes.Status400BadRequest;
        return;
    }

    using var ws = await ctx.WebSockets.AcceptWebSocketAsync();
    await hub.HandleDashboardSocketAsync(ws, ctx.RequestAborted);
});

// Kök istekleri API Test Arayüzüne yönlendir
app.MapGet("/", () => Results.Redirect("/test"));

app.MapWiFiLockEndpoints();
app.MapTestEndpoints();

app.Run();
