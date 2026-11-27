import { useState } from 'react'
import type { AlbumSource } from '../types/api'

const SPOTIFY_LOGO = 'https://developer-assets.spotifycdn.com/images/guidelines/design/full-logo-framed.svg'

export default function AlbumAttribution({ source, externalUrl }: { source?: AlbumSource | null; externalUrl?: string | null }) {
  const [logoFailed, setLogoFailed] = useState(false)
  if (!source) return <p className="album-provenance">Fonte não confirmada</p>
  if (source !== 'spotify') return null
  if (!externalUrl || !/^https:\/\/open\.spotify\.com\/album\/[A-Za-z0-9]{22}(?:[/?#]|$)/.test(externalUrl)) {
    return <p className="form-error" role="alert">Link do Spotify indisponível.</p>
  }
  return <a className="album-attribution" href={externalUrl} target="_blank" rel="noopener noreferrer" aria-label="Abrir álbum no Spotify (nova aba)">
    {logoFailed
      ? <span role="alert">Marca Spotify indisponível. Abrir álbum no Spotify.</span>
      : <img src={SPOTIFY_LOGO} alt="Spotify" width={160} height={71} referrerPolicy="no-referrer" onError={() => setLogoFailed(true)} />}
  </a>
}
