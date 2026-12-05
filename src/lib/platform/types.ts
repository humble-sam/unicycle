// Shared types for the community & chat platform API (mirror server serializers, round 2).

export type CommunityType = "general" | "city" | "university" | "career" | "interest";
export type Accent = "sky" | "emerald" | "violet" | "amber" | "rose" | "slate";
export type IdentityMode = "anonymous" | "real";

/**
 * How an author appears in a community, chat, DM or task: their alias (anonymous) or display name (real).
 * `handle` is an opaque per-context id (never a user id) used to group messages and recognise your own.
 */
export interface PublicAuthor { handle: string; name: string; isAnonymous: boolean; isMine?: boolean }

export interface Membership { status: "none" | "pending" | "member" | "banned"; role: "member" | "moderator" | "admin" | null }

export interface Viewer {
  role: "member" | "moderator" | "admin" | null;
  isMember: boolean;
  isModerator: boolean;
  isAdmin: boolean;
  isBanned: boolean;
  isTimedOut: boolean;
  timeoutUntil: string | null;
  canViewContent: boolean;
  canParticipate: boolean;
  canJoinDirectly: boolean;
}

export interface Community {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  description: string | null;
  type: CommunityType;
  scopeType: "global" | "city" | "college";
  cityId?: string | null;
  collegeId?: string | null;
  cityName?: string | null;
  collegeName?: string | null;
  visibility: "public" | "private";
  requirePostApproval: boolean;
  isSection: boolean;
  isFeatured: boolean;
  template: string;
  accent: Accent;
  icon: string;
  memberCount: number;
  postCount: number;
  canLeave: boolean;
  membership?: Membership;
  viewer?: Viewer;
}

export interface Rule { id: string; position: number; title: string; body: string | null }

/** The composer identity in a context: my alias, my display name and my default mode. */
export interface ComposerIdentity { alias: string; displayName: string; defaultMode: IdentityMode }

export interface CommunityDetail {
  community: Community;
  rules: Rule[];
  chat: { channelId: string | null } | null;
  identity?: ComposerIdentity;
  redirectedFrom: string | null;
}

export interface Listing {
  id?: string;
  unavailable?: boolean;
  title?: string;
  price?: number;
  category?: string;
  condition?: string;
  negotiable?: boolean;
  image?: string | null;
  college?: string | null;
}

export interface Post {
  id: string;
  community: { id: string; slug: string; name: string; accent: Accent; icon: string; template: string };
  author: PublicAuthor;
  isAnonymous: boolean;
  type: "text" | "link" | "poll" | "listing";
  title: string;
  body: string | null;
  url: string | null;
  link: { url: string; title: string | null; description: string | null; image: string | null } | null;
  listing: Listing | null;
  poll: { options: { id: string; label: string; votes: number }[]; totalVotes: number; myOptionId: string | null } | null;
  score: number;
  upvotes: number;
  downvotes: number;
  commentCount: number;
  isPinned: boolean;
  isAnnouncement: boolean;
  isLocked: boolean;
  status: "published" | "pending" | "removed" | "deleted";
  removedReason: string | null;
  editedAt: string | null;
  createdAt: string;
  mode?: IdentityMode; // present on /me/posts
  viewer: { vote: -1 | 0 | 1; saved: boolean; canModerate: boolean; isAuthor: boolean };
}

export interface Comment {
  id: string;
  postId: string;
  parentId: string | null;
  depth: number;
  author: PublicAuthor | null;
  isAnonymous: boolean;
  body: string;
  status: "published" | "removed" | "deleted";
  score: number;
  editedAt: string | null;
  createdAt: string;
  viewer: { vote: -1 | 0 | 1; isAuthor: boolean; canModerate: boolean };
}

export interface Reaction { emoji: string; count: number; me: boolean }

/** Chip on a DM message. community = "from <community> chat"; unavailable = the listing/profile is gone. */
export interface MessageContext { type: "listing" | "task" | "post" | "community" | "freelancer"; id: string; title: string; communitySlug?: string; unavailable?: boolean; isFlat?: boolean; sold?: boolean }

export interface Message {
  id: number;
  channelId: string | null;
  conversationId: string | null;
  author: PublicAuthor;
  type: "text";
  body: string | null;
  deleted: boolean;
  replyTo: { id: number; authorName?: string | null; snippet: string } | null;
  context: MessageContext | null;
  reactions: Reaction[];
  editedAt: string | null;
  createdAt: string;
  pending?: boolean;
}

export interface ConversationSummary {
  id: string;
  isGroup: boolean;
  readOnly: boolean;
  other: PublicAuthor;
  myMode: IdentityMode | null;
  lastMessage: Message | null;
  unread: number;
  isRequest: boolean;
  mutedUntil: string | null;
  updatedAt: string;
}

export interface ConversationDetail {
  id: string;
  isGroup: boolean;
  readOnly: boolean;
  me: { mode: IdentityMode | null; name: string | null; alias?: string | null; revealed: boolean; canReveal?: boolean; handle?: string; typingToken?: string };
  other: PublicAuthor;
  requestStatus: "none" | "pending" | "accepted" | "declined";
  otherRequestStatus: "none" | "pending" | "accepted" | "declined" | null;
  mutedUntil: string | null;
  blocked: boolean;
  blockedByMe: boolean;
  canSend: boolean;
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export interface EventItem {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  isOnline: boolean;
  startsAt: string;
  endsAt: string | null;
  capacity: number | null;
  goingCount: number;
  interestedCount: number;
  status: "scheduled" | "cancelled";
  community: { id: string; slug: string; name: string; accent: Accent };
  host: { isMine: boolean };
  myRsvp: "going" | "interested" | null;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  budget: number;
  currency: "INR";
  deadline: string | null;
  isUrgent: boolean;
  status: "open" | "accepted" | "completed" | "cancelled" | "expired" | "removed";
  category: { slug: string; name: string } | null;
  college: { name: string };
  poster: PublicAuthor;
  acceptor: PublicAuthor | null;
  viewer: { isPoster: boolean; isAcceptor: boolean; canAccept: boolean; canMessage: boolean };
  removedReason: string | null;
  acceptedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  lastActivityAt: string;
  createdAt: string;
}

export interface CollegeGroup { id: string; name: string; colleges: { id: string; name: string }[] }

export interface PlatformStatus {
  push: boolean;
  imageSafety: boolean;
  storage: "local" | "s3";
  captcha: { provider: string; siteKey: string } | null;
  demoMode: boolean;
  googleClientId: string | null;
}

export interface PublicStats { members: number; postsToday: number; communities: number }
