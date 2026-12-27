using System.Text.Json;
using WiFiLock.Api.Models;

namespace WiFiLock.Api.Data;

public interface ILockStore
{
    IReadOnlyList<AuthorizedDevice> GetDevices();
    AuthorizedDevice? GetDeviceByMac(string macAddress);
    AuthorizedDevice AddDevice(CreateDeviceRequest req);
    AuthorizedDevice? UpdateDevice(int id, UpdateDeviceRequest req);
    AuthorizedDevice? ToggleDevice(int id);
    bool DeleteDevice(int id);

    IReadOnlyList<RfidGuestCard> GetRfidCards();
    RfidGuestCard? GetRfidCardByUid(string cardUid);
    RfidGuestCard AddRfidCard(CreateRfidCardRequest req);
    RfidGuestCard? UpdateRfidCard(int id, UpdateRfidCardRequest req);
    RfidGuestCard? ToggleRfidCard(int id);
    bool DeleteRfidCard(int id);

    IReadOnlyList<AccessLogEntry> GetLogs(int take = 50, string? method = null, bool? granted = null, string? query = null);
    AccessLogEntry AddLog(string method, string identifier, int? rssi, bool granted, string reason);
    int ClearLogs();
}

/// <summary>
/// Thread-safe JSON dosya destekli kalıcı depo.
/// Konteyner yeniden başlatılsa da yetkili cihazlar, RFID kartları ve loglar korunur.
/// İleride EF Core (SQLite / PostgreSQL) ile doğrudan değiştirilebilir.
/// </summary>
public sealed class JsonFileLockStore : ILockStore
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true
    };

    private readonly object _sync = new();
    private readonly string _filePath;
    private readonly ILogger<JsonFileLockStore> _logger;

    private List<AuthorizedDevice> _devices = [];
    private List<RfidGuestCard> _rfidCards = [];
    private List<AccessLogEntry> _logs = [];
    private int _nextDeviceId = 1;
    private int _nextRfidId = 1;
    private int _nextLogId = 1;

    private sealed class StoreState
    {
        public int NextDeviceId { get; set; } = 1;
        public int NextRfidId { get; set; } = 1;
        public int NextLogId { get; set; } = 1;
        public List<AuthorizedDevice> Devices { get; set; } = [];
        public List<RfidGuestCard> RfidCards { get; set; } = [];
        public List<AccessLogEntry> Logs { get; set; } = [];
    }

    public JsonFileLockStore(ILogger<JsonFileLockStore> logger)
    {
        _logger = logger;
        var configured = Environment.GetEnvironmentVariable("DATA_FILE_PATH");
        _filePath = string.IsNullOrWhiteSpace(configured)
            ? Path.Combine(Directory.GetCurrentDirectory(), "data", "wifilock-store.json")
            : configured;
        LoadFromDisk();
    }

    public IReadOnlyList<AuthorizedDevice> GetDevices()
    {
        lock (_sync) return _devices.OrderByDescending(d => d.Id).ToList();
    }

    public AuthorizedDevice? GetDeviceByMac(string macAddress)
    {
        var normalized = macAddress.Trim().ToUpperInvariant();
        lock (_sync) return _devices.FirstOrDefault(d => d.MacAddress == normalized);
    }

    public AuthorizedDevice AddDevice(CreateDeviceRequest req)
    {
        lock (_sync)
        {
            var device = new AuthorizedDevice(
                _nextDeviceId++,
                req.Name.Trim(),
                req.MacAddress.Trim().ToUpperInvariant(),
                Math.Clamp(req.RssiThreshold, -95, -20),
                true,
                DateTime.UtcNow);
            _devices.Add(device);
            SaveToDisk();
            return device;
        }
    }

    public AuthorizedDevice? UpdateDevice(int id, UpdateDeviceRequest req)
    {
        lock (_sync)
        {
            var idx = _devices.FindIndex(d => d.Id == id);
            if (idx < 0) return null;

            var existing = _devices[idx];
            var updated = existing with
            {
                Name = req.Name.Trim(),
                MacAddress = req.MacAddress.Trim().ToUpperInvariant(),
                RssiThreshold = Math.Clamp(req.RssiThreshold, -95, -20),
                IsActive = req.IsActive
            };
            _devices[idx] = updated;
            SaveToDisk();
            return updated;
        }
    }

    public AuthorizedDevice? ToggleDevice(int id)
    {
        lock (_sync)
        {
            var idx = _devices.FindIndex(d => d.Id == id);
            if (idx < 0) return null;

            var updated = _devices[idx] with { IsActive = !_devices[idx].IsActive };
            _devices[idx] = updated;
            SaveToDisk();
            return updated;
        }
    }

    public bool DeleteDevice(int id)
    {
        lock (_sync)
        {
            var removed = _devices.RemoveAll(d => d.Id == id) > 0;
            if (removed) SaveToDisk();
            return removed;
        }
    }

    public IReadOnlyList<RfidGuestCard> GetRfidCards()
    {
        lock (_sync) return _rfidCards.OrderByDescending(c => c.Id).ToList();
    }

    public RfidGuestCard? GetRfidCardByUid(string cardUid)
    {
        var normalized = cardUid.Trim().ToUpperInvariant();
        lock (_sync) return _rfidCards.FirstOrDefault(c => c.CardUid == normalized);
    }

    public RfidGuestCard AddRfidCard(CreateRfidCardRequest req)
    {
        lock (_sync)
        {
            var card = new RfidGuestCard(
                _nextRfidId++,
                req.GuestName.Trim(),
                req.CardUid.Trim().ToUpperInvariant(),
                Math.Clamp(req.AllowedDaysMask, 1, 127),
                req.StartTimeLocal.Trim(),
                req.EndTimeLocal.Trim(),
                req.ExpiresAtUtc,
                true,
                DateTime.UtcNow);
            _rfidCards.Add(card);
            SaveToDisk();
            return card;
        }
    }

    public RfidGuestCard? UpdateRfidCard(int id, UpdateRfidCardRequest req)
    {
        lock (_sync)
        {
            var idx = _rfidCards.FindIndex(c => c.Id == id);
            if (idx < 0) return null;

            var existing = _rfidCards[idx];
            var updated = existing with
            {
                GuestName = req.GuestName.Trim(),
                CardUid = req.CardUid.Trim().ToUpperInvariant(),
                AllowedDaysMask = Math.Clamp(req.AllowedDaysMask, 1, 127),
                StartTimeLocal = req.StartTimeLocal.Trim(),
                EndTimeLocal = req.EndTimeLocal.Trim(),
                ExpiresAtUtc = req.ExpiresAtUtc,
                IsActive = req.IsActive
            };
            _rfidCards[idx] = updated;
            SaveToDisk();
            return updated;
        }
    }

    public RfidGuestCard? ToggleRfidCard(int id)
    {
        lock (_sync)
        {
            var idx = _rfidCards.FindIndex(c => c.Id == id);
            if (idx < 0) return null;

            var updated = _rfidCards[idx] with { IsActive = !_rfidCards[idx].IsActive };
            _rfidCards[idx] = updated;
            SaveToDisk();
            return updated;
        }
    }

    public bool DeleteRfidCard(int id)
    {
        lock (_sync)
        {
            var removed = _rfidCards.RemoveAll(c => c.Id == id) > 0;
            if (removed) SaveToDisk();
            return removed;
        }
    }

    private string? ResolveDisplayNameUnsafe(string method, string identifier)
    {
        if (string.IsNullOrWhiteSpace(identifier)) return null;
        var norm = identifier.Trim();

        if (method.Equals("WIFI_PROXIMITY", StringComparison.OrdinalIgnoreCase))
        {
            var dev = _devices.FirstOrDefault(d => d.MacAddress.Equals(norm, StringComparison.OrdinalIgnoreCase));
            if (dev is not null) return dev.Name;
        }
        else if (method.Equals("RFID", StringComparison.OrdinalIgnoreCase))
        {
            var card = _rfidCards.FirstOrDefault(c => c.CardUid.Equals(norm, StringComparison.OrdinalIgnoreCase));
            if (card is not null) return card.GuestName;
        }
        else if (method.Equals("REMOTE", StringComparison.OrdinalIgnoreCase) &&
                 norm.Equals("dashboard", StringComparison.OrdinalIgnoreCase))
        {
            return "Web Paneli";
        }

        // Yedek eşleştirme (yöntem farklı gelse bile kayıtlı MAC/UID varsa adını bul)
        var fallbackDev = _devices.FirstOrDefault(d => d.MacAddress.Equals(norm, StringComparison.OrdinalIgnoreCase));
        if (fallbackDev is not null) return fallbackDev.Name;

        var fallbackCard = _rfidCards.FirstOrDefault(c => c.CardUid.Equals(norm, StringComparison.OrdinalIgnoreCase));
        return fallbackCard?.GuestName;
    }

    public IReadOnlyList<AccessLogEntry> GetLogs(int take = 50, string? method = null, bool? granted = null, string? query = null)
    {
        lock (_sync)
        {
            IEnumerable<AccessLogEntry> seq = _logs.Select(l =>
            {
                var resolved = ResolveDisplayNameUnsafe(l.Method, l.Identifier) ?? l.DisplayName;
                return resolved == l.DisplayName ? l : l with { DisplayName = resolved };
            });

            if (!string.IsNullOrWhiteSpace(method))
            {
                var m = method.Trim().ToUpperInvariant();
                seq = seq.Where(l => l.Method.Equals(m, StringComparison.OrdinalIgnoreCase));
            }

            if (granted.HasValue)
            {
                seq = seq.Where(l => l.Granted == granted.Value);
            }

            if (!string.IsNullOrWhiteSpace(query))
            {
                var q = query.Trim();
                seq = seq.Where(l =>
                    l.Identifier.Contains(q, StringComparison.OrdinalIgnoreCase) ||
                    (!string.IsNullOrEmpty(l.DisplayName) && l.DisplayName.Contains(q, StringComparison.OrdinalIgnoreCase)) ||
                    l.Reason.Contains(q, StringComparison.OrdinalIgnoreCase) ||
                    l.Method.Contains(q, StringComparison.OrdinalIgnoreCase));
            }

            return seq
                .OrderByDescending(l => l.OccurredAtUtc)
                .Take(take)
                .ToList();
        }
    }

    public AccessLogEntry AddLog(string method, string identifier, int? rssi, bool granted, string reason)
    {
        lock (_sync)
        {
            var displayName = ResolveDisplayNameUnsafe(method, identifier);
            var entry = new AccessLogEntry(
                _nextLogId++,
                method,
                identifier,
                rssi,
                granted,
                reason,
                DateTime.UtcNow,
                displayName);
            _logs.Add(entry);
            // Bellekte/diskte son 1000 logu tut
            if (_logs.Count > 1000)
            {
                _logs.RemoveRange(0, _logs.Count - 1000);
            }
            SaveToDisk();
            return entry;
        }
    }

    public int ClearLogs()
    {
        lock (_sync)
        {
            var count = _logs.Count;
            _logs.Clear();
            SaveToDisk();
            return count;
        }
    }

    private void LoadFromDisk()
    {
        try
        {
            if (!File.Exists(_filePath)) return;
            var json = File.ReadAllText(_filePath);
            var state = JsonSerializer.Deserialize<StoreState>(json, JsonOptions);
            if (state is null) return;

            _devices = state.Devices ?? [];
            _rfidCards = state.RfidCards ?? [];
            _logs = state.Logs ?? [];
            _nextDeviceId = Math.Max(state.NextDeviceId, (_devices.Count > 0 ? _devices.Max(d => d.Id) + 1 : 1));
            _nextRfidId = Math.Max(state.NextRfidId, (_rfidCards.Count > 0 ? _rfidCards.Max(c => c.Id) + 1 : 1));
            _nextLogId = Math.Max(state.NextLogId, (_logs.Count > 0 ? _logs.Max(l => l.Id) + 1 : 1));
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Veri dosyası okunamadı ({Path}), boş depo ile başlanıyor.", _filePath);
        }
    }

    private void SaveToDisk()
    {
        try
        {
            var dir = Path.GetDirectoryName(_filePath);
            if (!string.IsNullOrEmpty(dir))
            {
                Directory.CreateDirectory(dir);
            }

            var state = new StoreState
            {
                NextDeviceId = _nextDeviceId,
                NextRfidId = _nextRfidId,
                NextLogId = _nextLogId,
                Devices = _devices,
                RfidCards = _rfidCards,
                Logs = _logs
            };

            var tmpPath = _filePath + ".tmp";
            File.WriteAllText(tmpPath, JsonSerializer.Serialize(state, JsonOptions));
            File.Move(tmpPath, _filePath, overwrite: true);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Veri dosyası kaydedilemedi ({Path}).", _filePath);
        }
    }
}
