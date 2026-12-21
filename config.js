// constipation-survey configuration.
// Edit this file only; index.html / app.js / bts.js render everything from here.

window.SURVEY_CONFIG = {
  // Apps Script Web app URL ending in /exec (Deploy → Web app, Who has access: Anyone).
  // Leave blank while no endpoint is configured: the survey then shows an
  // "unavailable" notice, disables its inputs and Submit, and collects or saves nothing.
  SCRIPT_URL: "https://script.google.com/macros/s/AKfycbxxKSgc7W3kTlXvRG082q5ONWfgiaHbyHs24uXcWUxJIVY5ONqdnZZPoAaAVLakUW0eRA/exec",

  // ---------------------------------------------------------------------------
  // Step 1 — Preface video (shown before the main film).
  //   type: "youtube" → src is a YouTube video ID or URL
  //                     (ID, watch?v=, youtu.be/, /embed/, /shorts/)
  //   type: "video"   → src is a local file (e.g. "assets/preface.mp4",
  //                     put it in site/assets/) or an https:// MP4/WebM URL
  //   Leave src blank to show the placeholder until the video is ready.
  // ---------------------------------------------------------------------------
  PREFACE: {
    type: "youtube",
    src: "",
    title: "Before the film",
    intro: "Watch the preface, then continue to the film.",
    nextLabel: "Continue to the film",
    placeholder: "Preface video coming soon.",
    showYouTubeLink: true,
  },

  // ---------------------------------------------------------------------------
  // Step 2 — Main film: CONSTIPATION on YouTube.
  //   src: YouTube video ID or URL. Blank shows the placeholder.
  //
  //   YouTube visibility matters for embeds:
  //   - Unlisted: embeds cleanly on GitHub Pages for anyone with the page link.
  //   - Private:  standard embeds are blocked for anyone not invited (and for
  //               signed-out viewers); they see "Video unavailable".
  //   - Public:   embeds fine.
  //   Recommendation: set the film to Unlisted.
  //   showYouTubeLink shows a "Watch on YouTube" link under the player, which
  //   helps if the film stays Private (invited viewers can still open it) or if
  //   an embed is blocked (e.g. embedding disabled on the video).
  // ---------------------------------------------------------------------------
  FILM: {
    type: "youtube",
    src: "",
    title: "CONSTIPATION",
    intro: "Watch the film, then continue to the survey.",
    nextLabel: "Continue to the survey",
    backLabel: "Back",
    placeholder: "Film coming soon.",
    showYouTubeLink: true,
  },

  // ---------------------------------------------------------------------------
  // Step 3 — Post-watch survey. Add / edit / reorder / remove questions here.
  //   id:        stable key, lowercase letters/digits/underscore, starts with a
  //              letter, max 40 chars. Becomes the Google Sheet column header.
  //              Renaming an id starts a new column; old column keeps old data.
  //              Reserved: timestamp, answers_json, page_url, user_agent.
  //   type:      "text" | "textarea" | "scale" | "choice"
  //   label:     question text
  //   required:  true/false (default false)
  //   maxLength: text/textarea only (default 200 text, 2000 textarea; hard cap 2000)
  //   placeholder: text/textarea only
  //   min/max/minLabel/maxLabel: scale only (integers, 2–11 points)
  //   options:   choice only, array of strings
  // ---------------------------------------------------------------------------
  SURVEY: {
    title: "Survey",
    intro: "Tell me what you thought. Only the rating is required.",
    submitLabel: "Submit",
    backLabel: "Back",
    questions: [
      {
        id: "name",
        type: "text",
        label: "Name (optional)",
        required: false,
        maxLength: 120,
      },
      {
        id: "rating",
        type: "scale",
        label: "Overall, how would you rate the film?",
        required: true,
        min: 1,
        max: 5,
        minLabel: "Not for me",
        maxLabel: "Loved it",
      },
      {
        id: "pacing",
        type: "choice",
        label: "How did the pacing and clarity feel?",
        required: false,
        options: [
          "Too slow / hard to follow",
          "A bit slow or unclear",
          "Just right",
          "A bit rushed",
          "Too fast / confusing",
        ],
      },
      {
        id: "memorable_moments",
        type: "textarea",
        label: "Quick! List scenes, lines, moments that pop in your head, any laughs after watching CONSTIPATION?",
        required: false,
        maxLength: 1000,
      },
      {
        id: "craft_notes",
        type: "textarea",
        label: "Any notes on story, pacing, sound, visuals, acting in CONSTIPATION? If you saw this as a stranger, what would be your opinion/description of CONSTIPATION?",
        required: false,
        maxLength: 1000,
      },
      {
        id: "changes_suggestions",
        type: "textarea",
        label: "If you could change a thing(s) in CONSTIPATION, what would it be? Any suggestions on CONSTIPATION?",
        required: false,
        maxLength: 1000,
        placeholder: "Anything that felt off, confusing, or could be better.",
      },
      {
        id: "future_fff",
        type: "textarea",
        label: "What\u2019s some things you\u2019d like to see more of in the future from FUNNY FICTION FILMS? Any interest in participating?",
        required: false,
        maxLength: 1000,
      },
      {
        id: "watch_to_end",
        type: "choice",
        label: "Would you watch this short all the way to the end if it was on social media / YouTube?",
        required: false,
        options: [
          "Yes, all the way to the end",
          "Maybe \u2014 depends on my mood",
          "Probably not",
          "No, I\u2019d scroll past",
        ],
      },
      {
        id: "feedback",
        type: "textarea",
        label: "Assume you watched this as a stranger\u2019s film short \u2014 any other feedback?",
        required: false,
        maxLength: 1000,
      },
    ],
  },

  // ---------------------------------------------------------------------------
  // BTS reward — separate hidden page shown after the survey is submitted.
  //
  //   After a successful submit, the site stores an unlock
  //   flag in sessionStorage and redirects to the hidden BTS page (pagePath).
  //   Opening that page directly without submitting shows a locked state.
  //
  //   pagePath: relative path of the hidden BTS page inside site/ (default "bts.html").
  //             Must be a relative path: no scheme (https:, javascript:, ...),
  //             no "//", no leading "/", no "..". Invalid values fall back to "bts.html".
  //   type:     "auto" (default) → a YouTube URL is embedded (youtube-nocookie player +
  //                                "Watch on YouTube" link); any other https:// URL
  //                                (Vimeo, Drive, ...) is shown as a link button.
  //             "youtube"        → treat url as a YouTube video (ID or URL).
  //             "video"          → play url as <video>: local file in site/
  //                                (e.g. "assets/bts.mp4") or an https:// MP4/WebM URL.
  //   url:      BTS video link. Blank → placeholder state (placeholderNote), no link/player.
  //             Must be a full https:// URL (except a bare YouTube ID when type is
  //             "youtube", or a local relative path when type is "video").
  //             http://, javascript:, and other values are rejected → placeholder.
  //   eyebrow / heading / body: copy above the video.
  //   ctaLabel: link button text (non-YouTube links).
  //   youtubeLinkLabel: text of the "Watch on YouTube" link under a YouTube embed.
  //   placeholderNote: text shown in place of the video while url is blank/invalid.
  //   lockedHeading / lockedMessage / lockedBackLabel: copy of the locked state shown
  //             when the BTS page is opened without submitting the survey.
  //
  //   Note: config.js and bts.js are public static files, so a set url can be read
  //   from the source by anyone who looks. The gate hides the page, not the source.
  //   For a link that is not in the public source: leave url blank here (keep type
  //   "auto" or "youtube") and set the Apps Script Script Property BTS_URL instead.
  //   The server returns it only after a successful live submission; it is passed to
  //   the BTS page via sessionStorage (never in the URL) and overrides url below.
  // ---------------------------------------------------------------------------
  BTS: {
    pagePath: "bts.html",
    type: "auto",
    url: "",
    eyebrow: "Unlocked",
    heading: "Behind the scenes",
    body: "Thanks for watching and sharing your thoughts. Here is the behind-the-scenes video.",
    ctaLabel: "Watch the BTS video",
    youtubeLinkLabel: "Watch on YouTube",
    placeholderNote: "Behind-the-scenes video coming soon.",
    lockedHeading: "Locked",
    lockedMessage: "Complete the survey to unlock the behind-the-scenes video.",
    lockedBackLabel: "Go to the survey",
  },

  // Confirmation screen after submit.
  CONFIRMATION: {
    kicker: "Survey received",
    title: "Thank you",
    message: "Your response was recorded.",
  },
};
