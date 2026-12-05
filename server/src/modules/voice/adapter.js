/**
 * Provider-independent voice interface. The app only talks to this adapter; swapping providers means adding
 * an implementation with the same three methods.
 *
 *   isConfigured(): boolean
 *   info(): { provider, url }
 *   createJoinToken({ roomName, identity, name, canPublish }): Promise<string>
 *   removeParticipant({ roomName, identity }): Promise<void>   (best effort)
 *
 * LiveKit implementation: access tokens are standard HS256 JWTs signed with the API secret
 * (https://docs.livekit.io/home/get-started/authentication/), so no SDK dependency is needed.
 * Requires LIVEKIT_URL (wss://...), LIVEKIT_API_KEY, LIVEKIT_API_SECRET.
 */
const jwt = require('jsonwebtoken');

const livekit = {
  provider: 'livekit',
  isConfigured() {
    const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
    return Boolean(LIVEKIT_URL && LIVEKIT_API_KEY && LIVEKIT_API_SECRET);
  },
  info() {
    return { provider: 'livekit', url: process.env.LIVEKIT_URL };
  },
  async createJoinToken({ roomName, identity, name, canPublish = true }) {
    const now = Math.floor(Date.now() / 1000);
    return jwt.sign({
      iss: process.env.LIVEKIT_API_KEY,
      sub: identity,
      name,
      nbf: now - 10,
      exp: now + 60 * 60, // 1 hour
      video: {
        room: roomName,
        roomJoin: true,
        canPublish,
        canSubscribe: true,
        canPublishData: false,
        canPublishSources: ['microphone'], // voice only: no camera/screen share
      },
    }, process.env.LIVEKIT_API_SECRET, { algorithm: 'HS256' });
  },
  async removeParticipant() {
    // Token expiry + client disconnect handle cleanup; server-side kick requires the LiveKit RoomService API
    // and is not needed for the current feature set.
  },
};

const none = {
  provider: 'none',
  isConfigured: () => false,
  info: () => ({ provider: 'none', url: null }),
  async createJoinToken() { throw new Error('voice not configured'); },
  async removeParticipant() {},
};

const current = () => (livekit.isConfigured() ? livekit : none);

module.exports = { current };
