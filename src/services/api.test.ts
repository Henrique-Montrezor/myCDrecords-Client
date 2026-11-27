import { afterEach, describe, expect, it, vi } from 'vitest'
import { addAlbumToList, getFavorites, normalizeArtist, normalizeArtistDetails, normalizeRecommendation, normalizeReleaseGroup, normalizeTrack, postReview, saveFavorites, searchAlbums } from './api'
import type { AlbumDetails } from '../types/api'

afterEach(() => vi.unstubAllGlobals())

describe('album provenance', () => {
  const id = 'AAAAAAAAAAAAAAAAAAAAAA'
  const externalUrl = `https://open.spotify.com/album/${id}`
  const album: AlbumDetails = { id, source: 'spotify', externalUrl, title: 'Disco de teste', artists: [{ name: 'Artista fictício' }], releaseDate: null, type: 'album', coverUrl: null, genres: [], totalTracks: 0, tracks: [] }

  it('preserves the provider of catalog results and their external link', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      spotify: [{ id, name: album.title, externalUrl, artists: [{ name: 'Artista fictício' }] }],
      musicbrainz: [],
    }), { headers: { 'Content-Type': 'application/json' } })))
    const [result] = await searchAlbums('teste')
    expect(result).toMatchObject({ id, source: 'spotify', externalUrl })
  })

  it('includes confirmed provenance in review, list and favorite writes', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(() => Promise.resolve(new Response('[]', { headers: { 'Content-Type': 'application/json' } })))
    vi.stubGlobal('fetch', fetch)
    await postReview(album, { rating: 4, text: 'Comentário de teste.' })
    await addAlbumToList(7, album)
    await saveFavorites([{ albumId: id, albumTitle: album.title, albumArtist: 'Artista fictício', album_source: 'spotify', album_external_url: externalUrl }])
    for (const [, init] of fetch.mock.calls) {
      const body = JSON.parse(String(init?.body))
      expect(body.albums?.[0] ?? body).toMatchObject({ album_source: 'spotify', album_external_url: externalUrl })
    }
  })

  it('rejects contradictory catalog provenance rather than relabeling it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      musicbrainz: [{ id, source: 'spotify', name: 'Disco fictício' }],
    }), { headers: { 'Content-Type': 'application/json' } })))
    await expect(searchAlbums('teste')).rejects.toMatchObject({ code: 'INVALID_ALBUM_PROVENANCE' })
  })

  it.each([id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'])('does not infer legacy provenance from ID %s', async (albumId) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify([{
      position: 1, album_id: albumId, album_title: 'Metadado legado de teste',
      album_artist: 'Artista fictício', album_image: 'https://example.invalid/legacy.jpg',
    }]), { headers: { 'Content-Type': 'application/json' } })))
    expect(await getFavorites(1)).toEqual([{
      position: 1, album_id: albumId, album_title: null, album_artist: null, album_image: null,
      album_source: null, album_external_url: null,
    }])
  })

  it('keeps confirmed Spotify metadata and link when reading stored favorites', async () => {
    const favorite = { position: 1, album_id: id, album_title: album.title, album_artist: 'Artista fictício', album_image: null, album_source: 'spotify', album_external_url: externalUrl }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify([favorite]), { headers: { 'Content-Type': 'application/json' } })))
    expect(await getFavorites(1)).toEqual([favorite])
  })
})

describe('normalizeArtist', () => {
  it('maps MusicBrainz fields to pt-BR labels and a year range', () => {
    const artist = normalizeArtist({ id: 'a1', name: 'Nirvana', type: 'Group', country: 'US', disambiguation: '90s US grunge band', 'life-span': { begin: '1987-01', end: '1994-04-05', ended: true } })
    expect(artist).toEqual({ id: 'a1', name: 'Nirvana', type: 'Grupo', country: 'US', years: '1987–1994', disambiguation: '90s US grunge band' })
  })

  it('shows an open range for active artists and nulls for missing data', () => {
    expect(normalizeArtist({ id: 'a2', name: 'Someone', 'life-span': { begin: '2001' } }).years).toBe('2001–')
    expect(normalizeArtist({ id: 'a3' })).toEqual({ id: 'a3', name: 'Artista sem nome', type: null, country: null, years: null, disambiguation: null })
  })
})

