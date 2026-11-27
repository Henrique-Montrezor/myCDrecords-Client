import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveFavorites, searchAlbums } from '../services/api'
import type { Album, ApiFavorite } from '../types/api'
import FavoritesDialog from './FavoritesDialog'

vi.mock('../services/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/api')>()),
  saveFavorites: vi.fn(),
  searchAlbums: vi.fn(),
}))

const id = 'AAAAAAAAAAAAAAAAAAAAAA'
const externalUrl = `https://open.spotify.com/album/${id}`
const album: Album = { id, title: 'Disco fictício', artist: 'Artista fictício', year: '2026', cover: '', link: `/albums/${id}`, source: 'spotify', externalUrl }
const favorite: ApiFavorite = { position: 1, album_id: id, album_title: album.title, album_artist: album.artist, album_image: null, album_source: 'spotify', album_external_url: externalUrl }
const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')

beforeEach(() => {
  vi.clearAllMocks()
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) { this.open = true },
  })
  vi.mocked(saveFavorites).mockResolvedValue([favorite])
})
afterEach(() => {
  cleanup()
  if (originalShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', originalShowModal)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
})

describe('favorite provenance round trip', () => {
  it('carries search provenance into the saved selection without nesting attribution in buttons', async () => {
    vi.mocked(searchAlbums).mockResolvedValue([album])
    const { container } = render(<FavoritesDialog current={[]} onClose={vi.fn()} onSaved={vi.fn()} />)
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar álbum para adicionar' }), 'teste')
    await userEvent.click(await screen.findByRole('button', { name: 'Adicionar: Disco fictício' }))
    await userEvent.click(screen.getByRole('button', { name: 'Salvar favoritos' }))
    expect(saveFavorites).toHaveBeenCalledWith([expect.objectContaining({ albumId: id, album_source: 'spotify', album_external_url: externalUrl })])
    expect(container.querySelector('button a, a button, a a')).toBeNull()
  })

  it('preserves stored provenance when saving the existing selection', async () => {
    render(<FavoritesDialog current={[favorite]} onClose={vi.fn()} onSaved={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Salvar favoritos' }))
    expect(saveFavorites).toHaveBeenCalledWith([expect.objectContaining({ albumId: id, album_source: 'spotify', album_external_url: externalUrl })])
  })
})
