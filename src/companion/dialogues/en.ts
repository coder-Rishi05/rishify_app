import type { CompanionEmotion } from '../manifest';

export interface DialogueChoice {
  label: string;
  action: 'startTour' | 'dismiss' | 'next';
}

export interface DialoguePage {
  text: string;
  emotion?: CompanionEmotion;
  input?: { key: 'displayName'; max: number };
  choices?: DialogueChoice[];
  target?: string;
}

export interface DialoguePack {
  introWithName: DialoguePage[];
  introNoName: DialoguePage[];
  tour: DialoguePage[];
  exploreEnd: string;
  hideLine: string;
  restoreLine: string;
  wakeLine: string;
  pokeReplies: string[];
  pokeAsleep: string;
  greetings: {
    morning: string[];
    afternoon: string[];
    evening: string[];
    lateNight: string[];
  };
  themeChanged: Record<string, string>;
  events: {
    playlistSaved: string[];
    playlistImported: string;
    downloadComplete: string[];
    downloadError: string[];
    trackUnavailable: string[];
    firstFavorite: string;
    themeSaved: string;
    photoApplied: string;
    photoRejected: string;
    eqUsed: string;
    sleepTimerSet: string;
    sleepTimerDone: string;
    online: string;
    offline: string;
  };
  tips: string[];
}

export const EN_DIALOGUES: DialoguePack = {
  introNoName: [
    { text: 'Hey there! Welcome to Rishify.', emotion: 'wave' },
    { text: 'What should I call you?', emotion: 'talk', input: { key: 'displayName', max: 24 } },
    { text: 'Hello, {name}!', emotion: 'wave' },
    { text: "I'm Rishi, the creator of this app.", emotion: 'talk' },
    { text: 'Feel free to explore. Everything here is yours to customize.', emotion: 'talk' },
    {
      text: 'Want a quick tour?',
      emotion: 'idle',
      choices: [
        { label: 'Show me around', action: 'startTour' },
        { label: "I'll explore myself", action: 'dismiss' },
      ],
    },
  ],
  introWithName: [
    { text: 'Hello, {name}!', emotion: 'wave' },
    { text: "I'm Rishi, the creator of this app.", emotion: 'talk' },
    { text: 'Feel free to explore. Everything here is yours to customize.', emotion: 'talk' },
    {
      text: 'Want a quick tour?',
      emotion: 'idle',
      choices: [
        { label: 'Show me around', action: 'startTour' },
        { label: "I'll explore myself", action: 'dismiss' },
      ],
    },
  ],
  tour: [
    { text: 'This is Search. Songs, videos, albums, artists. Just type.', emotion: 'talk', target: 'nav-search' },
    { text: 'Library keeps your playlists, favourites and downloads.', emotion: 'talk', target: 'nav-library' },
    { text: 'Want a different look? Theme Studio changes colours, fonts and surfaces.', emotion: 'success', target: 'theme-studio' },
    { text: 'Settings lets you customize themes, audio, backups, and me.', emotion: 'talk', target: 'nav-settings' },
    { text: "That's the tour. Press play and I'll stay out of your way.", emotion: 'wave' },
  ],
  exploreEnd: 'Cool. Tap me anytime if you need me.',
  hideLine: "Okay! I'll be in Settings if you need me.",
  restoreLine: "I'm back! Did you miss me?",
  wakeLine: "Oh, you're back. Play something and I'll wake up properly.",
  pokeReplies: [
    'Hm? Yes?',
    'Hey, that tickles.',
    'Need something, {name}?',
    'Okay, okay, I am awake.',
    "Keep poking and I'll tell the creator. Oh wait, that's me.",
    'You really like this, don’t you?',
  ],
  pokeAsleep: 'Five more minutes...',
  greetings: {
    morning: [
      'Good morning, {name}. Ready for a fresh playlist?',
      'Morning, {name}. Coffee first, then music.',
    ],
    afternoon: [
      'Good afternoon, {name}. Need a focus mix?',
      'Hey {name}, afternoon slump? I know a fix.',
    ],
    evening: [
      'Good evening, {name}. Time to unwind.',
      "Evening, {name}. What's the mood tonight?",
    ],
    lateNight: [
      'Still up, {name}? The sleep timer is one tap away.',
      'Late-night listening. My favourite kind.',
    ],
  },
  themeChanged: {
    Signature: 'Signature. Classic Rishify.',
    Daylight: 'Lights on. Mind your eyes, {name}.',
    AMOLED: 'Pure black. Your battery says thanks.',
    Cozy: "Lamps on. Let's stay in a while.",
    Sakura: 'Hanami season. Lovely pick.',
    Pixel: 'Player one ready. Press start.',
    'Game Boy': 'Four shades of nostalgia.',
    Hacker: 'Access granted. Welcome back, {name}.',
    Aurora: 'Let the artwork do the glowing.',
    Custom: 'Your own theme. I like it.',
  },
  events: {
    playlistSaved: ['New playlist. Nice name.', 'Saved. Your library just got better.'],
    playlistImported: 'Imported {count} tracks from YouTube. All yours now.',
    downloadComplete: ['Saved offline. Tunnel-proof.', 'Downloaded. Works with zero bars.'],
    downloadError: ['That download failed. Check your storage and try again.'],
    trackUnavailable: ["That one's unavailable. Skipping ahead."],
    firstFavorite: 'Saved to favourites. Good taste so far.',
    themeSaved: 'Looks great. Saved.',
    photoApplied: 'Nice photo! Applied.',
    photoRejected: "I can't use that file. Try a PNG, JPEG or WebP under 10 MB.",
    eqUsed: 'Equalizer on. Careful with the bass.',
    sleepTimerSet: "Sleep timer set. I'll fade it out for you.",
    sleepTimerDone: 'Goodnight, {name}.',
    online: "Back online. Everything's available again.",
    offline: "You're offline. Your downloads still play.",
  },
  tips: [
    'Tip: press Space to play or pause.',
    'Tip: press Ctrl or Cmd + K to open the command palette.',
    'Tip: press M to mute.',
    'Tip: you can drag me anywhere.',
    'Fun fact: zero ads in this app. I checked.',
    'I run on vibes and IndexedDB.',
  ],
};
