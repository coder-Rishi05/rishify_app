// Stream resolution + local loopback proxy for the Electron build.
//
// YouTube rejects the old single WEB-client resolve flow and googlevideo.com only
// serves a stream URL to the User-Agent of the client that generated it. This module:
//   1. Rotates lightweight InnerTube clients (VISIONOS / IOS / ANDROID, ...).
//   2. Probes each candidate stream (adaptive audio is checked past the 1 MiB gate)
//      before handing it to the renderer.
//   3. Serves the upstream via http://127.0.0.1:<port>/stream?id=... with the exact
//      matching User-Agent, a 256 KiB Range cap and CORS headers so <audio> can be
//      routed through the Web Audio graph (EQ / normalization / crossfade).

const http = require('http');
const vm = require('vm');
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');

const MAX_RANGE_CHUNK = 524_288; // 512 KiB per upstream range fetch (piped seamlessly)
const DEEP_PROBE_OFFSET = 1_572_864;
const UPSTREAM_FETCH_TIMEOUT_MS = 30_000;
const RESULT_CACHE_MS = 20 * 60 * 1000;
const resolveContext = new AsyncLocalStorage();

function createAttemptContext() {
  const aborters = new Set();
  const ctx = {
    cancelled: false,
    aborters,
    cancel() {
      if (ctx.cancelled) return;
      ctx.cancelled = true;
      for (const abort of [...aborters]) {
        try {
          abort();
        } catch {
          // ignore
        }
      }
      aborters.clear();
    },
  };
  return ctx;
}
const MWEB_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const PROXY_ENTRY_TTL_MS = 2 * 60 * 60 * 1000;
const PROBE_TIMEOUT_MS = 15_000;
const FETCH_TIMEOUT_MS = 45_000;

// Rotation order matters: lightweight direct-URL clients first (fast, best audio
// quality), then muxed-format fallbacks (itag 18) that are not PoToken-gated.
// Many adaptive audio URLs from residential IPs return 403 beyond ~1 MiB; the
// probe in resolveStream filters those out and falls through to itag 18.
const CLIENT_ROTATION = {
  audio: [
    { key: 'visionos', clientType: 'VISIONOS', innertubeClient: 'VISIONOS', uaKey: 'VISIONOS', retrievePlayer: false },
    { key: 'ios', clientType: 'IOS', innertubeClient: 'IOS', uaKey: 'IOS', retrievePlayer: false },
    { key: 'android', clientType: 'ANDROID', innertubeClient: 'ANDROID', uaKey: 'ANDROID', retrievePlayer: false },
    { key: 'mweb', clientType: 'MWEB', innertubeClient: 'MWEB', userAgent: MWEB_UA, retrievePlayer: true },
    { key: 'android_vr', clientType: 'ANDROID_VR', innertubeClient: 'ANDROID_VR', uaKey: 'ANDROID_VR', retrievePlayer: true },
  ],
  video: [
    { key: 'android', clientType: 'ANDROID', innertubeClient: 'ANDROID', uaKey: 'ANDROID', retrievePlayer: false },
    { key: 'mweb', clientType: 'MWEB', innertubeClient: 'MWEB', userAgent: MWEB_UA, retrievePlayer: true },
    { key: 'android_vr', clientType: 'ANDROID_VR', innertubeClient: 'ANDROID_VR', uaKey: 'ANDROID_VR', retrievePlayer: true },
  ],
};

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;
const AUDIO_ITAG_PRIORITY = [251, 140, 250, 139, 774, 141];
const VIDEO_MUXED_ITAG_PRIORITY = [18, 22];

function effectiveBitrate(fmt) {
  return Number(fmt.average_bitrate ?? fmt.bitrate) || 0;
}

function hasAudio(fmt) {
  if (typeof fmt.has_audio === 'boolean') return fmt.has_audio;
  return String(fmt.mime_type || '').startsWith('audio/');
}

function hasVideo(fmt) {
  if (typeof fmt.has_video === 'boolean') return fmt.has_video;
  const mime = String(fmt.mime_type || '');
  return mime.startsWith('video/');
}

function hasPlayableSource(fmt) {
  return Boolean(fmt && (fmt.url || fmt.signature_cipher || fmt.cipher));
}

