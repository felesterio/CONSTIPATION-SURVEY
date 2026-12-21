(function () {
  "use strict";

  const cfg = window.SURVEY_CONFIG || {};
  const bts = cfg.BTS || {};
  const confirmation = cfg.CONFIRMATION || {};

  const UNLOCK_KEY = "constipation-survey:bts-unlock:v3";
  // Ignore unlock flags older than this (guards against stale tabs).
  const UNLOCK_MAX_AGE_MS = 24 * 60 * 60 * 1000;

  const lockedPanel = document.getElementById("bts-locked");
  const unlockedPanel = document.getElementById("bts-unlocked");
  const reward = document.getElementById("bts-reward");

  // ---------- helpers ----------

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function setText(id, value) {
    const node = document.getElementById(id);
    if (node) node.textContent = value == null ? "" : String(value);
  }

  function safeHttpsLink(value) {
    const s = String(value == null ? "" : value).trim();
    if (!s || s.length > 2000) return "";
    let url;
    try {
      url = new URL(s);
    } catch (e) {
      return "";
    }
    if (url.protocol !== "https:" || !url.hostname) return "";
    return url.href;
  }

  function youtubeId(src) {
    src = String(src || "").trim();
    if (!src) return "";
    if (/^[A-Za-z0-9_-]{11}$/.test(src)) return src;
    let url;
    try {
      url = new URL(src);
    } catch (e) {
      return "";
    }
    if (url.protocol !== "https:") return "";
    if (!/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/i.test(url.hostname)) return "";
    let id = "";
    if (/youtu\.be$/i.test(url.hostname)) {
      id = url.pathname.split("/")[1] || "";
    } else if (url.searchParams.get("v")) {
      id = url.searchParams.get("v");
    } else {
      const m = url.pathname.match(/\/(?:embed|shorts|live|v)\/([^/?#]+)/);
      if (m) id = m[1];
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : "";
  }

  // https:// URL, or a relative path inside site/ (no scheme, no "//", no "..").
  function safeVideoSrc(src) {
    src = String(src || "").trim();
    if (!src) return "";
    if (/^https:\/\//i.test(src)) return safeHttpsLink(src);
    if (/^[A-Za-z0-9._~\/-]+$/.test(src) && !/^\/\//.test(src) && src.indexOf("..") === -1) {
      return src;
    }
    return "";
  }

  function readUnlock() {
    let raw = null;
    try {
      raw = window.sessionStorage.getItem(UNLOCK_KEY);
    } catch (e) {
      return null;
    }
    if (!raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!data || data.unlocked !== true || data.dryRun !== false) return null;
    const at = Number(data.submittedAt);
    const age = Date.now() - at;
    if (!Number.isFinite(at) || age < 0 || age >= UNLOCK_MAX_AGE_MS) return null;
    return {
      dryRun: data.dryRun === true,
      btsUrl: typeof data.btsUrl === "string" ? data.btsUrl : "",
    };
  }

  // ---------- rendering ----------

  function renderYouTube(id) {
    const box = el("div", "media bts-media");
    const iframe = document.createElement("iframe");
    iframe.src =
      "https://www.youtube-nocookie.com/embed/" + id + "?rel=0&modestbranding=1&playsinline=1";
    iframe.title = String(bts.heading || "Behind the scenes");
    iframe.loading = "lazy";
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.allow =
      "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
    iframe.allowFullscreen = true;
    box.appendChild(iframe);
    reward.appendChild(box);

    const note = el("p", "meta media-note");
    const link = el("a", "", bts.youtubeLinkLabel || "Watch on YouTube");
    link.href = "https://www.youtube.com/watch?v=" + id;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    note.appendChild(link);
    reward.appendChild(note);
  }

  function renderVideo(src) {
    const box = el("div", "media bts-media");
    const video = document.createElement("video");
    video.controls = true;
    video.preload = "metadata";
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.src = src;
    video.setAttribute("aria-label", String(bts.heading || "Behind the scenes"));
    box.appendChild(video);
    reward.appendChild(box);
  }

  function renderLink(href) {
    const link = el("a", "btn bts-link", bts.ctaLabel || "Watch the BTS video");
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    reward.appendChild(link);
  }

  function renderPlaceholder() {
    const ph = el(
      "p",
      "bts-placeholder",
      bts.placeholderNote || "Behind-the-scenes video coming soon."
    );
    ph.setAttribute("aria-disabled", "true");
    reward.appendChild(ph);
  }

  function renderReward(serverBtsUrl) {
    clear(reward);
    reward.appendChild(el("p", "bts-eyebrow", bts.eyebrow || "Unlocked"));
    const heading = el("h2", "bts-heading", bts.heading || "Behind the scenes");
    heading.id = "bts-heading";
    reward.appendChild(heading);
    reward.setAttribute("aria-labelledby", "bts-heading");
    if (bts.body) reward.appendChild(el("p", "bts-body", bts.body));

    const type = String(bts.type || "auto").toLowerCase();
    const configUrl = String(bts.url || "").trim();
    // Server-returned link (Script Property BTS_URL, passed via sessionStorage) wins; then config.js.
    const serverUrl = safeHttpsLink(serverBtsUrl);

    if (type === "video" && !serverUrl) {
      const src = safeVideoSrc(configUrl);
      if (src) renderVideo(src);
      else {
        if (configUrl) console.warn("BTS config: url is not a valid video source; showing placeholder.");
        renderPlaceholder();
      }
      return;
    }

    const candidate = serverUrl || configUrl;
    if (!candidate) {
      renderPlaceholder();
      return;
    }

    if (type !== "video") {
      // Bare YouTube IDs are accepted only when type is explicitly "youtube".
      const id =
        type === "youtube" || /^https:\/\//i.test(candidate) ? youtubeId(candidate) : "";
      if (id) {
        renderYouTube(id);
        return;
      }
      if (type === "youtube") {
        console.warn("BTS: value is not a valid YouTube video; showing placeholder.");
        renderPlaceholder();
        return;
      }
    }

    const href = safeHttpsLink(candidate);
    if (href) {
      renderLink(href);
      return;
    }
    console.warn("BTS: value is not a valid https:// URL; showing placeholder.");
    renderPlaceholder();
  }

  function showLocked() {
    clear(reward);
    unlockedPanel.classList.add("hidden");
    lockedPanel.classList.remove("hidden");
    setText("locked-title", bts.lockedHeading || "Locked");
    setText("locked-message", bts.lockedMessage || "Complete the survey to unlock the behind-the-scenes video.");
    setText("locked-back", bts.lockedBackLabel || "Go to the survey");
    document.getElementById("locked-title").focus({ preventScroll: true });
  }

  function showUnlocked(unlock) {
    lockedPanel.classList.add("hidden");
    setText("done-kicker", confirmation.kicker || "Survey received");
    setText("done-title", confirmation.title || "Thank you");
    setText("done-message", confirmation.message || "Your response was recorded.");
    document.getElementById("dry-run-note").classList.toggle("hidden", !unlock.dryRun);
    renderReward(unlock.btsUrl);
    unlockedPanel.classList.remove("hidden");
    document.getElementById("done-title").focus({ preventScroll: true });
  }

  // ---------- init ----------

  const unlock = readUnlock();
  if (unlock) showUnlocked(unlock);
  else showLocked();
  window.scrollTo(0, 0);
})();
