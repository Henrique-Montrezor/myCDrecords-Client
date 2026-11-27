import type { Album, AlbumDetails, AlbumSearchResponse, ApiActivity, ApiAlbum, ApiArtist, ApiComment, ApiErrorPayload, ApiFavorite, ApiFeedItem, ApiList, ApiListDetails, ApiRecommendation, ApiReleaseGroup, ApiReview, ApiTrackResult, ApiUserSummary, ArtistDetails, ArtistRelease, ArtistSummary, AuthResponse, DismissedRecommendationsPage, DismissedRecommendationsResponse, FeedScope, PublicProfile, RatingSummary, RecommendationEnginePreference, RecommendationPreferences, RecommendationReason, RecommendationsPage, RecommendationsResponse, RecommendedAlbum, TrackResult } from '../types/api'
import type { ApiDiscoverySelection, DiscoveryFilters, DiscoveryPage, DiscoveryResponse, DiscoverySelectionData } from '../types/api'
import type { ListDiscoveryFilters, ListDiscoveryPage, ListImageKind } from '../types/api'
import type { PublicReviewNoticeAcknowledgement, RecommendationLabSnapshot } from '../types/api'
import type { RecommendationPilotNotice, RecommendationPilotParticipation } from '../types/api'
import type { AlbumSource, StoredAlbumProvenance } from '../types/api'

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3004/api'
let accessToken: string | null = null

function asText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : undefined
}

export class ApiError extends Error {
  status: number
  code?: string
  details?: unknown
  requestId?: string

  constructor(status: number, payload: ApiErrorPayload) {
    // Some upstream errors arrive as objects in `error`; never surface "[object Object]".
    super(asText(payload.message) ?? asText(payload.error) ?? 'Não foi possível concluir a solicitação.')
    this.name = 'ApiError'
    this.status = status
    this.code = payload.code
    this.details = payload.details ?? (typeof payload.error === 'object' ? payload.error : undefined)
    this.requestId = payload.requestId
  }
}

type RequestOptions = RequestInit

export function setAccessToken(token: string | null) {
  accessToken = token
}

export async function request<T>(path: string, options: RequestOptions = {}, responseType: 'json' | 'blob' = 'json', target: 'api' | 'ml-lab' = 'api'): Promise<T> {
  const isLab = target === 'ml-lab'
  if (isLab && !import.meta.env.DEV) throw new ApiError(404, { message: 'Laboratório disponível apenas em desenvolvimento.' })
  const headers = new Headers(options.headers)
  if (!headers.has('Content-Type') && options.body) headers.set('Content-Type', 'application/json')
  if (accessToken && !isLab) headers.set('Authorization', `Bearer ${accessToken}`)

  const response = await fetch(`${isLab ? 'http://localhost:3005/api' : API_BASE_URL}${path}`, {
    ...options,
    headers,
    credentials: isLab ? 'omit' : 'include',
  })

  const contentType = response.headers.get('content-type') ?? ''
  const payload = response.ok && responseType === 'blob' ? await response.blob() : contentType.includes('application/json') ? await response.json() : undefined
  if (!response.ok) throw new ApiError(response.status, { requestId: response.headers.get('x-request-id') ?? undefined, ...payload })
  return payload as T
}

export function getRecommendationLab(signal?: AbortSignal): Promise<RecommendationLabSnapshot> {
  return request('/recommendations/lab', { signal }, 'json', 'ml-lab')
}

export function getRecommendationPilotNotice(signal?: AbortSignal): Promise<RecommendationPilotNotice> {
  return request('/recommendations/pilot/notice', { signal })
}

export function getRecommendationPilotParticipation(signal?: AbortSignal): Promise<RecommendationPilotParticipation> {
  return request('/recommendations/pilot/participation', { signal })
}

export function joinRecommendationPilot(noticeVersion: string): Promise<{ participating: true; noticeVersion: string }> {
  return request('/recommendations/pilot/participation', {
    method: 'PUT', body: JSON.stringify({ accepted: true, noticeVersion }),
  })
}

