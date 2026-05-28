const pingUrl = "https://www.gstatic.com/generate_204";
const pingTimeoutMs = 3000;
const checkIntervalMs = 5000;

const statusValue = document.getElementById("statusValue");
const statusIndicator = document.getElementById("statusIndicator");
const modeValue = document.getElementById("modeValue");
const lastChangeValue = document.getElementById("lastChangeValue");
const soundToggle = document.getElementById("soundToggle");
const volumeRange = document.getElementById("volumeRange");
const onlineFile = document.getElementById("onlineFile");
const offlineFile = document.getElementById("offlineFile");
const onlineFileName = document.getElementById("onlineFileName");
const offlineFileName = document.getElementById("offlineFileName");
const logList = document.getElementById("logList");
const testOnlineBtn = document.getElementById("testOnlineBtn");
const testOfflineBtn = document.getElementById("testOfflineBtn");
const clearLogBtn = document.getElementById("clearLogBtn");
const appFavicon = document.getElementById("appFavicon");

const sounds = {
  online: new Audio(),
  offline: new Audio(),
};

const soundUrls = {
  online: null,
  offline: null,
};

const storagePrefix = "onlineAlert_audio_";
const faviconStoragePrefix = "onlineAlert_favicon_";

const faviconByStatus = {
  online: "online.png",
  offline: "offline.png",
  unknown: "online.png",
};

const faviconCache = {
  online: null,
  offline: null,
};

let audioContext = null;
let currentVolume = Number(volumeRange.value);

const defaultTones = {
  online: { freq: 880, duration: 0.18, gap: 0.08, repeat: 2, type: "sine" },
  offline: { freq: 220, duration: 0.35, gap: 0.1, repeat: 1, type: "triangle" },
};

let lastStatus = "unknown";
let lastChange = null;
let hasUserGesture = false;

const statusText = {
  online: "Online",
  offline: "Offline",
  unknown: "Memeriksa...",
};

const statusHeadline = {
  online: "ONLINE",
  offline: "OFFLINE",
  unknown: "CHECKING",
};

document.addEventListener(
  "click",
  () => {
    hasUserGesture = true;
  },
  { once: true }
);

function setVolume(value) {
  currentVolume = value;
  Object.values(sounds).forEach((audio) => {
    audio.volume = value;
  });
}

function formatTime(value) {
  if (!value) {
    return "-";
  }
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(value);
}

function getFaviconStorageKey(status) {
  return `${faviconStoragePrefix}${status}`;
}

function restoreFavicon(status) {
  try {
    const dataUrl = localStorage.getItem(getFaviconStorageKey(status));
    if (dataUrl) {
      faviconCache[status] = dataUrl;
    }
  } catch (error) {
    // Ignore storage errors.
  }
}

function persistFavicon(status, dataUrl) {
  if (!dataUrl) {
    return;
  }
  try {
    localStorage.setItem(getFaviconStorageKey(status), dataUrl);
  } catch (error) {
    // Ignore storage errors.
  }
}

async function cacheFavicon(status, url) {
  if (!url || faviconCache[status]) {
    return;
  }
  try {
    const response = await fetch(url, { cache: "force-cache" });
    if (!response.ok) {
      return;
    }
    const blob = await response.blob();
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("favicon read failed"));
      reader.readAsDataURL(blob);
    });
    faviconCache[status] = dataUrl;
    persistFavicon(status, dataUrl);
  } catch (error) {
    // Ignore cache errors.
  }
}

function preloadFavicons() {
  cacheFavicon("online", faviconByStatus.online);
  cacheFavicon("offline", faviconByStatus.offline);
}

function getFaviconHref(status) {
  const normalized = status === "offline" ? "offline" : "online";
  return faviconCache[normalized] || faviconByStatus[status] || faviconByStatus.unknown;
}

function applyFavicon(status) {
  if (!appFavicon) {
    return;
  }
  const nextHref = getFaviconHref(status);
  if (appFavicon.getAttribute("href") === nextHref) {
    return;
  }
  appFavicon.setAttribute("href", nextHref);
  const parent = appFavicon.parentNode;
  if (parent) {
    parent.removeChild(appFavicon);
    parent.appendChild(appFavicon);
  }
}

function updateStatusUI(status) {
  const headline = statusHeadline[status] || statusHeadline.unknown;
  statusValue.textContent = headline;
  statusValue.setAttribute("data-text", headline);
  document.body.dataset.status = status === "unknown" ? "" : status;
  statusIndicator.setAttribute("data-status", status);
  lastChangeValue.textContent = formatTime(lastChange);
  applyFavicon(status);
}

function addLogEntry(status, detail) {
  const item = document.createElement("tr");
  const isOffline = status === "offline";
  const iconName = isOffline ? "sensors_off" : "sensors";
  const iconClass = isOffline ? "text-error group-hover:animate-bounce" : "text-primary group-hover:animate-spin";
  const rowClass = isOffline
    ? "bg-tertiary-fixed hover:bg-secondary-fixed transition-colors group"
    : "hover:bg-primary-container transition-colors group";
  const label = statusText[status] || statusText.unknown;

  item.className = rowClass;
  item.innerHTML = `
    <td class="p-3 font-bold w-1/3 border-r-2 border-on-surface">${formatTime(new Date())}</td>
    <td class="p-3">${label}${detail ? " - " + detail : ""}</td>
    <td class="p-3 text-right">
      <span class="material-symbols-outlined ${iconClass}">${iconName}</span>
    </td>
  `;
  logList.prepend(item);
}

