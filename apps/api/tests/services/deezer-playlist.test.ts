import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDeezerPlaylistTracks } from '../../src/services/deezer-oauth.js';

vi.mock('../../src/services/rate-limiter.js', () => ({ rateLimit: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

describe('Deezer playlist tracks', () => {
  it('reads a shared playlist URL and paginates without credentials', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: [{ id: 1 }], next: 'next page' }))
      .mockResolvedValueOnce(Response.json({ data: [{ id: 2 }] }));
    vi.stubGlobal('fetch', fetch);
    expect(await getDeezerPlaylistTracks('https://www.deezer.com/en/playlist/123?utm_source=share')).toEqual([{ id: 1 }, { id: 2 }]);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://api.deezer.com/playlist/123/tracks?limit=100&index=0',
      'https://api.deezer.com/playlist/123/tracks?limit=100&index=1',
    ]);
  });

  it('uses the saved token for private playlists and surfaces provider errors', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ error: { message: 'Playlist unavailable' } }));
    vi.stubGlobal('fetch', fetch);
    await expect(getDeezerPlaylistTracks('123', 'saved-token')).rejects.toThrow('Playlist unavailable');
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get('access_token')).toBe('saved-token');
  });

  it('rejects unrelated URLs before fetching', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(getDeezerPlaylistTracks('https://example.com/playlist/123')).rejects.toThrow('Deezer playlist ID');
    expect(fetch).not.toHaveBeenCalled();
  });
});
