import React, { useEffect, useReducer, useRef, useState, useCallback } from 'react';
import { Animated, Platform } from 'react-native';
import { BleManager, Characteristic, Device, State } from 'react-native-ble-plx';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { PermissionsAndroid, Linking } from 'react-native';
// Note: Replace with your WiFi manager binding for Android
const WifiManager: any = {} as any;

import { AUTH_TYPES, DEVICE_INFO, UUIDS } from '../bluetooth/constants';
import { bluetoothReducer, initialState } from '../bluetooth/reducer';
import type { ExtendedDevice } from '../bluetooth/types';
import { BluetoothUtils } from '../bluetooth/utils';

// Placeholder i18n hook
const useTranslation = () => ({ t: (k: string) => k });
// Placeholder navigation hooks
const useNavigation = () => ({ navigate: (_: string, __?: any) => {}, goBack: () => {}, navigator: { goBack: () => {} } });
const useRoute = () => ({ params: undefined as any });

export default function BluetoothSetupScreen() {
  const { t } = useTranslation();

  const [state, dispatch] = useReducer(bluetoothReducer, initialState);
  const availableDevicesRef = useRef<ExtendedDevice[]>([]);
  useEffect(() => {
    availableDevicesRef.current = state.availableDevices;
  }, [state.availableDevices]);

  const [alertConfig, setAlertConfig] = useState({
    visible: false,
    title: t('通知'),
    message: '',
    confirmText: t('确认'),
    cancelText: t('取消'),
    onConfirm: () => {},
    onCancel: () => {},
  });

  const scaleAnim = useRef(new Animated.Value(1)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const rotateAnim = useRef(new Animated.Value(0)).current;

  const navigation: any = useNavigation();
  const route = useRoute();

  const bleManagerRef = useRef<BleManager | null>(null);
  const isConfiguringRef = useRef(false);
  const isSuccessReceivedRef = useRef(false);
  const suppressAutoStartRef = useRef(false);
  const autoConnectOnRouteRef = useRef(false);
  const shouldClearDevicesRef = useRef(true);

  const deviceManagerRef = useRef({
    connectedDevices: new Map<string, any>(),
    discoveredDevices: new Set<string>(),
    connectingDevices: new Set<string>(),
    isDestroyed: false,
    addDiscoveredDevice: (deviceId: string) => {
      if (deviceManagerRef.current.isDestroyed) return;
      deviceManagerRef.current.discoveredDevices.add(deviceId);
    },
    isDeviceDiscovered: (deviceId: string) => {
      return deviceManagerRef.current.discoveredDevices.has(deviceId);
    },
    isDeviceConnecting: (deviceId: string) => {
      return deviceManagerRef.current.connectingDevices.has(deviceId);
    },
    connectDevice: async (device: any) => {
      if (deviceManagerRef.current.isDestroyed) {
        throw new Error('组件已销毁，无法连接设备');
      }
      const deviceId = device.id;
      if (deviceManagerRef.current.connectingDevices.has(deviceId)) {
        let tries = 0;
        while (deviceManagerRef.current.connectingDevices.has(deviceId) && tries < 30) {
          await new Promise(r => setTimeout(r, 100));
          tries++;
        }
        if (deviceManagerRef.current.connectedDevices.has(deviceId)) {
          return deviceManagerRef.current.connectedDevices.get(deviceId);
        }
      }
      if (deviceManagerRef.current.connectedDevices.has(deviceId)) {
        const connected = deviceManagerRef.current.connectedDevices.get(deviceId);
        try {
          const isConnected = await connected.isConnected();
          if (isConnected) {
            return connected;
          } else {
            deviceManagerRef.current.connectedDevices.delete(deviceId);
          }
        } catch {
          deviceManagerRef.current.connectedDevices.delete(deviceId);
        }
      }
      deviceManagerRef.current.connectingDevices.add(deviceId);
      try {
        const bleManager = getBleManager();
        try {
          await bleManager.cancelDeviceConnection(deviceId);
        } catch {}
        const connected = await bleManager.connectToDevice(deviceId, { autoConnect: false, timeout: 15000 });
        deviceManagerRef.current.connectedDevices.set(deviceId, connected);
        return connected;
      } catch (error) {
        deviceManagerRef.current.connectedDevices.delete(deviceId);
        resetAndRestartScan();
        throw error;
      } finally {
        deviceManagerRef.current.connectingDevices.delete(deviceId);
      }
    },
    disconnectDevice: async (deviceId: string) => {
      if (deviceManagerRef.current.isDestroyed) return;
      const connected = deviceManagerRef.current.connectedDevices.get(deviceId);
      if (connected) {
        try {
          await connected.disconnect();
        } catch {}
        deviceManagerRef.current.connectedDevices.delete(deviceId);
      }
      deviceManagerRef.current.connectingDevices.delete(deviceId);
    },
    cleanup: async () => {
      deviceManagerRef.current.isDestroyed = true;
      const promises = Array.from(deviceManagerRef.current.connectedDevices.keys()).map(deviceId =>
        deviceManagerRef.current.disconnectDevice(deviceId)
      );
      await Promise.allSettled(promises);
      deviceManagerRef.current.connectedDevices.clear();
      deviceManagerRef.current.discoveredDevices.clear();
      deviceManagerRef.current.connectingDevices.clear();
    },
  });

  const lastCommandTimeRef = useRef<number | null>(null);
  const commandSentRef = useRef(false);
  const submitErrorRef = useRef<string | null>(null);
  const submitPromiseRef = useRef<Promise<void> | null>(null);

  const currentDeviceRef = useRef<any>(null);
  const writeCharacteristicRef = useRef<Characteristic | null>(null);
  const responseCharacteristicRef = useRef<Characteristic | null>(null);
  const notificationEnabledRef = useRef(false);
  const isScanningRef = useRef(false);
  const monitorSubscriptionRef = useRef<any>(null);
  const lastMonitoredDeviceIdRef = useRef<string | null>(null);
  const macAcquiringDeviceIdRef = useRef<string | null>(null);
  const autoResendTimerRef = useRef<any>(null);
  const scanTimeoutRef = useRef<any>(null);
  const scanIntervalRef = useRef<any>(null);
  const scanRetryTimerRef = useRef<any>(null);
  const macResponseTimeoutRef = useRef<any>(null);
  const responseTimeoutRef = useRef<any>(null);

  const BLE_DEVICE_MAC = useRef<string | null>(null);
  const originalMacRef = useRef<string | null>(null);
  const macReceivedRef = useRef(false);

  const macFlowRef = useRef({
    isGettingMac: false,
    retryCount: 0,
    maxRetries: DEVICE_INFO.CONNECTION_RETRIES,
  });

  const getBleManager = (): BleManager => {
    if (!bleManagerRef.current) bleManagerRef.current = new BleManager();
    return bleManagerRef.current;
  };

  const updateStatus = (messageKey: string) => {
    dispatch({ type: 'SET_STATUS_MESSAGE', payload: messageKey });
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 200, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 300, useNativeDriver: true }),
    ]).start();
  };

  const handleMacReceived = (mac: string, deviceId: string) => {
    if (macReceivedRef.current) return;
    let cleanMac = mac.startsWith('MAC:') ? mac.substring(4) : mac;
    const formattedMac = cleanMac.toUpperCase().replace(/-/g, ':');
    macFlowRef.current = { isGettingMac: false, retryCount: 0, maxRetries: DEVICE_INFO.CONNECTION_RETRIES };
    dispatch({ type: 'SET_GETTING_MAC', payload: false });
    dispatch({ type: 'UPDATE_DEVICE_MAC', payload: { deviceId, mac: formattedMac } });
    BLE_DEVICE_MAC.current = formattedMac;
    macReceivedRef.current = true;
    if (macResponseTimeoutRef.current) {
      clearTimeout(macResponseTimeoutRef.current);
      macResponseTimeoutRef.current = null;
    }
    const connectedDevice = currentDeviceRef.current;
    if (connectedDevice && !availableDevicesRef.current.some(d => d.id === deviceId)) {
      const newDevice: ExtendedDevice = Object.assign({}, connectedDevice, {
        isTarget: BLE_DEVICE_MAC.current ? BluetoothUtils.isNameSimilar(connectedDevice.name || '', BLE_DEVICE_MAC.current) : false,
        realMacAddress: formattedMac,
      });
      availableDevicesRef.current = [...availableDevicesRef.current, newDevice];
      dispatch({ type: 'ADD_DEVICE', payload: newDevice });
      dispatch({ type: 'INCREMENT_DEVICE_COUNT' });
      dispatch({ type: 'SET_SELECTED_DEVICE', payload: newDevice });
    }
    if (originalMacRef.current) {
      if (!BluetoothUtils.isMacAddressSimilar(originalMacRef.current, formattedMac)) {
        updateStatus('bluetoothSetup.status.macMismatch');
        if (currentDeviceRef.current) {
          currentDeviceRef.current.disconnect?.().catch(() => {});
        }
        showAlert({ message: t('bluetoothSetup.alert.macMismatchDesc'), onConfirm: resetAndRestartScan, onCancel: () => navigation.goBack() });
        return;
      }
    }
    updateStatus('bluetoothSetup.status.connecting');
    setTimeout(() => updateStatus('bluetoothSetup.status.connected'), 1000);
  };

  const getConnectedDevicesAndConnect = async () => {
    const targetMac = state.selectedDevice?.realMacAddress;
    if (!targetMac) return null;
    try {
      const bleManager = getBleManager();
      const connectedDevices = await bleManager.connectedDevices([UUIDS.SERVICE]);
      const targetDevice = connectedDevices.find(d => d.id.toLowerCase() === targetMac.toLowerCase());
      if (targetDevice) {
        const isConnected = await targetDevice.isConnected();
        return isConnected ? targetDevice : await targetDevice.connect({ autoConnect: false });
      }
    } catch {}
    return null;
  };

  useEffect(() => {
    if (!state.selectedDevice?.realMacAddress && (route as any).params) {
      const { js1 }: any = (route as any).params;
      if (js1?.mac) {
        originalMacRef.current = js1.mac;
        const formattedRouteMac = js1.mac.toUpperCase().replace(/-/g, ':');
        BLE_DEVICE_MAC.current = formattedRouteMac;
        autoConnectOnRouteRef.current = true;
        if (state.bluetoothState === State.PoweredOn) {
          queueMicrotask(() => startDeviceScan());
        }
      }
    }
  }, [route.params, state.bluetoothState, !state.selectedDevice?.realMacAddress]);

  const showAlert = ({ message, onConfirm, onCancel }: { message: string; onConfirm?: () => void; onCancel?: () => void }) => {
    setAlertConfig(cfg => ({
      ...cfg,
      visible: true,
      message,
      onConfirm: onConfirm || cfg.onConfirm,
      onCancel: onCancel || cfg.onCancel,
    }));
  };

  const handleBeforeUnmount = useCallback(async () => {
    [autoResendTimerRef, responseTimeoutRef, scanTimeoutRef, scanIntervalRef, macResponseTimeoutRef, scanRetryTimerRef].forEach(ref => {
      if (ref.current) {
        clearTimeout(ref.current as any);
        ref.current = null;
      }
    });
    if (monitorSubscriptionRef.current?.remove) {
      monitorSubscriptionRef.current.remove();
      monitorSubscriptionRef.current = null;
    }
    if (isScanningRef.current && bleManagerRef.current) {
      try {
        await bleManagerRef.current.stopDeviceScan();
        isScanningRef.current = false;
        dispatch({ type: 'SET_DEVICE_SCANNING', payload: false });
      } catch {}
    }
    await deviceManagerRef.current.cleanup();
    currentDeviceRef.current = null;
    if ((bleManagerRef.current as any)?.destroy) {
      try { await (bleManagerRef.current as any).destroy(); } catch {}
      bleManagerRef.current = null;
    }
    dispatch({ type: 'RESET_ALL_STATE' });
    isConfiguringRef.current = false;
    isSuccessReceivedRef.current = false;
    lastCommandTimeRef.current = null;
    commandSentRef.current = false;
    notificationEnabledRef.current = false;
    macReceivedRef.current = false;
    submitErrorRef.current = null;
    submitPromiseRef.current = null;
    BLE_DEVICE_MAC.current = null;
    originalMacRef.current = null;
    navigation.navigator.goBack();
  }, []);

  useEffect(() => {
    return () => {
      handleBeforeUnmount();
    };
  }, [handleBeforeUnmount]);

  const fetchCurrentWifiSSID = async (forceUpdate = false) => {
    dispatch({ type: 'SET_SHOW_TEXT', payload: true });
    try {
      const { status: locationStatus } = await Location.requestForegroundPermissionsAsync();
      if (locationStatus !== 'granted') {
        showAlert({ message: t('bluetoothSetup.alert.locationPermissionDesc'), onConfirm: () => Linking.openSettings() });
        return;
      }
      const ssid = await WifiManager.getCurrentWifiSSID?.();
      if (ssid && (forceUpdate || !state.selectedValue)) {
        dispatch({ type: 'SET_SELECTED_VALUE', payload: ssid });
      } else if (!ssid) {
        showAlert({ message: t('bluetoothSetup.alert.noWifiDesc') });
        updateStatus(t('bluetoothSetup.status.error'));
      }
    } catch (error) {
      showAlert({
        message: t('bluetoothSetup.alert.getWifiFailedDesc'),
        onCancel() { navigation.navigator.goBack(); },
        onConfirm: () => { Linking.openSettings(); },
      });
    } finally {
      dispatch({ type: 'SET_SHOW_TEXT', payload: false });
    }
  };

  const checkBluetoothState = () => {
    const bleManager = getBleManager();
    const subscription = bleManager.onStateChange((bluetoothState) => {
      dispatch({ type: 'SET_BLUETOOTH_STATE', payload: bluetoothState });
      if (bluetoothState === State.PoweredOn) {
        updateStatus('bluetoothSetup.status.scanning');
        startDeviceScan();
      } else if (bluetoothState === State.PoweredOff) {
        showAlert({ message: t('bluetoothSetup.alert.bluetoothOffDesc') });
        updateStatus(t('bluetoothSetup.status.error'));
      }
    }, true);
    return () => subscription.remove();
  };

  const startDeviceScan = async () => {
    if (isScanningRef.current || deviceManagerRef.current.isDestroyed) return;
    const bleManager = getBleManager();
    try { await bleManager.stopDeviceScan(); } catch {}
    isScanningRef.current = true;
    dispatch({ type: 'SET_DEVICE_SCANNING', payload: true });
    dispatch({ type: 'SET_SCAN_PROGRESS', payload: 0 });
    dispatch({ type: 'SET_DEVICE_COUNT', payload: state.availableDevices.length });
    if (shouldClearDevicesRef.current) {
      dispatch({ type: 'SET_AVAILABLE_DEVICES', payload: [] });
      dispatch({ type: 'SET_DEVICE_COUNT', payload: 0 });
      availableDevicesRef.current = [];
      shouldClearDevicesRef.current = false;
    }
    updateStatus(state.scanAttempt > 0 ? 'bluetoothSetup.status.scanRetry' : 'bluetoothSetup.status.scanning');
    if (scanIntervalRef.current) clearInterval(scanIntervalRef.current);
    if (scanTimeoutRef.current) clearTimeout(scanTimeoutRef.current);
    if (scanRetryTimerRef.current) clearTimeout(scanRetryTimerRef.current);
    const startTime = Date.now();
    scanIntervalRef.current = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(Math.round((elapsed / DEVICE_INFO.SCAN_TIMEOUT) * 100), 100);
      dispatch({ type: 'SET_SCAN_PROGRESS', payload: progress });
    }, 200);
    let similarDevicesFound = 0;
    let firstSimilarDevice: Device | null = null;
    bleManager.startDeviceScan(null, null, (error, device) => {
      if (error) {
        updateStatus('bluetoothSetup.status.error');
        stopDeviceScan(true);
        return;
      }
      if (device && device.id && device.name && BluetoothUtils.isValidDevice(device)) {
        if (deviceManagerRef.current.isDeviceDiscovered(device.id)) {
          return;
        }
        const isInList = availableDevicesRef.current.some(d => d.id === device.id);
        const isTargetDevice = BLE_DEVICE_MAC.current
          ? BluetoothUtils.isNameSimilar(device.name || '', BLE_DEVICE_MAC.current)
          : false;
        if (!isInList) {
          const newDevice: ExtendedDevice = Object.assign({}, device, { isTarget: isTargetDevice, realMacAddress: null });
          availableDevicesRef.current = [...availableDevicesRef.current, newDevice];
          deviceManagerRef.current.addDiscoveredDevice(device.id);
          dispatch({ type: 'ADD_DEVICE', payload: newDevice });
          dispatch({ type: 'SET_DEVICE_RSSI', payload: device.rssi ?? null });
        } else {
          const updatedList = availableDevicesRef.current.map(d =>
            d.id === device.id ? Object.assign({}, d, { rssi: device.rssi, isTarget: isTargetDevice }) : d
          );
          availableDevicesRef.current = updatedList;
          dispatch({ type: 'SET_AVAILABLE_DEVICES', payload: updatedList });
        }
        if (scanTimeoutRef.current) { clearTimeout(scanTimeoutRef.current); scanTimeoutRef.current = null; }
        if (isTargetDevice) {
          similarDevicesFound++;
          if (!firstSimilarDevice) firstSimilarDevice = device;
          if (autoConnectOnRouteRef.current) {
            autoConnectOnRouteRef.current = false;
            stopDeviceScan(true);
            dispatch({ type: 'ADD_DEVICE', payload: { ...device, isTarget: true } as any });
            setTimeout(() => {
              dispatch({ type: 'SET_SELECTED_DEVICE', payload: device as any });
              handleDeviceSelection(device as any);
            }, 300);
            return;
          }
        }
        dispatch({ type: 'ADD_DEVICE', payload: { ...device, isTarget: isTargetDevice } as any });
      }
    });
    scanTimeoutRef.current = setTimeout(() => {
      stopDeviceScan(false);
      if (similarDevicesFound === 0 && state.availableDevices.length > 0) {
        updateStatus('bluetoothSetup.status.scanComplete');
        return;
      } else if (state.availableDevices.length === 0) {
        const nextAttempt = state.scanAttempt + 1;
        dispatch({ type: 'SET_SCAN_ATTEMPT', payload: nextAttempt });
        if (nextAttempt < DEVICE_INFO.SCAN_RETRY_LIMIT) {
          updateStatus('bluetoothSetup.status.scanRetry');
          scanRetryTimerRef.current = setTimeout(() => {
            dispatch({ type: 'SET_DEVICE_COUNT', payload: 0 });
            if (state.availableDevices.length === 0) dispatch({ type: 'SET_AVAILABLE_DEVICES', payload: [] });
            similarDevicesFound = 0;
            firstSimilarDevice = null;
            startDeviceScan();
          }, DEVICE_INFO.RETRY_DELAY);
        } else {
          updateStatus('bluetoothSetup.status.scanComplete');
          if (scanRetryTimerRef.current) { clearTimeout(scanRetryTimerRef.current); scanRetryTimerRef.current = null; }
          showAlert({
            message: t('notfounddevice') + t('bluetoothSetup.status.ndwfd'),
            onConfirm: async () => {
              dispatch({ type: 'SET_SCAN_ATTEMPT', payload: 0 });
              dispatch({ type: 'SET_DEVICE_COUNT', payload: 0 });
              if (state.availableDevices.length === 0) dispatch({ type: 'SET_AVAILABLE_DEVICES', payload: [] });
              similarDevicesFound = 0;
              firstSimilarDevice = null;
              startDeviceScan();
            },
            onCancel() { navigation.navigator.goBack(); },
          });
        }
      }
    }, DEVICE_INFO.SCAN_TIMEOUT);
  };

  useEffect(() => {
    if (!state.isDeviceScanning && state.scanAttempt === 0 && !macReceivedRef.current && !isScanningRef.current && !suppressAutoStartRef.current && !state.selectedDevice && !macAcquiringDeviceIdRef.current) {
      startDeviceScan();
    }
  }, [state.isDeviceScanning, state.scanAttempt, state.selectedDevice]);

  const resetAndRestartScan = useCallback(async () => {
    suppressAutoStartRef.current = true;
    isScanningRef.current = false;
    macReceivedRef.current = false;
    BLE_DEVICE_MAC.current = null;
    currentDeviceRef.current = null;
    shouldClearDevicesRef.current = true;
    availableDevicesRef.current = [];
    deviceManagerRef.current.discoveredDevices.clear();
    deviceManagerRef.current.connectedDevices.clear();
    deviceManagerRef.current.connectingDevices.clear();
    dispatch({ type: 'SET_AVAILABLE_DEVICES', payload: [] });
    dispatch({ type: 'SET_DEVICE_COUNT', payload: 0 });
    dispatch({ type: 'RESET_SCAN_STATE' });
    dispatch({ type: 'RESET_CONNECTION_STATE' });
    dispatch({ type: 'SET_SELECTED_AUTH_TYPE', payload: null });
    updateStatus('bluetoothSetup.status.initial');
    [autoResendTimerRef, responseTimeoutRef, scanTimeoutRef, scanIntervalRef, macResponseTimeoutRef, scanRetryTimerRef].forEach(ref => {
      if (ref.current) { clearTimeout(ref.current as any); ref.current = null; }
    });
    if (bleManagerRef.current) {
      try { await bleManagerRef.current.stopDeviceScan(); } catch {}
    }
    if (currentDeviceRef.current) {
      try { await currentDeviceRef.current.disconnect(); } catch {}
      currentDeviceRef.current = null;
    }
    if (monitorSubscriptionRef.current) { monitorSubscriptionRef.current.remove?.(); monitorSubscriptionRef.current = null; }
    setTimeout(async () => {
      await fetchCurrentWifiSSID(true);
      setTimeout(() => { if (!isScanningRef.current) { startDeviceScan(); } suppressAutoStartRef.current = false; }, 1000);
    }, 500);
  }, [fetchCurrentWifiSSID]);

  const stopDeviceScan = (deviceFound: boolean) => {
    if (!isScanningRef.current) return;
    if (bleManagerRef.current) { bleManagerRef.current.stopDeviceScan?.(); }
    isScanningRef.current = false;
    dispatch({ type: 'SET_DEVICE_SCANNING', payload: false });
    if (scanIntervalRef.current) { clearInterval(scanIntervalRef.current); scanIntervalRef.current = null; }
    if (scanTimeoutRef.current) { clearTimeout(scanTimeoutRef.current); scanTimeoutRef.current = null; }
    if (deviceFound || state.deviceCount > 0) {
      dispatch({ type: 'SET_SCAN_PROGRESS', payload: 100 });
      updateStatus('bluetoothSetup.status.scanComplete');
    }
  };

  const handleConnectionFailure = async (device: any, isTimeout: boolean, error?: any) => {
    [macResponseTimeoutRef, scanRetryTimerRef].forEach(ref => { if (ref.current) { clearTimeout(ref.current as any); ref.current = null; } });
    dispatch({ type: 'SET_GETTING_MAC', payload: false });
    macFlowRef.current.isGettingMac = false;
    const errorType = BluetoothUtils.getErrorType(error);
    if (macFlowRef.current.retryCount < macFlowRef.current.maxRetries) {
      macFlowRef.current.retryCount += 1;
      const delay = Math.min(1000 * Math.pow(2, macFlowRef.current.retryCount - 1), 8000);
      setTimeout(() => connectToDeviceToGetMac(device), delay);
      return;
    }
    macFlowRef.current.retryCount = 0;
    const errorMessage = BluetoothUtils.getErrorGuidance(errorType, t) || t('bluetoothSetup.alert.connectionLostDesc');
    showAlert({
      message: errorMessage,
      onConfirm: async () => {
        dispatch({ type: 'SET_SELECTED_DEVICE', payload: null });
        dispatch({ type: 'UPDATE_DEVICE_MAC', payload: { deviceId: '', mac: null } });
        dispatch({ type: 'SET_GETTING_MAC', payload: false });
        dispatch({ type: 'SET_DEVICE_SCANNING', payload: false });
        dispatch({ type: 'SET_AVAILABLE_DEVICES', payload: [] });
        dispatch({ type: 'SET_DEVICE_COUNT', payload: 0 });
        macReceivedRef.current = false;
        isScanningRef.current = false;
        if (bleManagerRef.current) { try { await bleManagerRef.current.stopDeviceScan(); } catch {} }
        setTimeout(() => { resetAndRestartScan(); }, 500);
      },
      onCancel: () => { navigation.navigator.goBack(); },
    });
  };

  const connectToDeviceToGetMac = async (device: any) => {
    if (macAcquiringDeviceIdRef.current && macAcquiringDeviceIdRef.current !== device.id) return;
    if (deviceManagerRef.current.isDestroyed) return;
    if (!BluetoothUtils.isValidDevice(device)) { startDeviceScan(); return; }
    if (state.selectedDevice && state.selectedDevice.id !== device.id) return;
    if (macReceivedRef.current) return;
    macAcquiringDeviceIdRef.current = device.id;
    dispatch({ type: 'SET_GETTING_MAC', payload: true });
    macFlowRef.current.isGettingMac = true;
    const connectTimeout = setTimeout(() => { if (!deviceManagerRef.current.isDestroyed) handleConnectionFailure(device, true); }, 15000);
    try {
      const connectedDevice = await BluetoothUtils.retryWithBackoff(() => deviceManagerRef.current.connectDevice(device), 0, `连接设备 ${device.name}`);
      const isDeviceInList = availableDevicesRef.current.some(d => d.id === device.id);
      if (!isDeviceInList) {
        const newDevice: ExtendedDevice = { ...device, isTarget: BLE_DEVICE_MAC.current ? BluetoothUtils.isNameSimilar(device.name || '', BLE_DEVICE_MAC.current) : false, realMacAddress: null } as any;
        availableDevicesRef.current = [...availableDevicesRef.current, newDevice];
        dispatch({ type: 'ADD_DEVICE', payload: newDevice });
        dispatch({ type: 'INCREMENT_DEVICE_COUNT' });
      }
      clearTimeout(connectTimeout);
      currentDeviceRef.current = connectedDevice;
      await discoverServicesAndCharacteristics(connectedDevice, true);
      await sendGetMacCommand(device.id);
      await new Promise(resolve => {
        const checkMacInterval = setInterval(() => {
          if (macReceivedRef.current || deviceManagerRef.current.isDestroyed) { clearInterval(checkMacInterval); resolve(true); }
        }, 300);
        setTimeout(() => {
          clearInterval(checkMacInterval);
          if (!deviceManagerRef.current.isDestroyed) handleConnectionFailure(device, false, new Error('MAC响应超时'));
          resolve(false as any);
        }, 20000);
      });
    } catch (error) {
      clearTimeout(connectTimeout);
      if (!deviceManagerRef.current.isDestroyed) handleConnectionFailure(device, false, error);
    } finally {
      if (macAcquiringDeviceIdRef.current === device.id) macAcquiringDeviceIdRef.current = null;
    }
  };

  const handleDeviceSelection = async (device: any) => {
    stopDeviceScan(true);
    suppressAutoStartRef.current = true;
    if (deviceManagerRef.current.isDestroyed) { navigation.navigator.goBack(); return; }
    if (deviceManagerRef.current.isDeviceConnecting(device.id)) return;
    const isSimilar = BLE_DEVICE_MAC.current && (Platform.OS === 'ios' ? BluetoothUtils.isNameSimilar(device.name || '', BLE_DEVICE_MAC.current) : BluetoothUtils.isMacAddressSimilar(device.id, BLE_DEVICE_MAC.current));
    dispatch({ type: 'SET_SELECTED_DEVICE', payload: device });
    updateStatus(isSimilar ? 'bluetoothSetup.status.connecting' : 'bluetoothSetup.status.checkingMac');
    await connectToDeviceToGetMac(device);
  };

  const sendGetMacCommand = async (deviceId: string) => {
    if (macReceivedRef.current) return;
    if (state.selectedDevice && macAcquiringDeviceIdRef.current && macAcquiringDeviceIdRef.current !== state.selectedDevice.id) return;
    try {
      const characteristic = writeCharacteristicRef.current;
      if (!characteristic || characteristic.uuid.toLowerCase() !== UUIDS.WRITE_CHAR.toLowerCase()) throw new Error('未找到写入特征');
      const encoder = new TextEncoder();
      const commandBytes: any = encoder.encode('RUNCMD:C:getmac;;');
      const base64Data = typeof btoa !== 'undefined' ? btoa(String.fromCharCode.apply(null, commandBytes)) : Buffer.from(commandBytes).toString('base64');
      const bleManager = getBleManager();
      await bleManager.writeCharacteristicWithResponseForDevice(
        characteristic.deviceID,
        characteristic.serviceUUID,
        characteristic.uuid,
        base64Data
      );
      await new Promise(resolve => setTimeout(resolve, 1000));
      const a = await bleManager.readCharacteristicForDevice(
        characteristic.deviceID,
        characteristic.serviceUUID,
        characteristic.uuid
      );
      const n = BluetoothUtils.decodeCharacteristicValue(a.value);
      const macAddress = BluetoothUtils.parseMacFromResponse(n, characteristic.deviceID);
      if (macAddress && BluetoothUtils.isValidMacAddress(macAddress)) {
        handleMacReceived(macAddress, deviceId);
      }
    } catch (error) {
      const isConnected = await isDeviceConnected();
      if (isConnected && macFlowRef.current.retryCount < macFlowRef.current.maxRetries) {
        macFlowRef.current.retryCount += 1;
        const currentDeviceId = deviceId;
        setTimeout(() => sendGetMacCommand(currentDeviceId), 1000);
      } else {
        dispatch({ type: 'SET_GETTING_MAC', payload: false });
      }
    }
  };

  const requestBluetoothPermissions = async () => {
    if (Platform.OS !== 'android') return true;
    try {
      const apiLevel = parseInt(Platform.Version.toString(), 10);
      if (apiLevel >= 31) {
        const result = await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        ]);
        const isGranted =
          result['android.permission.BLUETOOTH_SCAN'] === PermissionsAndroid.RESULTS.GRANTED &&
          result['android.permission.BLUETOOTH_CONNECT'] === PermissionsAndroid.RESULTS.GRANTED &&
          result['android.permission.ACCESS_FINE_LOCATION'] === PermissionsAndroid.RESULTS.GRANTED;
        if (!isGranted) {
          showAlert({ message: t('blepermis'), onConfirm: async () => { Linking.openSettings(); navigation.navigator.goBack(); }, onCancel() { navigation.navigator.goBack(); } });
          return false;
        }
      } else {
        const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          showAlert({ message: t('scdev'), onConfirm: () => Linking.openSettings });
          return false;
        }
      }
      return true;
    } catch {
      return false;
    }
  };

  const isDeviceConnected = async () => {
    if (!currentDeviceRef.current) return false;
    try { return await currentDeviceRef.current.isConnected(); } catch { return false; }
  };

  const connectToBLE = async () => {
    const hasPermissions = await requestBluetoothPermissions();
    if (!hasPermissions) { submitPromiseRef.current = null; return; }
    if (state.selectedDevice && !BluetoothUtils.isValidDevice(state.selectedDevice)) {
      dispatch({ type: 'SET_SELECTED_DEVICE', payload: null });
      startDeviceScan();
      submitPromiseRef.current = null; return;
    }
    if (state.selectedDevice?.realMacAddress) {
      const preConnectedDevice = await getConnectedDevicesAndConnect();
      if (preConnectedDevice) { currentDeviceRef.current = preConnectedDevice; await discoverServicesAndCharacteristics(preConnectedDevice, false); return; }
    }
    if (currentDeviceRef.current) {
      try {
        const isConnected = await currentDeviceRef.current.isConnected();
        if (isConnected && typeof currentDeviceRef.current.disconnect === 'function') {
          await currentDeviceRef.current.disconnect();
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      } catch { currentDeviceRef.current = null; }
    }
    if (state.selectedDevice) {
      try {
        const bleManager = getBleManager();
        const device = await bleManager.connectToDevice(state.selectedDevice.id, { autoConnect: false, timeout: 10000 });
        currentDeviceRef.current = device;
        await discoverServicesAndCharacteristics(device, false);
      } catch {
        startDeviceScan();
        submitPromiseRef.current = null;
      }
    } else if (BLE_DEVICE_MAC.current) {
      try {
        const bleManager = getBleManager();
        const device = await bleManager.connectToDevice(BLE_DEVICE_MAC.current, { autoConnect: false, timeout: 10000 });
        currentDeviceRef.current = device;
        await discoverServicesAndCharacteristics(device, false);
      } catch {
        startDeviceScan();
        submitPromiseRef.current = null;
      }
    } else {
      startDeviceScan();
      submitPromiseRef.current = null;
    }
  };

  const discoverServicesAndCharacteristics = async (device: any, isForGettingMac: boolean) => {
    writeCharacteristicRef.current = null;
    responseCharacteristicRef.current = null;
    notificationEnabledRef.current = false;
    try {
      await device.discoverAllServicesAndCharacteristics();
      const services = await device.services();
      const targetService = services.find((s: { uuid: string }) => s.uuid.toLowerCase() === UUIDS.SERVICE.toLowerCase());
      if (!targetService) { dispatch({ type: 'SET_BLE_CONNECTED', payload: false }); return; }
      const characteristics = await targetService.characteristics();
      const writeChar = characteristics.find((c: { uuid: string }) => c.uuid.toLowerCase() === UUIDS.WRITE_CHAR.toLowerCase());
      const responseChar = characteristics.find((c: { uuid: string }) => c.uuid.toLowerCase() === UUIDS.RESP_CHAR.toLowerCase());
      if (!writeChar || !responseChar) { dispatch({ type: 'SET_BLE_CONNECTED', payload: false }); return; }
      writeCharacteristicRef.current = writeChar as any;
      responseCharacteristicRef.current = responseChar as any;
      dispatch({ type: 'SET_BLE_CONNECTED', payload: true });
      if (isForGettingMac) {
        if (!device?.id) { dispatch({ type: 'SET_GETTING_MAC', payload: false }); return; }
        await sendGetMacCommand(device.id);
      } else {
        startMonitoringResponse();
      }
      if (currentDeviceRef.current) {
        const keepAliveInterval = setInterval(async () => {
          try {
            const isConnected = await currentDeviceRef.current.isConnected();
            if (!isConnected) { clearInterval(keepAliveInterval); return; }
            await sendBLEDataInternal('PING;');
          } catch { clearInterval(keepAliveInterval); }
        }, 5000);
      }
    } catch {
      dispatch({ type: 'SET_BLE_CONNECTED', payload: false });
      showAlert({ message: t('bluetoothSetup.alert.discoverServicesFailedDesc'), onConfirm: resetAndRestartScan, onCancel() { navigation.navigator.goBack(); } });
    }
  };

  const startMonitoringResponse = () => {
    if (!currentDeviceRef.current || !responseCharacteristicRef.current) return;
    isDeviceConnected().then(connected => {
      if (!connected) return;
      if (notificationEnabledRef.current && lastMonitoredDeviceIdRef.current === currentDeviceRef.current.id) return;
      if (monitorSubscriptionRef.current) { monitorSubscriptionRef.current.remove?.(); monitorSubscriptionRef.current = null; }
      if (responseCharacteristicRef.current) {
        const bleManager = getBleManager();
        monitorSubscriptionRef.current = bleManager.monitorCharacteristicForDevice(
          responseCharacteristicRef.current.deviceID,
          UUIDS.SERVICE,
          UUIDS.RESP_CHAR,
          (error, characteristic) => {
            if (error) {
              if (state.bleConnected) {
                dispatch({ type: 'SET_BLE_CONNECTED', payload: false });
                updateStatus('bluetoothSetup.status.disconnected');
                showAlert({ message: t('bluetoothSetup.alert.deviceDisconnected'), onConfirm: connectToBLE, onCancel() { navigation.navigator.goBack(); } });
              }
              return;
            }
            if (characteristic?.value) {
              const decodedValue = BluetoothUtils.decodeCharacteristicValue(characteristic.value);
              const isSuccess =
                decodedValue.includes('WIFI:STATION:CONNECT') ||
                /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(decodedValue.trim()) ||
                decodedValue.includes('netif(sta)') ||
                decodedValue.includes('netif(ap)');
              if (isSuccess && !isSuccessReceivedRef.current) {
                isSuccessReceivedRef.current = true;
                clearAutoResendTimer();
                dispatch({ type: 'SET_WAITING_FOR_WIFI', payload: false });
                updateStatus('bluetoothSetup.status.success');
                setTimeout(() => {
                  navigation.navigate('成功', { js1: { success: 'WIFI:STATION:CONNECT', mac: state.selectedDevice?.realMacAddress || 'N_MAC' } });
                }, 1500);
              } else if (decodedValue === 'APP:MQTT:OFFLINE;;') {
                clearAutoResendTimer();
                dispatch({ type: 'SET_WAITING_FOR_WIFI', payload: false });
                resetAndRestartScan();
              }
            }
          }
        );
        lastMonitoredDeviceIdRef.current = currentDeviceRef.current.id;
        notificationEnabledRef.current = true;
      }
    });
  };

  const saveWifiHistory = async (ssid: string, protocol: string) => {
    try {
      const history = await AsyncStorage.getItem('wifiAuthHistory');
      const historyList = history ? JSON.parse(history) : [];
      const newHistory = historyList.filter((item: any) => item.ssid !== ssid);
      newHistory.push({ ssid, protocol, timestamp: Date.now() });
      await AsyncStorage.setItem('wifiAuthHistory', JSON.stringify(newHistory));
    } catch {}
  };

  const getWifiBand = async (): Promise<'2.4G' | '5G' | null> => {
    try {
      if (Platform.OS === 'android') {
        const { status: locationStatus } = await Location.requestForegroundPermissionsAsync();
        if (locationStatus !== 'granted') return null;
        const ssid = await WifiManager.getCurrentWifiSSID?.();
        if (!ssid) return null;
        const frequency = await WifiManager.getFrequency?.();
        if (frequency) {
          if (frequency >= 2400 && frequency <= 2500) return '2.4G';
          if (frequency >= 4900 && frequency <= 5900) return '5G';
        }
        return null;
      } else {
        if (!state.selectedValue) return null;
        const ssid = state.selectedValue.toUpperCase();
        const fiveGIndicators = ['_5G', '5G', '5GHZ', '-5', '_5', '5G-A', '5G-B'];
        if (fiveGIndicators.some(indicator => ssid.includes(indicator))) return '5G';
        const twoDotFourGIndicators = ['2G', '2.4', '2.4G', '2.4GHZ', '-2', '_2'];
        if (twoDotFourGIndicators.some(indicator => ssid.includes(indicator))) return '2.4G';
        return null;
      }
    } catch { return null; }
  };

  const getWifiProtocol = async (): Promise<string> => {
    try {
      if (Platform.OS === 'ios') {
        if (state.selectedAuthType) return state.selectedAuthType;
        const history = await AsyncStorage.getItem('wifiAuthHistory');
        const historyList = history ? JSON.parse(history) : [];
        const matchedHistory = historyList.find((item: any) => item.ssid === state.selectedValue);
        if (matchedHistory) return matchedHistory.protocol;
        if (!state.password || state.password.trim() === '') return 'OPEN';
        const ssid = state.selectedValue.toUpperCase();
        if (ssid.includes('WPA3') || ssid.includes('SAE') || ssid.includes('WIFI6')) return 'SAE';
        if (ssid.includes('WPA2')) return 'WPA2';
        if (ssid.includes('WPA')) return 'WPA';
        const wifiBand = await getWifiBand();
        if (wifiBand === '5G') return 'WPA2';
        if (wifiBand === '2.4G') return 'WPA';
        const iosVersion = parseInt(Platform.Version.toString(), 10);
        return iosVersion >= 14 ? 'WPA2' : 'WPA';
      } else {
        const wifiList = await WifiManager.loadWifiList?.();
        const currentWifi = wifiList?.find((item: any) => item.SSID === state.selectedValue);
        if (currentWifi?.capabilities) {
          const capabilities = String(currentWifi.capabilities).toUpperCase();
          if (capabilities.includes('SAE') || capabilities.includes('WPA3')) return 'SAE';
          if (capabilities.includes('WPA2')) return 'WPA2';
          if (capabilities.includes('WPA')) return 'WPA';
        }
        return 'WPA';
      }
    } catch { return Platform.OS === 'ios' ? 'WPA2' : 'WPA'; }
  };

  const initSendState = () => {
    updateStatus('bluetoothSetup.status.sending');
    dispatch({ type: 'SET_WAITING_FOR_WIFI', payload: true });
    dispatch({ type: 'SET_RETRY_COUNT', payload: 0 });
    isConfiguringRef.current = true;
    isSuccessReceivedRef.current = false;
    lastCommandTimeRef.current = Date.now();
    submitErrorRef.current = null;
    clearAutoResendTimer();
    commandSentRef.current = true;
  };

  const sendBLEDataInternal = async (data: string) => {
    if (!writeCharacteristicRef.current) throw new Error('未找到写入特征');
    const formattedData = BluetoothUtils.formatCommand(data);
    const encoder = new TextEncoder();
    const uint8Array: any = encoder.encode(formattedData);
    const base64Data = typeof btoa !== 'undefined' ? btoa(String.fromCharCode.apply(null, uint8Array)) : Buffer.from(uint8Array).toString('base64');
    const bleManager = getBleManager();
    await bleManager.writeCharacteristicWithResponseForDevice(
      (writeCharacteristicRef.current as any).deviceID,
      (writeCharacteristicRef.current as any).serviceUUID,
      (writeCharacteristicRef.current as any).uuid,
      base64Data
    );
  };

  const sendBLEData = (data: string): Promise<void> => {
    return new Promise(async (resolve, reject) => {
      const isConnected = await isDeviceConnected();
      if (!isConnected || !writeCharacteristicRef.current) { reject(new Error('设备连接已断开')); return; }
      try { await sendBLEDataInternal(data); resolve(); } catch (error) { reject(error); }
    });
  };

  const sendWithRetry = async (cmd: string, maxRetries = 3): Promise<void> => {
    for (let retry = 0; retry <= maxRetries; retry++) {
      try { await sendBLEData(cmd); return; } catch (error) { if (retry < maxRetries) { await new Promise(r => setTimeout(r, 500)); } else { throw error; } }
    }
  };

  const sendIfconfigAndReadResponse = async (): Promise<string | null> => {
    if (!writeCharacteristicRef.current || !responseCharacteristicRef.current) throw new Error('特征未准备好');
    try {
      await sendWithRetry('RUNCMD:C:ifconfig;;');
      await new Promise(resolve => setTimeout(resolve, 3000));
      const bleManager = getBleManager();
      const response = await bleManager.readCharacteristicForDevice(
        (responseCharacteristicRef.current as any).deviceID,
        (responseCharacteristicRef.current as any).serviceUUID,
        (responseCharacteristicRef.current as any).uuid
      );
      if (response?.value) {
        const decodedValue = BluetoothUtils.decodeCharacteristicValue(response.value);
        return decodedValue;
      }
      return null;
    } catch (error) { throw error; }
  };

  const sendCAndReload = async (): Promise<string | null> => {
    if (!writeCharacteristicRef.current || !responseCharacteristicRef.current) throw new Error('特征未准备好');
    try {
      await sendWithRetry('RUNCMD:C:reboot;;');
      return null;
    } catch (error) { throw error; }
  };

  const clearAutoResendTimer = () => {
    if (autoResendTimerRef.current) {
      clearTimeout(autoResendTimerRef.current);
      autoResendTimerRef.current = null;
      dispatch({ type: 'SET_AUTO_RESENDING', payload: false });
    }
  };

  const startAutoResendTimer = (cmd: string) => {
    if (autoResendTimerRef.current) clearTimeout(autoResendTimerRef.current);
    const resendInterval = 8000;
    dispatch({ type: 'SET_AUTO_RESENDING', payload: true });
    const resend = async () => {
      if (!isConfiguringRef.current || isSuccessReceivedRef.current) { clearAutoResendTimer(); return; }
      try {
        const isConnected = await isDeviceConnected();
        if (!isConnected) {
          clearAutoResendTimer();
          dispatch({ type: 'SET_BLE_CONNECTED', payload: false });
          updateStatus('bluetoothSetup.status.disconnected');
          showAlert({ message: t('bluetoothSetup.alert.connectionLostDesc'), onConfirm: resetAndRestartScan, onCancel() { navigation.navigator.goBack(); } });
          return;
        }
        await sendBLEData(cmd);
        dispatch({ type: 'INCREMENT_RETRY_COUNT' });
        if (state.retryCount >= 5) {
          clearAutoResendTimer();
          updateStatus('bluetoothSetup.status.noResponse');
          showAlert({ message: t('bluetoothSetup.alert.noResponseDesc'), onConfirm: () => submit(), cancelText: t('取消'), onCancel: () => { dispatch({ type: 'SET_WAITING_FOR_WIFI', payload: false }); isConfiguringRef.current = false; } });
          return;
        }
        autoResendTimerRef.current = setTimeout(resend, resendInterval);
      } catch {
        clearAutoResendTimer();
        dispatch({ type: 'SET_BLE_CONNECTED', payload: false });
        updateStatus('bluetoothSetup.status.disconnected');
        showAlert({ message: t('bluetoothSetup.alert.connectionLostDesc'), onConfirm: resetAndRestartScan, onCancel() { navigation.navigator.goBack(); } });
      }
    };
    autoResendTimerRef.current = setTimeout(resend, resendInterval);
  };

  const submit = async () => {
    if (!state.password && state.selectedAuthType !== 'OPEN') { showAlert({ message: t('bluetoothSetup.alert.enterPassword') }); return; }
    if (!state.selectedDevice) { showAlert({ message: t('bluetoothSetup.alert.noDeviceSelectedDesc') }); return; }
    if (!state.selectedDevice?.realMacAddress) { showAlert({ message: t('bluetoothSetup.alert.deviceNotReadyDesc') }); return; }
    if (originalMacRef.current && !BluetoothUtils.isMacAddressSimilar(originalMacRef.current, state.selectedDevice.realMacAddress)) {
      showAlert({ message: t('bluetoothSetup.alert.macMismatchDesc'), onConfirm: resetAndRestartScan });
      return;
    }
    if (submitPromiseRef.current) {
      const timeSinceLast = lastCommandTimeRef.current ? (Date.now() - lastCommandTimeRef.current) / 1000 : 0;
      if (timeSinceLast < 10) return; else submitPromiseRef.current = null;
    }
    const hasPermissions = await requestBluetoothPermissions();
    if (!hasPermissions) { submitPromiseRef.current = null; return; }
    const isConnected = await isDeviceConnected();
    if (!isConnected) {
      dispatch({ type: 'SET_BLE_CONNECTED', payload: false });
      showAlert({ message: t('bluetoothSetup.alert.connectionLostDesc'), onConfirm: resetAndRestartScan, onCancel() { navigation.navigator.goBack(); } });
      submitPromiseRef.current = null; return;
    }
    try {
      initSendState();
      const retryProtocols = Platform.OS === 'ios' ? [state.selectedAuthType || (await getWifiProtocol()), 'SAE', 'WPA2', 'WPA', 'OPEN'] : [await getWifiProtocol()];
      const uniqueProtocols = [...new Set(retryProtocols)].filter(Boolean) as string[];
      let currentRetryIndex = 0;
      let submitSuccess = false;
      while (currentRetryIndex < uniqueProtocols.length && !submitSuccess) {
        const currentProtocol = uniqueProtocols[currentRetryIndex];
        updateStatus(`${t('bluetoothSetup.status.sending')}（${currentProtocol}）`);
        try {
          const wifiCmd = BluetoothUtils.formatWifiCommand(state.selectedValue, state.password || '', currentProtocol);
          await sendWithRetry(wifiCmd);
          try {
            let ifconfigResponse = await sendIfconfigAndReadResponse();
            if (ifconfigResponse === null) { ifconfigResponse = await sendIfconfigAndReadResponse(); }
            if (ifconfigResponse && (ifconfigResponse.includes('netif(sta)') || ifconfigResponse.includes('netif(ap)') || ifconfigResponse)) {
              if (!isSuccessReceivedRef.current) {
                isSuccessReceivedRef.current = true;
                clearAutoResendTimer();
                dispatch({ type: 'SET_WAITING_FOR_WIFI', payload: false });
                updateStatus('bluetoothSetup.status.success');
                getWifiProtocol().then(protocol => { if (protocol && state.selectedValue) saveWifiHistory(state.selectedValue, protocol); });
                setTimeout(async () => {
                  try { await sendCAndReload(); } catch {}
                  navigation.navigate('成功', { js1: { success: 'WIFI:STATION:CONNECT', mac: state.selectedDevice?.realMacAddress || 'N_MAC' } });
                }, 1000);
                return;
              }
            }
          } catch {}
          submitSuccess = true;
          submitPromiseRef.current = null;
          startAutoResendTimer(wifiCmd);
        } catch (error) {
          currentRetryIndex++;
          if (currentRetryIndex >= uniqueProtocols.length) {
            const errorType = BluetoothUtils.getErrorType(error);
            const errorMessage = BluetoothUtils.getErrorGuidance(errorType, t) || t('peiwangerr');
            showAlert({ message: errorMessage, onConfirm: () => { resetAndRestartScan(); }, onCancel: () => { dispatch({ type: 'SET_WAITING_FOR_WIFI', payload: false }); isConfiguringRef.current = false; submitPromiseRef.current = null; } });
          }
        }
      }
    } catch (error: any) {
      submitErrorRef.current = error?.message || '发送失败';
      dispatch({ type: 'SET_WAITING_FOR_WIFI', payload: false });
      isConfiguringRef.current = false;
      commandSentRef.current = false;
      clearAutoResendTimer();
      submitPromiseRef.current = null;
      if (error) {
        dispatch({ type: 'SET_BLE_CONNECTED', payload: false });
        updateStatus('bluetoothSetup.status.disconnected');
        showAlert({ message: t('bluetoothSetup.alert.connectionLostDesc'), onConfirm: resetAndRestartScan, onCancel() { navigation.navigator.goBack(); } });
      }
    }
  };

  useEffect(() => {
    const unsub = checkBluetoothState();
    return () => { try { unsub?.(); } catch {} };
  }, []);

  return null;
}

