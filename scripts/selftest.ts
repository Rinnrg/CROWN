// `npm run selftest` : uji tulis/baca ke Excel for Mac memakai workbook kosong sementara (file Anda tidak disentuh).
import { loadConfig } from "../src/lib/config";
import { MacExcelBackend } from "../src/lib/excel-mac";

new MacExcelBackend(loadConfig())
  .selfTest()
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((e) => { console.error(String(e.message ?? e)); process.exit(1); });
