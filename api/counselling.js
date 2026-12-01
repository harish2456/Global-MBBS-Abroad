'use strict';

const crypto = require('crypto');

const ERROR_MESSAGES = Object.freeze({
  name: 'Please enter a valid student name (minimum 3 letters).',
  phone: 'Please enter a valid 10-digit mobile number.',
  email: 'Please enter a valid email address.'
});

const GENERIC_SUCCESS_MESSAGE =
  'Thank you! Your admission counselling request has been received. Our senior advisor will contact you shortly.';

const MAX_BODY_BYTES = 8 * 1024; // 8 KB
const MAX_PAYLOAD_KEYS = 12;
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const RATE_LIMIT_MAX_PER_IP = 10;
const RATE_LIMIT_MAX_GLOBAL = 120;

const ALLOWED_HOST_PATTERNS = [
  /^globalmbbsabroad\.com$/i,
  /^www\.globalmbbsabroad\.com$/i,
  /^globalmbbsabroad\.in$/i,
  /^www\.globalmbbsabroad\.in$/i,
  /^localhost$/i,
  /^127\.0\.0\.1$/,
  /^[a-z0-9-]+\.vercel\.app$/i
];

// Signatures for XSS, SQL injection, and script/event handler abuse in free-text fields
const DANGEROUS_PATTERNS = [
  /<\s*\/?\s*(script|iframe|object|embed|svg|img|style|link|meta|form|base)\b/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i,
  /\bon(?:error|load|click|mouseover|focus|submit|input)\s*=/i,
  /(?:'|"|;)\s*(?:or|and)\s+(?:'?\d+'?\s*=\s*'?\d+'?|true\b)/i,
  /\bunion\s+(?:all\s+)?select\b/i,
  /\b(?:drop|truncate|alter)\s+(?:table|database)\b/i,
  /\b(?:insert\s+into|delete\s+from|update\s+\w+\s+set)\b/i,
  /;\s*--/,
  /\/\*[\s\S]*?\*\//
];

const PROTOTYPE_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// In-memory sliding-window rate limiters (per serverless instance)
const ipRateStore = new Map();
let globalTimestamps = [];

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
      detail: String(detail || '').slice(0, 120),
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

function isAllowedOriginHeader(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') return true;
  try {
    const parsed = new URL(headerValue);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return ALLOWED_HOST_PATTERNS.some((re) => re.test(parsed.hostname));
  } catch (_) {
    return false;
  }
}

function hasPathTraversal(urlStr) {
  if (typeof urlStr !== 'string') return false;
  return /(\.\.|%2e%2e|%2f|%5c|\\|\0)/i.test(urlStr);
}

function getClientIp(req) {
  const xff = req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip']);
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function checkRateLimit(ip, now = Date.now()) {
  globalTimestamps = globalTimestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (globalTimestamps.length >= RATE_LIMIT_MAX_GLOBAL) {
    const retryAfterSec = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - globalTimestamps[0])) / 1000));
    return { allowed: false, scope: 'global', retryAfterSec };
  }

  if (ipRateStore.size > 1000) {
    for (const [key, timestamps] of ipRateStore.entries()) {
      const recent = timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
      if (recent.length === 0) ipRateStore.delete(key);
      else ipRateStore.set(key, recent);
    }
  }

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

function resetRateLimitStore() {
  ipRateStore.clear();
  globalTimestamps = [];
}