function selectCandidates(allFormats, mode, preferMuxed) {
  const formats = allFormats.filter(hasPlayableSource);
  if (formats.length === 0) return [];

  const seen = new Set();
  const out = [];
  const pushUnique = (fmt) => {
    if (fmt && !seen.has(fmt)) {
      seen.add(fmt);
      out.push(fmt);
    }
  };

  if (mode === 'audio') {
    const muxed18 = formats.find((f) => f.itag === 18 && hasAudio(f));
    const otherMuxed = formats
      .filter((f) => hasAudio(f) && hasVideo(f) && f.itag !== 18)
      .sort((a, b) => effectiveBitrate(b) - effectiveBitrate(a));

    if (preferMuxed) {
      pushUnique(muxed18);
      for (const m of otherMuxed) pushUnique(m);
    }

    for (const itag of AUDIO_ITAG_PRIORITY) {
      pushUnique(formats.find((f) => f.itag === itag && hasAudio(f) && !hasVideo(f)));
    }

    const audioOnly = formats
      .filter((f) => hasAudio(f) && !hasVideo(f))
      .sort((a, b) => effectiveBitrate(b) - effectiveBitrate(a));
    for (const f of audioOnly) pushUnique(f);

    if (!preferMuxed) {
      pushUnique(muxed18);
      for (const m of otherMuxed) pushUnique(m);
    }
    return out;
  }

  for (const itag of VIDEO_MUXED_ITAG_PRIORITY) {
    pushUnique(formats.find((f) => f.itag === itag && hasAudio(f) && hasVideo(f)));
  }
  const anyMuxed = formats
    .filter((f) => hasAudio(f) && hasVideo(f))
    .sort((a, b) => effectiveBitrate(b) - effectiveBitrate(a));
  for (const m of anyMuxed) pushUnique(m);
  return out;
}

function cleanMime(raw, mode) {
  const mime = String(raw || '').trim();
  if (mime) return mime;
  return mode === 'video' ? 'video/mp4' : 'audio/mp4';
}

function extractUpstreamExpiryMs(urlStr) {
  try {
    const expSec = Number(new URL(urlStr).searchParams.get('expire'));
    if (Number.isFinite(expSec) && expSec > 0) return expSec * 1000;
  } catch {
    // ignore malformed URL
  }
  return Date.now() + 3_600_000;
}

function extractContentLength(fmt, urlStr) {
  const fromFmt = Number(fmt.content_length);
  if (Number.isFinite(fromFmt) && fromFmt > 0) return fromFmt;
  try {
    const clen = Number(new URL(urlStr).searchParams.get('clen'));
    if (Number.isFinite(clen) && clen > 0) return clen;
  } catch {
    // ignore
  }
  return undefined;
}

function parseTotalFromContentRange(header) {
  if (!header) return undefined;
  const match = String(header).match(/bytes\s+\d+-\d+\/(\d+)/i);
  if (!match) return undefined;
  const total = Number(match[1]);
  return Number.isFinite(total) && total > 0 ? total : undefined;
}

async function decodeFormatUrl(fmt, player) {
  if (typeof fmt.decipher === 'function') {
    try {
      const url = await fmt.decipher(player);
      if (url) return url;
    } catch (err) {
      if (!fmt.url) throw err;
    }
  }
  if (fmt.url) return fmt.url;
  throw new Error('No valid URL to decipher');
}

async function probeRange(url, userAgent, start, end) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': userAgent,
        Accept: '*/*',
        Range: `bytes=${start}-${end}`,
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    const ok = res.status === 206 || res.status === 200;
    const total = parseTotalFromContentRange(res.headers.get('content-range'));
    try {
      await res.body?.cancel();
    } catch {
      // ignore cancel errors
    }
    return { ok, status: res.status, total };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

