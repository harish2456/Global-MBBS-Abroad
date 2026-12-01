'use strict';

const crypto = require('crypto');

const ERROR_MESSAGES = Object.freeze({
  name: 'Please enter a valid student name (minimum 3 letters).',
  phone: 'Please enter a valid 10-digit mobile number.',
  email: 'Please enter a valid email address.'
});

const GENERIC_SUCCESS_MESSAGE =
  'Thank you! Your admission counselling request has been received. Our senior advisor will contact you shortly.';

const DELIVERY_UNAVAILABLE_MESSAGE =
  'Online counselling form delivery is currently unavailable, so your enquiry was not submitted automatically. Please contact our counselling desk directly at +91 77606 65912, WhatsApp, or info@globalmbbsabroad.com.';

/**
 * Returns true ONLY when an approved, verified delivery destination (database, CRM,
 * or email provider) is explicitly integrated and configured via server-side env vars.
 * Currently no delivery destination is connected in this repository.
 */
function isDeliveryConfigured() {
  return false;
}

const MAX_BODY_BYTES = 8 * 1024; // 8 KB
const MAX_PAYLOAD_KEYS = 10;
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const RATE_LIMIT_MAX_PER_IP = 10;
const RATE_LIMIT_MAX_GLOBAL = 120;
const DUPLICATE_WINDOW_MS = 60 * 1000; // 1 minute per hashed contact fingerprint
const MAX_DUPLICATE_PER_WINDOW = 3;
const MAX_FORM_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_FUTURE_SKEW_MS = 60 * 1000; // 1 minute clock skew allowance

// Strict production & local development host allowlist (never wildcard *.vercel.app)
const BASE_ALLOWED_HOSTS = new Set([
  'globalmbbsabroad.com',
  'www.globalmbbsabroad.com',
  'globalmbbsabroad.in',
  'www.globalmbbsabroad.in',
  'localhost',
  '127.0.0.1'
]);

const ALLOWED_PAYLOAD_KEYS = new Set([
  'name',
  'phone',
  'email',
  'country',
  'neet',
  'pcb',
  'message',
  'website',
  '_ts'
]);

