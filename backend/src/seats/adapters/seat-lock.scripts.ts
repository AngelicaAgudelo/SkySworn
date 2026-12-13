/**
 * Atomic seat lock acquisition (Q4, Q9). Redis runs the whole script without interleaving
 * other commands, so the cap check and `SET NX` cannot race.
 *
 * KEYS[1] lock key, KEYS[2] session index, KEYS[3] expirations index, KEYS[4] holders index
 * ARGV[1] sessionId, ARGV[2] seatId, ARGV[3] max seats, ARGV[4] TTL in seconds,
 * ARGV[5] lock key prefix of the flight, ARGV[6] expirations member
 *
 * Returns { outcome, expiresAt? }. `expiresAt` comes from the Redis clock (TIME), so every
 * API instance and the expiration worker share one clock; the expirations score is in ms.
 */
export const ACQUIRE_LOCK_SCRIPT = `
local function iso8601(ms)
  local secs = math.floor(ms / 1000)
  local days = math.floor(secs / 86400)
  local rem = secs - days * 86400
  -- Civil date from days since 1970-01-01 (proleptic Gregorian calendar).
  local z = days + 719468
  local era = math.floor(z / 146097)
  local doe = z - era * 146097
  local yoe = math.floor((doe - math.floor(doe / 1460) + math.floor(doe / 36524) - math.floor(doe / 146096)) / 365)
  local doy = doe - (365 * yoe + math.floor(yoe / 4) - math.floor(yoe / 100))
  local mp = math.floor((5 * doy + 2) / 153)
  local day = doy - math.floor((153 * mp + 2) / 5) + 1
  local month = mp < 10 and mp + 3 or mp - 9
  local year = yoe + era * 400
  if month <= 2 then year = year + 1 end
  return string.format('%04d-%02d-%02dT%02d:%02d:%02d.%03dZ', year, month, day,
    math.floor(rem / 3600), math.floor((rem % 3600) / 60), rem % 60, ms % 1000)
end

local function holder(value)
  if not value then return nil end
  local ok, lock = pcall(cjson.decode, value)
  if ok and type(lock) == 'table' then return lock end
  return {}
end

local lockKey, sessionKey, expirationsKey, holdersKey = KEYS[1], KEYS[2], KEYS[3], KEYS[4]
local sessionId, seatId = ARGV[1], ARGV[2]
local maxSeats, ttl = tonumber(ARGV[3]), tonumber(ARGV[4])
local prefix, member = ARGV[5], ARGV[6]

local current = holder(redis.call('GET', lockKey))
if current then
  if current.sessionId == sessionId then return { 'ALREADY_HELD', current.expiresAt } end
  return { 'TAKEN' }
end

-- Members whose lock expired or changed hands no longer count towards the cap.
for _, heldSeat in ipairs(redis.call('SMEMBERS', sessionKey)) do
  local held = holder(redis.call('GET', prefix .. heldSeat))
  if not held or held.sessionId ~= sessionId then redis.call('SREM', sessionKey, heldSeat) end
end
if redis.call('SCARD', sessionKey) >= maxSeats then return { 'LIMIT_REACHED' } end

local now = redis.call('TIME')
local expiresMs = tonumber(now[1]) * 1000 + math.floor(tonumber(now[2]) / 1000) + ttl * 1000
local expiresAt = iso8601(expiresMs)
redis.call('SET', lockKey, cjson.encode({ sessionId = sessionId, expiresAt = expiresAt }), 'NX', 'EX', ttl)
redis.call('SADD', sessionKey, seatId)
-- The newest lock of the session is the last one to expire.
redis.call('EXPIRE', sessionKey, ttl)
redis.call('ZADD', expirationsKey, expiresMs, member)
redis.call('HSET', holdersKey, member, sessionId)
return { 'ACQUIRED', expiresAt }
`;

/**
 * Atomic seat lock release (spec §6): only the holder may release, and the lock and both
 * indexes go away in the same step, so no reader ever sees an orphan index member.
 *
 * KEYS[1] lock key, KEYS[2] session index, KEYS[3] expirations index, KEYS[4] holders index
 * ARGV[1] sessionId, ARGV[2] seatId, ARGV[3] expirations member
 *
 * Returns RELEASED, NOT_OWNER or NOT_FOUND. NOT_FOUND touches nothing: the index entries of
 * a lock that just expired belong to the expiration worker (A3).
 */
