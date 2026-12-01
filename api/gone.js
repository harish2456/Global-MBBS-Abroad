'use strict';

/**
 * Vercel Serverless Function: HTTP 410 Gone response for permanently retired pages
 * (e.g., /mbbs-in-philippines.html).
 *
 * Keeps search engines clearly informed that the URL is permanently removed
 * without misleadingly redirecting to an unrelated country page.
 */
module.exports = function goneHandler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
  );

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.end('Method Not Allowed');
  }

  res.statusCode = 410;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=86400');

  if (req.method === 'HEAD') {
    return res.end();
  }

  return res.end(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>Page Permanently Removed (410 Gone) | GLOBAL MBBS ABROAD</title>
  <link rel="icon" type="image/png" href="/images/favicon.png">
  <link rel="stylesheet" href="/css/tailwind.min.css">
</head>
<body class="bg-slate-50 text-slate-700 antialiased min-h-screen flex items-center justify-center px-4">
  <div class="max-w-lg w-full bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center space-y-4">
    <span class="inline-block px-3 py-1 rounded-full bg-slate-100 text-slate-600 text-xs font-bold tracking-wider uppercase">410 Gone</span>
    <h1 class="text-2xl font-bold text-teal-950">This Destination Page Has Been Retired</h1>
    <p class="text-sm text-slate-600 leading-relaxed">
      This page is no longer part of our active MBBS abroad destinations. Explore our six active destinations — Russia, Georgia, Kazakhstan, Uzbekistan, Kyrgyzstan, and Armenia.
    </p>
    <div class="pt-2 flex flex-wrap justify-center gap-3">
      <a href="/destinations.html" class="px-5 py-2.5 rounded-xl bg-teal-800 hover:bg-teal-900 text-white text-xs font-bold transition">Explore Active Destinations</a>
      <a href="/" class="px-5 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold transition">Return to Home</a>
    </div>
  </div>
</body>
</html>`);
};
