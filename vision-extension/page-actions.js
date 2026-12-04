(() => {
  const popupMessages = [];
  let popupHook;
  const media = () => document.querySelector("video#video_html5_api, #video_html5_api video, video.vjs-tech, video");
  const video = () => {
    const element = media();
    if (typeof window.videojs === "function") {
      const wrapper = element?.closest(".video-js");
      try { return window.videojs(wrapper?.id || "video_html5_api") || element; } catch {}
    }
    return element;
  };
  const valueOf = (player, key) => typeof player[key] === "function" ? player[key]() : player[key];
  function setRate(player, rate) {
    if (Math.abs(Number(valueOf(player, "playbackRate")) - rate) < 0.01) return;
    if (typeof player.playbackRate === "function") player.playbackRate(rate);
    else player.playbackRate = rate;
  }
  function applyRate(player, rate) {
    if (![1, 1.25, 1.5, 2, 4, 8, 16].includes(rate)) return;
    try { setRate(player, rate); } catch {}
    const element = media();
    if (element && element !== player) {
      try {
        if (element.defaultPlaybackRate !== rate) element.defaultPlaybackRate = rate;
        setRate(element, rate);
      } catch {}
    }
  }
  const editor = (name) => window.UE?.getEditor(name);
  const call = (name) => {
    if (typeof window[name] !== "function") return false;
    window[name]();
    return true;
  };
  const actions = {
    scrollToJob: () => call("scroll2Job"),
    submit: () => call("btnBlueSubmit"),
    checkSubmit: () => call("submitCheckTimes"),
    canSave: () => typeof window.noSubmit === "function",
    save: () => call("noSubmit"),
    clearEditor({ name }) {
      const target = editor(name);
      target?.ready(function () { this.setContent(""); });
      return !!target;
    },
    fillEditor({ name, text }) {
      const target = editor(name);
      const container = document.createElement("div");
      container.textContent = String(text || "");
      target?.ready(function () { this.setContent(container.innerHTML); });
      return !!target;
    },
    startVideo({ rate = 16, volume = 0 }) {
      const player = video();
      if (!player) return false;
      const level = Math.min(1, Math.max(0, Number(volume) || 0));
      if (typeof player.muted === "function") player.muted(level === 0);
      else player.muted = level === 0;
      if (typeof player.volume === "function") player.volume(level);
      else player.volume = level;
      applyRate(player, rate);
      Promise.resolve(player.play()).catch(() => {});
      return true;
    },
    videoState({ rate }) {
      const player = video();
      if (!player) return null;
      const duration = valueOf(player, "duration");
      const ended = !!valueOf(player, "ended");
      if (!ended) applyRate(player, rate);
      return {
        current: valueOf(player, "currentTime"), duration: Number.isFinite(duration) ? duration : null,
        rate: Number(media()?.playbackRate ?? valueOf(player, "playbackRate")) || null,
        paused: valueOf(player, "paused"), ended,
        unfinished: typeof window.isUnFinishJob !== "function" || window.isUnFinishJob()
      };
    },
    pauseVideo() {
      video()?.pause();
      return true;
    },
    hookPopups({ confirm }) {
      if (popupHook) return false;
      const originalAlert = window.alert;
      const originalConfirm = window.confirm;
      const alert = (text) => { popupMessages.push(String(text ?? "")); };
      const accept = (text) => { alert(text); return true; };
      window.alert = alert;
      if (confirm) window.confirm = accept;
      const restore = () => {
        if (window.alert === alert) window.alert = originalAlert;
        if (window.confirm === accept) window.confirm = originalConfirm;
        clearTimeout(timer);
        popupHook = undefined;
      };
      const timer = setTimeout(restore, 60_000);
      popupHook = restore;
      popupMessages.length = 0;
      return true;
    },
    drainPopups: () => popupMessages.splice(0),
    restorePopups() {
      popupHook?.();
      return true;
    }
  };
  document.addEventListener("cx-study:page-action", (event) => {
    const node = event.target;
    const message = node instanceof Element && node.getAttribute("data-cx-args");
    if (!message) return;
    try {
      const { action, args } = JSON.parse(message);
      if (!Object.hasOwn(actions, action)) return;
      const result = actions[action](args);
      if (result !== undefined) node.setAttribute("data-cx-result", JSON.stringify(result));
    } catch {
      node.setAttribute("data-cx-result", "null");
    }
  }, true);
})();