export function withdrawRecommendationPilot(): Promise<{ participating: false }> {
  return request('/recommendations/pilot/participation', { method: 'DELETE' })
}

function jsonBody<T extends object>(body: T): RequestInit {
  return { method: 'POST', body: JSON.stringify(body) }
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  const response = await request<AuthResponse>('/auth/login', jsonBody({ email, password }))
  setAccessToken(response.accessToken)
  return response
}

export async function register(username: string, email: string, password: string, confirmPassword: string, publicReviewNotice: PublicReviewNoticeAcknowledgement): Promise<AuthResponse> {
  const response = await request<AuthResponse>('/auth/register', jsonBody({ username, email, password, confirmPassword, publicReviewNotice }))
  setAccessToken(response.accessToken)
  return response
}

let pendingRefresh: Promise<AuthResponse> | null = null

// Concurrent callers (such as StrictMode's double effect) share one request.
export function refreshSession(): Promise<AuthResponse> {
  pendingRefresh ??= request<AuthResponse>('/auth/refresh', jsonBody({}))
    .then((response) => {
      setAccessToken(response.accessToken)
      return response
    })
    .finally(() => { pendingRefresh = null })
  return pendingRefresh
}

export async function logout(): Promise<void> {
  await request('/auth/logout', { method: 'POST' })
  setAccessToken(null)
}

export function requestPasswordReset(email: string) {
  return request<{ message: string }>('/auth/password/request-reset', jsonBody({ email }))
}

export function resetPassword(token: string, password: string, confirmPassword: string) {
  return request<{ message: string }>('/auth/password/reset', jsonBody({ token, password, confirmPassword }))
}

export function verifyEmail(token: string) {
  return request<{ message: string }>('/auth/email/verify', jsonBody({ token }))
}

export function resendEmailVerification() {
  return request<{ message: string }>('/auth/email/resend-verification', { method: 'POST' })
}

