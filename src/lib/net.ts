import os from "node:os";
import { execFileSync } from "node:child_process";

export interface LanAddr {
  name: string;
  address: string;
  score: number;
}

const SKIP = /^(utun|awdl|llw|bridge|vmnet|vboxnet|docker|veth|br-|ap\d|anpi|gif|stf|lo|vEthernet|VirtualBox|VMware|Bluetooth|TAP|TUN|Tailscale|WireGuard|ZeroTier|OpenVPN)/i;
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

/** Alamat LAN yang mungkin dipakai HP, terbaik dulu (Wi-Fi en0 diutamakan; VPN/virtual dilewati). */
export function lanCandidates(): LanAddr[] {
  const out: LanAddr[] = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (SKIP.test(name)) continue;
    for (const i of list ?? []) {
      if (i.family !== "IPv4" || i.internal || i.address.startsWith("169.254.")) continue;
      const score =
        (name === "en0" || /^wi-?fi/i.test(name) ? 100 : /^en\d|^ethernet/i.test(name) ? 80 : 50) +
        (PRIVATE.test(i.address) ? 10 : 0);
      out.push({ name, address: i.address, score });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

export const lanIp = () => lanCandidates()[0]?.address ?? "127.0.0.1";

export function lanHost() {
  if (process.platform !== "darwin") return lanIp();
  const name = execFileSync("scutil", ["--get", "LocalHostName"], { encoding: "utf8" }).trim();
  if (!name) throw new Error("Nama Bonjour Mac tidak tersedia.");
  return `${name.toLowerCase()}.local`;
}