function validateCounsellingData(payload) {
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

  const keys = Object.keys(payload);
  if (keys.length > MAX_PAYLOAD_KEYS) {
    return { valid: false, isMalicious: true, reason: 'excessive_keys', errors: {} };
  }
  for (const k of keys) {
    if (PROTOTYPE_POLLUTION_KEYS.has(k)) {
      return { valid: false, isMalicious: true, reason: 'prototype_pollution', errors: {} };
    }
  }

  // Honeypot spam trap
  if (typeof payload.website === 'string' && payload.website.trim().length > 0) {
    return { valid: false, isSpam: true, reason: 'honeypot', errors: {} };
  }

  // Reject SQLi / XSS injection signatures in optional free-text fields
  for (const field of ['country', 'neet', 'pcb', 'message']) {
    const val = payload[field];
    if (val !== undefined && val !== null) {
      if (typeof val !== 'string') {
        return { valid: false, isMalicious: true, reason: 'invalid_field_type', errors: {} };
      }
      if (hasDangerousPayload(val)) {
        return { valid: false, isMalicious: true, reason: `injection_${field}`, errors: {} };
      }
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
    email: payload.email,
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
  return JSON.parse(raw);
}

function parseRequestBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === 'object') {
        resolve(req.body);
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

function sendJson(res, statusCode, body) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.end(JSON.stringify(body));
}

async function handler(req, res) {
  const clientIp = getClientIp(req);

  // Path traversal guard
  if (hasPathTraversal(req.url || '')) {
    logSecurityEvent('traversal_blocked', clientIp, 'path_traversal');
    return sendJson(res, 400, {
      success: false,
      message: 'Invalid request path.'
    });
  }

  // Only allow POST (explicitly blocks GET reads of student enquiries)
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    logSecurityEvent('invalid_method', clientIp, req.method || 'unknown');
    return sendJson(res, 405, {
      success: false,
      message: 'Method not allowed.'
    });
  }

  // Enforce JSON Content-Type (blocks multipart file uploads and simple HTML form CSRF)
  const contentType = (req.headers && req.headers['content-type']) || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    logSecurityEvent('invalid_content_type', clientIp, contentType.slice(0, 40));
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

  const origin = req.headers && req.headers.origin;
  const referer = req.headers && req.headers.referer;
  if ((origin && !isAllowedOriginHeader(origin)) || (!origin && referer && !isAllowedOriginHeader(referer))) {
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
    });
  }

  let payload;
  try {
    payload = await parseRequestBody(req);
  } catch (err) {
    logSecurityEvent(err.reason || 'bad_payload', clientIp, String(err.status || 400));
    return sendJson(res, err.status || 400, {
      success: false,
      message: err.message || 'Invalid request payload.'
    });
  }

  const result = validateCounsellingData(payload);
  if (result.isSpam) {
    logSecurityEvent('spam_honeypot', clientIp, result.reason);
    return sendJson(res, 400, {
      success: false,
      message: 'Unable to process submission. Please try again.'
    });
  }

  if (result.isMalicious) {
    logSecurityEvent('injection_blocked', clientIp, result.reason);
    return sendJson(res, 400, {
      success: false,
      message: 'Invalid characters detected in submission. Please review and try again.'
    });
  }

  if (!result.valid) {
    return sendJson(res, 400, {
      success: false,
      message: 'Please correct the invalid fields before submitting.',
      errors: result.errors
    });
  }

  // NEVER include submitted student PII (name, phone, email, NEET) in the API response
  return sendJson(res, 200, {
    success: true,
    message: GENERIC_SUCCESS_MESSAGE
  });
}

module.exports = handler;
module.exports.validateCounsellingData = validateCounsellingData;
module.exports.isValidStudentName = isValidStudentName;
module.exports.isValidPhoneNumber = isValidPhoneNumber;
module.exports.isValidEmailAddress = isValidEmailAddress;
module.exports.hasDangerousPayload = hasDangerousPayload;
module.exports.sanitizeText = sanitizeText;
module.exports.isAllowedOriginHeader = isAllowedOriginHeader;
module.exports.hasPathTraversal = hasPathTraversal;
module.exports.checkRateLimit = checkRateLimit;
module.exports.resetRateLimitStore = resetRateLimitStore;
module.exports.ERROR_MESSAGES = ERROR_MESSAGES;
module.exports.GENERIC_SUCCESS_MESSAGE = GENERIC_SUCCESS_MESSAGE;