// Signatures for XSS, SQL injection, template injection, and script/event handler abuse
const DANGEROUS_PATTERNS = [
  /<\s*\/?\s*(script|iframe|object|embed|svg|img|style|link|meta|form|base|math|template)\b/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i,
  /\bon[a-z]{2,20}\s*=/i,
  /(?:'|"|;)\s*(?:or|and)\s+(?:'?\d+'?\s*=\s*'?\d+'?|true\b)/i,
  /\bunion\s+(?:all\s+)?select\b/i,
  /\b(?:drop|truncate|alter)\s+(?:table|database)\b/i,
  /\b(?:insert\s+into|delete\s+from|update\s+\w+\s+set)\b/i,
  /;\s*--/,
  /\/\*[\s\S]*?\*\//,
  /\{\{[\s\S]*?\}\}/,
  /\$\{[\s\S]*?\}/,
  /\0/
];

const PROTOTYPE_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// In-memory sliding-window rate limiters (per warm serverless instance)
// Note: For multi-instance production guarantees, pair with Vercel WAF Rate Limiting or Upstash Redis.
const ipRateStore = new Map();
const contactRateStore = new Map();
let globalTimestamps = [];

function getAllowedHosts() {
  const hosts = new Set(BASE_ALLOWED_HOSTS);
  // Allow only THIS project's own Vercel deployment hosts if provided by Vercel runtime
  for (const envHost of [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]) {
    if (typeof envHost === 'string' && envHost.trim()) {
      const normalized = envHost.trim().replace(/^https?:\/\//i, '').split('/')[0].split(':')[0].toLowerCase();
      if (normalized) hosts.add(normalized);
    }
  }
  if (typeof process.env.ALLOWED_ORIGINS === 'string' && process.env.ALLOWED_ORIGINS.trim()) {
    for (const entry of process.env.ALLOWED_ORIGINS.split(',')) {
      const cleaned = entry.trim().replace(/^https?:\/\//i, '').split('/')[0].split(':')[0].toLowerCase();
      if (cleaned) hosts.add(cleaned);
    }
  }
  return hosts;
}

function hashIdentifier(value) {
  return crypto.createHash('sha256').update(String(value || 'unknown')).digest('hex').slice(0, 12);
}

// Privacy-safe security logger: NEVER logs student PII
function logSecurityEvent(event, ip, detail) {
  try {
    const entry = {
      type: 'security_event',
      event,
      ipHash: hashIdentifier(ip),
      detail: String(detail || '').replace(/[\r\n]/g, ' ').slice(0, 120),
      ts: new Date().toISOString()
    };
    console.warn(JSON.stringify(entry));
  } catch (_) {
    // Logging must never crash request handling
  }
}

function hasDangerousPayload(value) {
  if (typeof value !== 'string' || !value) return false;
  return DANGEROUS_PATTERNS.some((re) => re.test(value));
}

function hasCrlf(value) {
  return typeof value === 'string' && /[\r\n]/.test(value);
}

function sanitizeText(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

function isValidStudentName(value) {
  if (typeof value !== 'string') return false;
  if (!/^[A-Za-z ]+$/.test(value)) return false;

  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 100) return false;

  const lettersOnly = trimmed.replace(/ +/g, '');
  return lettersOnly.length >= 3;
}

function isValidPhoneNumber(value) {
  if (typeof value !== 'string') return false;
  return /^[0-9]{10}$/.test(value);
}

function isValidEmailAddress(value) {
  if (typeof value !== 'string') return false;
  if (value.length === 0 || value.length > 254) return false;
  if (/\s/.test(value)) return false;

  const parts = value.split('@');
  if (parts.length !== 2) return false;

  const [localPart, domainPart] = parts;
  if (!localPart || localPart.length > 64) return false;
  if (!domainPart || domainPart.length < 3 || domainPart.length > 253) return false;

  if (!/^[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*$/.test(localPart)) return false;

  const domainLabels = domainPart.split('.');
  if (domainLabels.length < 2) return false;

  const labelRegex = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
  for (let i = 0; i < domainLabels.length; i++) {
    if (!labelRegex.test(domainLabels[i])) return false;
  }

  const tld = domainLabels[domainLabels.length - 1];
  return /^[A-Za-z]{2,63}$/.test(tld);
}

function parseTrustedOrigin(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') return null;
  if (headerValue.trim().toLowerCase() === 'null') return null;
  try {
    const parsed = new URL(headerValue);
    const hostname = parsed.hostname.toLowerCase();
    const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
      return null;
    }
    const allowedHosts = getAllowedHosts();
    if (!allowedHosts.has(hostname)) return null;
    return parsed.origin;
  } catch (_) {
    return null;
  }
}

function isAllowedOriginHeader(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') return true;
  return parseTrustedOrigin(headerValue) !== null;
}

function hasPathTraversal(urlStr) {
  if (typeof urlStr !== 'string') return false;
  return /(\.\.|%2e%2e|%2f|%5c|\\|\0)/i.test(urlStr);
}

function getClientIp(req) {
  const headers = (req && req.headers) || {};
  // Prefer Vercel-controlled edge IP header over spoofable client X-Forwarded-For
  const vercelIp = headers['x-vercel-forwarded-for'] || headers['x-real-ip'];
  if (typeof vercelIp === 'string' && vercelIp.trim()) {
    return vercelIp.split(',')[0].trim().slice(0, 64);
  }
  const xff = headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64);
  }
  return (req && req.socket && req.socket.remoteAddress) || 'unknown';
}

function pruneMapStore(store, windowMs, now) {
  if (store.size > 1000) {
    for (const [key, timestamps] of store.entries()) {
      const recent = timestamps.filter((t) => now - t < windowMs);
      if (recent.length === 0) store.delete(key);
      else store.set(key, recent);
    }
  }
}

function checkRateLimit(ip, now = Date.now()) {
  globalTimestamps = globalTimestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (globalTimestamps.length >= RATE_LIMIT_MAX_GLOBAL) {
    const retryAfterSec = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - globalTimestamps[0])) / 1000));
    return { allowed: false, scope: 'global', retryAfterSec };
  }

  pruneMapStore(ipRateStore, RATE_LIMIT_WINDOW_MS, now);

  const existing = (ipRateStore.get(ip) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (existing.length >= RATE_LIMIT_MAX_PER_IP) {
    const retryAfterSec = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - existing[0])) / 1000));
    return { allowed: false, scope: 'ip', retryAfterSec };
  }

  existing.push(now);
  ipRateStore.set(ip, existing);
  globalTimestamps.push(now);
  return { allowed: true, scope: 'ok', retryAfterSec: 0 };
}

