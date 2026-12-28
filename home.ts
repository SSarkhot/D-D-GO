import { isIPv4 } from "node:net";
export function localPlayer(ip: string) {
  const last = Number(ip.split(".")[3]);
  return isIPv4(ip) && ip.startsWith("10.0.0.") && last > 0 && last < 254;
}