function parseRangeHeader(raw, totalLen) {
  if (!raw) return null;
  const match = String(raw).match(/bytes=(\d*)-(\d*)/i);
  if (!match) return null;
  const startRaw = match[1];
  const endRaw = match[2];
  if (startRaw === '' && endRaw === '') return null;

  if (startRaw === '') {
    // Suffix range: bytes=-N (last N bytes)
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    if (Number.isFinite(totalLen) && totalLen > 0) {
      const start = Math.max(0, totalLen - suffix);
      return { start, end: totalLen - 1 };
    }
    return { start: 0, end: suffix - 1 };
  }

  const start = Number(startRaw);
  if (!Number.isFinite(start) || start < 0) return null;
  let end = endRaw === '' ? undefined : Number(endRaw);
  if (end !== undefined && (!Number.isFinite(end) || end < start)) return null;
  if (end !== undefined && Number.isFinite(totalLen) && totalLen > 0) {
    end = Math.min(end, totalLen - 1);
  }
  return { start, end };
}

// ---------------------------------------------------------------------------
// Loopback proxy
// ---------------------------------------------------------------------------

let proxyServer = null;
let proxyPort = 0;
let proxyStarting = null;
const proxyEntries = new Map();

function pruneProxyEntries() {
  const cutoff = Date.now() - PROXY_ENTRY_TTL_MS;
  for (const [id, entry] of proxyEntries) {
    if (entry.createdAt < cutoff) proxyEntries.delete(id);
  }
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, Content-Type',
    'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range, Content-Type',
  };
}

