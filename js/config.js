// ─────────────────────────────────────────────────────────────
// Playverse configuration — the ONLY file you edit to deploy.
// Replace every "YOUR_..." value (see README).
//
// • The Firebase browser config is NOT a secret. Security comes from
//   Anonymous Auth + assets/firebase/database.rules.json.
// • NEVER put the Cloudinary API key/secret here. They live ONLY in
//   Google Apps Script → Project Settings → Script Properties.
// • Any service left as "YOUR_..." is treated as "not configured" and
//   the related feature is disabled gracefully.
// ─────────────────────────────────────────────────────────────
export const CONFIG = {
  firebase: {
    apiKey: "AIzaSyCw3x5PvQ-K0XiD1s9nJcMhfzlS8MfwHFU",
    authDomain: "games-fd5b8.firebaseapp.com",
    databaseURL: "https://games-fd5b8-default-rtdb.asia-southeast1.firebasedatabase.app/",
    projectId: "games-fd5b8",
    appId: "1:475064457609:web:26587a1baa56bdec952958"
  },

  cloudinary: {
    cloudName: "dadtqawh5",
    uploadPreset: "playroom_avatars",
    rootFolder: "Playverse Games"          // photos go to Playverse/rooms/<ROOM>/...
  },

  appsScript: {
    cleanupEndpoint: "https://script.google.com/macros/s/AKfycbwCHQ1ayb9oQFH-8DC4LEYKJtFgZkwBBATZynaZ6eowf466ywdtcztNFVpEIhHtPqCtlA/exec"
  },

  // Google Sheets → File → Share → Publish to web → (tab) → CSV
  sheets: {
    mostLikely:     "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=976888082&single=true&output=csv",
    wheelTasks:     "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=245271780&single=true&output=csv",
    movieEmoji:     "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=1496607246&single=true&output=csv",
    movieClues:     "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=1686527818&single=true&output=csv",
    movieRapidFire: "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=245105146&single=true&output=csv",
    truthDare:      "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=560867992&single=true&output=csv",
    guessFriend:    "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=1509789530&single=true&output=csv",
    thisOrThat:     "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=697041295&single=true&output=csv",
    impostorWords:  "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=677309554&single=true&output=csv",
    roastCompliment:"https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=1179866518&single=true&output=csv",
    funnyPrompts:   "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=1384485364&single=true&output=csv",
    neverHaveIEver: "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=988739854&single=true&output=csv",
    captionThis:    "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=462247842&single=true&output=csv",
    drawWords:      "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=1722731855&single=true&output=csv",
    kbcQuestions:   "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=1121419642&single=true&output=csv",
    storyIdeas:     "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=799867132&single=true&output=csv",
    auctionPeople:  "https://docs.google.com/spreadsheets/d/e/2PACX-1vSTBiG3LAxiETR-cuUOchWvsHm_JdQk7rFjwBMfq_668MK1GVLMbLgY18tJnaFwvES7teNg4N6rtM1A/pub?gid=785922238&single=true&output=csv"
  },

  // Optional: force the base URL used in invite links,
  // e.g. "https://your-username.github.io/Playverse/". Leave "" to auto-detect.
  appUrl: "",

  // Practical limits that keep usage inside free tiers.
  limits: {
    maxPlayers: 12,
    minPlayers: 2,
    maxRounds: 30,
    maxHistory: 20,              // history entries kept per room
    roomTTLHours: 24,            // rooms idle longer than this are treated as expired
    hostGraceMs: 35000,          // host offline this long → another player takes over
    playerRemoveMs: 5 * 60000,   // players offline this long are removed by the host
    heartbeatMs: 5 * 60000,      // host refreshes lastActivityAt this often
    reactionCooldownMs: 1500,
    maxRoomsPerHour: 6,          // per browser, client-side
    photoMaxBytes: 2 * 1024 * 1024,
    photoSize: 400
  }
};

export const isSet = v => typeof v === 'string' && v.trim() !== '' && !v.trim().startsWith('YOUR_');

export const FEATURES = Object.freeze({
  firebase: isSet(CONFIG.firebase.apiKey) && isSet(CONFIG.firebase.databaseURL) && isSet(CONFIG.firebase.projectId),
  cloudinary: isSet(CONFIG.cloudinary.cloudName) && isSet(CONFIG.cloudinary.uploadPreset),
  cleanup: isSet(CONFIG.appsScript.cleanupEndpoint)
});
