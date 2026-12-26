using System.Text.Json;

namespace WiFiLock.Api.Models;

public sealed record WsEnvelope(
    string Type,
    DateTime Timestamp,
    string Source,
    JsonElement Payload
);

public sealed record AuthorizedDevice(
    int Id,
    string Name,
    string MacAddress,
    int RssiThreshold,
    bool IsActive,
    DateTime CreatedAtUtc
);

public sealed record CreateDeviceRequest(
    string Name,
    string MacAddress,
    int RssiThreshold = -45
);

public sealed record RfidGuestCard(
    int Id,
    string GuestName,
    string CardUid,
    int AllowedDaysMask, // Pazartesi=1, Salı=2, ..., Pazar=64 (127 = Her gün)
    string StartTimeLocal, // "08:00"
    string EndTimeLocal,   // "10:00"
    bool IsActive,
    DateTime CreatedAtUtc
);

public sealed record CreateRfidCardRequest(
    string GuestName,
    string CardUid,
    int AllowedDaysMask,
    string StartTimeLocal,
    string EndTimeLocal
);

public sealed record AccessLogEntry(
    int Id,
    string Method,     // WIFI_PROXIMITY | RFID | REMOTE
    string Identifier,
    int? Rssi,
    bool Granted,
    string Reason,
    DateTime OccurredAtUtc
);