export const RELEASE_LOCK_SCRIPT = `
local value = redis.call('GET', KEYS[1])
if not value then return 'NOT_FOUND' end

local ok, lock = pcall(cjson.decode, value)
if not ok or type(lock) ~= 'table' or lock.sessionId ~= ARGV[1] then return 'NOT_OWNER' end

redis.call('DEL', KEYS[1])
redis.call('SREM', KEYS[2], ARGV[2])
redis.call('ZREM', KEYS[3], ARGV[3])
redis.call('HDEL', KEYS[4], ARGV[3])
return 'RELEASED'
`;

/**
 * Atomic claim of expired locks (D1, D2). Redis runs one script at a time, so an entry leaves
 * the expirations index in exactly one claim even when several workers sweep at once.
 *
 * KEYS[1] expirations index, KEYS[2] holders index
 * ARGV[1] batch size, ARGV[2] lock key prefix (`lock:flight:`), ARGV[3] session index prefix
 *
 * An entry is claimed only when its lock key is gone. A lock that is still alive (its score
 * may lag by a millisecond behind the key TTL) gets the score of its real expiry instead, so
 * it never blocks the batch. A lock taken again by another session is never seen here: its
 * acquisition already moved the score to the new expiry.
 *
 * The session index key is built in the script: one Redis node, no cluster slots (Q1).
 * Returns { entries read, { claimed members } }, both in score order.
 */
export const CLAIM_EXPIRED_LOCKS_SCRIPT = `
local expirationsKey, holdersKey = KEYS[1], KEYS[2]
local limit, lockPrefix, sessionPrefix = tonumber(ARGV[1]), ARGV[2], ARGV[3]

local now = redis.call('TIME')
local nowMs = tonumber(now[1]) * 1000 + math.floor(tonumber(now[2]) / 1000)
local members = redis.call('ZRANGEBYSCORE', expirationsKey, '-inf', nowMs, 'LIMIT', 0, limit)

local claimed = {}
for _, member in ipairs(members) do
  local separator = string.find(member, ':', 1, true)
  local flightId, seatId = string.sub(member, 1, separator - 1), string.sub(member, separator + 1)
  local ttl = redis.call('PTTL', lockPrefix .. flightId .. ':seat:' .. seatId)
  if ttl > 0 then
    redis.call('ZADD', expirationsKey, nowMs + ttl, member)
  else
    redis.call('ZREM', expirationsKey, member)
    local sessionId = redis.call('HGET', holdersKey, member)
    if sessionId then
      redis.call('SREM', sessionPrefix .. flightId .. ':' .. sessionId, seatId)
      redis.call('HDEL', holdersKey, member)
    end
    -- A key without TTL (-1) was never written by acquire: drop the entry, announce nothing.
    if ttl == -2 then table.insert(claimed, member) end
  end
end
return { #members, claimed }
`;

/**
 * Post-commit cleanup of booked seats (HU3 spec §2, Q6). Same single-node key building as the
 * claim script.
 *
 * KEYS[1] session index, KEYS[2] expirations index, KEYS[3] holders index
 * ARGV[1] sessionId, ARGV[2] lock key prefix of the flight, ARGV[3] flightId, ARGV[4..] seatIds
 *
 * The lock key goes only if the session still holds it; the expirations and holders entries go
 * only while they name the session, so an expired lock never reaches the expiration worker.
 */
export const RELEASE_BOOKED_LOCKS_SCRIPT = `
local sessionKey, expirationsKey, holdersKey = KEYS[1], KEYS[2], KEYS[3]
local sessionId, lockPrefix, flightId = ARGV[1], ARGV[2], ARGV[3]

for i = 4, #ARGV do
  local seatId = ARGV[i]
  local value = redis.call('GET', lockPrefix .. seatId)
  if value then
    local ok, lock = pcall(cjson.decode, value)
    if ok and type(lock) == 'table' and lock.sessionId == sessionId then
      redis.call('DEL', lockPrefix .. seatId)
    end
  end
  redis.call('SREM', sessionKey, seatId)
  local member = flightId .. ':' .. seatId
  if redis.call('HGET', holdersKey, member) == sessionId then
    redis.call('ZREM', expirationsKey, member)
    redis.call('HDEL', holdersKey, member)
  end
end
return 'OK'
`;
