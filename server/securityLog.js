const safeIdentifier = /^[a-zA-Z0-9_-]{1,80}$/;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function securityLog(event, details = {}) {
  const safe = {
    event: typeof event === 'string' && safeIdentifier.test(event)
      ? event
      : 'unknown_security_event',
    timestamp: new Date().toISOString()
  };

  if (typeof details.requestId === 'string' && (uuidPattern.test(details.requestId) || safeIdentifier.test(details.requestId))) {
    safe.requestId = details.requestId;
  }

  if (typeof details.userId === 'string' && uuidPattern.test(details.userId)) {
    safe.userId = details.userId;
  }

  if (typeof details.reason === 'string' && safeIdentifier.test(details.reason)) {
    safe.reason = details.reason;
  }

  if (['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(details.method)) {
    safe.method = details.method;
  }

  if (Number.isInteger(details.status) && details.status >= 100 && details.status <= 599) {
    safe.status = details.status;
  }

  if (Number.isFinite(details.durationMs) && details.durationMs >= 0) {
    safe.durationMs = Math.round(details.durationMs * 100) / 100;
  }

  if (['SIGTERM', 'SIGINT'].includes(details.signal)) {
    safe.signal = details.signal;
  }

  console.error(JSON.stringify(safe));
}
