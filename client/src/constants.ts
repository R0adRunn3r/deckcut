/// <reference types="vite/client" />
const fromEnv = import.meta.env.VITE_API_BASE;

// The Electron app passes its server's port in the address; ignored in a published web build
const serverPort = (import.meta.env.DEV || !!window.electronAPI) && new URLSearchParams(window.location.search).get("serverPort");
const localServerUrl = serverPort ? `http://localhost:${serverPort}` : "";

export const API_BASE =
  localServerUrl ||
  (fromEnv && fromEnv.replace(/\/$/, "")) ||
  (import.meta.env.DEV ? "" : "");

/**
 * Whether this build has any place a server could live: the Electron port, VITE_API_BASE or the Vite dev proxy.
 * A static build has none and never requests /api/. Whether the server answers is found at startup (store/serverStatus).
 */
export const SERVER_CONFIGURED = !!localServerUrl || !!fromEnv || import.meta.env.DEV;

/** The picture and data relay, up to and including "?url=", for sources without CORS. Empty when this build has none. */
export const RELAY_URL: string = import.meta.env.VITE_RELAY_URL || "";

export const apiUrl = (path: string) => {
  const base = API_BASE?.replace(/\/+$/, "") || "";
  const cleanPath = path.replace(/^\/+/, "");
  return base ? `${base}/${cleanPath}` : `/${cleanPath}`;
};

export const LANGUAGE_OPTIONS = [
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
  { code: "it", label: "Italiano" },
  { code: "pt", label: "Português" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "ru", label: "Русский" },
  { code: "zhs", label: "简体中文" },
  { code: "zht", label: "繁體中文" },
];