Bluetooth Setup Module Scaffold

This workspace contains a scaffolded TypeScript React Native Bluetooth setup module implementing:

- Constants and retry config in `src/bluetooth/constants.ts`
- Types and actions in `src/bluetooth/types.ts`
- Reducer and initial state in `src/bluetooth/reducer.ts`
- Utility functions in `src/bluetooth/utils.ts`
- Screen skeleton in `src/screens/BluetoothSetupScreen.tsx`

Type shims are provided under `src/@types/shims.d.ts` for editor type-checking without native deps.

Dependencies expected in app:
- `react`, `react-native`
- `react-native-ble-plx`
- `@react-native-async-storage/async-storage`
- `expo-location` (or replace with your own location permissions API)

Adjust WiFi manager bindings inside `BluetoothSetupScreen.tsx` to your environment. 