function checkContactThrottle(phone, email, now = Date.now()) {
  const fingerprint = hashIdentifier(`${String(phone || '')}|${String(email || '').toLowerCase()}`);
  pruneMapStore(contactRateStore, DUPLICATE_WINDOW_MS, now);

  const existing = (contactRateStore.get(fingerprint) || []).filter((t) => now - t < DUPLICATE_WINDOW_MS);
  if (existing.length >= MAX_DUPLICATE_PER_WINDOW) {
    const retryAfterSec = Math.max(1, Math.ceil((DUPLICATE_WINDOW_MS - (now - existing[0])) / 1000));
    return { allowed: false, retryAfterSec };
  }
  existing.push(now);
  contactRateStore.set(fingerprint, existing);
  return { allowed: true, retryAfterSec: 0 };
}

function resetRateLimitStore() {
  ipRateStore.clear();
  contactRateStore.clear();
  globalTimestamps = [];
}

function hasPrototypePollutionKeys(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 5) return false;
  const ownKeys = Object.getOwnPropertyNames(obj);
  for (const k of ownKeys) {
    if (PROTOTYPE_POLLUTION_KEYS.has(k)) return true;
    const val = obj[k];
    if (val && typeof val === 'object' && hasPrototypePollutionKeys(val, depth + 1)) {
      return true;
    }
  }
  return false;
}

