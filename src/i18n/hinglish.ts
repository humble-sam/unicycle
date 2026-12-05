// Hinglish UI strings (Roman-script Hindi-English mix). User content is never auto-translated.
import type { Dictionary } from "./en";

const hinglish: Dictionary = {
  nav: {
    home: "Home", explore: "Explore karo", marketplace: "Marketplace", freelancing: "Freelancing", buySell: "Buy & Sell",
    lounge: "Coding Community", communities: "Communities", messages: "Messages", events: "Events",
    notifications: "Notifications", profile: "Profile", saved: "Saved", settings: "Settings", signIn: "Sign in karo",
    join: "Unicycle join karo", sell: "Kuch becho", signOut: "Sign out", dashboard: "Meri listings", wishlist: "Wishlist",
    search: "Posts, log, communities dhoondo…", help: "Help", privacy: "Privacy", terms: "Terms", safety: "Safety",
    admin: "Admin", collapse: "Sidebar band karo", expand: "Sidebar kholo", menu: "Menu", more: "Aur",
  },
  common: {
    loading: "Load ho raha hai…", retry: "Phir try karo", cancel: "Cancel", save: "Save karo", saved: "Saved", delete: "Delete",
    edit: "Edit", edited: "edited", reply: "Reply", report: "Report karo", share: "Share", copied: "Link copy ho gaya",
    members: "members", member: "member", online: "online", post: "Post", posts: "posts", comments: "comments",
    comment: "Comment", send: "Bhejo", join: "Join karo", joined: "Joined", leave: "Chhodo", follow: "Follow karo",
    following: "Following", unfollow: "Unfollow", block: "Block karo", unblock: "Unblock", anonymous: "Anonymous",
    verified: "Verified student", notConfigured: "Abhi set up nahi hai", empty: "Abhi yahan kuch nahi hai", seeAll: "Sab dekho",
    back: "Wapas", close: "Band karo", create: "Banao", submit: "Submit", errorTitle: "Kuch gadbad ho gayi",
    signInToContinue: "Hissa lene ke liye sign in karo", pinned: "Pinned", locked: "Locked", removed: "Hata diya gaya",
    pending: "Approval ka wait", announcement: "Announcement",
  },
  theme: { light: "Light", dark: "Dark", system: "System", toggle: "Theme badlo" },
  lang: { label: "Bhasha", en: "English", hinglish: "Hinglish" },
  home: {
    eyebrow: "Students ka network — buy, sell, freelance aur baatein",
    heroTitle: "Tumhara campus, full motion mein.",
    heroSub: "Verified students se kharido-becho, gigs aur collaborators dhoondo, aur apne campus aur city ki har baat se jude raho.",
    ctaJoin: "Unicycle join karo", ctaExplore: "Communities dekho",
    marquee: "Live communities",
    spotlightEyebrow: "Teen raaste",
    spotlightTitle: "Ek room chuno. Baat shuru karo.",
    enterSection: "Andar chalo",
    noPostsYet: "Abhi koi post nahi — pehle tum likho.",
    visionEyebrow: "Kaise kaam karta hai",
    visionTitle: "Har campus ek zinda community hai.",
    platformEyebrow: "Platform",
    platformTitle: "Pehle hello se agli deal tak.",
    trustEyebrow: "Trust ke liye bana",
    trustTitle: "Asli students. Tumhare rules. Shaant, moderated spaces.",
    statsTitle: "Unicycle par abhi",
    latestEyebrow: "Community se taaza",
    latestTitle: "Students kis baare mein baat kar rahe hain",
    finalTitle: "Tumhara campus already baat kar raha hai.",
    finalSub: "Join karo — ek minute bhi nahi lagega.",
  },
  feed: {
    hot: "Hot", new: "Naya", top: "Top", controversial: "Controversial", today: "Aaj", week: "Is hafte",
    month: "Is mahine", year: "Is saal", all: "Sab time", homeFeed: "Tumhari feed", allFeed: "Sab kuch",
    createPost: "Post banao", noPosts: "Yahan abhi koi post nahi", loadMore: "Aur dikhao", endOfFeed: "Sab dekh liya!",
  },
  chat: {
    placeholder: "#{channel} mein message karo", dmPlaceholder: "{name} ko message karo", typing: "{names} type kar raha hai…",
    typingMany: "Kai log type kar rahe hain…", jumpToPresent: "Latest pe jao", thread: "Thread", pins: "Pinned messages",
    membersPanel: "Members", noMessages: "#{channel} ki shuruaat yahin se.", readOnly: "Yahan sirf moderators post kar sakte hain.",
    voiceNotConfigured: "Is server par voice abhi set up nahi hai.", joinVoice: "Voice join karo", leaveVoice: "Chhodo",
    mute: "Mute", unmute: "Unmute", recording: "Recording…", forwarded: "Forwarded", deletedMessage: "Message delete hua",
    connectionWs: "Live", connectionPolling: "Live (fallback mode)", connectionOffline: "Reconnect ho raha hai…",
  },
};

export default hinglish;
