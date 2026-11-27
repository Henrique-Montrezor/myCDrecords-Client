import { cleanup, render, screen } from '@testing-library/react'
import axe from 'axe-core'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import AlbumCard from './AlbumCard'
import type { Album } from '../types/api'

afterEach(cleanup)

const album: Album = {
  id: 'AAAAAAAAAAAAAAAAAAAAAA', title: 'Disco fictício', artist: 'Artista fictício',
  year: '2026', cover: '', link: '/albums/AAAAAAAAAAAAAAAAAAAAAA',
  source: 'spotify', externalUrl: 'https://open.spotify.com/album/AAAAAAAAAAAAAAAAAAAAAA',
}

describe('AlbumCard provenance', () => {
  it('attributes Spotify with an official mark and a separate external link', async () => {
    const { container } = render(<MemoryRouter><AlbumCard album={album} /></MemoryRouter>)
    const provider = screen.getByRole('link', { name: /Abrir álbum no Spotify/ })
    expect(provider.getAttribute('href')).toBe(album.externalUrl)
    expect(provider.querySelector('img')?.getAttribute('alt')).toBe('Spotify')
    expect(container.querySelector('a a')).toBeNull()
    expect((await axe.run(container)).violations.map((violation) => violation.id)).toEqual([])
  })

  it('does not imply Spotify attribution for MusicBrainz albums', () => {
    render(<MemoryRouter><AlbumCard album={{ ...album, source: 'musicbrainz', externalUrl: 'https://musicbrainz.org/release-group/test' }} /></MemoryRouter>)
    expect(screen.queryByRole('link', { name: /Spotify/ })).toBeNull()
  })

  it('does not display unconfirmed legacy metadata as catalog content', () => {
    render(<MemoryRouter><AlbumCard album={{ ...album, source: null, externalUrl: null, cover: 'https://example.invalid/synthetic.jpg' }} /></MemoryRouter>)
    expect(screen.getByText('Fonte não confirmada')).toBeTruthy()
    expect(screen.queryByText(album.title)).toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
  })
})
