using System.Security.Cryptography;
using System.Text;

namespace WiFiLock.Api.Middleware;

/// <summary>
/// Tarayıcı HTTP Basic Authentication ara yazılımı.
/// Kimlik bilgileri yalnızca ortam değişkenlerinden (api/.env) okunur;
/// koda kesinlikle sabit şifre yazılmaz (fail-closed).
/// </summary>
public sealed class BasicAuthMiddleware(RequestDelegate next, ILogger<BasicAuthMiddleware> logger)
{
    public async Task InvokeAsync(HttpContext context)
    {
        // CORS preflight istekleri ve ESP-Gateway (/ws/device — X-Device-Token kullanır) hariç tutulur
        if (HttpMethods.IsOptions(context.Request.Method) ||
            context.Request.Path.StartsWithSegments("/ws/device"))
        {
            await next(context);
            return;
        }

        var expectedUser = Environment.GetEnvironmentVariable("BASIC_AUTH_USER");
        var expectedPass = Environment.GetEnvironmentVariable("BASIC_AUTH_PASSWORD");

        if (string.IsNullOrWhiteSpace(expectedUser) || string.IsNullOrWhiteSpace(expectedPass))
        {
            logger.LogWarning("BASIC_AUTH_USER veya BASIC_AUTH_PASSWORD tanımlı değil (.env kontrol edin).");
            context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
            context.Response.ContentType = "text/plain; charset=utf-8";
            await context.Response.WriteAsync(
                "Sunucu kimlik doğrulama ayarları eksik. api/.env dosyasında BASIC_AUTH_USER ve BASIC_AUTH_PASSWORD tanımlayın.");
            return;
        }

        var authHeader = context.Request.Headers.Authorization.ToString();
        if (!TryValidateBasicHeader(authHeader, expectedUser, expectedPass))
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            context.Response.Headers.WWWAuthenticate = "Basic realm=\"Wi-Fi.Lock\", charset=\"UTF-8\"";
            return;
        }

        await next(context);
    }

    private static bool TryValidateBasicHeader(string header, string expectedUser, string expectedPass)
    {
        if (string.IsNullOrWhiteSpace(header) ||
            !header.StartsWith("Basic ", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var encoded = header["Basic ".Length..].Trim();
        string decoded;
        try
        {
            decoded = Encoding.UTF8.GetString(Convert.FromBase64String(encoded));
        }
        catch (FormatException)
        {
            return false;
        }

        var sepIndex = decoded.IndexOf(':');
        if (sepIndex < 0) return false;

        var providedUser = decoded[..sepIndex];
        var providedPass = decoded[(sepIndex + 1)..];

        return ConstantTimeEquals(providedUser, expectedUser) &&
               ConstantTimeEquals(providedPass, expectedPass);
    }

    private static bool ConstantTimeEquals(string a, string b)
    {
        var hashA = SHA256.HashData(Encoding.UTF8.GetBytes(a));
        var hashB = SHA256.HashData(Encoding.UTF8.GetBytes(b));
        return CryptographicOperations.FixedTimeEquals(hashA, hashB);
    }
}
