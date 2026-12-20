import type { DialoguePack } from './en';

export const HINGLISH_DIALOGUES: DialoguePack = {
  introNoName: [
    { text: 'Hey! Rishify me swagat hai.', emotion: 'wave' },
    { text: 'Tumhe kya bulaun?', emotion: 'talk', input: { key: 'displayName', max: 24 } },
    { text: 'Hello, {name}!', emotion: 'wave' },
    { text: 'Main Rishi hun, is app ka creator. Rishify me tumhara swagat hai.', emotion: 'talk' },
    { text: 'Aaram se explore karo. Yahan sab kuch tumhare hisaab se badal sakta hai.', emotion: 'talk' },
    {
      text: 'Chhota sa tour chahiye?',
      emotion: 'idle',
      choices: [
        { label: 'Dikhao', action: 'startTour' },
        { label: 'Main khud dekh leta hun', action: 'dismiss' },
      ],
    },
  ],
  introWithName: [
    { text: 'Hello, {name}!', emotion: 'wave' },
    { text: 'Main Rishi hun, is app ka creator. Rishify me tumhara swagat hai.', emotion: 'talk' },
    { text: 'Aaram se explore karo. Yahan sab kuch tumhare hisaab se badal sakta hai.', emotion: 'talk' },
    {
      text: 'Chhota sa tour chahiye?',
      emotion: 'idle',
      choices: [
        { label: 'Dikhao', action: 'startTour' },
        { label: 'Main khud dekh leta hun', action: 'dismiss' },
      ],
    },
  ],
  tour: [
    { text: 'Ye Search hai. Songs, videos, albums — bas type karo.', emotion: 'talk', target: 'nav-search' },
    { text: 'Library me tumhari playlists, favourites aur downloads rehte hain.', emotion: 'talk', target: 'nav-library' },
    { text: 'Look badalna hai? Theme Studio me colours, fonts sab mil jayega.', emotion: 'success', target: 'theme-studio' },
    { text: 'Settings se sab customize kar sakte ho — mujhe bhi.', emotion: 'talk', target: 'nav-settings' },
    { text: 'Bas itna hi tour tha. Play dabao, main side me chill karunga.', emotion: 'wave' },
  ],
  exploreEnd: 'Badiya. Jab zaroorat ho tap kar dena.',
  hideLine: 'Theek hai! Settings me milunga.',
  restoreLine: 'Wapas aa gaya! Miss kiya kya?',
  wakeLine: 'Oh, aa gaye. Kuch play karo toh main properly uth jaun.',
  pokeReplies: [
    'Haanji?',
    'Arey gudgudi hoti hai.',
    'Kuch chahiye kya, {name}?',
    'Okay okay, jag gaya.',
    'Itna poke karoge toh creator ko bata dunga. Oh, woh toh main hi hun.',
    'Bada maza aa raha hai na?',
  ],
  pokeAsleep: 'Bas paanch minute aur...',
  greetings: {
    morning: [
      'Good morning, {name}. Fresh playlist chalayein?',
      'Subah ho gayi, {name}. Pehle chai, phir music.',
    ],
    afternoon: [
      'Good afternoon, {name}. Focus mix chahiye?',
      'Hey {name}, dopahar ki neend bhagani hai?',
    ],
    evening: [
      'Good evening, {name}. Chill karne ka time.',
      'Shaam ho gayi, {name}. Aaj kya mood hai?',
    ],
    lateNight: [
      'Abhi tak jaag rahe ho, {name}? Sleep timer ek tap door hai.',
      'Late-night vibes. Mera favourite time.',
    ],
  },
  themeChanged: {
    AMOLED: 'Pure black. Battery khush ho gayi.',
    Cozy: 'Lamps on. Thodi der yahin rukte hain.',
    Sakura: 'Hanami vibes. Pyara choice.',
    Pixel: 'Player one ready. Press start.',
    'Game Boy': 'Char shades ki nostalgia.',
    Hacker: 'Access granted. Welcome back, {name}.',
    Aurora: 'Artwork ko glow karne do.',
    Custom: 'Apni khud ki theme. Sahi lag raha hai.',
  },
  events: {
    playlistSaved: ['Nayi playlist. Naam accha hai.', 'Save ho gaya. Library mast lag rahi hai.'],
    playlistImported: 'YouTube se {count} gaane aa gaye. Ab sab tumhara hai.',
    downloadComplete: ['Offline save ho gaya. Network gaya toh bhi chalega.'],
    downloadError: ['Download fail ho gaya. Storage check karke phir try karo.'],
    trackUnavailable: ['Ye track unavailable hai. Agla chala raha hun.'],
    firstFavorite: 'Favourites me add ho gaya. Taste badiya hai.',
    themeSaved: 'Mast lag raha hai. Save kar diya.',
    photoApplied: 'Acchi photo hai! Laga di.',
    photoRejected: 'Ye file nahi chalegi. 10 MB ke andar PNG/JPEG/WebP try karo.',
    eqUsed: 'Equalizer on. Bass sambhal ke.',
    sleepTimerSet: 'Sleep timer set. Main dheere se fade kar dunga.',
    sleepTimerDone: 'Goodnight, {name}.',
    online: 'Wapas online. Sab available hai.',
    offline: 'Offline ho gaye. Downloads abhi bhi chalenge.',
  },
  tips: [
    'Tip: Space dabake play ya pause karo.',
    'Tip: Ctrl + K se command palette khulta hai.',
    'Tip: mujhe kahin bhi drag kar sakte ho.',
    'Fun fact: yahan zero ads hain. Maine check kiya hai.',
    'Main vibes aur IndexedDB pe chalta hun.',
  ],
};
