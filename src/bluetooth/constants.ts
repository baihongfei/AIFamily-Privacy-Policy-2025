export const DEVICE_INFO = {
  NAME_PREFIX: ["阿凡达", "T4"],
  SCAN_RETRY_LIMIT: 3,
  SCAN_TIMEOUT: 10000,
  RETRY_DELAY: 3000,
  CONNECTION_RETRIES: 2,
  MAC_SIMILARITY_THRESHOLD: 9,
} as const;

export const RETRY_CONFIG = {
  maxRetries: 3,
  baseDelay: 1000,
  maxDelay: 8000,
  backoffFactor: 2,
} as const;

export const AUTH_TYPES = [
  { value: "OPEN", label: "OPEN" },
  { value: "WPA", label: "WPA" },
  { value: "WPA2", label: "WPA2" },
  { value: "WPA3", label: "WPA3" },
  { value: "SAE", label: "SAE" },
] as const;

export const UUIDS = {
  SERVICE: "0000fa00-0000-1000-8000-00805f9b34fb",
  WRITE_CHAR: "0000ea05-0000-1000-8000-00805f9b34fb",
  RESP_CHAR: "0000ea05-0000-1000-8000-00805f9b34fb",
} as const;

