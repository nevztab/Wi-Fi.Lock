using System.Text.Json;

namespace WiFiLock.Api.Models;

public sealed record WsEnvelope(
    string Type,
    DateTime Timestamp,
    string Source,
    JsonElement Payload
);

public sealed record LockStateSnapshot(
    string State,            // LOCKED | UNLOCKED
    string Reason,
    string UpdatedBy,
    DateTime? UpdatedAtUtc,
    int? DurationMs,
    bool ConfirmedByDevice
);

public sealed record UnlockLockRequest(
    int DurationMs = 4000,
    string? Reason = null
);

public sealed record ApStationInfo(
    string MacAddress,
    int Rssi,
    string? Ip,
    DateTime LastSeenUtc
);

public sealed record ApStationsSnapshot(
    IReadOnlyList<ApStationInfo> Stations,
    DateTime? UpdatedAtUtc,
    string Source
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

public sealed record UpdateDeviceRequest(
    string Name,
    string MacAddress,
    int RssiThreshold,
    bool IsActive
);

public sealed record RfidGuestCard(
    int Id,
    string GuestName,
    string CardUid,
    int AllowedDaysMask, // Pazartesi=1, Salı=2, Çarşamba=4, Perşembe=8, Cuma=16, Cumartesi=32, Pazar=64 (127 = Her gün)
    string StartTimeLocal, // "08:00"
    string EndTimeLocal,   // "10:00"
    DateTime? ExpiresAtUtc,
    bool IsActive,
    DateTime CreatedAtUtc
);

public sealed record CreateRfidCardRequest(
    string GuestName,
    string CardUid,
    int AllowedDaysMask,
    string StartTimeLocal,
    string EndTimeLocal,
    DateTime? ExpiresAtUtc = null
);

public sealed record UpdateRfidCardRequest(
    string GuestName,
    string CardUid,
    int AllowedDaysMask,
    string StartTimeLocal,
    string EndTimeLocal,
    DateTime? ExpiresAtUtc,
    bool IsActive
);

public sealed record AccessLogEntry(
    int Id,
    string Method,     // WIFI_PROXIMITY | RFID | REMOTE
    string Identifier,
    int? Rssi,
    bool Granted,
    string Reason,
    DateTime OccurredAtUtc,
    string? DisplayName = null
);
