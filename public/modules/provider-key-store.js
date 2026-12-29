const STORAGE_KEY = "cc_provider_secrets_v1";
const LEGACY_STORAGE_KEY = "cc_provider_secrets_session_v1";

function normalizeKeys(value, profileIds) {
  const allowedProfiles = new Set(profileIds);
  const profiles = value?.profiles && typeof value.profiles === "object" && !Array.isArray(value.profiles)
    ? Object.fromEntries(Object.entries(value.profiles).filter(([id, key]) => allowedProfiles.has(id) && typeof key === "string"))
    : {};
  return {
    gemini: typeof value?.gemini === "string" ? value.gemini : "",
    profiles
  };
}

export function loadProviderKeys(profileIds = []) {
  try {
    let saved = localStorage.getItem(STORAGE_KEY);
    const migrateLegacy = saved === null;
    if (migrateLegacy) saved = sessionStorage.getItem(LEGACY_STORAGE_KEY);
    if (saved === null) return { gemini: "", profiles: {} };

    const keys = normalizeKeys(JSON.parse(saved), profileIds);
    if (migrateLegacy) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
      try { sessionStorage.removeItem(LEGACY_STORAGE_KEY); } catch {}
    }
    return keys;
  } catch (error) {
    return { gemini: "", profiles: {}, error };
  }
}

export function saveProviderKeys(value) {
  const keys = normalizeKeys(value, Object.keys(value?.profiles || {}));
  localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
  try { sessionStorage.removeItem(LEGACY_STORAGE_KEY); } catch {}
}
