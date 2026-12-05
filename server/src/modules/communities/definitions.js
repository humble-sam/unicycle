/**
 * Canonical definitions for the launch communities on a fresh install. Round 3: the former "Campus Lounge" /
 * "Community Chat" is "Coding Community" and there is no Buy & Sell community (existing databases: migration 012).
 * Used by the idempotent initialization migration and by tests. Community-specific features are driven by
 * `template`, flairs and channels on the shared engine — there are no per-community code paths.
 */

const COMMON_FLAIRS = [
  { slug: 'question', name: 'Question', color: 'sky' },
  { slug: 'event', name: 'Event', color: 'violet' },
  { slug: 'job', name: 'Job', color: 'emerald' },
  { slug: 'notes', name: 'Notes', color: 'amber' },
  { slug: 'announcement', name: 'Announcement', color: 'rose', modOnly: true },
];

const BASE_RULES = [
  { title: 'Be respectful', body: 'No harassment, hate speech, or personal attacks. Disagree with ideas, not people.' },
  { title: 'Keep it relevant', body: 'Post in the community and channel that fits your topic.' },
  { title: 'No spam or self-promotion floods', body: 'Repeated links, referral codes and copy-paste posts will be removed.' },
  { title: 'Protect privacy', body: "Don't share anyone's phone number, address or private messages without consent." },
];

const ch = (slug, name, topic, extra = {}) => ({ slug, name, topic, type: 'text', minRole: 'member', ...extra });
const announcements = (topic = 'Official updates from moderators') =>
  ch('announcements', 'announcements', topic, { type: 'announcement' });
const voice = () => ch('voice-lounge', 'Voice Lounge', 'Hop in and talk', { type: 'voice' });

