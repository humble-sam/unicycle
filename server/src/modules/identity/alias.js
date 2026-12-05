/**
 * Pure alias generation (no database): word lists, the HMAC helper and makeAlias(userId, attempt).
 * Shared by modules/identity and migration 013 (which must not open the app's connection pool).
 */
const crypto = require('crypto');

const ADJECTIVES = ['Calm', 'Brave', 'Swift', 'Quiet', 'Bright', 'Clever', 'Gentle', 'Lucky', 'Mellow', 'Nimble', 'Proud', 'Sunny',
  'Witty', 'Bold', 'Cosmic', 'Daring', 'Eager', 'Fuzzy', 'Golden', 'Happy', 'Jolly', 'Kind', 'Lively', 'Misty', 'Noble', 'Polite',
  'Rapid', 'Silent', 'Tidy', 'Urban', 'Vivid', 'Wild', 'Zesty', 'Breezy', 'Chill', 'Dreamy', 'Frosty', 'Grand', 'Humble', 'Icy',
  'Jazzy', 'Keen', 'Loyal', 'Mighty', 'Neat', 'Opal', 'Plucky', 'Quick', 'Rustic', 'Sly', 'Tiny', 'Upbeat', 'Velvet', 'Warm',
  'Young', 'Zippy', 'Amber', 'Azure', 'Crimson', 'Indigo', 'Jade', 'Coral', 'Scarlet', 'Silver'];
const ANIMALS = ['Otter', 'Fox', 'Panda', 'Falcon', 'Tiger', 'Koala', 'Lynx', 'Heron', 'Bison', 'Gecko', 'Owl', 'Raven', 'Seal',
  'Wolf', 'Yak', 'Zebra', 'Badger', 'Camel', 'Dolphin', 'Eagle', 'Ferret', 'Gazelle', 'Hippo', 'Ibis', 'Jaguar', 'Kiwi', 'Lemur',
  'Moose', 'Newt', 'Okapi', 'Parrot', 'Quokka', 'Rabbit', 'Sparrow', 'Toucan', 'Urchin', 'Viper', 'Walrus', 'Bear', 'Crane',
  'Duck', 'Elk', 'Finch', 'Goat', 'Hawk', 'Iguana', 'Jay', 'Kestrel', 'Llama', 'Mongoose', 'Narwhal', 'Orca', 'Puffin', 'Robin',
  'Swan', 'Turtle', 'Vulture', 'Wombat', 'Peacock', 'Squirrel', 'Cobra', 'Mantis', 'Pelican', 'Stork'];

const secret = () => process.env.ALIAS_SECRET
  || crypto.createHash('sha256').update(`alias:${process.env.JWT_SECRET || 'dev'}`).digest('hex');

const hmac = (data) => crypto.createHmac('sha256', secret()).update(data).digest();

// Words screened for offensive or awkward combinations (animals and neutral adjectives only).
function makeAlias(userId, attempt) {
  const h = hmac(`user-alias|${userId}|${attempt}`);
  const adj = ADJECTIVES[h.readUInt16BE(0) % ADJECTIVES.length];
  const animal = ANIMALS[h.readUInt16BE(2) % ANIMALS.length];
  const num = 1000 + (h.readUInt32BE(4) % 9000);
  return `${adj}_${animal}_${num}`;
}

module.exports = { ADJECTIVES, ANIMALS, secret, hmac, makeAlias };