function validateCounsellingData(payload, now = Date.now()) {
  const errors = {};

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      valid: false,
      errors: {
        name: ERROR_MESSAGES.name,
        phone: ERROR_MESSAGES.phone,
        email: ERROR_MESSAGES.email
      }
    };
  }

  if (hasPrototypePollutionKeys(payload)) {
    return { valid: false, isMalicious: true, reason: 'prototype_pollution', errors: {} };
  }

  const keys = Object.keys(payload);
  if (keys.length > MAX_PAYLOAD_KEYS) {
    return { valid: false, isMalicious: true, reason: 'excessive_keys', errors: {} };
  }

  for (const k of keys) {
    if (!ALLOWED_PAYLOAD_KEYS.has(k)) {
      return { valid: false, isMalicious: true, reason: 'unexpected_field', errors: {} };
    }
  }

  // Honeypot spam trap
  if (payload.website !== undefined && payload.website !== null) {
    if (typeof payload.website !== 'string') {
      return { valid: false, isMalicious: true, reason: 'invalid_honeypot_type', errors: {} };
    }
    if (payload.website.trim().length > 0) {
      return { valid: false, isSpam: true, reason: 'honeypot', errors: {} };
    }
  }

  // Bot timing sanity check when _ts is supplied
  if (payload._ts !== undefined && payload._ts !== null) {
    if (typeof payload._ts !== 'number' || !Number.isFinite(payload._ts)) {
      return { valid: false, isMalicious: true, reason: 'invalid_timestamp', errors: {} };
    }
    if (payload._ts > now + MAX_FUTURE_SKEW_MS || now - payload._ts > MAX_FORM_AGE_MS) {
      return { valid: false, isSpam: true, reason: 'stale_or_future_timestamp', errors: {} };
    }
  }

  // Reject CRLF header injection & SQLi / XSS / template injection in optional fields
  for (const field of ['country', 'neet', 'pcb', 'message']) {
    const val = payload[field];
    if (val !== undefined && val !== null) {
      if (typeof val !== 'string') {
        return { valid: false, isMalicious: true, reason: 'invalid_field_type', errors: {} };
      }
      if (field !== 'message' && hasCrlf(val)) {
        return { valid: false, isMalicious: true, reason: `crlf_${field}`, errors: {} };
      }
      if (hasDangerousPayload(val)) {
        return { valid: false, isMalicious: true, reason: `injection_${field}`, errors: {} };
      }
    }
  }

  // Also reject injection/CRLF in required fields if strings contain attack signatures
  for (const field of ['name', 'phone', 'email']) {
    const val = payload[field];
    if (typeof val === 'string' && (hasCrlf(val) || hasDangerousPayload(val))) {
      return { valid: false, isMalicious: true, reason: `injection_${field}`, errors: {} };
    }
  }

  if (!isValidStudentName(payload.name)) {
    errors.name = ERROR_MESSAGES.name;
  }

  if (!isValidPhoneNumber(payload.phone)) {
    errors.phone = ERROR_MESSAGES.phone;
  }

  if (!isValidEmailAddress(payload.email)) {
    errors.email = ERROR_MESSAGES.email;
  }

  const valid = Object.keys(errors).length === 0;
  if (!valid) {
    return { valid: false, errors };
  }

  const sanitized = {
    name: payload.name.trim().replace(/ +/g, ' '),
    phone: payload.phone,
    email: payload.email.toLowerCase(),
    country: sanitizeText(payload.country, 60),
    neet: sanitizeText(payload.neet, 60),
    pcb: sanitizeText(payload.pcb, 100),
    message: sanitizeText(payload.message, 2000)
  };

  return { valid: true, errors: {}, data: sanitized };
}

function safeJsonParse(raw) {
  if (/"(?:__proto__|constructor|prototype)"\s*:/i.test(raw)) {
    throw { status: 400, reason: 'prototype_pollution', message: 'Invalid request payload.' };
  }
  const parsed = JSON.parse(raw);
  if (parsed && typeof parsed === 'object' && hasPrototypePollutionKeys(parsed)) {
    throw { status: 400, reason: 'prototype_pollution', message: 'Invalid request payload.' };
  }
  return parsed;
}

function parseRequestBody(req) {
  return new Promise((resolve, reject) => {
    const contentLengthHeader = req && req.headers && req.headers['content-length'];
    if (contentLengthHeader !== undefined) {
      const declaredLen = Number(contentLengthHeader);
      if (Number.isFinite(declaredLen) && declaredLen > MAX_BODY_BYTES) {
        reject({ status: 413, reason: 'payload_too_large', message: 'Request payload is too large.' });
        return;
      }
    }

    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === 'object') {
        try {
          const serialized = JSON.stringify(req.body);
          if (Buffer.byteLength(serialized, 'utf8') > MAX_BODY_BYTES) {
            reject({ status: 413, reason: 'payload_too_large', message: 'Request payload is too large.' });
            return;
          }
          if (hasPrototypePollutionKeys(req.body)) {
            reject({ status: 400, reason: 'prototype_pollution', message: 'Invalid request payload.' });
            return;
          }
          resolve(req.body);
        } catch (_) {
          reject({ status: 400, reason: 'invalid_json', message: 'Invalid JSON request body.' });
        }
        return;
      }
      if (typeof req.body === 'string') {
        if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
          reject({ status: 413, reason: 'payload_too_large', message: 'Request payload is too large.' });
          return;
        }
        try {
          resolve(safeJsonParse(req.body));
        } catch (err) {
          reject({ status: err.status || 400, reason: err.reason || 'invalid_json', message: 'Invalid JSON request body.' });
        }
        return;
      }
    }

    let raw = '';
    let size = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        settled = true;
        reject({ status: 413, reason: 'payload_too_large', message: 'Request payload is too large.' });
        return;
      }
      raw += chunk.toString('utf8');
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(safeJsonParse(raw));
      } catch (err) {
        reject({ status: err.status || 400, reason: err.reason || 'invalid_json', message: 'Invalid JSON request body.' });
      }
    });

    req.on('error', () => {
      if (settled) return;
      settled = true;
      reject({ status: 400, reason: 'read_error', message: 'Unable to read request body.' });
    });
  });
}

