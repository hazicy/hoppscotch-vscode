export type HoppscotchApiType = "cloud" | "self-hosted";

export interface HoppscotchConfig {
  serverUrl: string;
  backendUrl: string;
  graphqlUrl: string;
  apiType: HoppscotchApiType;
  firebaseApiKey?: string;
}

export interface HoppscotchSession {
  accessToken: string;
  refreshToken?: string;
  firebaseRefreshToken?: string;
  expiresAt?: number;
  serverUrl: string;
  backendUrl: string;
  apiType: HoppscotchApiType;
}

export interface HoppscotchUser {
  uid: string;
  displayName?: string | null;
  email?: string | null;
  photoURL?: string | null;
}

export interface HoppscotchTeam {
  id: string;
  name: string;
  myRole: string;
}

export interface HoppscotchRequestItem {
  id: string;
  title: string;
  type?: string;
  request: string;
}

export interface HoppscotchEnvironment {
  id: string;
  name: string;
  variables: string;
  isGlobal?: boolean;
}

export const DEFAULT_HOPPSCOTCH_SERVER_URL = "https://hoppscotch.io";
export const DEFAULT_HOPPSCOTCH_BACKEND_URL = "https://api.hoppscotch.io";