function writeTextResponse(res, statusCode, statusMessage, body, extraHeaders = {}) {
  const bytes = Buffer.from(body, 'utf8');
  res.writeHead(statusCode, statusMessage, {
    ...corsHeaders(),
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': bytes.length,
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(bytes);
}

async function handleProxyRequest(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { ...corsHeaders(), 'Content-Length': 0 });
    res.end();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    writeTextResponse(res, 405, 'Method Not Allowed', 'Method not allowed');
    return;
  }

  let id = '';
  try {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    id = reqUrl.searchParams.get('id') || '';
  } catch {
    // ignore
  }
  const entry = id ? proxyEntries.get(id) : null;
  if (!entry) {
    writeTextResponse(res, 404, 'Not Found', 'Stream not found or expired');
    return;
  }

  const parsed = parseRangeHeader(req.headers.range, entry.len);
  const startByte = parsed ? parsed.start : 0;
  const isOpenEnded = !parsed || parsed.end === undefined;
  const firstEnd = isOpenEnded
    ? startByte + MAX_RANGE_CHUNK - 1
    : Math.min(parsed.end, startByte + MAX_RANGE_CHUNK - 1);
  if (parsed && Number.isFinite(entry.len) && entry.len > 0 && startByte >= entry.len) {
    res.writeHead(416, {
      ...corsHeaders(),
      'Content-Range': `bytes */${entry.len}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': 0,
      'Cache-Control': 'no-store',
    });
    res.end();
    return;
  }
  let upstreamRange = `bytes=${startByte}-${firstEnd}`;

  const controller = new AbortController();
  const onClose = () => controller.abort();
  res.on('close', onClose);
  let timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const upstreamHeaders = {
      'User-Agent': entry.userAgent,
      Accept: '*/*',
      Range: upstreamRange,
    };
    const upstream = await fetch(entry.url, {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: controller.signal,
    });

    if (upstream.status === 416) {
      const cr =
        upstream.headers.get('content-range') ||
        (Number.isFinite(entry.len) && entry.len > 0 ? `bytes */${entry.len}` : 'bytes */*');
      res.writeHead(416, {
        ...corsHeaders(),
        'Content-Range': cr,
        'Accept-Ranges': 'bytes',
        'Content-Length': 0,
        'Cache-Control': 'no-store',
      });
      res.end();
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      return;
    }

    if (upstream.status === 403 || upstream.status === 410) {
      entry.expired = true;
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      const goneHeaders = Number.isFinite(entry.len) && entry.len > 0 ? { 'Content-Range': `bytes */${entry.len}` } : {};
      writeTextResponse(res, 410, 'Gone', `Upstream stream expired (${upstream.status})`, goneHeaders);
      return;
    }

    if (upstream.status === 429) {
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      writeTextResponse(res, 429, 'Too Many Requests', 'Upstream stream throttled');
      return;
    }

    if (!upstream.ok && upstream.status !== 206) {
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      writeTextResponse(res, 502, 'Bad Gateway', `Upstream returned HTTP ${upstream.status}`);
      return;
    }

    const totalLen =
      parseTotalFromContentRange(upstream.headers.get('content-range')) ||
      (Number.isFinite(entry.len) && entry.len > 0 ? entry.len : undefined);
    if (totalLen && !entry.len) entry.len = totalLen;

    const headers = {
      ...corsHeaders(),
      'Accept-Ranges': 'bytes',
      'Content-Type': upstream.headers.get('content-type') || entry.mime || 'audio/mp4',
      'Cache-Control': 'no-store',
    };

    const streamContinuously = req.method === 'GET' && isOpenEnded && totalLen && totalLen > firstEnd + 1;
    if (streamContinuously) {
      headers['Content-Length'] = String(totalLen - startByte);
      headers['Content-Range'] = `bytes ${startByte}-${totalLen - 1}/${totalLen}`;
    } else {
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) headers['Content-Length'] = contentLength;
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) headers['Content-Range'] = contentRange;
    }

    const respStatus = streamContinuously || upstream.headers.get('content-range') ? 206 : 200;
    res.writeHead(respStatus, headers);

    if (req.method === 'HEAD' || !upstream.body) {
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      res.end();
      return;
    }

    const pipeBody = async (bodyStream) => {
      let bytesRead = 0;
      const reader = bodyStream.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (res.destroyed) {
            controller.abort();
            return -1;
          }
          bytesRead += value.byteLength;
          if (!res.write(Buffer.from(value))) {
            await new Promise((resolve) => res.once('drain', resolve));
          }
        }
        return bytesRead;
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // ignore
        }
      }
    };

    try {
      const firstCount = await pipeBody(upstream.body);
      if (firstCount < 0 || !streamContinuously) {
        res.end();
        return;
      }

      let nextOffset = startByte + firstCount;
      while (nextOffset < totalLen && !res.destroyed && !controller.signal.aborted) {
        const chunkEnd = Math.min(totalLen - 1, nextOffset + MAX_RANGE_CHUNK - 1);
        let chunkBytes = 0;
        let fatal = false;
        for (let attempt = 0; attempt <= 2; attempt++) {
          if (res.destroyed || controller.signal.aborted) {
            fatal = true;
            break;
          }
          clearTimeout(timer);
          timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
          try {
            const nextRes = await fetch(entry.url, {
              method: 'GET',
              headers: {
                'User-Agent': entry.userAgent,
                Accept: '*/*',
                Range: `bytes=${nextOffset}-${chunkEnd}`,
              },
              redirect: 'follow',
              signal: controller.signal,
            });
            if (nextRes.status === 403 || nextRes.status === 410) {
              try {
                await nextRes.body?.cancel();
              } catch {
                // ignore
              }
              fatal = true;
              break;
            }
            if (!nextRes.ok && nextRes.status !== 206) {
              try {
                await nextRes.body?.cancel();
              } catch {
                // ignore
              }
              if (attempt < 2) {
                await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
                continue;
              }
              fatal = true;
              break;
            }
            if (!nextRes.body) {
              fatal = true;
              break;
            }
            const n = await pipeBody(nextRes.body);
            if (n < 0) {
              fatal = true;
              break;
            }
            chunkBytes = n;
            break;
          } catch {
            if (attempt === 2 || chunkBytes > 0) {
              fatal = true;
              break;
            }
            await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
          }
        }
        if (fatal || chunkBytes <= 0) break;
        nextOffset += chunkBytes;
      }
      if (!res.destroyed) res.end();
    } catch {
      try {
        res.destroy();
      } catch {
        // ignore
      }
    }
  } catch (err) {
    if (!res.headersSent) {
      writeTextResponse(res, 502, 'Bad Gateway', err instanceof Error ? err.message : 'Upstream fetch failed');
    } else {
      try {
        res.destroy();
      } catch {
        // ignore
      }
    }
  } finally {
    clearTimeout(timer);
    res.removeListener('close', onClose);
  }
}

function ensureProxyServer() {
  if (proxyPort > 0) return Promise.resolve(proxyPort);
  if (proxyStarting) return proxyStarting;

  proxyStarting = new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      void handleProxyRequest(req, res);
    });
    server.on('error', (err) => {
      proxyStarting = null;
      try {
        server.close();
      } catch {
        // ignore
      }
      reject(err);
    });
    server.listen(0, '127.0.0.1', () => {
      proxyServer = server;
      const address = server.address();
      proxyPort = typeof address === 'object' && address ? address.port : 0;
      try {
        server.unref();
      } catch {
        // ignore
      }
      proxyStarting = null;
      resolve(proxyPort);
    });
  });
  return proxyStarting;
}

async function registerProxyStream(entry) {
  await ensureProxyServer();
  pruneProxyEntries();
  const id = crypto.randomBytes(16).toString('hex');
  proxyEntries.set(id, {
    url: entry.url,
    mime: entry.mime || 'audio/mp4',
    userAgent: entry.userAgent || '',
    len: Number.isFinite(entry.len) && entry.len > 0 ? entry.len : undefined,
    createdAt: Date.now(),
    expired: false,
  });
  return `http://127.0.0.1:${proxyPort}/stream?id=${id}`;
}

function closeProxyServer() {
  for (const entry of proxyEntries.values()) entry.expired = true;
  proxyEntries.clear();
  if (proxyServer) {
    try {
      proxyServer.close();
    } catch {
      // ignore
    }
  }
  proxyServer = null;
  proxyPort = 0;
  proxyStarting = null;
}

// ---------------------------------------------------------------------------
// Resolver service
// ---------------------------------------------------------------------------

function createStreamService(options = {}) {
  const loadYoutubeJs =
    options.loadYoutubeJs || (() => import('youtubei.js'));
  let ytLibPromise = null;
  let evaluatorInstalled = false;
  const clientPromises = new Map();
  const resolvedCache = new Map();
  const inflightResolves = new Map();

  async function getYtLib() {
    if (!ytLibPromise) {
      ytLibPromise = loadYoutubeJs();
      ytLibPromise.catch(() => {
        ytLibPromise = null;
      });
    }
    return ytLibPromise;
  }

  function installEvaluator(lib) {
    if (evaluatorInstalled) return;
    const Platform = lib?.Platform;
    if (!Platform?.shim) return;
    const evaluate = async (data, env = {}) => {
      const sandbox = { ...env };
      const script = new vm.Script(`(function(){ ${data.output} })()`);
      return script.runInNewContext(sandbox, { timeout: 5_000 });
    };
    Platform.shim.eval = evaluate;
    evaluatorInstalled = true;
  }

  async function getClient(spec) {
    const cacheKey = `${spec.key}:${spec.retrievePlayer ? 'player' : 'noplayer'}`;
    let promise = clientPromises.get(cacheKey);
    if (!promise) {
      promise = (async () => {
        const lib = await getYtLib();
        installEvaluator(lib);
        const { Innertube, ClientType, Constants } = lib;
        const clientType = ClientType[spec.clientType];
        if (!clientType) throw new Error(`Unsupported client ${spec.clientType}`);
        const uaKey = spec.uaKey;
        const userAgent =
          spec.userAgent ||
          (uaKey && Constants.CLIENTS?.[uaKey]?.USER_AGENT) ||
          Constants.CLIENTS?.ANDROID?.USER_AGENT ||
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

        const customFetch = async (input, init) => {
          const ctx = resolveContext.getStore();
          if (ctx?.cancelled) throw new Error('Resolve cancelled');
          const req = new Request(input, init);
          const headers = new Headers(req.headers);
          headers.set('User-Agent', userAgent);
          const patched = new Request(req, { headers });
          const controller = new AbortController();
          const abort = () => {
            try {
              controller.abort();
            } catch {
              // ignore
            }
          };
          if (ctx) ctx.aborters.add(abort);
          const timer = setTimeout(abort, UPSTREAM_FETCH_TIMEOUT_MS);
          if (typeof timer.unref === 'function') timer.unref();
          try {
            return await fetch(patched, { signal: controller.signal });
          } finally {
            clearTimeout(timer);
            if (ctx) ctx.aborters.delete(abort);
          }
        };

        const yt = await Innertube.create({
          client_type: clientType,
          retrieve_player: Boolean(spec.retrievePlayer),
          generate_session_locally: true,
          fetch: customFetch,
        });
        return { yt, userAgent };
      })();
      promise.catch(() => {
        clientPromises.delete(cacheKey);
      });
      clientPromises.set(cacheKey, promise);
    }
    return promise;
  }

  function throwIfCancelled(ctx) {
    if (ctx.cancelled) throw new Error('Resolve cancelled');
  }

  async function trySpec(spec, ctx, videoId, mode, preferMuxed) {
    throwIfCancelled(ctx);
    const { yt, userAgent } = await getClient(spec);
    throwIfCancelled(ctx);
    const info = await yt.getBasicInfo(videoId, { client: spec.innertubeClient });
    throwIfCancelled(ctx);

    const status = info.playability_status?.status;
    const reason = info.playability_status?.reason || '';
    if (status && status !== 'OK') {
      throw new Error(reason || `Playability status ${status}`);
    }

    const streamingData = info.streaming_data;
    const formats = [
      ...(streamingData?.adaptive_formats || []),
      ...(streamingData?.formats || []),
    ];
    if (formats.length === 0) throw new Error(reason || 'No streaming formats');

    const candidates = selectCandidates(formats, mode, preferMuxed);
    if (candidates.length === 0) {
      const noMatch = new Error(`no matching ${mode} format`);
      noMatch.noMatch = true;
      throw noMatch;
    }

    let adaptiveGated = false;
    let lastErr = 'no playable candidate';
    for (const candidate of candidates) {
      throwIfCancelled(ctx);
      const isAdaptiveAudio = hasAudio(candidate) && !hasVideo(candidate);
      if (adaptiveGated && isAdaptiveAudio) continue;

      let upstreamUrl;
      try {
        upstreamUrl = await decodeFormatUrl(candidate, yt.session.player);
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
        continue;
      }
      throwIfCancelled(ctx);

      let len = extractContentLength(candidate, upstreamUrl);

      // Probe the head and (when the stream is large or its length is unknown)
      // a deep offset past googlevideo's ~1 MiB PoToken gate in parallel so a
      // verified format is ready in one round trip.
      const headPromise = probeRange(upstreamUrl, userAgent, 0, 127);
      let deepOffset = null;
      let deepPromise = null;
      if (len !== undefined && len > 2_000_000) {
        deepOffset = Math.min(DEEP_PROBE_OFFSET, Math.max(1_048_576, len - 128));
        deepPromise = probeRange(upstreamUrl, userAgent, deepOffset, deepOffset + 127);
      }

      const head = await headPromise;
      if (!head.ok) {
        if (deepPromise) deepPromise.catch(() => {});
        lastErr = `stream head probe failed (${head.status})`;
        continue;
      }
      if (len === undefined && head.total) len = head.total;

      if (!deepPromise && (len === undefined || len > 2_000_000)) {
        deepOffset =
          len === undefined ? DEEP_PROBE_OFFSET : Math.min(DEEP_PROBE_OFFSET, Math.max(1_048_576, len - 128));
        deepPromise = probeRange(upstreamUrl, userAgent, deepOffset, deepOffset + 127);
      }

      if (deepPromise) {
        const deep = await deepPromise;
        throwIfCancelled(ctx);
        if (!deep.ok) {
          if (isAdaptiveAudio) {
            adaptiveGated = true;
            lastErr = `adaptive stream gated at offset ${deepOffset} (${deep.status})`;
          } else {
            lastErr = `stream gated at offset ${deepOffset} (${deep.status})`;
          }
          continue;
        }
        if (len === undefined && deep.total) len = deep.total;
      }

      const expiresAt = Math.min(Date.now() + 3_600_000, extractUpstreamExpiryMs(upstreamUrl));
      return {
        upstreamUrl,
        mime: cleanMime(candidate.mime_type, mode),
        bitrate: effectiveBitrate(candidate),
        itag: Number(candidate.itag) || 0,
        duration: Number(info.basic_info?.duration) || 0,
        ua: userAgent,
        len,
        expiresAt,
        client: spec.key,
      };
    }

    throw new Error(lastErr);
  }

  async function runRace(rotation, videoId, mode, preferMuxed) {
    const race = { finished: false };
    const contexts = new Map();
    const errorByKey = new Map();

    const attempts = rotation.map((spec) => {
      const ctx = createAttemptContext();
      contexts.set(spec.key, ctx);
      return (async () => {
        try {
          const result = await resolveContext.run(ctx, () => trySpec(spec, ctx, videoId, mode, preferMuxed));
          if (!race.finished) {
            race.finished = true;
            for (const [key, otherCtx] of contexts) {
              if (key !== spec.key) otherCtx.cancel();
            }
          }
          return result;
        } catch (err) {
          if (race.finished) return null;
          errorByKey.set(spec.key, err instanceof Error ? err.message : String(err));
          throw err;
        }
      })();
    });

    try {
      return await Promise.any(attempts);
    } catch {
      const errors = rotation
        .map((spec) => {
          const msg = errorByKey.get(spec.key);
          return msg ? `${spec.key}: ${msg}` : null;
        })
        .filter(Boolean);
      const meaningful = errors.filter((e) => !/no matching (audio|video) format/i.test(e));
      const message = (meaningful.length > 0 ? meaningful : errors).slice(0, 4).join('; ');
      throw new Error(message || `No playable stream found for ${videoId}`);
    }
  }

  async function resolveStream(opts = {}) {
    const videoId = String(opts.videoId || '').trim();
    if (!VIDEO_ID_RE.test(videoId)) throw new Error('Invalid videoId');
    const mode = opts.mode === 'video' ? 'video' : 'audio';
    const preferMuxed = opts.preferMuxed === true;
    const excludeClients = new Set(
      Array.isArray(opts.excludeClients) ? opts.excludeClients.filter((v) => typeof v === 'string') : [],
    );

    const rotation = (CLIENT_ROTATION[mode] || CLIENT_ROTATION.audio).filter(
      (spec) => !excludeClients.has(spec.key),
    );
    if (rotation.length === 0) throw new Error(`No stream clients available for ${videoId}`);

    const cacheable = excludeClients.size === 0;
    const cacheKey = `${videoId}:${mode}:${preferMuxed ? 'muxed' : 'auto'}`;
    if (cacheable) {
      const cached = resolvedCache.get(cacheKey);
      if (cached) {
        if (cached.expiresAt > Date.now()) return { ...cached.value };
        resolvedCache.delete(cacheKey);
      }
      const pending = inflightResolves.get(cacheKey);
      if (pending) return pending;
    }

    const promise = runRace(rotation, videoId, mode, preferMuxed).then((value) => {
      if (cacheable) {
        const now = Date.now();
        const expiresAt = Math.min(value.expiresAt - 60_000, now + RESULT_CACHE_MS);
        if (expiresAt > now) {
          resolvedCache.set(cacheKey, { value, expiresAt });
          for (const [key, entry] of resolvedCache) {
            if (entry.expiresAt <= now) resolvedCache.delete(key);
          }
        }
      }
      return value;
    });

    if (cacheable) {
      inflightResolves.set(cacheKey, promise);
      const cleanup = () => {
        if (inflightResolves.get(cacheKey) === promise) inflightResolves.delete(cacheKey);
      };
      promise.then(cleanup, cleanup);
    }
    return promise;
  }

  async function resolveForRenderer(opts = {}) {
    const resolved = await resolveStream(opts);
    const streamUrl = await registerProxyStream({
      url: resolved.upstreamUrl,
      mime: resolved.mime,
      userAgent: resolved.ua,
      len: resolved.len,
    });
    return {
      streamUrl,
      mime: resolved.mime,
      bitrate: resolved.bitrate,
      itag: resolved.itag,
      duration: resolved.duration,
      expiresAt: resolved.expiresAt,
      client: resolved.client,
    };
  }

  async function warmup() {
    const keys = ['visionos', 'mweb'];
    const specs = CLIENT_ROTATION.audio.filter((spec) => keys.includes(spec.key));
    await Promise.allSettled(specs.map((spec) => getClient(spec)));
  }

  return {
    resolveStream,
    resolveForRenderer,
    registerProxyStream,
    startProxy: ensureProxyServer,
    stopProxy: closeProxyServer,
    warmup,
    clearCache() {
      resolvedCache.clear();
      inflightResolves.clear();
    },
  };
}

module.exports = {
  CLIENT_ROTATION,
  MAX_RANGE_CHUNK,
  createStreamService,
  selectCandidates,
  parseRangeHeader,
  probeRange,
  registerProxyStream,
  ensureProxyServer,
  closeProxyServer,
};
