import { Disc3 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Album } from '../types/api'
import AlbumAttribution from './AlbumAttribution'

export default function AlbumCard({ album }: { album: Album }) {
  const [coverFailed, setCoverFailed] = useState(false)
  const confirmed = album.source === 'spotify' || album.source === 'musicbrainz'

  return <div className="album-card-entry" data-album-source={album.source ?? 'unknown'}>
  <Link className="album-card" to={album.link}>
    <div className="album-cover-wrap">
      {confirmed && album.cover && !coverFailed
        ? <img className="album-art" src={album.cover} alt="" loading="lazy" onError={() => setCoverFailed(true)} />
        : <div className="album-art album-art--empty" aria-hidden="true"><Disc3 size={34} /></div>}
    </div>
    <div className="album-info">
      <h3>{confirmed ? album.title : 'Álbum'}</h3>
      {confirmed && <p>{album.artist}{album.year && <span>{album.year}</span>}</p>}
    </div>
  </Link>
  <AlbumAttribution source={album.source} externalUrl={album.externalUrl} />
  </div>
}
