import { State } from 'react-native-ble-plx';
import type { BluetoothAction, BluetoothStateShape, ExtendedDevice } from './types';

export const initialState: BluetoothStateShape = {
  bluetoothState: State.Unknown,
  bleConnected: false,
  isWaitingForWiFiResponse: false,
  isAutoResending: false,
  selectedDevice: null,
  availableDevices: [],
  isGettingMac: false,
  isDeviceScanning: false,
  scanProgress: 0,
  deviceCount: 0,
  deviceRssi: null,
  retryCount: 0,
  scanAttempt: 0,
  selectedValue: '',
  password: '',
  selectedAuthType: null,
  showPassword: false,
  showHelpModal: false,
  showAuthTypePicker: false,
  showText: true,
  statusMessage: '',
};

export const bluetoothReducer = (
  state: BluetoothStateShape,
  action: BluetoothAction
): BluetoothStateShape => {
  switch (action.type) {
    case 'SET_BLUETOOTH_STATE':
      return { ...state, bluetoothState: action.payload };
    case 'SET_BLE_CONNECTED':
      return { ...state, bleConnected: action.payload };
    case 'SET_WAITING_FOR_WIFI':
      return { ...state, isWaitingForWiFiResponse: action.payload };
    case 'SET_AUTO_RESENDING':
      return { ...state, isAutoResending: action.payload };
    case 'SET_SELECTED_DEVICE':
      return { ...state, selectedDevice: action.payload };
    case 'SET_AVAILABLE_DEVICES':
      return { ...state, availableDevices: action.payload };
    case 'ADD_DEVICE': {
      const exists = state.availableDevices.some((d: any) => (d as any).id === (action.payload as any).id);
      if (!exists) {
        const newDevice = {
          ...action.payload,
          realMacAddress: action.payload.realMacAddress || null,
        } as ExtendedDevice;
        return {
          ...state,
          availableDevices: [...state.availableDevices, newDevice],
          deviceCount: state.deviceCount + 1,
        };
      }
      return state;
    }
    case 'UPDATE_DEVICE_MAC': {
      const { deviceId, mac } = action.payload;
      return {
        ...state,
        // 使用map时确保返回的是完整的ExtendedDevice类型
        availableDevices: state.availableDevices.map((dev: any) => {
          if ((dev as any).id === deviceId) {
            // 确保扩展现有设备对象时保留所有属性和方法
            return Object.assign({}, dev, { realMacAddress: mac });
          }
          return dev;
        }),
        selectedDevice:
          (state.selectedDevice as any)?.id === deviceId
            ? Object.assign({}, state.selectedDevice, { realMacAddress: mac })
            : state.selectedDevice,
      };
    }
    case 'SET_GETTING_MAC':
      return { ...state, isGettingMac: action.payload };
    case 'SET_DEVICE_SCANNING':
      return { ...state, isDeviceScanning: action.payload };
    case 'SET_SCAN_PROGRESS':
      return { ...state, scanProgress: action.payload };
    case 'SET_DEVICE_COUNT':
      return { ...state, deviceCount: action.payload };
    case 'INCREMENT_DEVICE_COUNT':
      return { ...state, deviceCount: state.deviceCount + 1 };
    case 'SET_DEVICE_RSSI':
      return { ...state, deviceRssi: action.payload };
    case 'SET_RETRY_COUNT':
      return { ...state, retryCount: action.payload };
    case 'INCREMENT_RETRY_COUNT':
      return { ...state, retryCount: state.retryCount + 1 };
    case 'SET_SCAN_ATTEMPT':
      return { ...state, scanAttempt: action.payload };
    case 'INCREMENT_SCAN_ATTEMPT':
      return { ...state, scanAttempt: state.scanAttempt + 1 };
    case 'SET_SELECTED_VALUE':
      return { ...state, selectedValue: action.payload };
    case 'SET_PASSWORD':
      return { ...state, password: action.payload };
    case 'SET_SELECTED_AUTH_TYPE':
      return { ...state, selectedAuthType: action.payload };
    case 'SET_SHOW_PASSWORD':
      return { ...state, showPassword: action.payload };
    case 'SET_SHOW_HELP_MODAL':
      return { ...state, showHelpModal: action.payload };
    case 'SET_SHOW_AUTH_TYPE_PICKER':
      return { ...state, showAuthTypePicker: action.payload };
    case 'SET_SHOW_TEXT':
      return { ...state, showText: action.payload };
    case 'SET_STATUS_MESSAGE':
      return { ...state, statusMessage: action.payload };
    case 'RESET_SCAN_STATE':
      return {
        ...state,
        isDeviceScanning: false,
        scanProgress: 0,
        deviceCount: 0,
        deviceRssi: null,
        availableDevices: [],
        scanAttempt: 0,
      };
    case 'RESET_CONNECTION_STATE':
      return {
        ...state,
        bleConnected: false,
        isWaitingForWiFiResponse: false,
        isAutoResending: false,
        selectedDevice: null,
        isGettingMac: false,
        retryCount: 0,
      };
    case 'RESET_ALL_STATE':
      return {
        ...initialState,
        availableDevices: [],
      };
    default:
      return state;
  }
};

