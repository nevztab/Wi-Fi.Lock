using WiFiLock.Api.Models;

namespace WiFiLock.Api.Data;

public interface ILockStore
{
    IReadOnlyList<AuthorizedDevice> GetDevices();
    AuthorizedDevice AddDevice(CreateDeviceRequest req);
    bool DeleteDevice(int id);

    IReadOnlyList<RfidGuestCard> GetRfidCards();
    RfidGuestCard AddRfidCard(CreateRfidCardRequest req);
    bool DeleteRfidCard(int id);

    IReadOnlyList<AccessLogEntry> GetLogs(int take = 50);
    AccessLogEntry AddLog(string method, string identifier, int? rssi, bool granted, string reason);
}

// Prototip başlangıç deposu — sonraki aşamada EF Core (SQLite / PostgreSQL) ile değiştirilecek.
public sealed class InMemoryLockStore : ILockStore
{
    private readonly object _sync = new();
    private readonly List<AuthorizedDevice> _devices = [];
    private readonly List<RfidGuestCard> _rfidCards = [];
    private readonly List<AccessLogEntry> _logs = [];
    private int _nextDeviceId = 1;
    private int _nextRfidId = 1;
    private int _nextLogId = 1;

    public IReadOnlyList<AuthorizedDevice> GetDevices()
    {
        lock (_sync) return _devices.ToList();
    }

    public AuthorizedDevice AddDevice(CreateDeviceRequest req)
    {
        lock (_sync)
        {
            var device = new AuthorizedDevice(
                _nextDeviceId++,
                req.Name.Trim(),
                req.MacAddress.Trim().ToUpperInvariant(),
                req.RssiThreshold,
                true,
                DateTime.UtcNow);
            _devices.Add(device);
            return device;
        }
    }

    public bool DeleteDevice(int id)
    {
        lock (_sync) return _devices.RemoveAll(d => d.Id == id) > 0;
    }

    public IReadOnlyList<RfidGuestCard> GetRfidCards()
    {
        lock (_sync) return _rfidCards.ToList();
    }

    public RfidGuestCard AddRfidCard(CreateRfidCardRequest req)
    {
        lock (_sync)
        {
            var card = new RfidGuestCard(
                _nextRfidId++,
                req.GuestName.Trim(),
                req.CardUid.Trim().ToUpperInvariant(),
                req.AllowedDaysMask,
                req.StartTimeLocal,
                req.EndTimeLocal,
                true,
                DateTime.UtcNow);
            _rfidCards.Add(card);
            return card;
        }
    }

    public bool DeleteRfidCard(int id)
    {
        lock (_sync) return _rfidCards.RemoveAll(c => c.Id == id) > 0;
    }

    public IReadOnlyList<AccessLogEntry> GetLogs(int take = 50)
    {
        lock (_sync)
        {
            return _logs
                .OrderByDescending(l => l.OccurredAtUtc)
                .Take(take)
                .ToList();
        }
    }

    public AccessLogEntry AddLog(string method, string identifier, int? rssi, bool granted, string reason)
    {
        lock (_sync)
        {
            var entry = new AccessLogEntry(
                _nextLogId++,
                method,
                identifier,
                rssi,
                granted,
                reason,
                DateTime.UtcNow);
            _logs.Add(entry);
            return entry;
        }
    }
}
