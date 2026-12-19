const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');

let ytPromise = null;

async function getInnertube() {
  if (!ytPromise) {
    ytPromise = (async () => {
      const { Innertube, ClientType } = await import('youtubei.js');
      return Innertube.create({
        client_type: ClientType.WEB,
        retrieve_player: true,
        generate_session_locally: true,
      });
    })();
    ytPromise.catch(() => {
      ytPromise = null;
    });
  }
  return ytPromise;
}

function extractPlaylistId(raw) {
  const input = String(raw || '').trim();
  if (!input) return '';
  const match = input.match(/[?&]list=([A-Za-z0-9_-]{2,128})/);
  if (match) return match[1];
  return input.replace(/^VL(?=(?:PL|OLAK5uy_|RD|FL|UU|LL|LM))/, '');
}

function pickArtwork(thumbs, fallbackId) {
  if (Array.isArray(thumbs) && thumbs.length > 0) {
    const sorted = [...thumbs]
      .filter((t) => t && typeof t.url === 'string' && t.url.length > 0)
      .sort((a, b) => (b.width || 0) - (a.width || 0));
    if (sorted[0]?.url) return sorted[0].url;
  }
  return fallbackId ? `https://i.ytimg.com/vi/${encodeURIComponent(fallbackId)}/hqdefault.jpg` : '';
}

function textOf(val) {
  if (typeof val === 'string') return val.trim();
  if (!val) return '';
  if (typeof val.text === 'string') return val.text.trim();
  if (typeof val.toString === 'function') {
    const s = val.toString().trim();
    if (s && s !== '[object Object]') return s;
  }
  return '';
}

function normalizeItem(raw, fallbackKind = 'song') {
  if (!raw || raw.type === 'ContinuationItem') return null;
  const id =
    raw.id ||
    raw.video_id ||
    raw.endpoint?.payload?.videoId ||
    raw.endpoint?.payload?.browseId ||
    '';
  if (!id) return null;
  const title = textOf(raw.title || raw.name || raw.flex_columns?.[0]?.title);
  if (!title || title === '[Deleted video]' || title === '[Private video]') return null;
  const artist =
    (Array.isArray(raw.artists) ? raw.artists.map((a) => a.name).filter(Boolean).join(', ') : '') ||
    (typeof raw.author === 'string' ? raw.author : raw.author?.name) ||
    'YouTube Music';
  const artwork = pickArtwork(raw.thumbnails || raw.thumbnail?.contents || raw.thumbnail, id);
  const duration = Number(raw.duration?.seconds) || 0;
  return {
    id,
    title,
    artist,
    artistId: raw.artists?.[0]?.channel_id || raw.author?.id || '',
    album: raw.album?.name,
    albumId: raw.album?.id,
    artwork,
    duration,
    kind: raw.item_type || fallbackKind,
    explicit: false,
  };
}

// IPC handlers — run locally on the user's laptop IP (no server, no Cloudflare limit, no login)
ipcMain.handle('rishify:search', async (_ev, opts = {}) => {
  const q = String(opts.q || '').trim();
  if (!q) return { items: [] };
  const limit = Number(opts.limit) || 25;
  const yt = await getInnertube();
  const res = await yt.music.search(q, { type: opts.type || 'song' });
  const rawList =
    res.songs?.contents ||
    res.videos?.contents ||
    res.albums?.contents ||
    res.artists?.contents ||
    res.playlists?.contents ||
    res.contents ||
    [];
  const items = [];
  for (const entry of rawList) {
    if (items.length >= limit) break;
    const norm = normalizeItem(entry, opts.type || 'song');
    if (norm) items.push(norm);
  }
  return { items };
});

ipcMain.handle('rishify:suggest', async (_ev, opts = {}) => {
  const q = String(opts.q || '').trim();
  if (!q) return { items: [] };
  try {
    const yt = await getInnertube();
    const list = await yt.music.getSearchSuggestions(q);
    const items = (Array.isArray(list) ? list : [])
      .map((s) => (typeof s === 'string' ? s : textOf(s?.suggestion)))
      .filter(Boolean)
      .slice(0, 10);
    return { items };
  } catch {
    return { items: [] };
  }
});

