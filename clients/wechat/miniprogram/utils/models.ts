export interface Viewer {
  navigationMode?:'single_group'|'group_isolated';accountScope?:string;boardId?:string;boardName?:string;originalBoard?:boolean;boardRequired?:boolean
  musicAccess?:{enabled:boolean;revision:number;ready:boolean}
  authenticated: boolean; nickname?: string; scope: string; csrf: string; musicEpoch?: number
  privacyVersion: string; privacyAccepted: boolean; nameRegistrationEnabled: boolean
  groupAccess?: { mode?: string; allowed: boolean; state: string }
}
export interface Activity {
  id: string; title: string; category: string; location: string; startsAt: string
  deadline: string; description: string; capacity: number; confirmed: number
  waiting: number; tentative: number; phase: string; registrationOpen: boolean
  estimatedOver: boolean; archived: boolean; feePolicy: string
  durationHours: number | null; timezone: string | null
  conditionsVersion: number; withdrawalDeadline: string | null
  isOrganizer?: boolean; myRegistration?: string | null; myWaitingPosition?: number | null
  myConfirmationState?: string | null; ownerAvatarUrl?: string
  card?: { ownerName: string; ownerAvatarUrl: string; faces: { name: string; avatarUrl: string }[] }
  capabilities?: { ownerName?: string; isOwner?:boolean }
}
export interface ActivityPage { events: Activity[]; page: number; hasMore: boolean; agenda?: Activity[] }
export interface ActivityVM extends Activity { day: string; dayKey: string; fullDay: string; month: string; dateNumber: string; clock: string; clockRange: string; badge: string; tone: string; countText: string; actionText: string; ownerName: string; ownerInitial: string; ownerAvatar: string; faces: {name:string;avatarUrl:string;initial:string}[] }
export interface Roster { revision: number; participants: { id: string; name: string; note: string; status: string; isMe: boolean; waitingPosition: number | null; accessState?: string; avatarUrl: string; attendance?: string; participationNeedsReview?: boolean; connection?: {profileId?:string} }[] }
export interface MusicEntry { id: string; name: string; kind: string; category: string; count: number; aliases: string[]; createdAt: number | null }
export interface AnimeEntry { id: string; title: string; originalTitle: string; aliases: string[]; airDate: string; format: string; episodes: number | null; summary: string; posterUrl: string | null; viewerCount: number | null; revision: number }
export interface Song { id: string; title: string; artist: string; version: string; level?: string; counts?: { yes: number; wants: number } }
export interface Rooms { rooms: { id: string; name: string; payer_name: string; people: { id: string; name: string; is_me: boolean }[] }[]; unassigned: { id: string; name: string }[] }
export interface PlaylistReply {attendeeId:string;level:string;wants:boolean;revision:number}
export interface PlaylistSong extends Song {status:string;replies:PlaylistReply[];counts:{yes:number;partial:number;no:number;unknown:number;wants:number;waitingYes:number;waitingWants:number}}
export interface Playlist { id:string;revision:number;enabled:boolean;locked:boolean;canManage:boolean;canSuggest:boolean;blocker:string;people:{id:string;name:string;status:string;canReply:boolean}[];songs:PlaylistSong[] }
export interface Bill { version: number; total_amount: string; per_person_amount: string | null; headcount: number; note: string; detail: { people: { id: string; name: string; due_cents: number }[]; items: { id: string; name: string; amount_cents: number }[] } | null }
export interface Finance { summary: { state: string; cost_cents: number; held_cents: number; outstanding_cents: number | null; balances: { id: string; name: string; balance_cents: number | null }[] }; entries: { id: string; kind: string; occurred_at: string; payload: { amount_cents?: number; note?: string } }[] }
export interface RegistrationContext { revision: number; conditionsVersion: number; signupBlocker: string; selfRegistered: boolean; people: { id: string; isMe: boolean; canWithdraw: boolean; canChange: boolean; needsWithdrawalRequest: boolean; status: string }[] }
export interface Arrangement {
  title: string; category: string; location: string; startsAt: string; deadline: string
  capacity: number; description: string; durationHours: number; minimumParticipants: number
  withdrawalDeadline: string | null; visibility: string; timezone: string; feePolicy: string
  botEnabled: boolean; joinOwner: boolean
}
export interface Notification { id: string; eventId: string; kind: string; message: string; createdAt: string; readAt: string | null }
export interface Notifications { notifications: Notification[]; unreadCount: number; nextBefore: string | null }
export interface Todo { eventId: string; title: string; kind: string; count?: number; amountCents?: number }
export interface Match { member: { id: string; name: string; avatarUrl?: string }; upcoming?: true; stats: { sharedCount: number; label: string }; shared: {id:string;name:string;kind:string;myLevel:number;theirLevel:number;count:number}[] }
export interface AnimeMatches {shared:boolean;matches:{name:string;musicProfileId:string|null;anime:{id:string;title:string;myStatus:string;theirStatus:string;bothLiked:boolean}[];songs:{id:string;title:string;artist:string;myLevel:string;theirLevel:string}[]}[]}
