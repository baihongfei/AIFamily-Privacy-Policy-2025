// Minimal shims to satisfy type-checking in this workspace

declare var atob: (b64: string) => string;
declare var btoa: (bin: string) => string;
declare var Buffer: any;

declare module 'react' {
  const ReactDefault: any;
  export default ReactDefault;
  export const useEffect: any;
  export const useReducer: any;
  export const useRef: any;
  export const useState: any;
  export const useCallback: any;
}

declare module 'react-native' {
  export const Animated: any;
  export const Platform: any;
  export const PermissionsAndroid: any;
  export const Linking: any;
}

declare module 'react-native-ble-plx' {
  export type State = 'Unknown' | 'PoweredOn' | 'PoweredOff' | string;

  export class Characteristic {
    uuid: string;
    deviceID: string;
    serviceUUID: string;
    value?: string | null;
  }

  export class Device {
    id: string;
    name?: string | null;
    rssi?: number | null;
    isConnected(): Promise<boolean>;
    discoverAllServicesAndCharacteristics(): Promise<void>;
    services(): Promise<Array<{ uuid: string; characteristics(): Promise<Array<{ uuid: string; deviceID: string; serviceUUID: string }>> }>>;
    connect(options?: any): Promise<Device>;
    disconnect(): Promise<void>;
  }

  export class BleManager {
    onStateChange(cb: (state: State) => void, emitCurrentState?: boolean): { remove(): void };
    monitorCharacteristicForDevice(
      deviceId: string,
      serviceUUID: string,
      characteristicUUID: string,
      listener: (error: any, characteristic: Characteristic | null) => void
    ): { remove(): void };
    stopDeviceScan(): void;
    startDeviceScan(
      uuids: any,
      options: any,
      listener: (error: any, device: Device | null) => void
    ): void;
    cancelDeviceConnection(deviceId: string): Promise<void>;
    connectToDevice(deviceId: string, options?: any): Promise<Device>;
    connectedDevices(filter: string[]): Promise<Device[]>;
    writeCharacteristicWithResponseForDevice(
      deviceId: string,
      serviceUUID: string,
      characteristicUUID: string,
      base64Value: string
    ): Promise<Characteristic>;
    readCharacteristicForDevice(
      deviceId: string,
      serviceUUID: string,
      characteristicUUID: string
    ): Promise<Characteristic>;
  }
}

declare module '@react-native-async-storage/async-storage' {
  const AsyncStorage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
  };
  export default AsyncStorage;
}

declare module 'expo-location' {
  export function requestForegroundPermissionsAsync(): Promise<{ status: 'granted' | 'denied' | string }>;
}