const COMMUNITIES = [
  // ---- Top-level chat sections -------------------------------------------------------------
  {
    slug: 'freelancing', name: 'Freelancing', type: 'career', template: 'freelancing', accent: 'violet', icon: 'briefcase',
    isSection: true, sectionOrder: 1, featured: true, allowAnonymous: false,
    tagline: 'Offer your skills, find gigs, build a portfolio.',
    description: 'Students offering and finding gigs: design, development, content, tutoring, video editing and more. Unicycle never handles payments — agree terms in DMs and stay safe.',
    flairs: [
      { slug: 'offering', name: 'Offering', color: 'emerald' },
      { slug: 'hiring', name: 'Hiring', color: 'sky' },
      { slug: 'collab', name: 'Collab', color: 'violet' },
      { slug: 'portfolio', name: 'Portfolio', color: 'amber' },
      { slug: 'question', name: 'Question', color: 'slate' },
    ],
    channels: [
      ch('general', 'general', 'Talk shop with other student freelancers'),
      ch('hiring', 'hiring', 'Post short gigs and find people fast'),
      ch('portfolio-review', 'portfolio-review', 'Share work, get honest feedback'),
      ch('collabs', 'collabs', 'Find teammates for projects'),
      ch('help', 'help', 'Pricing, contracts, tools — ask anything'),
      voice(),
    ],
    rules: [
      { title: 'Unicycle does not collect or hold payments', body: 'All payments are between you and the other student. Never pay a "platform fee" to anyone claiming to be Unicycle.' },
      { title: 'Watch for scams', body: 'Be wary of upfront payment requests, off-platform links you don\'t recognise, and offers that sound too good. Report anything suspicious.' },
      { title: 'Use the right flair', body: 'Offering, Hiring, Collab, Portfolio or Question — it keeps the feed searchable.' },
      { title: 'Contact through in-app DMs', body: 'Keep first contact on Unicycle so blocks and reports protect you.' },
      ...BASE_RULES.slice(0, 2),
    ],
  },
  {
    slug: 'coding-community', name: 'Coding Community', type: 'interest', template: 'lounge', accent: 'sky', icon: 'code',
    isSection: true, sectionOrder: 2, featured: true, allowAnonymous: true,
    tagline: 'Coding, programming, projects — and help when you are stuck.',
    description: 'For everyone who writes code or wants to: programming questions, debugging help, project ideas and collaborators, internships, hackathons and resources. Beginners welcome.',
    flairs: [
      { slug: 'question', name: 'Question', color: 'sky' },
      { slug: 'project', name: 'Project', color: 'violet' },
      { slug: 'discussion', name: 'Discussion', color: 'slate' },
      { slug: 'announcement', name: 'Announcement', color: 'rose', modOnly: true },
      { slug: 'resource', name: 'Resource', color: 'amber' },
    ],
    channels: [ch('general', 'general', 'Coding chat — ask, share, help')],
    rules: [...BASE_RULES, { title: 'Show what you tried', body: 'When asking for help, share the error, the code and what you already tried. Never post passwords or API keys.' }],
  },

  // ---- Platform communities ---------------------------------------------------------------
  {
    slug: 'unicycle-general', name: 'Unicycle General', type: 'general', template: 'general', accent: 'sky', icon: 'globe',
    featured: true, autoJoin: true,
    tagline: 'Platform news, feedback and general discussion.',
    description: 'Everyone on Unicycle is a member. Platform news, feature feedback and general discussion.',
    channels: [
      ch('general', 'general', 'Say hi'),
      announcements('Platform news from the Unicycle team'),
      ch('feedback', 'feedback', 'Bugs, ideas and feature requests'),
      voice(),
    ],
    rules: BASE_RULES,
  },
  {
    slug: 'lucknow-city', name: 'Lucknow City', type: 'city', template: 'city', accent: 'amber', icon: 'map-pin', city: 'Lucknow',
    tagline: 'Students in Lucknow: events, PGs, local help.',
    description: 'Local events, room and PG listings, buy-and-sell talk and local help for students in Lucknow.',
    channels: [
      ch('general', 'general', 'Lucknow student chat'), announcements(),
      ch('events', 'events', 'What\'s on in the city'),
      ch('rooms-pg', 'rooms-pg', 'Rooms, PGs and flatmates'),
      ch('local-help', 'local-help', 'Directions, doctors, documents, anything local'),
      voice(),
    ],
    rules: BASE_RULES,
  },
  {
    slug: 'lucknow-university', name: 'Lucknow University', type: 'university', template: 'university', accent: 'rose', icon: 'graduation-cap',
    institution: 'Lucknow University', city: 'Lucknow',
    tagline: 'Lucknow University students: notes, notices and campus talk.',
    description: 'Notes, previous-year papers, notices and club talk for Lucknow University students. Anyone can join.',
    channels: [
      ch('general', 'general', 'LU student chat'), announcements(),
      ch('notes', 'notes', 'Share and request notes'),
      ch('pyq', 'previous-year-papers', 'Previous-year question papers'),
      ch('notices', 'notices', 'Official notices and deadlines', { type: 'announcement' }),
      ch('clubs', 'clubs', 'Clubs and societies'),
      voice(),
    ],
    rules: BASE_RULES,
  },
  {
    slug: 'bhopal-city', name: 'Bhopal City', type: 'city', template: 'city', accent: 'amber', icon: 'map-pin', city: 'Bhopal',
    tagline: 'Students in Bhopal: events, PGs, local help.',
    description: 'Local events, room and PG listings, buy-and-sell talk and local help for students in Bhopal.',
    channels: [
      ch('general', 'general', 'Bhopal student chat'), announcements(),
      ch('events', 'events', 'What\'s on in the city'),
      ch('rooms-pg', 'rooms-pg', 'Rooms, PGs and flatmates'),
      ch('local-help', 'local-help', 'Directions, doctors, documents, anything local'),
      voice(),
    ],
    rules: BASE_RULES,
  },
  {
    slug: 'iiit-bhopal', name: 'IIIT Bhopal', type: 'university', template: 'university', accent: 'rose', icon: 'graduation-cap',
    institution: 'IIIT Bhopal', city: 'Bhopal',
    tagline: 'IIIT Bhopal students: notes, notices and campus talk.',
    description: 'Notes, previous-year papers, notices and club talk for IIIT Bhopal students. Anyone can join.',
    channels: [
      ch('general', 'general', 'IIITB student chat'), announcements(),
      ch('notes', 'notes', 'Share and request notes'),
      ch('pyq', 'previous-year-papers', 'Previous-year question papers'),
      ch('notices', 'notices', 'Official notices and deadlines', { type: 'announcement' }),
      ch('clubs', 'clubs', 'Clubs and societies'),
      voice(),
    ],
    rules: BASE_RULES,
  },
  {
    slug: 'mba-zone', name: 'MBA Zone', type: 'career', template: 'career', accent: 'violet', icon: 'trending-up',
    tagline: 'Cases, interview prep and resources for MBA aspirants.',
    description: 'Case discussions, interview prep and learning resources for MBA students and aspirants.',
    channels: [
      ch('general', 'general', 'MBA chat'), announcements(),
      ch('case-discussions', 'case-discussions', 'Break down cases together'),
      ch('interview-prep', 'interview-prep', 'GD/PI, mock interviews, experiences'),
      ch('resources', 'resources', 'Books, frameworks and links'),
      voice(),
    ],
    rules: BASE_RULES,
  },
  {
    slug: 'skill-zone', name: 'Skill Zone', type: 'career', template: 'career', accent: 'emerald', icon: 'sparkles',
    tagline: 'Courses, mentorship, projects, jobs and internships.',
    description: 'Learn together: courses and resources, mentorship, project collaboration, and job and internship posts.',
    channels: [
      ch('general', 'general', 'Skill-building chat'), announcements(),
      ch('courses', 'courses', 'Courses and resources worth your time'),
      ch('mentorship', 'mentorship', 'Find or offer mentorship'),
      ch('projects', 'projects', 'Project collaboration'),
      ch('jobs-internships', 'jobs-internships', 'Openings, referrals and internships'),
      voice(),
    ],
    rules: BASE_RULES,
  },
  {
    slug: 'gorakhpur-city', name: 'Gorakhpur City', type: 'city', template: 'city', accent: 'amber', icon: 'map-pin', city: 'Gorakhpur',
    tagline: 'Students in Gorakhpur: events, PGs, local help.',
    description: 'Local events, room and PG listings, buy-and-sell talk and local help for students in Gorakhpur.',
    channels: [
      ch('general', 'general', 'Gorakhpur student chat'), announcements(),
      ch('events', 'events', 'What\'s on in the city'),
      ch('rooms-pg', 'rooms-pg', 'Rooms, PGs and flatmates'),
      ch('local-help', 'local-help', 'Directions, doctors, documents, anything local'),
      voice(),
    ],
    rules: BASE_RULES,
  },
  {
    slug: 'gorakhpur-university', name: 'Gorakhpur University', type: 'university', template: 'university', accent: 'rose', icon: 'graduation-cap',
    institution: 'Gorakhpur University', city: 'Gorakhpur',
    tagline: 'Gorakhpur University students: notes, notices and campus talk.',
    description: 'Notes, previous-year papers, notices and club talk for Gorakhpur University students. Anyone can join.',
    channels: [
      ch('general', 'general', 'GU student chat'), announcements(),
      ch('notes', 'notes', 'Share and request notes'),
      ch('pyq', 'previous-year-papers', 'Previous-year question papers'),
      ch('notices', 'notices', 'Official notices and deadlines', { type: 'announcement' }),
      ch('clubs', 'clubs', 'Clubs and societies'),
      voice(),
    ],
    rules: BASE_RULES,
  },
];

const BADGES = [
  { slug: 'verified-student', name: 'Verified student', description: 'Verified a college email or was approved by an admin', icon: 'badge-check' },
  { slug: 'early-member', name: 'Early member', description: 'Joined Unicycle before the community launch', icon: 'sunrise' },
  { slug: 'first-post', name: 'First post', description: 'Published a first community post', icon: 'pen-line' },
  { slug: 'helpful', name: 'Helpful', description: 'Earned 50 comment karma', icon: 'heart-handshake' },
  { slug: 'top-contributor', name: 'Top contributor', description: 'Earned 250 total karma', icon: 'trophy' },
  { slug: 'trusted-seller', name: 'Trusted seller', description: 'Listed 5 or more marketplace items', icon: 'shield-check' },
];

const flairsFor = (c) => c.flairs || COMMON_FLAIRS;

module.exports = { COMMUNITIES, COMMON_FLAIRS, BADGES, flairsFor };
