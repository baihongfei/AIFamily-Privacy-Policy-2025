import { RETRY_CONFIG, DEVICE_INFO } from './constants';

const toBase64 = (bytes: Uint8Array): string =>
  typeof btoa !== 'undefined'
    ? btoa(String.fromCharCode(...Array.from(bytes)))
    : Buffer.from(bytes).toString('base64');

const fromBase64 = (b64: string): string => {
  try {
    if (typeof atob !== 'undefined') {
      return atob(b64);
    }
  } catch {}
  try {
    return Buffer.from(b64, 'base64').toString('binary');
  } catch {
    return b64;
  }
};

export const BluetoothUtils = {
  // 智能MAC地址解析
  parseMacFromResponse(base64Value: string, deviceId?: string): string | null {
    // base64Value here can also be plain ascii
    const attempts: Array<() => string | null> = [
      () => {
        try {
          let ascii = '';
          try {
            const binary = fromBase64(base64Value);
            ascii = Array.from(binary)
              .map(ch => String.fromCharCode(ch.charCodeAt(0)))
              .join('');
          } catch {
            ascii = base64Value;
          }
          const macMatch = ascii.match(/MAC:([0-9A-Fa-f]{2}[:-]){0,5}[0-9A-Fa-f]{0,2}/);
          if (macMatch) {
            let fullMac = macMatch[0].substring(4);
            if (fullMac.length < 17 && deviceId) {
              const hexOnly = fullMac.replace(/[:-]/g, '');
              const deviceIdHex = deviceId.replace(/[:-]/g, '');
              if (hexOnly.length < 12 && deviceIdHex.length >= 12) {
                const neededChars = 12 - hexOnly.length;
                const supplement = deviceIdHex.substring(0, neededChars);
                fullMac = hexOnly + supplement;
              }
              if (fullMac.length === 12) {
                fullMac = (fullMac.match(/.{2}/g)?.join(':')) || fullMac;
              }
            }
            return fullMac.replace(/-/g, ':');
          }
        } catch {}
        return null;
      },
      () => {
        const macMatch = base64Value.match(/MAC:([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}/);
        if (macMatch) {
          const fullMac = macMatch[0].substring(4);
          return fullMac.replace(/-/g, ':');
        }
        return null;
      },
    ];

    for (let i = 0; i < attempts.length; i++) {
      try {
        const result = attempts[i]();
        if (result && BluetoothUtils.isValidMacAddress(result)) {
          return result;
        }
      } catch {}
    }
    return null;
  },

  // 调试特征数据解码
  debugCharacteristicData(base64Value: string): void {
    try {
      const binaryString = fromBase64(base64Value);
      const asciiString = Array.from(binaryString)
        .map((byte: any) => (typeof byte === 'string' ? byte.charCodeAt(0) : byte))
        .map(code => (code >= 32 && code <= 126 ? String.fromCharCode(code) : '.'))
        .join('');
      console.log('ASCII表示：', asciiString);
    } catch (e) {
      console.log('Base64解码失败：', e);
    }
  },

  // MAC地址相似性判断
  isMacAddressSimilar(mac1: string, mac2: string): boolean {
    if (!mac1 || !mac2) return false;
    const formatMac = (mac: string) => mac.toUpperCase().replace(/[:-]/g, '');
    const formattedMac1 = formatMac(mac1);
    const formattedMac2 = formatMac(mac2);
    if (formattedMac1.length !== 12 || formattedMac2.length !== 12) return false;
    let matchCount = 0;
    for (let i = 0; i < 12; i++) {
      if (formattedMac1[i] === formattedMac2[i]) matchCount++;
    }
    return matchCount >= DEVICE_INFO.MAC_SIMILARITY_THRESHOLD;
  },

  // 设备名称相似判断
  isNameSimilar(deviceName: string, targetMac: string): boolean {
    if (!deviceName || !targetMac) return false;
    const hasValidPrefix = DEVICE_INFO.NAME_PREFIX.some(prefix => deviceName.startsWith(prefix));
    if (!hasValidPrefix) return false;
    const nameSuffixMatch = deviceName.match(/_([A-Fa-f0-9]{6})$/);
    if (!nameSuffixMatch) return false;
    const nameSuffix = nameSuffixMatch[1].toUpperCase();
    const normalizedMac = targetMac.toUpperCase().replace(/[^0-9A-F]/g, '');
    if (normalizedMac.length < 12) return false;
    const lastSix = normalizedMac.slice(-6); // e.g. 729A6A
    const reversedByByte = (lastSix.match(/.{2}/g)?.reverse().join('')) || lastSix; // e.g. 6A9A72
    return nameSuffix === reversedByByte;
  },

  isLastDigitDifferent(str1: string, str2: string): boolean {
    if (str1.length !== 6 || str2.length !== 6) return false;
    return str1.slice(0, 4) === str2.slice(0, 4) && str1.slice(4) !== str2.slice(4);
  },

  isValidMacAddress(mac: string): boolean {
    const macRegex = /([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})/;
    return macRegex.test(mac);
  },

  isValidDevice(device: any): boolean {
    return (
      !!device &&
      !!device.id &&
      !!device.name &&
      DEVICE_INFO.NAME_PREFIX.some(prefix => String(device.name).startsWith(prefix))
    );
  },

  decodeCharacteristicValue(value: any): string {
    try {
      let decoded = '';
      if (typeof value === 'string') {
        try {
          decoded = fromBase64(value);
        } catch {
          decoded = value;
        }
      } else if (value instanceof Uint8Array) {
        decoded = Array.from(value)
          .map(byte => String.fromCharCode(byte))
          .join('');
      } else {
        decoded = String(value);
      }
      const trimmed = decoded.trim();
      return trimmed;
    } catch (error) {
      return '';
    }
  },

  detectWifiProtocol(ssid: string, password: string, capabilities?: string): string {
    if (!password || password.trim() === '') return 'OPEN';
    if (capabilities) {
      const caps = capabilities.toUpperCase();
      if (caps.includes('WPA3') || caps.includes('SAE')) return 'SAE';
      if (caps.includes('WPA2')) return 'WPA2';
      if (caps.includes('WPA')) return 'WPA';
    }
    const ssidUpper = ssid.toUpperCase();
    if (ssidUpper.includes('WPA3') || ssidUpper.includes('SAE') || ssidUpper.includes('WIFI6')) {
      return 'SAE';
    }
    if (ssidUpper.includes('WPA2')) return 'WPA2';
    if (ssidUpper.includes('WPA')) return 'WPA';
    if (password.length >= 8) return 'WPA2';
    return 'WPA';
  },

  escapeWifiString(str: string): string {
    return str.replace(/[;:]/g, '\\$&');
  },

  formatWifiCommand(ssid: string, password: string, protocol: string): string {
    const escapedSSID = BluetoothUtils.escapeWifiString(ssid);
    const escapedPassword = BluetoothUtils.escapeWifiString(password);
    return `WIFI:T:${protocol};S:${escapedSSID};P:${escapedPassword};;`;
  },

  formatCommand(data: string): string {
    const formatRegex = /^WIFI:T:(WPA|WPA2|SAE|OPEN);S:([^;]+);P:([^;]*);;$/;
    if (data.startsWith('WIFI:')) {
      let formatted = data
        .replace(/([A-Z]):/g, '$1:')
        .replace(/(T|S|P)([^;])/g, '$1:$2')
        .replace(/;+/g, ';');
      if (!formatted.includes('T:')) formatted = formatted.replace('WIFI:', 'WIFI:T:WPA;');
      if (!formatted.includes('S:')) formatted += 'S:DEFAULT;';
      if (!formatted.includes('P:')) formatted += 'P:;';
      if (!formatted.endsWith(';;')) formatted += ';;';
      return formatRegex.test(formatted) ? formatted : data;
    }
    return data;
  },

  getSignalStrengthText(rssi: number, t: (key: string) => string): string {
    if (rssi >= -50) return t('signalStrength.excellent');
    if (rssi >= -70) return t('signalStrength.good');
    if (rssi >= -85) return t('signalStrength.fair');
    return t('signalStrength.poor');
  },

  getSignalStrengthIcon(rssi: number): any {
    if (rssi >= -50) return 'signal-cellular-3';
    if (rssi >= -70) return 'signal-cellular-2';
    if (rssi >= -85) return 'signal-cellular-1';
    return 'signal-off';
  },

  async retryWithBackoff<T>(fn: () => Promise<T>, attempt: number = 0, context: string = '任务'): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= RETRY_CONFIG.maxRetries) {
        throw error as any;
      }
      const delay = Math.min(
        RETRY_CONFIG.baseDelay * Math.pow(RETRY_CONFIG.backoffFactor, attempt),
        RETRY_CONFIG.maxDelay
      );
      await new Promise(resolve => setTimeout(resolve, delay));
      return BluetoothUtils.retryWithBackoff(fn, attempt + 1, context);
    }
  },

  getErrorType(error: any): string {
    const errorMessage = (error?.message || error?.toString() || '').toString();
    if (errorMessage.includes('超时') || errorMessage.includes('timeout')) return 'TIMEOUT';
    if (errorMessage.includes('断开连接') || errorMessage.includes('断开') || errorMessage.includes('disconnected')) return 'DISCONNECTED';
    if (errorMessage.includes('取消') || errorMessage.includes('cancel')) return 'CANCELLED';
    if (errorMessage.includes('已连接') || errorMessage.includes('connected')) return 'ALREADY_CONNECTED';
    if (errorMessage.includes('权限') || errorMessage.includes('permission')) return 'PERMISSION';
    return 'UNKNOWN';
  },

  getErrorGuidance(errorType: string, t: (key: string) => string): string {
    const guidance: Record<string, string> = {
      TIMEOUT: t('bluetoothSetup.error.timeout'),
      DISCONNECTED: t('bluetoothSetup.error.disconnected'),
      CANCELLED: t('bluetoothSetup.error.cancelled'),
      ALREADY_CONNECTED: t('bluetoothSetup.error.alreadyConnected'),
      PERMISSION: t('bluetoothSetup.error.permission'),
      UNKNOWN: t('bluetoothSetup.error.unknown'),
    };
    return guidance[errorType] || guidance.UNKNOWN;
  },
};

export { toBase64 };

