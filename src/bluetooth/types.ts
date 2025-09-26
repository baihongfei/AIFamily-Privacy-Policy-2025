import type { Device, Characteristic, State } from 'react-native-ble-plx';

export interface ExtendedDevice extends Device {
  isTarget?: boolean;
  realMacAddress?: string | null; // 每个设备单独存储自己的真实MAC
}

export interface BluetoothStateShape {
  // 连接状态
  bluetoothState: State;
  bleConnected: boolean;
  isWaitingForWiFiResponse: boolean;
  isAutoResending: boolean;

  // 设备状态
  selectedDevice: ExtendedDevice | null;
  availableDevices: ExtendedDevice[];
  isGettingMac: boolean;
  isDeviceScanning: boolean;

  // 扫描状态
  scanProgress: number;
  deviceCount: number;
  deviceRssi: number | null;
  retryCount: number;
  scanAttempt: number;

  // 网络配置
  selectedValue: string;
  password: string;
  selectedAuthType: string | null;
  showPassword: boolean;

  // UI状态
  showHelpModal: boolean;
  showAuthTypePicker: boolean;
  showText: boolean;

  // 状态消息
  statusMessage: string;
}

export type BluetoothAction =
  | { type: 'SET_BLUETOOTH_STATE'; payload: State }
  | { type: 'SET_BLE_CONNECTED'; payload: boolean }
  | { type: 'SET_WAITING_FOR_WIFI'; payload: boolean }
  | { type: 'SET_AUTO_RESENDING'; payload: boolean }
  | { type: 'SET_SELECTED_DEVICE'; payload: ExtendedDevice | null }
  | { type: 'SET_AVAILABLE_DEVICES'; payload: ExtendedDevice[] }
  | { type: 'ADD_DEVICE'; payload: ExtendedDevice }
  | { type: 'UPDATE_DEVICE_MAC'; payload: { deviceId: string; mac: string | null } }
  | { type: 'SET_GETTING_MAC'; payload: boolean }
  | { type: 'SET_DEVICE_SCANNING'; payload: boolean }
  | { type: 'SET_SCAN_PROGRESS'; payload: number }
  | { type: 'SET_DEVICE_COUNT'; payload: number }
  | { type: 'INCREMENT_DEVICE_COUNT' }
  | { type: 'SET_DEVICE_RSSI'; payload: number | null }
  | { type: 'SET_RETRY_COUNT'; payload: number }
  | { type: 'INCREMENT_RETRY_COUNT' }
  | { type: 'SET_SCAN_ATTEMPT'; payload: number }
  | { type: 'INCREMENT_SCAN_ATTEMPT' }
  | { type: 'SET_SELECTED_VALUE'; payload: string }
  | { type: 'SET_PASSWORD'; payload: string }
  | { type: 'SET_SELECTED_AUTH_TYPE'; payload: string | null }
  | { type: 'SET_SHOW_PASSWORD'; payload: boolean }
  | { type: 'SET_SHOW_HELP_MODAL'; payload: boolean }
  | { type: 'SET_SHOW_AUTH_TYPE_PICKER'; payload: boolean }
  | { type: 'SET_SHOW_TEXT'; payload: boolean }
  | { type: 'SET_STATUS_MESSAGE'; payload: string }
  | { type: 'RESET_SCAN_STATE' }
  | { type: 'RESET_CONNECTION_STATE' }
  | { type: 'RESET_ALL_STATE' };

export type { Device, Characteristic, State };