function getStorageKey(status) {
  return `${storagePrefix}${status}`;
}

function persistAudio(status, file) {
  if (!file) {
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    try {
      localStorage.setItem(
        getStorageKey(status),
        JSON.stringify({ name: file.name, dataUrl: reader.result, type: file.type })
      );
    } catch (error) {
      addLogEntry(status, "Gagal menyimpan audio (storage penuh)");
    }
  };
  reader.onerror = () => {
    addLogEntry(status, "Gagal membaca audio");
  };
  reader.readAsDataURL(file);
}

function restoreAudio(status, labelElement) {
  const raw = localStorage.getItem(getStorageKey(status));
  if (!raw) {
    return;
  }
  try {
    const data = JSON.parse(raw);
    if (!data || !data.dataUrl) {
      return;
    }
    sounds[status].src = data.dataUrl;
    sounds[status].load();
    if (data.name) {
      labelElement.textContent = data.name;
      labelElement.title = data.name;
    }
  } catch (error) {
    localStorage.removeItem(getStorageKey(status));
  }
}

function getAudioContext() {
  if (!audioContext) {
    const AudioContextRef = window.AudioContext || window.webkitAudioContext;
    audioContext = AudioContextRef ? new AudioContextRef() : null;
  }
  return audioContext;
}

async function playDefaultTone(status) {
  const tone = defaultTones[status];
  if (!tone) {
    return;
  }

  const context = getAudioContext();
  if (!context) {
    addLogEntry(status, "Web Audio tidak tersedia");
    return;
  }

  if (context.state === "suspended") {
    await context.resume();
  }

  const volume = Math.max(0.001, currentVolume * 0.6);
  const now = context.currentTime;

  for (let i = 0; i < tone.repeat; i += 1) {
    const start = now + i * (tone.duration + tone.gap);
    const osc = context.createOscillator();
    const gain = context.createGain();

    osc.type = tone.type;
    osc.frequency.value = tone.freq;

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.duration);

    osc.connect(gain);
    gain.connect(context.destination);

    osc.start(start);
    osc.stop(start + tone.duration + 0.02);
  }
}

function setAudioFromFile(status, file, labelElement) {
  if (!file) {
    return;
  }

  if (soundUrls[status]) {
    URL.revokeObjectURL(soundUrls[status]);
  }

  const url = URL.createObjectURL(file);
  soundUrls[status] = url;
  sounds[status].src = url;
  sounds[status].load();
  labelElement.textContent = file.name;
  labelElement.title = file.name;
  persistAudio(status, file);
}

async function playSound(status) {
  if (!soundToggle.checked || !hasUserGesture) {
    return;
  }
  const audio = sounds[status];
  if (!audio) {
    return;
  }
  if (audio.src) {
    try {
      audio.currentTime = 0;
      await audio.play();
      return;
    } catch (error) {
      addLogEntry(status, "Audio file gagal, pakai default");
    }
  }

  try {
    await playDefaultTone(status);
  } catch (error) {
    addLogEntry(status, "Audio default gagal diputar");
  }
}

function setStatus(status, detail) {
  const changed = status !== lastStatus;
  lastStatus = status;
  if (changed) {
    lastChange = new Date();
    addLogEntry(status, detail);
    playSound(status);
  }
  updateStatusUI(status);
}

async function ping() {
  if (!pingUrl) {
    return true;
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), pingTimeoutMs);
  try {
    await fetch(`${pingUrl}?t=${Date.now()}`, {
      method: "GET",
      cache: "no-store",
      mode: "no-cors",
      signal: controller.signal,
    });
    return true;
  } catch (error) {
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function checkStatus(trigger) {
  if (!navigator.onLine) {
    setStatus("offline", trigger ? `navigator.onLine ${trigger}` : "navigator.onLine false");
    return;
  }

  const ok = await ping();
  if (ok) {
    setStatus("online", trigger ? `ping ${trigger}` : "ping ok");
    return;
  }
  setStatus("offline", trigger ? `ping ${trigger}` : "ping gagal");
}

function init() {
  modeValue.textContent = pingUrl ? "navigator.onLine + ping" : "navigator.onLine";

  restoreFavicon("online");
  restoreFavicon("offline");
  preloadFavicons();

  updateStatusUI("unknown");
  setVolume(Number(volumeRange.value));

  restoreAudio("online", onlineFileName);
  restoreAudio("offline", offlineFileName);

  volumeRange.addEventListener("input", (event) => {
    setVolume(Number(event.target.value));
  });

  onlineFile.addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    setAudioFromFile("online", file, onlineFileName);
  });

  offlineFile.addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    setAudioFromFile("offline", file, offlineFileName);
  });

  testOnlineBtn.addEventListener("click", () => playSound("online"));
  testOfflineBtn.addEventListener("click", () => playSound("offline"));

  clearLogBtn.addEventListener("click", () => {
    logList.innerHTML = "";
  });

  window.addEventListener("online", () => checkStatus("event"));
  window.addEventListener("offline", () => checkStatus("event"));

  checkStatus("init");
  setInterval(() => checkStatus("interval"), checkIntervalMs);
}

init();
