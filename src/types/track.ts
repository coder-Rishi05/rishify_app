export type TrackKind = 'song' | 'video' | 'album' | 'artist' | 'playlist';

export interface TrackDTO {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  album?: string;
  albumId?: string;
  artwork: string;
  duration: number;
  kind: TrackKind;
  explicit?: boolean;
  unavailable?: boolean;
}

export type EngineStatus =
  | 'idle'
  | 'resolving'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'ended'
  | 'errored';

export type RepeatMode = 'off' | 'all' | 'one';
