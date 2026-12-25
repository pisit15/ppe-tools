// Helpers shared by the browser and the server (no Node-only imports).

/** Accepts a YouTube link in any common form, or a bare 11-character id. */
export function youtubeId(input: string): string | null {
  const value = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(value)) return value;
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`); } catch { return null; }
  const host = url.hostname.replace(/^(www|m|music)\./, '').toLowerCase();
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.split('/')[1] || null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else {
      const match = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/);
      id = match ? match[1] : null;
    }
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

/** 125 → "2:05", 3725 → "1:02:05", 0 → "0:00"; "–" only when the length is not known. */
export function formatDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null || !Number.isFinite(totalSeconds) || totalSeconds < 0) return '–';
  const s = Math.floor(totalSeconds);
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

/** "2:05" → 125, "1:02:05" → 3725, "90" → 90 (seconds). null when it is not a length. */
export function parseDuration(text: string): number | null {
  const value = text.trim();
  if (!value) return null;
  if (!/^\d{1,5}(:\d{1,2}){0,2}$/.test(value)) return null;
  const parts = value.split(':').map(Number);
  if (parts.slice(1).some(p => p > 59)) return null;
  const seconds = parts.reduce((total, part) => total * 60 + part, 0);
  return seconds >= 1 && seconds <= 86400 ? seconds : null;
}

/** Pictures in a reading body are written as ![คำอธิบาย](img:<object path>). */
const IMAGE_TOKEN = /!\[[^\]\n]*\]\(img:([A-Za-z0-9/_.-]{1,300})\)/g;
export function bodyImagePaths(body: string): string[] {
  return [...new Set([...body.matchAll(IMAGE_TOKEN)].map(match => match[1]))];
}

/** Minutes shown on a course card: video length plus the minimum reading time of the other lessons. */
export function courseMinutes(lessons: { type: string; duration_sec: number | null; min_seconds: number }[]): number {
  const seconds = lessons.reduce((total, lesson) => total + (lesson.type === 'video' ? lesson.duration_sec || 0 : lesson.min_seconds || 0), 0);
  return Math.ceil(seconds / 60);
}