function externalAlbumUrl(source: AlbumSource, id: string | number, supplied?: string | null): string {
  if (source !== 'spotify' && source !== 'musicbrainz') {
    throw new ApiError(502, { code: 'INVALID_ALBUM_PROVENANCE', message: 'A origem do álbum recebido não foi confirmada.' })
  }
  const canonical = source === 'spotify'
    ? `https://open.spotify.com/album/${encodeURIComponent(id)}`
    : `https://musicbrainz.org/release-group/${encodeURIComponent(id)}`
  const allowed = source === 'spotify' ? [canonical] : [canonical, `https://musicbrainz.org/release/${encodeURIComponent(id)}`]
  if ((source === 'spotify' && !/^[A-Za-z0-9]{22}$/.test(String(id))) || (supplied && !allowed.includes(supplied.split(/[?#]/)[0].replace(/\/$/, '')))) {
    throw new ApiError(502, { code: 'INVALID_ALBUM_PROVENANCE', message: 'A origem ou o link do álbum recebido é inválido.' })
  }
  return supplied || canonical
}

function normalizeStoredAlbum<T extends StoredAlbumProvenance & { album_id: string | number }>(item: T): T {
  if (item.album_source !== 'spotify' && item.album_source !== 'musicbrainz') {
    return { ...item, album_source: null, album_external_url: null, album_title: null, album_artist: null, album_image: null }
  }
  return { ...item, album_external_url: externalAlbumUrl(item.album_source, item.album_id, item.album_external_url) }
}

function normalizeAlbum(album: ApiAlbum, source: AlbumSource): Album {
  if (!album.id || (album.source && album.source !== source)) {
    throw new ApiError(502, { code: 'INVALID_ALBUM_PROVENANCE', message: 'O catálogo retornou um álbum sem identificação de origem válida.' })
  }
  const artist = album.artistCredit?.[0]?.name ?? album.artists?.[0]?.name ?? 'Artista desconhecido'
  const releaseDate = album.releaseDate ?? album.release_date ?? ''
  const imageUrl = album.imageUrl ?? album.images?.[0]?.url ?? ''
  const id = album.id

  return {
    id,
    source,
    externalUrl: externalAlbumUrl(source, id, album.externalUrl),
    title: album.title ?? album.name ?? 'Álbum sem título',
    artist,
    year: releaseDate.slice(0, 4) || '—',
    cover: imageUrl,
    link: `/albums/${encodeURIComponent(id)}`,
  }
}

function normalizeAlbumResponse(response: AlbumSearchResponse): Album[] {
  const spotify = response.spotify ?? []
  const musicbrainz = response.musicbrainz ?? []
  return spotify.length > 0
    ? spotify.map((album) => normalizeAlbum(album, 'spotify'))
    : musicbrainz.map((album) => normalizeAlbum(album, 'musicbrainz'))
}

export async function getTrendingAlbums(signal?: AbortSignal): Promise<Album[]> {
  const response = await request<AlbumSearchResponse>('/albums/trending', { signal })
  return normalizeAlbumResponse(response)
}

export const ALBUM_SEARCH_PAGE_SIZE = 12

export async function getDiscoverySelection(signal?: AbortSignal): Promise<DiscoverySelectionData> {
  const { items, ...metadata } = await request<ApiDiscoverySelection>('/albums/discover/selection', { signal })
  return { ...metadata, items: items.map((item) => ({ album: normalizeAlbum(item.album, 'musicbrainz'), note: item.note })) }
}

export async function discoverAlbums(filters: DiscoveryFilters, signal?: AbortSignal): Promise<DiscoveryPage> {
  const params = new URLSearchParams({ year: filters.year, type: filters.type, offset: filters.offset })
  if (filters.genre) params.set('genre', filters.genre)
  const { items, ...metadata } = await request<DiscoveryResponse>(`/albums/discover?${params}`, { signal })
  return { ...metadata, albums: items.map((album) => normalizeAlbum(album, 'musicbrainz')) }
}

export async function searchAlbums(query: string, signal?: AbortSignal, offset = 0): Promise<Album[]> {
  const params = new URLSearchParams({ name: query, limit: String(ALBUM_SEARCH_PAGE_SIZE), offset: String(offset) })
  const response = await request<AlbumSearchResponse>(`/albums/search?${params.toString()}`, { signal })
  return normalizeAlbumResponse(response)
}

function artistYears(artist: ApiArtist) {
  const span = artist['life-span']
  const begin = span?.begin?.slice(0, 4)
  if (!begin) return null
  const end = span?.end?.slice(0, 4)
  return end ? `${begin}–${end}` : span?.ended ? begin : `${begin}–`
}

const artistTypeLabels: Record<string, string> = { person: 'Artista solo', group: 'Grupo', orchestra: 'Orquestra', choir: 'Coro', character: 'Personagem', other: 'Outro' }

export function normalizeArtist(artist: ApiArtist): ArtistSummary {
  const type = artist.type?.toLowerCase()
  return {
    id: artist.id,
    name: artist.name ?? 'Artista sem nome',
    type: type ? artistTypeLabels[type] ?? artist.type ?? null : null,
    country: artist.country ?? null,
    years: artistYears(artist),
    disambiguation: artist.disambiguation || null,
  }
}

const releaseTypes: Record<string, ArtistRelease['type']> = { album: 'album', ep: 'ep', single: 'single' }

export function normalizeReleaseGroup(group: ApiReleaseGroup): ArtistRelease {
  const primary = group['primary-type']?.toLowerCase() ?? ''
  return {
    id: group.id,
    title: group.title ?? 'Sem título',
    year: group['first-release-date']?.slice(0, 4) || null,
    type: releaseTypes[primary] ?? 'other',
    secondaryTypes: group['secondary-types'] ?? [],
    coverUrl: `https://coverartarchive.org/release-group/${group.id}/front-250`,
  }
}

export function normalizeArtistDetails(artist: ApiArtist): ArtistDetails {
  const tags = [...(artist.tags ?? [])]
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
    .flatMap((tag) => (tag.name ? [tag.name] : []))
    .slice(0, 8)
  const releases = (artist['release-groups'] ?? [])
    .map(normalizeReleaseGroup)
    .sort((a, b) => (b.year ?? '').localeCompare(a.year ?? ''))
  return { ...normalizeArtist(artist), tags, releases }
}

export async function searchArtists(query: string, signal?: AbortSignal): Promise<ArtistSummary[]> {
  const params = new URLSearchParams({ name: query, limit: '12' })
  const response = await request<{ artists?: ApiArtist[] }>(`/artists/search?${params.toString()}`, { signal })
  return (response.artists ?? []).filter((artist) => artist.id).map(normalizeArtist)
}

export async function getArtist(mbid: string, signal?: AbortSignal): Promise<ArtistDetails> {
  const response = await request<ApiArtist>(`/artists/${encodeURIComponent(mbid)}?include_albums=true`, { signal })
  return normalizeArtistDetails(response)
}

export function normalizeTrack(item: ApiTrackResult, index: number): TrackResult {
  const recording = item.musicbrainz
  const releases = recording?.releases ?? []
  // Prefer a release that belongs to an album so the link lands on the main record.
  const release = releases.find((entry) => entry['release-group']?.['primary-type']?.toLowerCase() === 'album') ?? releases[0]
  const artist = recording?.['artist-credit']?.[0]?.name ?? recording?.['artist-credit']?.[0]?.artist?.name ?? 'Artista desconhecido'
  return {
    id: recording?.id ?? `track-${index}`,
    title: recording?.title ?? 'Faixa sem título',
    artist,
    durationMs: typeof recording?.length === 'number' ? recording.length : null,
    albumTitle: release?.title ?? null,
    albumId: release?.['release-group']?.id ?? null,
    imageUrl: null,
  }
}

export async function searchTracks(query: string, signal?: AbortSignal): Promise<TrackResult[]> {
  const params = new URLSearchParams({ name: query })
  const response = await request<ApiTrackResult[]>(`/tracks/search?${params.toString()}`, { signal })
  return (Array.isArray(response) ? response : []).map(normalizeTrack)
}

export async function getAlbumById(id: string, signal?: AbortSignal) {
  const album = await request<AlbumDetails>(`/albums/${encodeURIComponent(id)}`, { signal })
  return { ...album, externalUrl: externalAlbumUrl(album.source, album.id, album.externalUrl) }
}

export function getAlbumRatingSummary(albumId: string, signal?: AbortSignal) {
  return request<RatingSummary>(`/reviews/albums/${encodeURIComponent(albumId)}/summary`, { signal })
}

export async function getAlbumReviews(albumId: string, page = 1, signal?: AbortSignal) {
  return (await request<ApiReview[]>(`/reviews/albums/${encodeURIComponent(albumId)}/reviews?page=${page}`, { signal })).map(normalizeStoredAlbum)
}

export async function getMyAlbumReview(albumId: string, signal?: AbortSignal) {
  const review = await request<ApiReview | null>(`/reviews/albums/${encodeURIComponent(albumId)}/mine`, { signal })
  return review ? normalizeStoredAlbum(review) : null
}

export async function getUserReviews(userId: number, page = 1, signal?: AbortSignal) {
  return (await request<ApiReview[]>(`/reviews/users/${userId}/reviews?page=${page}`, { signal })).map(normalizeStoredAlbum)
}

export type VoteResult = { score: number; upvotes: number; downvotes: number; userVote: 1 | -1 | null }

export function voteReview(reviewId: number, value: 1 | -1) {
  return request<VoteResult>('/social/vote', jsonBody({ targetType: 'review', targetId: reviewId, value }))
}

export function removeReviewVote(reviewId: number) {
  return request<VoteResult>('/social/vote', { method: 'DELETE', body: JSON.stringify({ targetType: 'review', targetId: reviewId }) })
}

export function getProfile(username: string, signal?: AbortSignal) {
  return request<PublicProfile>(`/profile/get-profile/${encodeURIComponent(username)}`, { signal })
}

export function updateProfile(input: { bio: string; avatar_url: string }) {
  return request<{ message: string }>('/profile/create-or-update-profile', jsonBody(input))
}

export type ProfileImageKind = 'avatar' | 'banner'

export function uploadProfileImage(kind: ProfileImageKind, image: Blob) {
  return request<{ url: string }>(`/profile/${kind}`, { method: 'POST', body: image, headers: { 'Content-Type': image.type } })
}

export function removeProfileImage(kind: ProfileImageKind) {
  return request<void>(`/profile/${kind}`, { method: 'DELETE' })
}

export async function getFavorites(userId: number, signal?: AbortSignal) {
  return (await request<ApiFavorite[]>(`/profile/users/${userId}/favorites`, { signal })).map(normalizeStoredAlbum)
}

export type FavoriteInput = StoredAlbumProvenance & { albumId: string; albumTitle: string; albumImage?: string; albumArtist: string }

export async function saveFavorites(albums: FavoriteInput[]) {
  return (await request<ApiFavorite[]>('/profile/favorites', { method: 'PUT', body: JSON.stringify({ albums }) })).map(normalizeStoredAlbum)
}

export async function getUserActivity(userId: number, page = 1, signal?: AbortSignal) {
  return (await request<ApiActivity[]>(`/profile/users/${userId}/activity?page=${page}`, { signal })).map(normalizeStoredAlbum)
}

export function searchUsers(term: string, signal?: AbortSignal) {
  return request<ApiUserSummary[]>(`/user/search-users?username=${encodeURIComponent(term)}`, { signal })
}

export function followUser(userId: number) {
  return request<{ message: string }>(`/social/follow/${userId}`, { method: 'POST' })
}

export function unfollowUser(userId: number) {
  return request<void>(`/social/follow/${userId}`, { method: 'DELETE' })
}

export async function getFollowers(userId: number, signal?: AbortSignal) {
  const response = await request<{ followers: ApiUserSummary[] }>(`/social/${userId}/followers`, { signal })
  return response.followers
}

export async function getFollowing(userId: number, signal?: AbortSignal) {
  const response = await request<{ following: ApiUserSummary[] }>(`/social/${userId}/following`, { signal })
  return response.following
}

export async function getFeed(page = 1, scope: FeedScope = 'following', signal?: AbortSignal): Promise<ApiFeedItem[]> {
  const items = await request<ApiFeedItem[]>(`/social/feed?page=${page}&scope=${scope}`, { signal })
  return items.map((item) => item.type === 'review' ? normalizeStoredAlbum(item)
    : item.type === 'list' ? { ...item, album_image: null } : item)
}

export type ReviewInput = { rating: number; text: string }

export function postReview(album: AlbumDetails, input: ReviewInput) {
  return request<{ reviewId: number }>('/reviews/post-review', jsonBody({
    albumId: album.id,
    albumTitle: album.title,
    albumImage: album.coverUrl ?? '',
    albumArtist: album.artists.map((artist) => artist.name).join(', '),
    album_source: album.source,
    album_external_url: album.externalUrl,
    genre: album.source === 'musicbrainz' ? album.genres[0] ?? '' : '',
    ...input,
  }))
}

export function updateReview(reviewId: number, input: ReviewInput) {
  return request<{ message?: string }>(`/reviews/${reviewId}/update`, { method: 'PUT', body: JSON.stringify(input) })
}

export function deleteReview(reviewId: number) {
  return request<void>(`/reviews/${reviewId}/delete`, { method: 'DELETE' })
}

export const COMMENTS_PAGE_SIZE = 20

export function getReviewComments(reviewId: number, page = 1, signal?: AbortSignal) {
  return request<ApiComment[]>(`/reviews/${reviewId}/comments?page=${page}`, { signal })
}

export function postComment(reviewId: number, text: string) {
  return request<ApiComment>(`/reviews/${reviewId}/comments`, jsonBody({ text }))
}

export function updateComment(commentId: number, text: string) {
  return request<ApiComment>(`/reviews/comments/${commentId}`, { method: 'PUT', body: JSON.stringify({ text }) })
}

export function deleteComment(commentId: number) {
  return request<void>(`/reviews/comments/${commentId}`, { method: 'DELETE' })
}

export function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError'
}

function normalizeReason(value: unknown): RecommendationReason | null {
  if (typeof value !== 'object' || value === null) return null
  const reason = value as Record<string, unknown>
  if (reason.type === 'ml') return { type: 'ml' }
  if (reason.type === 'tags' && Array.isArray(reason.tags)) {
    const tags = reason.tags.filter((tag): tag is string => typeof tag === 'string')
    return tags.length > 0 ? { type: 'tags', tags } : null
  }
  if ((reason.type === 'collaborative' || reason.type === 'community') && typeof reason.people === 'number') return { type: reason.type, people: reason.people }
  if (reason.type === 'exploration' && typeof reason.tag === 'string' && typeof reason.from === 'string') return { type: 'exploration', tag: reason.tag, from: reason.from }
  if (reason.type === 'preferences' && Array.isArray(reason.genres) && Array.isArray(reason.artists)) {
    return {
      type: 'preferences',
      genres: reason.genres.filter((value): value is string => typeof value === 'string'),
      artists: reason.artists.filter((value): value is string => typeof value === 'string'),
    }
  }
  return null
}

export function normalizeRecommendation(item: ApiRecommendation): RecommendedAlbum {
  return {
    id: item.album_id,
    source: 'musicbrainz',
    externalUrl: externalAlbumUrl('musicbrainz', item.album_id),
    title: item.album_title || 'Álbum sem título',
    artist: item.album_artist || 'Artista desconhecido',
    year: item.release_date?.slice(0, 4) ?? '',
    cover: item.album_image ?? '',
    link: `/albums/${encodeURIComponent(item.album_id)}`,
    reasons: (item.reasons ?? []).map(normalizeReason).filter((reason): reason is RecommendationReason => reason !== null),
  }
}

export async function getRecommendations(signal?: AbortSignal, limit = 8, offset = 0): Promise<RecommendationsPage> {
  const response = await request<RecommendationsResponse>(`/recommendations?limit=${limit}&offset=${offset}`, { signal })
  const albums = (response.data ?? []).map(normalizeRecommendation)
  return {
    mlEnabled: response.mlEnabled ?? false,
    ...(response.ml ? { ml: response.ml } : {}),
    kind: response.tipo,
    albums,
    profile: response.perfil ?? { reviews: 0, favorites: 0 },
    evidence: response.evidence ?? { signals: 0, required: 3 },
    total: response.total ?? albums.length,
    nextOffset: response.nextOffset ?? null,
  }
}

export function dismissRecommendation(albumId: string) {
  return request<void>(`/recommendations/dismissed/${encodeURIComponent(albumId)}`, { method: 'PUT' })
}

export function undoDismissRecommendation(albumId: string) {
  return request<void>(`/recommendations/dismissed/${encodeURIComponent(albumId)}`, { method: 'DELETE' })
}

export function getRecommendationPreferences(signal?: AbortSignal) {
  return request<RecommendationPreferences>('/recommendations/preferences', { signal })
}

export function getRecommendationEngine(signal?: AbortSignal) {
  return request<RecommendationEnginePreference>('/recommendations/engine', { signal })
}

export function saveRecommendationEngine(enabled: boolean) {
  return request<RecommendationEnginePreference>('/recommendations/engine', { method: 'PUT', body: JSON.stringify({ enabled }) })
}

export function saveRecommendationPreferences(preferences: RecommendationPreferences) {
  return request<RecommendationPreferences>('/recommendations/preferences', { method: 'PUT', body: JSON.stringify(preferences) })
}

export async function getDismissedRecommendations(signal?: AbortSignal, limit = 12, offset = 0): Promise<DismissedRecommendationsPage> {
  const response = await request<DismissedRecommendationsResponse>(`/recommendations/dismissed?limit=${limit}&offset=${offset}`, { signal })
  const albums = (response.data ?? []).map(normalizeRecommendation)
  return { albums, total: response.total ?? albums.length, nextOffset: response.nextOffset ?? null }
}

export type ListInput = { title: string; description: string; isPublic: boolean }

function listCoverImage(albumId: string, image: string | null, source?: AlbumSource | null): string | null {
  // Legacy items have no source field; unknown/Spotify artwork is not reused here.
  const musicBrainzId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(albumId)
  return source === 'musicbrainz' && musicBrainzId && image && /^https:\/\/(?:coverartarchive\.org|(?:[^/.]+\.)?archive\.org)\//i.test(image) ? image : null
}

function normalizeList<T extends ApiList>(list: T): T {
  return { ...list, is_public: Boolean(list.is_public), is_saved: Boolean(list.is_saved),
    has_thumbnail: Boolean(list.has_thumbnail), has_banner: Boolean(list.has_banner),
    previews: list.previews?.map((preview) => ({ ...preview, album_image: listCoverImage(preview.album_id, preview.album_image, preview.album_source) })) }
}

export async function exploreLists(filters: ListDiscoveryFilters, signal?: AbortSignal): Promise<ListDiscoveryPage> {
  const params = new URLSearchParams({ scope: filters.scope, q: filters.q, sort: filters.sort, page: String(filters.page) })
  const result = await request<ListDiscoveryPage>(`/lists/explore?${params}`, { signal })
  return { ...result, items: result.items.map((list) => ({
    ...normalizeList(list), item_count: Number(list.item_count), save_count: Number(list.save_count),
  })) }
}

export function setListSaved(listId: number, saved: boolean) {
  return request<void>(`/lists/${listId}/saved`, { method: saved ? 'PUT' : 'DELETE' })
}

export function getListImage(listId: number, kind: ListImageKind, signal?: AbortSignal) {
  return request<Blob>(`/lists/${listId}/images/${kind}`, { signal, cache: 'no-store' }, 'blob')
}

export async function uploadListImage(listId: number, kind: ListImageKind, image: Blob) {
  await request<void>(`/lists/${listId}/images/${kind}`, { method: 'PUT', headers: { 'Content-Type': image.type }, body: image })
  return { url: `/lists/${listId}/images/${kind}` }
}

export function removeListImage(listId: number, kind: ListImageKind) {
  return request<void>(`/lists/${listId}/images/${kind}`, { method: 'DELETE' })
}

export function moveListItem(listId: number, input: { revision: number; itemId: number; toPosition: number }) {
  return request<{ revision: number; page: number }>(`/lists/${listId}/order`, { method: 'PUT', body: JSON.stringify(input) })
}

export async function getMyLists(signal?: AbortSignal) {
  return (await request<ApiList[]>('/lists/me', { signal })).map(normalizeList)
}

export async function getUserLists(userId: number, signal?: AbortSignal) {
  return (await request<ApiList[]>(`/lists/user/${userId}`, { signal })).map(normalizeList)
}

export async function getList(listId: number, signal?: AbortSignal, page = 1): Promise<ApiListDetails> {
  const list = await request<ApiListDetails>(`/lists/${listId}?page=${page}`, { signal })
  return { ...normalizeList(list), item_count: Number(list.item_count),
    items: list.items.map(normalizeStoredAlbum) }
}

export function createList(input: ListInput) {
  return request<{ listId: number }>('/lists', jsonBody(input))
}

export function updateList(listId: number, input: Partial<ListInput>) {
  return request<{ message: string }>(`/lists/${listId}`, { method: 'PUT', body: JSON.stringify(input) })
}

export function deleteList(listId: number) {
  return request<void>(`/lists/${listId}`, { method: 'DELETE' })
}

export function addAlbumToList(listId: number, album: AlbumDetails) {
  return request<{ message: string }>(`/lists/${listId}/items`, jsonBody({
    albumId: album.id,
    albumTitle: album.title,
    albumImage: album.coverUrl ?? undefined,
    albumArtist: album.artists.map((artist) => artist.name).join(', '),
    album_source: album.source,
    album_external_url: album.externalUrl,
  }))
}

export function removeAlbumFromList(listId: number, albumId: string) {
  return request<void>(`/lists/${listId}/items/${encodeURIComponent(albumId)}`, { method: 'DELETE' })
}