function setApiSecurityHeaders(res, trustedOrigin) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Vary', 'Origin');
  if (trustedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', trustedOrigin);
  }
}

function sendJson(res, statusCode, body, trustedOrigin = null) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  setApiSecurityHeaders(res, trustedOrigin);
  res.end(JSON.stringify(body));
}

async function handler(req, res) {
  const clientIp = getClientIp(req);
  const origin = req && req.headers && req.headers.origin;
  const referer = req && req.headers && req.headers.referer;
  const trustedOrigin = origin ? parseTrustedOrigin(origin) : null;

  try {
    // Path traversal guard
    if (hasPathTraversal((req && req.url) || '')) {
      logSecurityEvent('traversal_blocked', clientIp, 'path_traversal');
      return sendJson(res, 400, {
        success: false,
        message: 'Invalid request path.'
      });
    }

    // Strict CORS preflight handling (never wildcard *)
    if (req.method === 'OPTIONS') {
      if (origin && !trustedOrigin) {
        logSecurityEvent('cors_preflight_blocked', clientIp, 'untrusted_origin');
        return sendJson(res, 403, {
          success: false,
          message: 'Forbidden request origin.'
        });
      }
      setApiSecurityHeaders(res, trustedOrigin);
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
      res.setHeader('Access-Control-Max-Age', '600');
      res.statusCode = 204;
      return res.end();
    }

    // Only allow POST (explicitly blocks GET/PUT/PATCH/DELETE access to student enquiries)
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST, OPTIONS');
      logSecurityEvent('invalid_method', clientIp, (req && req.method) || 'unknown');
      return sendJson(res, 405, {
        success: false,
        message: 'Method not allowed.'
      });
    }

    // Enforce exact JSON Content-Type (blocks multipart uploads and simple HTML form CSRF)
    const contentType = (req.headers && req.headers['content-type']) || '';
    const mediaType = contentType.split(';')[0].trim().toLowerCase();
    if (mediaType !== 'application/json') {
      logSecurityEvent('invalid_content_type', clientIp, mediaType.slice(0, 40));
      return sendJson(res, 415, {
        success: false,
        message: 'Unsupported Media Type. Use application/json.'
      });
    }

    // CSRF: Block cross-site Fetch Metadata and untrusted Origin/Referer headers
    const secFetchSite = req.headers && req.headers['sec-fetch-site'];
    if (typeof secFetchSite === 'string' && secFetchSite.toLowerCase() === 'cross-site') {
      logSecurityEvent('csrf_blocked', clientIp, 'sec_fetch_cross_site');
      return sendJson(res, 403, {
        success: false,
        message: 'Forbidden request origin.'
      });
    }

    if ((origin && !trustedOrigin) || (!origin && referer && !isAllowedOriginHeader(referer))) {
      logSecurityEvent('csrf_blocked', clientIp, 'untrusted_origin');
      return sendJson(res, 403, {
        success: false,
        message: 'Forbidden request origin.'
      });
    }

    // Rate limiting (per-IP & global burst)
    const rateCheck = checkRateLimit(clientIp);
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSec));
      logSecurityEvent('rate_limited', clientIp, rateCheck.scope);
      return sendJson(res, 429, {
        success: false,
        message: 'Too many requests. Please wait a minute before trying again.'
      }, trustedOrigin);
    }

    let payload;
    try {
      payload = await parseRequestBody(req);
    } catch (err) {
      logSecurityEvent((err && err.reason) || 'bad_payload', clientIp, String((err && err.status) || 400));
      return sendJson(res, (err && err.status) || 400, {
        success: false,
        message: (err && err.message) || 'Invalid request payload.'
      }, trustedOrigin);
    }

    const result = validateCounsellingData(payload);
    if (result.isSpam) {
      logSecurityEvent('spam_blocked', clientIp, result.reason);
      return sendJson(res, 400, {
        success: false,
        message: 'Unable to process submission. Please try again.'
      }, trustedOrigin);
    }

    if (result.isMalicious) {
      logSecurityEvent('injection_blocked', clientIp, result.reason);
      return sendJson(res, 400, {
        success: false,
        message: 'Invalid characters detected in submission. Please review and try again.'
      }, trustedOrigin);
    }

    if (!result.valid) {
      return sendJson(res, 400, {
        success: false,
        message: 'Please correct the invalid fields before submitting.',
        errors: result.errors
      }, trustedOrigin);
    }

    // Per-contact duplicate submission throttle (hashed fingerprint, zero PII retained)
    const contactCheck = checkContactThrottle(result.data.phone, result.data.email);
    if (!contactCheck.allowed) {
      res.setHeader('Retry-After', String(contactCheck.retryAfterSec));
      logSecurityEvent('duplicate_throttled', clientIp, 'contact_window');
      return sendJson(res, 429, {
        success: false,
        message: 'Your request was already received. Please wait a minute before submitting again.'
      }, trustedOrigin);
    }

    // Do NOT report successful submission unless an approved delivery destination is configured and confirms delivery
    if (!isDeliveryConfigured()) {
      logSecurityEvent('delivery_not_configured', clientIp, 'no_destination');
      return sendJson(res, 503, {
        success: false,
        delivered: false,
        code: 'DELIVERY_UNAVAILABLE',
        message: DELIVERY_UNAVAILABLE_MESSAGE
      }, trustedOrigin);
    }

    // NEVER include submitted student PII (name, phone, email, NEET) in API responses or logs
    return sendJson(res, 200, {
      success: true,
      delivered: true,
      message: GENERIC_SUCCESS_MESSAGE
    }, trustedOrigin);
  } catch (_) {
    logSecurityEvent('internal_error', clientIp, 'unhandled_exception');
    return sendJson(res, 500, {
      success: false,
      message: 'Unable to process your request right now. Please try again later.'
    });
  }
}

module.exports = handler;
module.exports.validateCounsellingData = validateCounsellingData;
module.exports.isValidStudentName = isValidStudentName;
module.exports.isValidPhoneNumber = isValidPhoneNumber;
module.exports.isValidEmailAddress = isValidEmailAddress;
module.exports.hasDangerousPayload = hasDangerousPayload;
module.exports.sanitizeText = sanitizeText;
module.exports.isAllowedOriginHeader = isAllowedOriginHeader;
module.exports.parseTrustedOrigin = parseTrustedOrigin;
module.exports.hasPathTraversal = hasPathTraversal;
module.exports.checkRateLimit = checkRateLimit;
module.exports.checkContactThrottle = checkContactThrottle;
module.exports.resetRateLimitStore = resetRateLimitStore;
module.exports.ERROR_MESSAGES = ERROR_MESSAGES;
module.exports.GENERIC_SUCCESS_MESSAGE = GENERIC_SUCCESS_MESSAGE;
module.exports.DELIVERY_UNAVAILABLE_MESSAGE = DELIVERY_UNAVAILABLE_MESSAGE;
module.exports.isDeliveryConfigured = isDeliveryConfigured;
