import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Ready for Capacitor 9 (Android shell is already installed as a dev dependency).
 * Build the web app first with `npm run cap:android`, or add iOS on a Mac with `npx cap add ios`.
 * On native builds set VITE_RELAY_URL to your public wss:// relay address before building.
 */
const config: CapacitorConfig = {
  appId: "com.janpeng.karaoke",
  appName: "JanpengKaraoke",
  webDir: "dist",
  server: {
    androidScheme: "https",
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