describe('normalizeReleaseGroup', () => {
  it('classifies the release type and points to the Cover Art Archive', () => {
    const release = normalizeReleaseGroup({ id: 'rg1', title: 'Nevermind', 'first-release-date': '1991-09-24', 'primary-type': 'Album', 'secondary-types': ['Live'] })
    expect(release).toEqual({ id: 'rg1', title: 'Nevermind', year: '1991', type: 'album', secondaryTypes: ['Live'], coverUrl: 'https://coverartarchive.org/release-group/rg1/front-250' })
    expect(normalizeReleaseGroup({ id: 'rg2', 'primary-type': 'Broadcast' }).type).toBe('other')
  })
})

describe('normalizeArtistDetails', () => {
  it('sorts releases by newest first and keeps the top tags', () => {
    const details = normalizeArtistDetails({
      id: 'a1',
      name: 'Band',
      tags: [{ name: 'rock', count: 2 }, { name: 'grunge', count: 9 }, { count: 3 }],
      'release-groups': [
        { id: 'old', title: 'Old', 'first-release-date': '1989', 'primary-type': 'Album' },
        { id: 'new', title: 'New', 'first-release-date': '1993-09-21', 'primary-type': 'Album' },
        { id: 'undated', title: 'Undated', 'primary-type': 'Single' },
      ],
    })
    expect(details.tags).toEqual(['grunge', 'rock'])
    expect(details.releases.map((release) => release.id)).toEqual(['new', 'old', 'undated'])
  })
})

describe('normalizeTrack', () => {
  it('keeps MusicBrainz identity without fuzzy Spotify artwork enrichment', () => {
    const track = normalizeTrack({
      musicbrainz: {
        id: 'rec1',
        title: 'Come As You Are',
        length: 219000,
        'artist-credit': [{ name: 'Nirvana' }],
        releases: [
          { id: 'r1', title: 'Come As You Are (single)', 'release-group': { id: 'rg-single', 'primary-type': 'Single' } },
          { id: 'r2', title: 'Nevermind', 'release-group': { id: 'rg-album', 'primary-type': 'Album' } },
        ],
      },
      spotify: { id: 'sp1', name: 'Come As You Are', album: 'Nevermind', image: 'https://img/nevermind.jpg', artists: ['Nirvana'] },
    }, 0)
    expect(track).toEqual({ id: 'rec1', title: 'Come As You Are', artist: 'Nirvana', durationMs: 219000, albumTitle: 'Nevermind', albumId: 'rg-album', imageUrl: null })
  })

  it('survives a result without Spotify or releases', () => {
    const track = normalizeTrack({ musicbrainz: { id: 'rec2', title: 'Demo' } }, 3)
    expect(track).toEqual({ id: 'rec2', title: 'Demo', artist: 'Artista desconhecido', durationMs: null, albumTitle: null, albumId: null, imageUrl: null })
  })
})

describe('normalizeRecommendation', () => {
  it('builds a card with an encoded album link', () => {
    const album = normalizeRecommendation({ album_id: 'id with space', album_title: 'Title', album_artist: 'Artist', album_image: null })
    expect(album).toEqual({ id: 'id with space', title: 'Title', artist: 'Artist', year: '', cover: '', link: '/albums/id%20with%20space', source: 'musicbrainz', externalUrl: 'https://musicbrainz.org/release-group/id%20with%20space', reasons: [] })
  })

  it('keeps only well-formed reasons and the release year', () => {
    const album = normalizeRecommendation({
      album_id: 'a', album_title: 'T', album_artist: 'A', release_date: '1981-04-10',
      reasons: [{ type: 'tags', tags: ['gothic rock', 3] }, { type: 'collaborative', people: '2' }, { type: 'exploration', tag: 'darkwave', from: 'gothic rock' }, { type: 'unknown' }, null],
    })
    expect(album.year).toBe('1981')
    expect(album.reasons).toEqual([{ type: 'tags', tags: ['gothic rock'] }, { type: 'exploration', tag: 'darkwave', from: 'gothic rock' }])
  })
})