ipcMain.handle('rishify:resolve', async (_ev, opts = {}) => {
  const videoId = String(opts.videoId || '').trim();
  const mode = opts.mode === 'video' ? 'video' : 'audio';
  if (!videoId) throw new Error('Missing videoId');

  const yt = await getInnertube();
  const info = await yt.getBasicInfo(videoId);
  const formats = [
    ...(info.streaming_data?.adaptive_formats || []),
    ...(info.streaming_data?.formats || []),
  ];

  let picked = null;
  if (mode === 'video') {
    picked =
      formats.find((f) => f.itag === 18 && f.has_audio && f.has_video) ||
      formats.find((f) => f.itag === 22 && f.has_audio && f.has_video) ||
      formats.find((f) => f.has_audio && f.has_video);
  } else {
    for (const itag of [251, 140, 250, 139, 18]) {
      const m = formats.find((f) => f.itag === itag && f.has_audio);
      if (m) {
        picked = m;
        break;
      }
    }
    if (!picked) picked = formats.find((f) => f.has_audio);
  }

  if (!picked) throw new Error(`No playable stream found for ${videoId}`);

  const url = await picked.decipher(yt.session.player);
  return {
    streamUrl: url,
    mime: picked.mime_type || (mode === 'video' ? 'video/mp4' : 'audio/mp4'),
    bitrate: picked.average_bitrate || picked.bitrate || 0,
    itag: picked.itag,
    duration: Number(info.basic_info?.duration) || 0,
    expiresAt: Date.now() + 3_600_000,
    client: 'electron-local',
  };
});

ipcMain.handle('rishify:radio', async (_ev, opts = {}) => {
  const videoId = String(opts.videoId || '').trim();
  const limit = Number(opts.limit) || 20;
  const exclude = new Set([videoId, ...(Array.isArray(opts.exclude) ? opts.exclude : [])]);
  const yt = await getInnertube();
  const panel = await yt.music.getUpNext(videoId, true);
  const items = [];
  for (const entry of panel.contents || []) {
    if (items.length >= limit) break;
    const raw = entry.primary_renderer || entry;
    const id = raw.video_id || raw.endpoint?.payload?.videoId || '';
    if (!id || exclude.has(id)) continue;
    exclude.add(id);
    items.push({
      id,
      title: textOf(raw.title) || 'Untitled',
      artist:
        (Array.isArray(raw.artists) ? raw.artists.map((a) => a.name).filter(Boolean).join(', ') : '') ||
        textOf(raw.author) ||
        'YouTube Music',
      artistId: raw.artists?.[0]?.channel_id || '',
      artwork: pickArtwork(raw.thumbnail || raw.thumbnails, id),
      duration: Number(raw.duration?.seconds) || 0,
      kind: 'song',
      explicit: false,
    });
  }
  return { seedId: videoId, items };
});

ipcMain.handle('rishify:playlist', async (_ev, opts = {}) => {
  const playlistId = extractPlaylistId(opts.url);
  if (!playlistId) throw new Error('Invalid YouTube playlist URL or ID');
  const yt = await getInnertube();
  let page = await yt.getPlaylist(playlistId);
  const tracks = [];
  const seen = new Set();

  const collect = (list) => {
    for (const entry of list || []) {
      if (tracks.length >= 500) break;
      const norm = normalizeItem(entry, 'video');
      if (!norm || seen.has(norm.id)) continue;
      seen.add(norm.id);
      tracks.push(norm);
    }
  };
  collect(page.items);
  let pages = 0;
  while (page.has_continuation && pages < 4 && tracks.length < 500) {
    try {
      page = await page.getContinuation();
      pages += 1;
      collect(page.items);
    } catch {
      break;
    }
  }

  return {
    id: playlistId,
    sourceUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
    title: page.info?.title || 'YouTube Playlist',
    description: page.info?.description || '',
    author: page.info?.author?.name || '',
    artwork: pickArtwork(page.info?.thumbnails, tracks[0]?.id),
    trackCount: tracks.length,
    tracks,
    truncated: Boolean(page.has_continuation && tracks.length >= 500),
  };
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#0f0d1c',
    autoHideMenuBar: true,
    title: 'Rishify',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false, // Allows direct googlevideo.com streaming + canvas palette extraction with zero server proxy
    },
  });

  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
