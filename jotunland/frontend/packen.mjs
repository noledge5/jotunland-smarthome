// Legt neben jede Textdatei des Builds eine gepackte Fassung (.gz). Der Add-on-Server liefert sie aus,
// wenn der Browser das kann – etwa ein Drittel der Datenmenge.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

for (const f of readdirSync("dist", { recursive: true })) {
  if (/\.(js|css|html)$/.test(f)) writeFileSync(join("dist", `${f}.gz`), gzipSync(readFileSync(join("dist", f)), { level: 9 }));
}
