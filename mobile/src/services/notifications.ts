import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { post, api } from "./api";
import { keys, secure } from "./storage";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});
export async function registerPush(): Promise<string> {
  if (Platform.OS === "android")
    await Notifications.setNotificationChannelAsync("journey-safety", {
      name: "Journey safety alerts",
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 500, 200, 500],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  if (!Device.isDevice)
    throw new Error(
      "Remote push must be verified on a physical development/release device.",
    );
  const permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted)
    throw new Error(
      "Notification permission denied. Critical server SMS still depends on provider configuration; push alerts are unavailable on this device.",
    );
  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ||
    Constants.easConfig?.projectId;
  if (!projectId)
    throw new Error(
      "Set EXPO_PUBLIC_EAS_PROJECT_ID and configure FCM/APNs credentials to enable backend push.",
    );
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  const device = await post<{ id: string }>("/api/devices", {
    token,
    platform: Platform.OS,
  });
  await secure.set(keys.device, device.id);
  return "Push device registered. Provider acceptance and delivery status are available in Profile.";
}
export async function unregisterPush() {
  const id = await secure.get(keys.device);
  if (id) await api(`/api/devices/${id}`, { method: "DELETE" });
  await secure.remove(keys.device);
}
