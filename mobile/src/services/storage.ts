import * as SecureStore from "expo-secure-store";
// Available after first unlock while locked; never migrated to another device.
const options = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};
export const secure = {
  get: (key: string) => SecureStore.getItemAsync(key),
  set: (key: string, value: string) =>
    SecureStore.setItemAsync(key, value, options),
  remove: (key: string) => SecureStore.deleteItemAsync(key),
};
export const keys = {
  token: "omen.token",
  userId: "omen.user.id",
  tracking: "omen.tracking",
  queue: "omen.gps.queue",
  health: "omen.monitor.health",
  device: "omen.push.device",
  emergency: "omen.emergency",
};
