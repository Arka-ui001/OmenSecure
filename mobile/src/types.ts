import type { NavigatorScreenParams } from "@react-navigation/native";
export type User = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  notify_on_arrival: boolean;
};
export type Contact = {
  id: string;
  name: string;
  phone: string;
  relationship_label: string | null;
  verified: boolean;
  notification_enabled: boolean;
};
export type Point = { latitude: number; longitude: number };
export type Fix = Point & {
  accuracy_m: number;
  recorded_at: string;
  speed_mps?: number | null;
  heading_deg?: number | null;
};
export type Route = {
  id?: string;
  version?: number;
  label?: "shortest" | "lower_predicted_risk";
  route_label?: string;
  coordinates: number[][];
  total_distance_m?: number;
  distance_m?: number;
  estimated_duration_s: number;
  mean_predicted_risk: number;
};
export type Journey = {
  id: string;
  state:
    | "CREATED"
    | "ACTIVE"
    | "DEVIATION_CHECK"
    | "EMERGENCY_PENDING"
    | "ESCALATING"
    | "COMPLETED"
    | "CANCELLED"
    | "CONNECTION_LOST";
  dest_lat: number;
  dest_lon: number;
  dest_label: string | null;
  active_route: Route | null;
  last_location_at: string | null;
  safety_check_timeout_at: string | null;
  safety_check_reason: string | null;
  created_at: string;
  arrival_prompt_shown: boolean;
};
export type Dispatch = {
  id: string;
  channel: string;
  recipient: string;
  status: string;
  provider: string;
  error_detail?: string | null;
};
export type Emergency = {
  incident_id: string;
  journey_id: string | null;
  state: string;
  recorded_at: string | null;
  notifications: Dispatch[];
};
export type Hazard = {
  id: string;
  category: string;
  description: string;
  status: string;
  lat: number;
  lon: number;
  created_at: string;
};
export type Incident = {
  id: string;
  journey_id: string | null;
  trigger_type: string;
  status: string;
  created_at: string;
};
export type Readiness = {
  routing_ready: boolean;
  sms_ready: boolean;
  live_sharing_ready: boolean;
  push_enabled: boolean;
  call_mode: string;
  safety_check_timeout_seconds: number;
  password_recovery_ready: boolean;
};
export type RootStack = {
  Main: NavigatorScreenParams<Tabs> | undefined;
  Contacts: undefined;
  Report: undefined;
  History: undefined;
  SOS: { incidentId?: string } | undefined;
  Legal: { path: "/terms" | "/privacy" };
  SafetyCheck: undefined;
};
export type Tabs = {
  Home: undefined;
  Routes: undefined;
  Journey: undefined;
  Tools: undefined;
  Resources: undefined;
  Profile: undefined;
};
