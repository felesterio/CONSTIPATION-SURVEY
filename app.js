(function () {
  "use strict";

  const cfg = window.SURVEY_CONFIG || {};
  const scriptUrl = String(cfg.SCRIPT_URL || "").trim().replace(/\/$/, "");
  const preface = cfg.PREFACE || {};
  const film = cfg.FILM || {};
  const survey = cfg.SURVEY || {};
  const confirmation = cfg.CONFIRMATION || {};
  const bts = cfg.BTS || {};

  const ABS_MAX = 2000;
  const MAX_QUESTIONS = 40;
  const ID_RE = /^[a-z][a-z0-9_]{0,39}$/;
  const RESERVED = ["timestamp", "answers_json", "page_url", "user_agent", "submission_id", "payload_hash"];
  const STEP_ORDER = ["preface", "film", "survey"];
  const STEP_LABELS = { preface: "Preface", film: "Film", survey: "Survey" };

  const panels = {
    preface: document.getElementById("step-preface"),
    film: document.getElementById("step-film"),
    survey: document.getElementById("step-survey"),
    done: document.getElementById("step-done"),
  };
  const form = document.getElementById("survey-form");
  const questionsEl = document.getElementById("survey-questions");
  const statusEl = document.getElementById("form-status");
  const submitBtn = document.getElementById("submit-btn");

  let current = "preface";
  let submitting = false;
  let redirecting = false;
  // Matches PAYLOAD_MAX in apps-script/Code.gs (serialized answers length).
  const PAYLOAD_MAX = 20000;
  const DEFAULT_SUBMIT_TIMEOUT_MS = 15000;
  const timeoutCfg = Number(cfg.SUBMIT_TIMEOUT_MS);
  const SUBMIT_TIMEOUT_MS =
    Number.isFinite(timeoutCfg) && timeoutCfg >= 500 && timeoutCfg <= 120000
      ? timeoutCfg
      : DEFAULT_SUBMIT_TIMEOUT_MS;
  const KEEP_ANSWERS = " Your answers are still here — please try again.";
  // Blank SCRIPT_URL: the survey is unavailable; nothing is collected or saved.
  const surveyAvailable = !!scriptUrl;
  const UNAVAILABLE_TEXT =
    "Survey submissions are currently unavailable — no submission endpoint is configured. Responses are not being collected or saved.";
  const TIMEOUT_TEXT =
    "Request timed out. Your submission may already have been received." + KEEP_ANSWERS;

  // Random per-draft submission id (kept in memory only; never stored or put in a URL).
  let submissionId = "";
  function newSubmissionId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === "function") {
        return window.crypto.randomUUID();
      }
    } catch (e) {}
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    let hex = "";
    bytes.forEach(function (b) {
      hex += (b < 16 ? "0" : "") + b.toString(16);
    });
    return hex;
  }

  // Only origin + pathname of the current http(s) page; query and fragment are dropped.
  function pageUrlForSubmit() {
    try {
      const u = new URL(window.location.href);
      if (u.protocol !== "http:" && u.protocol !== "https:") return "";
      return (u.origin + u.pathname).slice(0, 300);
    } catch (e) {
      return "";
    }
  }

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

  function sanitizePlain(s, max) {
    return String(s == null ? "" : s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .trim()
      .slice(0, max);
  }

  function setText(id, value) {
    const node = document.getElementById(id);
    if (node) node.textContent = value == null ? "" : String(value);
  }

  // ---------- steps ----------

  function buildIndicators() {
    document.querySelectorAll(".steps").forEach(function (list) {
      clear(list);
      const owner = list.closest(".step");
      const ownerStep = owner ? owner.getAttribute("data-step") : "";
      STEP_ORDER.forEach(function (name, i) {
        const li = el("li", "step-item");
        li.appendChild(el("span", "step-num", String(i + 1)));
        li.appendChild(el("span", "step-label", STEP_LABELS[name]));
        if (name === ownerStep) li.setAttribute("aria-current", "step");
        const idx = STEP_ORDER.indexOf(ownerStep);
        if (i < idx) li.classList.add("is-done");
        list.appendChild(li);
      });
    });
  }

  function stopMedia(panel) {
    panel.querySelectorAll("video").forEach(function (v) {
      try {
        v.pause();
      } catch (e) {}
    });
    panel.querySelectorAll("iframe").forEach(function (f) {
      // Reset src to stop playback when leaving the step.
      const src = f.getAttribute("src");
      if (src) f.setAttribute("src", src);
    });
  }

  function showStep(name, focus) {
    Object.keys(panels).forEach(function (key) {
      const panel = panels[key];
      if (key === name) {
        panel.classList.remove("hidden");
      } else {
        if (!panel.classList.contains("hidden")) stopMedia(panel);
        panel.classList.add("hidden");
      }
    });
    current = name;
    window.scrollTo(0, 0);
    if (focus !== false) {
      const heading = panels[name].querySelector("h1");
      if (heading) heading.focus({ preventScroll: true });
    }
  }

  // ---------- video ----------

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

  function safeVideoSrc(src) {
    src = String(src || "").trim();
    if (!src) return "";
    if (/^https:\/\//i.test(src)) return src;
    // Relative path inside site/ (no scheme, no protocol-relative, no parent dirs).
    if (/^[A-Za-z0-9._~\/-]+$/.test(src) && !/^\/\//.test(src) && src.indexOf("..") === -1) {
      return src;
    }
    return "";
  }

  function renderPlaceholder(box, text) {
    const ph = el("div", "media-placeholder");
    ph.appendChild(el("p", "media-placeholder-text", text || "Video coming soon."));
    box.appendChild(ph);
  }

  function renderMedia(prefix, spec) {
    const box = document.getElementById(prefix + "-media");
    const linkWrap = document.getElementById(prefix + "-link-wrap");
    const link = document.getElementById(prefix + "-link");
    clear(box);
    linkWrap.classList.add("hidden");

    setText(prefix + "-title", spec.title || "");
    setText(prefix + "-intro", spec.intro || "");
    document.getElementById(prefix + "-intro").classList.toggle("hidden", !spec.intro);

    const type = String(spec.type || "youtube").toLowerCase();
    const src = String(spec.src || "").trim();

    if (type === "video") {
      const safe = safeVideoSrc(src);
      if (!safe) {
        renderPlaceholder(box, spec.placeholder);
        return;
      }
      const video = document.createElement("video");
      video.controls = true;
      video.preload = "metadata";
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.src = safe;
      if (spec.title) video.setAttribute("aria-label", String(spec.title));
      box.appendChild(video);
      return;
    }

    // Default: YouTube
    const id = youtubeId(src);
    if (!id) {
      renderPlaceholder(box, spec.placeholder);
      return;
    }
    const iframe = document.createElement("iframe");
    iframe.src =
      "https://www.youtube-nocookie.com/embed/" + id + "?rel=0&modestbranding=1&playsinline=1";
    iframe.title = String(spec.title || "Video");
    iframe.loading = "lazy";
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.allow =
      "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
    iframe.allowFullscreen = true;
    box.appendChild(iframe);

    if (spec.showYouTubeLink !== false) {
      link.href = "https://www.youtube.com/watch?v=" + id;
      linkWrap.classList.remove("hidden");
    }
  }

  // ---------- survey ----------

  const questions = [];
  let contactConsent, contactInfo;

  function renderProjectContact(copy) {
    const group = el("div", "q");
    const label = el("label", "q-option");
    contactConsent = el("input");
    contactConsent.type = "checkbox";
    contactConsent.autocomplete = "off";
    label.append(contactConsent, el("span", "", copy.consent));
    const details = el("label", "q-label hidden", copy.label);
    contactInfo = el("input");
    contactInfo.type = "text";
    contactInfo.maxLength = 254;
    contactInfo.autocomplete = "off";
    details.appendChild(contactInfo);
    contactConsent.addEventListener("change", function () {
      details.classList.toggle("hidden", !contactConsent.checked);
      if (!contactConsent.checked) contactInfo.value = "";
    });
    group.append(label, details);
    questionsEl.appendChild(group);
  }

  function normalizeQuestions() {
    const list = Array.isArray(survey.questions) ? survey.questions : [];
    const seen = {};
    list.slice(0, MAX_QUESTIONS).forEach(function (q) {
      if (!q || typeof q !== "object") return;
      const id = String(q.id || "");
      if (!ID_RE.test(id) || RESERVED.indexOf(id) !== -1 || seen[id]) {
        console.warn("Survey config: skipping question with invalid/duplicate/reserved id:", id);
        return;
      }
      const type = ["text", "textarea", "scale", "choice"].indexOf(q.type) !== -1 ? q.type : "text";
      const item = {
        id: id,
        type: type,
        label: String(q.label || id),
        required: q.required === true,
        placeholder: q.placeholder ? String(q.placeholder) : "",
      };
      if (type === "text" || type === "textarea") {
        const def = type === "text" ? 200 : ABS_MAX;
        const max = Number(q.maxLength) > 0 ? Math.floor(Number(q.maxLength)) : def;
        item.maxLength = Math.min(max, ABS_MAX);
      } else if (type === "scale") {
        let min = Number.isInteger(Number(q.min)) ? Number(q.min) : 1;
        let max = Number.isInteger(Number(q.max)) ? Number(q.max) : 5;
        if (max <= min || max - min > 10) {
          min = 1;
          max = 5;
        }
        item.min = min;
        item.max = max;
        item.minLabel = q.minLabel ? String(q.minLabel) : "";
        item.maxLabel = q.maxLabel ? String(q.maxLabel) : "";
      } else if (type === "choice") {
        item.options = (Array.isArray(q.options) ? q.options : [])
          .map(function (o) {
            return sanitizePlain(o, 200);
          })
          .filter(Boolean)
          .slice(0, 20);
        if (!item.options.length) {
          console.warn("Survey config: choice question has no options:", id);
          return;
        }
      }
      seen[id] = true;
      questions.push(item);
    });
  }

  function labelText(q) {
    return q.label + (q.required ? " *" : "");
  }

  function renderQuestions() {
    clear(questionsEl);
    questions.forEach(function (q) {
      const wrap = el("div", "q q-" + q.type);
      wrap.setAttribute("data-qid", q.id);
      q.wrap = wrap;

      if (q.type === "text" || q.type === "textarea") {
        const label = el("label", "q-label", labelText(q));
        label.htmlFor = "q-" + q.id;
        let input;
        if (q.type === "textarea") {
          input = document.createElement("textarea");
          input.rows = 3;
        } else {
          input = document.createElement("input");
          input.type = "text";
          if (q.id === "name") input.autocomplete = "name";
        }
        input.id = "q-" + q.id;
        input.name = q.id;
        input.maxLength = q.maxLength;
        if (q.placeholder) input.placeholder = q.placeholder;
        if (q.required) input.required = true;
        label.appendChild(input);
        wrap.appendChild(label);
      } else {
        const fs = el("fieldset", "q-group");
        fs.appendChild(el("legend", "q-label", labelText(q)));
        const opts = el("div", "q-options" + (q.type === "scale" ? " q-scale" : ""));
        let values;
        if (q.type === "scale") {
          values = [];
          for (let n = q.min; n <= q.max; n++) values.push({ value: String(n), text: String(n) });
        } else {
          values = q.options.map(function (o) {
            return { value: o, text: o };
          });
        }
        values.forEach(function (v, i) {
          const lab = el("label", "q-option");
          const radio = document.createElement("input");
          radio.type = "radio";
          radio.name = q.id;
          radio.value = v.value;
          radio.id = "q-" + q.id + "-" + i;
          if (q.required) radio.required = true;
          lab.appendChild(radio);
          lab.appendChild(el("span", "q-option-text", v.text));
          opts.appendChild(lab);
        });
        fs.appendChild(opts);
        if (q.type === "scale" && (q.minLabel || q.maxLabel)) {
          const ends = el("div", "q-scale-ends");
          ends.appendChild(el("span", "", q.minLabel));
          ends.appendChild(el("span", "", q.maxLabel));
          fs.appendChild(ends);
        }
        wrap.appendChild(fs);
      }
      questionsEl.appendChild(wrap);
      if (q.id === "project_roles" && survey.projectContact) renderProjectContact(survey.projectContact);
    });
  }

  function markMissing(wrap, missing) {
    wrap.classList.toggle("q-missing", missing);
    wrap.querySelectorAll("input, textarea").forEach(function (control) {
      if (missing) control.setAttribute("aria-invalid", "true");
      else control.removeAttribute("aria-invalid");
    });
  }

  function collectAnswers() {
    const answers = {};
    let firstMissing = null;
    questions.forEach(function (q) {
      let value = "";
      if (q.type === "text" || q.type === "textarea") {
        const input = document.getElementById("q-" + q.id);
        value = sanitizePlain(input ? input.value : "", q.maxLength);
      } else {
        const checked = form.querySelector('input[name="' + q.id + '"]:checked');
        value = checked ? sanitizePlain(checked.value, 200) : "";
        if (value && q.type === "choice" && q.options.indexOf(value) === -1) value = "";
        if (value && q.type === "scale") {
          const n = Number(value);
          if (!Number.isInteger(n) || n < q.min || n > q.max) value = "";
        }
      }
      if (q.required) {
        markMissing(q.wrap, !value);
        if (!value && !firstMissing) firstMissing = q.wrap;
      }
      answers[q.id] = value;
    });
    if (contactConsent && contactConsent.checked) {
      answers.contact_opt_in = "yes";
      answers.contact_info = sanitizePlain(contactInfo.value, contactInfo.maxLength);
    }
    return { answers, firstMissing };
  }

  // ---------- submit (fail-closed POST body; answers never go in a URL) ----------

  function looksLikeSheetEditUrl(url) {
    return /docs\.google\.com\/spreadsheets\//i.test(url);
  }

  // Only a short, plain server message is shown; anything else gets the generic text.
  function safeServerError(value) {
    if (typeof value !== "string") return "";
    const s = value.replace(/[\u0000-\u001F\u007F]/g, " ").trim();
    if (!s || s.length > 120) return "";
    return s;
  }

  function submitError(message) {
    const err = new Error(message);
    err.isSubmitError = true;
    return err;
  }

  /**
   * Sends answers in a POST body (text/plain, a CORS-safelisted type, so no preflight).
   * Resolves only with a matching BTS protocol and ok: true from an HTTP 2xx JSON
   * response. Every other outcome rejects. There is no GET or script-tag fallback.
   */
  async function submitRemote(answers, sid) {
    if (!scriptUrl) throw submitError("SCRIPT_URL is empty");

    const answersJson = JSON.stringify(answers);
    if (answersJson.length > PAYLOAD_MAX) {
      throw submitError(
        "Your answers are too long to send. Your answers are still here — shorten the longer text answers and try again."
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(function () {
      controller.abort();
    }, SUBMIT_TIMEOUT_MS);

    try {
      let res;
      try {
        res = await fetch(scriptUrl, {
          method: "POST",
          mode: "cors",
          credentials: "omit",
          redirect: "follow",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            bts_protocol: BTS_PROTOCOL,
            submission_id: sid,
            answers: answers,
            page_url: pageUrlForSubmit(),
          }),
          signal: controller.signal,
        });
      } catch (err) {
        if (controller.signal.aborted) {
          throw submitError(TIMEOUT_TEXT);
        }
        // Network error, CORS rejection, blocked redirect, etc.
        throw submitError("Could not verify submission." + KEEP_ANSWERS);
      }

      let data = null;
      let parsed = false;
      try {
        data = await res.json();
        parsed = true;
      } catch (err) {
        if (controller.signal.aborted) {
          throw submitError(TIMEOUT_TEXT);
        }
        parsed = false;
      }

      if (!parsed || !data || typeof data !== "object") {
        throw submitError("Could not verify submission." + KEEP_ANSWERS);
      }
      if (res.ok && data.ok === true) {
        if (data.bts_protocol !== BTS_PROTOCOL) {
          throw submitError("The survey version changed. Your response may have been saved. Copy your answers and refresh before continuing.");
        }
        return data;
      }

      if (data.ok === false) {
        const msg = safeServerError(data.error);
        // The previous server rejects the new fields before it can save the row.
        if (msg === "Invalid submission") {
          throw submitError("Invalid submission. Your answers are still here. Copy them and refresh to get the latest form before retrying.");
        }
        if (msg) {
          throw submitError(msg + (/[.!?]$/.test(msg) ? "" : ".") + KEEP_ANSWERS);
        }
      }
      throw submitError("Could not verify submission." + KEEP_ANSWERS);
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------- BTS reward: redirect to the separate hidden BTS page ----------

  const BTS_PROTOCOL = 3;
  const UNLOCK_KEY = "constipation-survey:bts-unlock:v" + BTS_PROTOCOL;
  const DEFAULT_BTS_PAGE = "bts.html";

  // Relative path inside site/ only: no scheme, no "//", no leading "/", no "..", no query/hash.
  function safePagePath(value) {
    const s = String(value == null ? "" : value).trim();
    if (!s) return DEFAULT_BTS_PAGE;
    if (!/^[A-Za-z0-9._~\/-]+$/.test(s)) return DEFAULT_BTS_PAGE;
    if (s.indexOf("//") !== -1 || s.charAt(0) === "/" || s.indexOf("..") !== -1) {
      return DEFAULT_BTS_PAGE;
    }
    if (!/\.html?$/i.test(s)) return DEFAULT_BTS_PAGE;
    return s;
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

  // Store the unlock payload for bts.js. The BTS URL never goes into the address bar.
  function storeUnlock(dryRun, serverBtsUrl) {
    try {
      window.sessionStorage.setItem(
        UNLOCK_KEY,
        JSON.stringify({
          unlocked: true,
          dryRun: dryRun === true,
          btsUrl: safeHttpsLink(serverBtsUrl),
          submittedAt: Date.now(),
        })
      );
      return true;
    } catch (e) {
      return false;
    }
  }

  function showDoneFallback(dryRun, canContinue) {
    setText("done-kicker", confirmation.kicker || "Survey received");
    setText("done-title", confirmation.title || "Thank you");
    setText("done-message", confirmation.message || "Your response was recorded.");
    const dryNote = document.getElementById("dry-run-note");
    if (dryNote) dryNote.classList.toggle("hidden", !dryRun);
    document.getElementById("done-continue-wrap").classList.toggle("hidden", !canContinue);
    showStep("done");
  }

  // Called only after a verified successful live submit.
  function finishSubmit(dryRun, serverBtsUrl) {
    const pagePath = safePagePath(bts.pagePath);
    if (String(bts.pagePath || "").trim() && pagePath !== String(bts.pagePath).trim()) {
      console.warn("BTS config: pagePath is not a safe relative .html path; using", DEFAULT_BTS_PAGE);
    }
    if (storeUnlock(dryRun, serverBtsUrl)) {
      // Keep the button disabled while navigating so the response cannot be sent twice.
      submitting = true;
      redirecting = true;
      submitBtn.disabled = true;
      statusEl.textContent = "";
      try {
        window.location.assign(pagePath + "?v=" + BTS_PROTOCOL);
        return;
      } catch (e) {}
      submitting = false;
      redirecting = false;
      submitBtn.disabled = false;
      showDoneFallback(dryRun, true);
      return;
    }
    // sessionStorage unavailable: cannot unlock the BTS page, so stay on the confirmation.
    showDoneFallback(dryRun, false);
  }

  document.getElementById("done-continue").addEventListener("click", function () {
    window.location.assign(safePagePath(bts.pagePath) + "?v=" + BTS_PROTOCOL);
  });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (submitting) return;
    if (!scriptUrl) {
      // Unavailable: never log answers, never unlock or redirect, never claim a save.
      statusEl.textContent = UNAVAILABLE_TEXT;
      submitBtn.disabled = true;
      return;
    }
    statusEl.textContent = "";

    // An older cached config cannot render the new survey and consent controls.
    if (!contactConsent || questions.some(function (q) { return q.id === "future_fff"; })) {
      statusEl.textContent = "Survey updated. Copy your answers and refresh before submitting. Nothing was sent.";
      return;
    }
    const hp = form.elements.website;
    if (hp && hp.value) {
      // Honeypot filled (bot or accidental autofill): send nothing, never unlock or
      // redirect, never claim success. Stay on Step 3 with answers preserved.
      hp.value = "";
      statusEl.textContent =
        "Submission paused because a hidden spam-check field was filled (sometimes caused by browser autofill). It has been cleared \u2014 please click Submit again to send your response.";
      return;
    }

    const result = collectAnswers();
    if (result.firstMissing) {
      result.firstMissing.querySelector("input, textarea").focus({ preventScroll: true });
      result.firstMissing.scrollIntoView({ block: "center" });
      return;
    }

    if (looksLikeSheetEditUrl(scriptUrl)) {
      statusEl.textContent =
        "SCRIPT_URL looks like a Sheet link. Use the Apps Script /exec URL.";
      return;
    }

    submitting = true;
    setFormLocked(true);
    statusEl.textContent = "Sending…";
    try {
      // Resolves only after verified success (HTTP 2xx + JSON + ok === true).
      if (!submissionId) submissionId = newSubmissionId();
      const data = await submitRemote(result.answers, submissionId);
      // Confirmed success: the next draft gets a new id.
      submissionId = "";
      statusEl.textContent = "";
      finishSubmit(false, typeof data.bts_url === "string" ? data.bts_url : "");
    } catch (err) {
      // Fail closed: no unlock, no redirect, form values untouched, button re-enabled below.
      statusEl.textContent =
        err && err.isSubmitError && err.message
          ? err.message
          : "Could not verify submission." + KEEP_ANSWERS;
    } finally {
      // Stay disabled while the redirect to the BTS page is in progress.
      if (!redirecting) {
        submitting = false;
        setFormLocked(false);
      }
    }
  });

  // Back/forward cache restore after a redirect: re-enable the form.
  window.addEventListener("pageshow", function (event) {
    if (event.persisted && redirecting) {
      redirecting = false;
      submitting = false;
      setFormLocked(false);
    }
  });

  // Any edit to the form starts a new draft id, so an edited retry is a new submission.
  function onFormEdited(event) {
    submissionId = "";
    const control = event.target;
    const wrap = control.closest(".q-missing");
    if (!wrap) return;
    const answered = control.type === "radio" ? control.checked : sanitizePlain(control.value, control.maxLength);
    if (answered) markMissing(wrap, false);
  }
  form.addEventListener("input", onFormEdited);
  form.addEventListener("change", onFormEdited);

  // Lock every form control while a request is in flight so answers cannot change
  // mid-request (which would otherwise rotate submission_id or alter the payload).
  function setFormLocked(locked) {
    form.querySelectorAll("input, textarea, select, button").forEach(function (node) {
      node.disabled = locked;
    });
  }

  function setSurveyUnavailable() {
    form.querySelectorAll("input, textarea, select").forEach(function (node) {
      node.disabled = true;
    });
    submitBtn.disabled = true;
    form.setAttribute("aria-disabled", "true");
    statusEl.textContent = UNAVAILABLE_TEXT;
  }

  // ---------- init ----------

  buildIndicators();
  renderMedia("preface", preface);
  renderMedia("film", film);

  setText("survey-title", survey.title || "Survey");
  setText("survey-intro", survey.intro || "");
  document.getElementById("survey-intro").classList.toggle("hidden", !survey.intro);
  normalizeQuestions();
  renderQuestions();

  const prefaceNext = document.getElementById("preface-next");
  const filmNext = document.getElementById("film-next");
  const filmBack = document.getElementById("film-back");
  const surveyBack = document.getElementById("survey-back");
  prefaceNext.textContent = preface.nextLabel || "Continue to the film";
  filmNext.textContent = film.nextLabel || "Continue to the survey";
  filmBack.textContent = film.backLabel || "Back";
  surveyBack.textContent = survey.backLabel || "Back";
  submitBtn.textContent = survey.submitLabel || "Submit";

  prefaceNext.addEventListener("click", function () {
    showStep("film");
  });
  filmNext.addEventListener("click", function () {
    showStep("survey");
  });
  filmBack.addEventListener("click", function () {
    showStep("preface");
  });
  surveyBack.addEventListener("click", function () {
    showStep("film");
  });

  // Submit stays disabled (as in the HTML) unless an endpoint is configured and JS runs.
  if (surveyAvailable) {
    submitBtn.disabled = false;
  } else {
    setSurveyUnavailable();
  }

  showStep(current, false);
})();
